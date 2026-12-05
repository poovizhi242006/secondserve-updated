/* ==========================================================================
   SecondServe Session & Role-Based Access Control (RBAC) + Firebase Google Auth
   ========================================================================== */

function bytesToHex(bytes) {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function hexToBytes(hex) {
  return new Uint8Array(hex.match(/.{2}/g).map((byte) => parseInt(byte, 16)));
}

async function hashAdminPassword(password, salt) {
  const cryptoApi = window.crypto;
  if (!cryptoApi || !cryptoApi.subtle || typeof TextEncoder === 'undefined') {
    throw new Error('Admin setup requires a secure browser context with Web Crypto support. Open the app through HTTPS or localhost.');
  }
  const saltBytes = salt || cryptoApi.getRandomValues(new Uint8Array(16));
  const key = await cryptoApi.subtle.importKey(
    'raw',
    new TextEncoder().encode(password),
    'PBKDF2',
    false,
    ['deriveBits']
  );
  const bits = await cryptoApi.subtle.deriveBits({
    name: 'PBKDF2',
    salt: saltBytes,
    iterations: 210000,
    hash: 'SHA-256'
  }, key, 256);
  return { salt: bytesToHex(saltBytes), hash: bytesToHex(new Uint8Array(bits)) };
}

const Auth = {
  getRoleSessionKey(role) {
    return `${APP_CONFIG.STORAGE_KEYS.ROLE_SESSION_PREFIX}${role}`;
  },

  getStoredSession(role) {
    if (!role) return null;
    const raw = localStorage.getItem(this.getRoleSessionKey(role));
    return raw ? JSON.parse(raw) : null;
  },

  saveSession(user, backendToken = null) {
    const sessionUser = { ...user };
    delete sessionUser.password;
    delete sessionUser.passwordHash;
    delete sessionUser.passwordSalt;
    localStorage.setItem(this.getRoleSessionKey(sessionUser.role), JSON.stringify({
      user: sessionUser,
      backendToken
    }));
    sessionStorage.setItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE, sessionUser.role);
  },

  migrateLegacySession() {
    const rawUser = localStorage.getItem(APP_CONFIG.STORAGE_KEYS.USER);
    if (!rawUser) {
      localStorage.removeItem(APP_CONFIG.STORAGE_KEYS.TOKEN);
      localStorage.removeItem(APP_CONFIG.STORAGE_KEYS.BACKEND_TOKEN);
      return;
    }

    const user = JSON.parse(rawUser);
    if (user.role && !this.getStoredSession(user.role)) {
      this.saveSession(user, localStorage.getItem(APP_CONFIG.STORAGE_KEYS.BACKEND_TOKEN));
    }
    localStorage.removeItem(APP_CONFIG.STORAGE_KEYS.TOKEN);
    localStorage.removeItem(APP_CONFIG.STORAGE_KEYS.BACKEND_TOKEN);
    localStorage.removeItem(APP_CONFIG.STORAGE_KEYS.USER);
  },

  getCurrentUser(expectedRole = null) {
    this.migrateLegacySession();
    if (expectedRole) {
      const expectedSession = this.getStoredSession(expectedRole);
      if (expectedSession?.user) {
        sessionStorage.setItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE, expectedRole);
        return expectedSession.user;
      }
    }

    const activeRole = sessionStorage.getItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE);
    const activeSession = this.getStoredSession(activeRole);
    return activeSession?.user || null;
  },

  getBackendToken(role = sessionStorage.getItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE)) {
    return this.getStoredSession(role)?.backendToken || null;
  },

  updateCurrentUser(user) {
    const existing = this.getStoredSession(user.role);
    if (!existing) throw new Error('The signed-in session could not be found.');
    this.saveSession(user, existing.backendToken);
  },

  async login(email, password, expectedRole = null) {
    const cleanEmail = email.toLowerCase().trim();
    if (expectedRole === 'DOCTOR') {
      return this.loginFromBackend(cleanEmail, password, expectedRole);
    }

    let latestDb = await MockBackend.syncNow();
    let matchedUser = latestDb.users.find((u) => u.email.toLowerCase() === cleanEmail);
    let firebaseAuthenticated = false;

    // Auto-provision ADMIN in MockBackend if authenticated directly against the Render backend
    if (!matchedUser && cleanEmail === APP_CONFIG.ADMIN_EMAIL.toLowerCase()) {
      try {
        const backendAuth = await BackendApi.login(cleanEmail, password);
        if (backendAuth && backendAuth.role === 'ADMIN') {
          const passwordRecord = await hashAdminPassword(password);
          const adminUser = {
            id: backendAuth.userId || Date.now(),
            fullName: backendAuth.name || 'Platform Administrator',
            email: cleanEmail,
            passwordHash: passwordRecord.hash,
            passwordSalt: passwordRecord.salt,
            role: 'ADMIN',
            status: 'ACTIVE',
            createdAt: new Date().toISOString()
          };
          latestDb.users = latestDb.users.filter((u) => u.role !== 'ADMIN');
          latestDb.users.push(adminUser);
          latestDb.adminUserId = adminUser.id;
          await MockBackend.save(latestDb);

          const sessionUser = {
            id: adminUser.id,
            backendUserId: backendAuth.userId,
            fullName: adminUser.fullName,
            email: cleanEmail,
            role: 'ADMIN',
            status: 'ACTIVE'
          };
          this.saveSession(sessionUser, backendAuth.token);
          return { ok: true, user: sessionUser, redirectUrl: this.getPortalUrl('ADMIN') };
        }
      } catch (err) {
        return {
          ok: false,
          message: err.status === 401
            ? 'Invalid email or password.'
            : `Admin backend verification failed: ${err.message}`
        };
      }
    }

    // Admin setup stores a PBKDF2 credential in the app database, not Firebase Auth.
    // Skip Firebase email/password sign-in for that account and authenticate its hash below.
    if ((!matchedUser || matchedUser.role !== 'ADMIN') &&
        typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init() && FirebaseBridge.auth) {
      try {
        await FirebaseBridge.withTimeout(
          FirebaseBridge.auth.signInWithEmailAndPassword(cleanEmail, password),
          10000,
          'Firebase sign-in timed out.'
        );
        firebaseAuthenticated = true;
        await FirebaseBridge.pullFromCloud();
        latestDb = MockBackend.init();
        matchedUser = latestDb.users.find((u) => u.email.toLowerCase() === cleanEmail);
      } catch (err) {
        console.warn('Firebase Auth login note:', err.message);
      }
    }

    if (!matchedUser) {
      return { ok: false, message: 'Invalid email or password.' };
    }
    const adminUsingBusinessSignIn = expectedRole === 'BUSINESS' && matchedUser.role === 'ADMIN';
    if (expectedRole && matchedUser.role !== expectedRole && !adminUsingBusinessSignIn) {
      return {
        ok: false,
        message: `This account belongs to the ${matchedUser.role.toLowerCase()} portal. Use its sign-in page instead.`
      };
    }
    if (matchedUser.role === 'ADMIN') {
      if (matchedUser.email.toLowerCase() !== APP_CONFIG.ADMIN_EMAIL.toLowerCase()) {
        return { ok: false, message: 'This email is not authorized as the platform administrator.' };
      }
      const adminCount = latestDb.users.filter((item) => item.role === 'ADMIN').length;
      if (adminCount !== 1 || latestDb.adminUserId !== matchedUser.id) {
        return { ok: false, message: 'This account is not the designated platform administrator.' };
      }
      if (!matchedUser.passwordHash || !matchedUser.passwordSalt) {
        return { ok: false, message: 'Admin credentials need to be set up again.' };
      }
      let credentials;
      try {
        credentials = await hashAdminPassword(password, hexToBytes(matchedUser.passwordSalt));
      } catch (error) {
        return { ok: false, message: error.message };
      }
      if (credentials.hash !== matchedUser.passwordHash) {
        return { ok: false, message: 'Invalid email or password.' };
      }
    } else if (!firebaseAuthenticated && matchedUser.password !== password) {
      return { ok: false, message: 'Invalid email or password.' };
    }

    if (matchedUser.status === 'SUSPENDED') {
      return { ok: false, message: 'This account has been suspended by an administrator.' };
    }

    let backendAuth = null;
    if (matchedUser.role === 'BUSINESS' || matchedUser.role === 'ADMIN') {
      try {
        backendAuth = await BackendApi.login(cleanEmail, password);
      } catch (error) {
        if (matchedUser.role === 'ADMIN' && error.status === 401) {
          return {
            ok: false,
            message: 'Your admin credentials were accepted in this browser, but the secure backend has no matching admin account. Provision it with the same email and password using SECOND_SERVE_ADMIN_EMAIL and SECOND_SERVE_ADMIN_PASSWORD, then restart the backend.'
          };
        }
        if (matchedUser.role !== 'BUSINESS' || error.status !== 401) {
          return {
            ok: false,
            message: `Secure hospital access could not be verified: ${error.message}`
          };
        }

        const business = latestDb.businesses.find((item) =>
          item.ownerUserId === matchedUser.id ||
          item.ownerId === matchedUser.id ||
          item.id === matchedUser.businessId
        );
        try {
          backendAuth = await BackendApi.register({
            fullName: matchedUser.fullName,
            email: matchedUser.email,
            password,
            role: 'BUSINESS',
            phone: matchedUser.phone || '',
            businessName: business?.name || matchedUser.businessName || '',
            category: business?.category || matchedUser.category || '',
            city: business?.city || matchedUser.city || '',
            licenseNumber: business?.licenseNumber || matchedUser.licenseNumber || ''
          });
        } catch (migrationError) {
          return {
            ok: false,
            message: `This hospital account needs secure backend setup: ${migrationError.message}`
          };
        }
      }

      if (backendAuth.role !== matchedUser.role) {
        return { ok: false, message: 'This account role does not match the secure portal.' };
      }
    }

    const sessionUser = { ...matchedUser };
    delete sessionUser.password;
    delete sessionUser.passwordHash;
    delete sessionUser.passwordSalt;
    if (backendAuth) sessionUser.backendUserId = backendAuth.userId;
    this.saveSession(sessionUser, backendAuth?.token || null);

    return { ok: true, user: sessionUser, redirectUrl: this.getPortalUrl(sessionUser.role) };
  },

  async loginFromBackend(email, password, expectedRole) {
    try {
      const backendAuth = await BackendApi.login(email, password);
      if (expectedRole === 'DOCTOR' &&
          String(backendAuth.email || '').trim().toLowerCase() !== email.trim().toLowerCase()) {
        return { ok: false, message: 'Invalid email or password.' };
      }
      if (expectedRole && backendAuth.role !== expectedRole) {
        return {
          ok: false,
          message: `This account belongs to the ${backendAuth.role.toLowerCase()} portal. Use its sign-in page instead.`
        };
      }

      return this.startBackendSession(backendAuth);
    } catch (error) {
      return { ok: false, message: error.message };
    }
  },

  async loginProvider(email, password) {
    try {
      const backendAuth = await BackendApi.login(email.trim().toLowerCase(), password);
      if (backendAuth.role === 'DOCTOR') {
        return this.startBackendSession(backendAuth);
      }
      if (backendAuth.role !== 'BUSINESS' && backendAuth.role !== 'ADMIN') {
        return { ok: false, message: 'This account is not authorized for provider access.' };
      }
    } catch (error) {
      if (error.status !== 401) {
        return { ok: false, message: `Secure provider sign-in failed: ${error.message}` };
      }
    }

    return this.login(email, password, 'BUSINESS');
  },

  startBackendSession(backendAuth) {
    const user = {
      id: backendAuth.userId,
      backendUserId: backendAuth.userId,
      fullName: backendAuth.name,
      email: backendAuth.email,
      role: backendAuth.role,
      businessId: backendAuth.businessId || null,
      businessName: backendAuth.businessName || '',
      department: backendAuth.department || '',
      forcePasswordChange: Boolean(backendAuth.forcePasswordChange),
      status: 'ACTIVE'
    };
    this.saveSession(user, backendAuth.token);
    return { ok: true, user, redirectUrl: this.getPortalUrl(user.role) };
  },

  isAdminSetupAvailable() {
    const db = MockBackend.init();
    return !db.adminUserId && !db.users.some((user) => user.role === 'ADMIN');
  },

  async setupAdmin(payload) {
    const db = await MockBackend.syncNow();
    if (db.adminUserId || db.users.some((user) => user.role === 'ADMIN')) {
      return { ok: false, message: 'The platform administrator is already set up. Admin accounts cannot be added here.' };
    }

    const fullName = String(payload.fullName || '').trim();
    const email = String(payload.email || '').trim().toLowerCase();
    const password = String(payload.password || '');
    if (!fullName || !email || !email.includes('@')) {
      return { ok: false, message: 'Enter an administrator name and a valid email address.' };
    }
    if (email !== APP_CONFIG.ADMIN_EMAIL) {
      return { ok: false, message: `Use the designated administrator email: ${APP_CONFIG.ADMIN_EMAIL}.` };
    }
    if (password.length < 12) {
      return { ok: false, message: 'Use a password with at least 12 characters.' };
    }
    if (db.users.some((user) => user.email.toLowerCase() === email)) {
      return { ok: false, message: 'That email is already used by another account.' };
    }

    let passwordRecord;
    try {
      passwordRecord = await hashAdminPassword(password);
    } catch (error) {
      return { ok: false, message: error.message };
    }

    const latestDb = await MockBackend.syncNow();
    if (latestDb.adminUserId || latestDb.users.some((user) => user.role === 'ADMIN')) {
      return { ok: false, message: 'The platform administrator was set up in another session. Sign in with that account.' };
    }
    if (latestDb.users.some((user) => user.email.toLowerCase() === email)) {
      return { ok: false, message: 'That email is already used by another account.' };
    }

    let backendAuth;
    try {
      backendAuth = await BackendApi.login(email, password);
    } catch (error) {
      return {
        ok: false,
        message: `Secure administrator access could not be established: ${error.message}`
      };
    }
    if (backendAuth.role !== 'ADMIN') {
      return { ok: false, message: 'The secure backend account is not a platform administrator.' };
    }

    const admin = {
      id: Date.now(),
      fullName,
      email,
      passwordHash: passwordRecord.hash,
      passwordSalt: passwordRecord.salt,
      role: 'ADMIN',
      status: 'ACTIVE',
      createdAt: new Date().toISOString()
    };
    latestDb.users.push(admin);
    latestDb.adminUserId = admin.id;
    await MockBackend.save(latestDb);

    const sessionUser = { id: admin.id, fullName, email, role: 'ADMIN', status: 'ACTIVE' };
    this.saveSession(sessionUser, backendAuth.token);
    return { ok: true, user: sessionUser, redirectUrl: this.getPortalUrl('ADMIN') };
  },

  async loginWithFirebaseGoogle(chosenRole = null, businessName = '', expectedRole = null) {
    if (expectedRole === 'BUSINESS' || chosenRole === 'BUSINESS') {
      return {
        ok: false,
        message: 'Hospital accounts must sign in with their secure email and password to manage doctor access.'
      };
    }
    if (window.location.protocol === 'file:') {
      return { ok: false, message: 'Open login.html with VS Code Live Server (http://localhost:5500) to use Google Sign-In.' };
    }

    if (typeof FirebaseBridge === 'undefined' || !FirebaseBridge.init() || !FirebaseBridge.auth) {
      return { ok: false, message: 'Firebase Auth is not initialized.' };
    }

    try {
      let fbUser = FirebaseBridge.auth.currentUser;
      if (!fbUser || !chosenRole) {
        const provider = new firebase.auth.GoogleAuthProvider();
        provider.setCustomParameters({ prompt: 'select_account' });
        const result = await FirebaseBridge.auth.signInWithPopup(provider);
        fbUser = result.user;
      }

      if (!fbUser || !fbUser.email) {
        return { ok: false, message: 'Google sign-in did not return an email address.' };
      }

      const db = await MockBackend.syncNow();
      const cleanEmail = fbUser.email.toLowerCase().trim();
      let user = db.users.find((u) => u.email.toLowerCase() === cleanEmail);

      if (user && user.role === 'ADMIN') {
        return { ok: false, message: 'Admin accounts cannot sign in via public Google login.' };
      }
      if (user && expectedRole && user.role !== expectedRole) {
        return {
          ok: false,
          message: `This Google account belongs to the ${user.role.toLowerCase()} portal. Use its sign-in page instead.`
        };
      }

      // First-time Google user -> ask Patient vs. Doctor/Clinic
      if (!user && !chosenRole) {
        return {
          ok: false,
          needsRole: true,
          profile: {
            email: fbUser.email,
            fullName: fbUser.displayName || fbUser.email.split('@')[0],
            picture: fbUser.photoURL || ''
          }
        };
      }

      if (!user) {
        const safeRole = chosenRole === 'BUSINESS' ? 'BUSINESS' : 'CUSTOMER';
        const newUserId = Date.now();
        const createdAt = new Date().toISOString();
        let businessId = null;

        if (safeRole === 'BUSINESS') {
          businessId = newUserId + 1;
          db.businesses.push({
            id: businessId,
            ownerUserId: newUserId,
            name: businessName.trim() || `${fbUser.displayName || 'Partner'} Clinic`,
            category: 'Dental Clinic',
            city: 'Chennai',
            address: 'Chennai',
            licenseNumber: `GGL-${String(newUserId).slice(-5)}`,
            verified: true,
            status: 'VERIFIED',
            createdAt
          });
        }

        user = {
          id: newUserId,
          fullName: fbUser.displayName || fbUser.email.split('@')[0],
          email: fbUser.email,
          password: `firebase-google-${fbUser.uid}`,
          phone: fbUser.phoneNumber || '',
          role: safeRole,
          businessId,
          authProvider: 'GOOGLE',
          avatar: fbUser.photoURL || '',
          status: 'ACTIVE',
          createdAt
        };

        db.users.push(user);
        const cloudSaved = await MockBackend.save(db);
        if (!cloudSaved) {
          return { ok: false, message: 'Google sign-in succeeded, but the portal profile could not be saved to Firebase. Please try again.' };
        }
      }

      if (user.status === 'SUSPENDED') {
        return { ok: false, message: 'This account has been suspended by an administrator.' };
      }

      this.saveSession(user);

      return { ok: true, user, redirectUrl: this.getPortalUrl(user.role) };
    } catch (err) {
      if (err.code === 'auth/popup-closed-by-user') {
        return { ok: false, message: 'Google sign-in pop-up was closed.' };
      }
      return { ok: false, message: err.message || 'Google sign-in failed.' };
    }
  },

  async register(payload) {
    const db = await MockBackend.syncNow();
    const cleanEmail = payload.email.trim().toLowerCase();
    if (payload.role === 'ADMIN') {
      return { ok: false, message: 'Admin accounts can only be created through the one-time admin setup.' };
    }

    const exists = db.users.some((u) => u.email.toLowerCase() === cleanEmail.toLowerCase());
    if (exists) {
      return { ok: false, message: 'An account with this email already exists.' };
    }

    const safeRole = payload.role === 'BUSINESS' ? 'BUSINESS' : 'CUSTOMER';
    let backendAuth = null;
    if (safeRole === 'BUSINESS') {
      try {
        backendAuth = await BackendApi.register({ ...payload, email: cleanEmail, role: safeRole });
      } catch (error) {
        return { ok: false, message: `Hospital account could not be created securely: ${error.message}` };
      }
    }

    if (safeRole !== 'BUSINESS' && typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init() && FirebaseBridge.auth) {
      try {
        const cred = await FirebaseBridge.auth.createUserWithEmailAndPassword(
          cleanEmail,
          payload.password
        );
        if (cred.user && payload.fullName) {
          await cred.user.updateProfile({ displayName: payload.fullName });
        }
      } catch (err) {
        if (err.code === 'auth/email-already-in-use') {
          return { ok: false, message: 'This email is already registered in Firebase.' };
        }
        if (err.code === 'auth/weak-password') {
          return { ok: false, message: 'Password must be at least 6 characters.' };
        }
        return { ok: false, message: `Firebase could not create this account: ${err.message}` };
      }
    }

    const newUserId = Date.now();
    const createdAt = new Date().toISOString();
    let businessId = null;

    if (safeRole === 'BUSINESS') {
      businessId = newUserId + 1;
      db.businesses.push({
        id: businessId,
        ownerUserId: newUserId,
        name: payload.businessName,
        category: payload.category || 'Dental Clinic',
        city: payload.city || 'Chennai',
        address: payload.city || 'Chennai',
        licenseNumber: payload.licenseNumber || 'REG-NEW-2026',
        backendUserId: backendAuth.userId,
        subscriptionStatus: 'INACTIVE',
        subscriptionDoctorSeats: 0,
        verified: true,
        status: 'VERIFIED',
        createdAt
      });
    }

    const newUser = {
      id: newUserId,
      fullName: payload.fullName,
      email: cleanEmail,
      password: payload.password,
      phone: payload.phone || '',
      role: safeRole,
      businessId,
      backendUserId: backendAuth?.userId || null,
      status: 'ACTIVE',
      createdAt
    };

    db.users.push(newUser);
    const cloudConfigured = typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init();
    const cloudSaved = await MockBackend.save(db);
    if (cloudConfigured && !cloudSaved) {
      return { ok: false, message: 'The account was created, but its portal profile could not be saved to Firebase. Check your connection and try again.' };
    }

    const sessionUser = { ...newUser };
    delete sessionUser.password;
    this.saveSession(sessionUser, backendAuth?.token || null);

    return { ok: true, user: sessionUser, redirectUrl: this.getPortalUrl(newUser.role) };
  },

  getPortalUrl(role) {
    const depth = window.location.pathname.includes('/portals/') ? '../../' : '';
    if (role === 'BUSINESS') return `${depth}portals/business/hospital-dashboard.html`;
    if (role === 'DOCTOR') return `${depth}portals/business/hospital-dashboard.html`;
    if (role === 'CUSTOMER') return `${depth}portals/customer/dashboard.html`;
    if (role === 'ADMIN') return `${depth}portals/admin/dashboard.html`;
    return `${depth}index.html`;
  },

  getLoginUrl(role) {
    const depth = window.location.pathname.includes('/portals/') ? '../../' : '';
    if (role === 'BUSINESS' || role === 'DOCTOR' || role === 'ADMIN') return `${depth}business-login.html`;
    return `${depth}login.html`;
  },

  requireRole(expectedRole) {
    const user = this.getCurrentUser(expectedRole);
    if (!user) {
      window.location.href = this.getLoginUrl(expectedRole);
      return null;
    }
    if (expectedRole && user.role !== expectedRole) {
      window.location.href = this.getPortalUrl(user.role);
      return null;
    }
    if (expectedRole === 'ADMIN') {
      const db = MockBackend.init();
      const adminCount = db.users.filter((item) => item.role === 'ADMIN').length;
      if (adminCount !== 1 || db.adminUserId !== user.id) {
        localStorage.removeItem(this.getRoleSessionKey('ADMIN'));
        sessionStorage.removeItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE);
        window.location.href = this.getLoginUrl('ADMIN');
        return null;
      }
    }
    return user;
  },

  logout() {
    const user = this.getCurrentUser();
    if (typeof FirebaseBridge !== 'undefined' && FirebaseBridge.auth) {
      FirebaseBridge.auth.signOut().catch(() => {});
    }
    if (user?.role) localStorage.removeItem(this.getRoleSessionKey(user.role));
    sessionStorage.removeItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE);
    window.location.href = this.getLoginUrl(user?.role);
  }
};