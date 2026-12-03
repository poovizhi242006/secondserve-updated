/* ==========================================================================
   SecondServe Real-Time API Client & Cloud Firestore Sync Engine (Zero Seed)
   ========================================================================== */

function dispatchDatabaseUpdate(state) {
  window.dispatchEvent(new CustomEvent('secondserve:db-updated', { detail: state }));
}

const BackendApi = {
  async request(path, options = {}) {
    const headers = {};
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    const token = options.token === false
      ? null
      : (options.token || Auth.getBackendToken());
    if (token) headers.Authorization = `Bearer ${token}`;

    const timeoutMs = options.timeoutMs || 25000;
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), timeoutMs);
    try {
      let response;
      try {
        response = await fetch(`${APP_CONFIG.API_BASE_URL}${path}`, {
          method: options.method || 'GET',
          headers,
          body: options.body === undefined ? undefined : JSON.stringify(options.body),
          signal: controller.signal
        });
      } catch (error) {
        if (error.name !== 'AbortError') {
          throw new Error(`SecondServe secure services are unavailable: ${error.message}`);
        }
        throw error;
      }

      const responseText = response.status === 204 ? '' : await response.text();
      let result = null;
      if (responseText) {
        try {
          result = JSON.parse(responseText);
        } catch {
          throw new Error('SecondServe secure services returned an invalid response.');
        }
      }
      if (!response.ok) {
        const error = new Error(result?.message || `Request failed (${response.status}).`);
        error.status = response.status;
        throw error;
      }
      return result;
    } catch (error) {
      if (error.name === 'AbortError') {
        throw new Error(`SecondServe secure services did not respond within ${Math.ceil(timeoutMs / 1000)} seconds. Check that the backend is running and try again.`);
      }
      throw error;
    } finally {
      clearTimeout(timeoutId);
    }
  },

  login(email, password) {
    return this.request('/auth/login', {
      method: 'POST',
      token: false,
      timeoutMs: 25000,
      body: { email, password }
    });
  },

  register(payload) {
    return this.request('/auth/register', {
      method: 'POST',
      token: false,
      body: payload
    });
  }
};

const FirebaseBridge = {
  db: null,
  auth: null,
  ready: false,
  listening: false,

  withTimeout(promise, timeoutMs, message) {
    let timeoutId;
    return Promise.race([
      promise,
      new Promise((resolve, reject) => {
        timeoutId = setTimeout(() => reject(new Error(message)), timeoutMs);
      })
    ]).finally(() => clearTimeout(timeoutId));
  },

  init() {
    if (this.ready) return true;
    if (typeof firebase === 'undefined' || typeof FIREBASE_CONFIG === 'undefined') {
      return false;
    }
    try {
      if (!firebase.apps.length) {
        firebase.initializeApp(FIREBASE_CONFIG);
      }
      this.db = firebase.firestore();
      this.auth = firebase.auth();
      this.ready = true;
      this.startRealtimeListener();
      return true;
    } catch (err) {
      console.warn('Firebase init warning:', err.message);
      return false;
    }
  },

  startRealtimeListener() {
    if (this.listening || !this.db) return;
    this.listening = true;

    this.db.collection('secondserve_state').doc('live_db').onSnapshot(
      (snap) => {
        if (!snap.exists) return;
        const cloudData = snap.data();
        delete cloudData.updatedAt;
        const nextStr = JSON.stringify(cloudData);
        const prevStr = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
        if (nextStr !== prevStr) {
          localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, nextStr);
          dispatchDatabaseUpdate(cloudData);
        }
      },
      (err) => console.warn('Firestore realtime listener warning:', err.message)
    );
  },

  async pushToCloud(state) {
    if (!this.init()) return false;
    try {
      const users = (state.users || []).map((user) => {
        const cloudUser = { ...user };
        delete cloudUser.password;
        return cloudUser;
      });
      await this.db.collection('secondserve_state').doc('live_db').set({
        ...state,
        users,
        updatedAt: new Date().toISOString()
      });

      const patients = (state.users || []).filter((u) => u.role === 'CUSTOMER');
      for (const p of patients) {
        await this.db.collection('patients').doc(String(p.id)).set({
          id: p.id,
          fullName: p.fullName,
          email: p.email,
          phone: p.phone || '',
          status: p.status || 'ACTIVE',
          updatedAt: new Date().toISOString()
        }, { merge: true });
      }
      return true;
    } catch (err) {
      console.warn('Firestore sync warning:', err.message);
      return false;
    }
  },

  async pullFromCloud() {
    if (!this.init()) return null;
    try {
      const snap = await this.withTimeout(
        this.db.collection('secondserve_state').doc('live_db').get(),
        10000,
        'Firebase sync timed out.'
      );
      if (snap.exists) {
        const cloudData = snap.data();
        delete cloudData.updatedAt;
        const nextStr = JSON.stringify(cloudData);
        const prevStr = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
        if (nextStr !== prevStr) {
          localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, nextStr);
          dispatchDatabaseUpdate(cloudData);
        }
        return cloudData;
      }
    } catch (err) {
      console.warn('Firestore fetch warning:', err.message);
    }
    return null;
  }
};

const MockBackend = {
  async syncNow() {
    if (typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init()) {
      await FirebaseBridge.pullFromCloud();
    }
    return this.init();
  },

  init() {
    FirebaseBridge.init();

    const existing = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.DB_STATE);
    if (existing) {
      const state = JSON.parse(existing);
      if (!Object.prototype.hasOwnProperty.call(state, 'adminUserId')) {
        state.users = (state.users || []).filter((user) => user.role !== 'ADMIN');
        state.adminUserId = null;
        localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(state));
      }
      if (!state.platformExpenses) state.platformExpenses = [];
      if (!state.subscriptionPayments) state.subscriptionPayments = [];
      if (!state.patientFeedback) state.patientFeedback = [];
      if (!state.supportTickets) state.supportTickets = [];
      return state;
    }

    // The first admin is created once through the dedicated setup flow.
    const cleanState = {
      users: [],
      adminUserId: null,
      businesses: [],
      services: [],
      slots: [],
      bookings: [],
      waitlist: [],
      offers: [],
      notifications: [],
      complaints: [],
      platformExpenses: [],
      subscriptionPayments: [],
      patientFeedback: [],
      supportTickets: []
    };

    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(cleanState));
    return cleanState;
  },

  save(db) {
    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(db));
    dispatchDatabaseUpdate(db);
    return FirebaseBridge.pushToCloud(db);
  },

  async resetToCleanDatabase() {
    const current = this.init();
    const admin = (current.users || []).find((user) => user.id === current.adminUserId && user.role === 'ADMIN');
    const clean = {
      users: admin ? [admin] : [],
      adminUserId: admin ? admin.id : null,
      businesses: [],
      services: [],
      slots: [],
      bookings: [],
      waitlist: [],
      offers: [],
      notifications: [],
      complaints: [],
      platformExpenses: [],
      subscriptionPayments: [],
      patientFeedback: [],
      supportTickets: []
    };
    localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(clean));
    dispatchDatabaseUpdate(clean);
    await FirebaseBridge.pushToCloud(clean);
    return clean;
  }
};