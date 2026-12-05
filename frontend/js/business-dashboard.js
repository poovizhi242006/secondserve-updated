/* ==========================================================================
   SecondServe Business Portal Controller (100% Real-Time Data + Live Sync)
   Handles Overview Analytics, Slot Schedule, Cancellation Recovery Trigger,
   Service Catalog CRUD, Waitlist Queue, and Business Profile.
   ========================================================================== */

let offerTimerInterval = null;
let hospitalOfferTimerInterval = null;
const HOSPITAL_TEAM_STORAGE_PREFIX = 'secondserve_hospital_team_';
let hospitalAppointmentSyncTimeout = null;
let missingHospitalWorkspaceNotified = false;
let hospitalAppointmentSyncDisabled = false;
let missingHospitalAccountNotified = false;

function getBusinessPortalUser() {
  const activeRole = sessionStorage.getItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE);
  const doctorSession = Auth.getStoredSession('DOCTOR');
  const businessSession = Auth.getStoredSession('BUSINESS');
  const doctorIsActive = activeRole === 'DOCTOR' ||
    (!activeRole && doctorSession?.user && !businessSession?.user);
  return Auth.requireRole(doctorIsActive ? 'DOCTOR' : 'BUSINESS');
}

function getBusinessPortalToken() {
  const user = getBusinessPortalUser();
  return user ? Auth.getBackendToken(user.role) : null;
}

function findPortalBusiness(db, user) {
  const businessById = db.businesses.find((business) =>
    String(business.id) === String(user.businessId)
  );
  if (businessById) return businessById;

  const ownedBusiness = user.role === 'BUSINESS'
    ? db.businesses.find((business) =>
        business.ownerUserId === user.id || business.ownerId === user.id
      )
    : undefined;
  if (ownedBusiness) return ownedBusiness;

  const normalizedHospitalName = String(user.businessName || '').trim().toLowerCase();
  return user.role === 'DOCTOR' && normalizedHospitalName
    ? db.businesses.find((business) =>
        String(business.name || '').trim().toLowerCase() === normalizedHospitalName
      )
    : undefined;
}

document.addEventListener('DOMContentLoaded', () => {
  const user = getBusinessPortalUser();
  if (!user) return;
  const hospitalWorkspace = document.getElementById('hospitalAdminWorkspace');
  if (hospitalWorkspace) hospitalWorkspace.hidden = false;
  const cachedDb = MockBackend.init();
  let cachedBusiness = findPortalBusiness(cachedDb, user);
  let initialSyncComplete = false;
  let teamRefreshStarted = false;
  hydrateSidebar(user, cachedBusiness);

  if (cachedBusiness) renderBusinessPortal(cachedDb);

  const startTeamRefresh = () => {
    if (document.body.dataset.page !== 'business-team' || !cachedBusiness || teamRefreshStarted) return;
    teamRefreshStarted = true;
    let refreshingTeam = false;
    let lastTeamRefreshError = '';
    window.setInterval(async () => {
      if (document.visibilityState !== 'visible' || refreshingTeam || hospitalAppointmentSyncDisabled) return;
      refreshingTeam = true;
      try {
        await refreshHospitalTeamFromBackend(cachedBusiness);
        renderHospitalTeamPage(cachedBusiness);
        lastTeamRefreshError = '';
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          Auth.logout();
          return;
        }
        const accountMissing = handleMissingHospitalAccount(error);
        if (!accountMissing && error.message !== lastTeamRefreshError) {
          UI.showToast(`Doctor review status could not be refreshed: ${error.message}`, 'error');
        }
        lastTeamRefreshError = error.message;
      } finally {
        refreshingTeam = false;
      }
    }, 15000);
  };

  const renderUpdatedDatabase = (updatedDb) => {
    cachedBusiness = findPortalBusiness(updatedDb, user);
    if (cachedBusiness || initialSyncComplete) renderBusinessPortal(updatedDb);
    else hydrateSidebar(user, null);
    scheduleHospitalAppointmentSync(updatedDb, cachedBusiness);
    startTeamRefresh();
  };

  window.addEventListener('secondserve:db-updated', (event) => {
    renderUpdatedDatabase(event.detail);
  });
  window.addEventListener('storage', (event) => {
    if (event.key !== APP_CONFIG.STORAGE_KEYS.DB_STATE || !event.newValue) return;
    try {
      const updatedDb = JSON.parse(event.newValue);
      renderUpdatedDatabase(updatedDb);
    } catch (error) {
      console.warn('Updated business portal data could not be read:', error);
      UI.showToast('Could not refresh platform data. Reload the business portal to try again.', 'error');
    }
  });

  startTeamRefresh();

  const refreshBusinessData = async () => {
    try {
      const db = await MockBackend.syncNow();
      initialSyncComplete = true;
      cachedBusiness = findPortalBusiness(db, user);
      renderBusinessPortal(db);
      startTeamRefresh();
      if (!cachedBusiness) return;

      try {
        await refreshHospitalTeamFromBackend(cachedBusiness);
        renderBusinessPortal(MockBackend.init());
        await syncHospitalAppointmentsToBackend(MockBackend.init(), cachedBusiness);
      } catch (error) {
        if (error.status === 401 || error.status === 403) {
          Auth.logout();
          return;
        }
        if (!handleMissingHospitalAccount(error)) {
          UI.showToast(`Secure hospital data could not be refreshed: ${error.message}`, 'error');
        }
      }
    } catch (error) {
      initialSyncComplete = true;
      UI.showToast(`Hospital data could not be synchronized: ${error.message}`, 'error');
    }
  };

  refreshBusinessData();
});

function renderBusinessPortal(updatedDb) {
  const user = getBusinessPortalUser();
  if (!user) return;

  const db = updatedDb || MockBackend.init();
  const business = findPortalBusiness(db, user);

  hydrateSidebar(user, business);
  if (!business) {
    if (!missingHospitalWorkspaceNotified) {
      UI.showToast('This account is not linked to a hospital workspace.', 'error');
      missingHospitalWorkspaceNotified = true;
    }
    return;
  }

  const page = document.body.dataset.page;
  if (page === 'business-dashboard') renderDashboardPage(db, business);
  if (page === 'business-hospital-dashboard') renderHospitalDashboardPage(db, business);
  if (page === 'business-team') renderHospitalTeamPage(business);
  if (page === 'business-schedule') renderSchedulePage(db, business);
  if (page === 'business-services') renderServicesPage(db, business);
  if (page === 'business-waitlist') renderWaitlistPage(db, business);
  if (page === 'business-notifications') renderBusinessNotificationsPage(db, business);
  if (page === 'business-profile') renderProfilePage(db, business);
  if (page === 'business-appointments') renderBusinessAppointmentsPage(db, business);
  if (page === 'business-availability') renderDoctorAvailabilityPage(db, business);
  if (page === 'business-feedback') renderBusinessFeedbackPage(db, business);
  if (page === 'business-support') renderBusinessSupportPage(db, business, user);
}

function hydrateSidebar(user, business) {
  const nameEl = document.getElementById('sidebarUserName');
  const bizEl = document.getElementById('sidebarBizName');
  const avatarEl = document.getElementById('sidebarAvatar');
  const logoutBtn = document.getElementById('logoutBtn');
  const nav = document.querySelector('.sidebar-nav');

  if (nameEl) nameEl.textContent = user.fullName;
  if (bizEl) bizEl.textContent = business ? business.name : 'Clinic / Studio Portal';
  if (avatarEl) avatarEl.textContent = user.fullName.slice(0, 2).toUpperCase();
  if (nav) {
    const links = [
      {
        href: 'hospital-dashboard.html',
        page: 'business-hospital-dashboard',
        label: 'Hospital Overview',
        icon: '<path d="M3 21h18"/><path d="M5 21V7l8-4v18"/><path d="M19 21V11l-6-4"/><path d="M9 9v.01M9 12v.01M9 15v.01M9 18v.01"/>'
      },
      {
        href: 'team.html',
        page: 'business-team',
        label: 'Doctors & Staff',
        icon: '<path d="M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M22 21v-2a4 4 0 0 0-3-3.87"/>'
      },
      {
        href: 'dashboard.html',
        page: 'business-dashboard',
        label: 'Provider Operations',
        icon: '<rect x="3" y="3" width="7" height="9" rx="1"/><rect x="14" y="3" width="7" height="5" rx="1"/><rect x="14" y="12" width="7" height="9" rx="1"/><rect x="3" y="16" width="7" height="5" rx="1"/>'
      },
      {
        href: 'schedule.html',
        page: 'business-schedule',
        label: 'Slots & Schedule',
        icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>'
      },
      {
        href: 'services.html',
        page: 'business-services',
        label: 'Departments & Services',
        icon: '<path d="M20.59 13.41l-7.17 7.17a2 2 0 0 1-2.83 0L2 12V2h10l8.59 8.59a2 2 0 0 1 0 2.82z"/><line x1="7" y1="7" x2="7.01" y2="7"/>'
      },
      {
        href: 'waitlist.html',
        page: 'business-waitlist',
        label: 'Patient Responses',
        icon: '<path d="M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2"/><circle cx="9" cy="7" r="4"/><path d="M23 21v-2a4 4 0 0 0-3-3.87"/><path d="M16 3.13a4 4 0 0 1 0 7.75"/>'
      },
      {
        href: 'appointments.html',
        page: 'business-appointments',
        label: 'Appointments & Bookings',
        icon: '<rect x="3" y="4" width="18" height="18" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/><path d="m9 16 2 2 4-4"/>'
      },
      {
        href: 'availability.html',
        page: 'business-availability',
        label: 'Doctor Availability',
        icon: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>'
      },
      {
        href: 'feedback.html',
        page: 'business-feedback',
        label: 'Patient Feedback',
        icon: '<polygon points="12 2 15 9 22 9.5 16.5 14 18.5 21 12 17 5.5 21 7.5 14 2 9.5 9 9 12 2"/>'
      },
      {
        href: 'support.html',
        page: 'business-support',
        label: 'Help & Support',
        icon: '<circle cx="12" cy="12" r="10"/><path d="M9.1 9a3 3 0 0 1 5.8 1c0 2-3 3-3 3"/><path d="M12 17h.01"/>'
      },
      {
        href: 'profile.html',
        page: 'business-profile',
        label: 'Hospital Profile',
        icon: '<path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/>'
      }
    ];
    nav.innerHTML = `<span class="sidebar-label">Hospital Workspace</span>${links.map((item) => `
      <a href="${item.href}" class="nav-item${item.page === document.body.dataset.page ? ' is-active' : ''}"${item.page === document.body.dataset.page ? ' aria-current="page"' : ''}>
        <svg class="nav-icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${item.icon}</svg>
        <span>${item.label}</span>
      </a>
    `).join('')}`;
  }
  if (logoutBtn && !logoutBtn.dataset.bound) {
    logoutBtn.dataset.bound = 'true';
    logoutBtn.addEventListener('click', () => Auth.logout());
  }
}

async function persistBusinessPanelData(db, successMessage) {
  const cloudConfigured = FirebaseBridge.init();
  const cloudSaved = await MockBackend.save(db);
  if (!cloudConfigured) {
    UI.showToast(`${successMessage} Cloud sync is unavailable; this change is saved in this browser only.`, 'error');
  } else if (!cloudSaved) {
    UI.showToast(`${successMessage} It is saved in this browser, but could not sync across devices.`, 'error');
  } else {
    UI.showToast(successMessage);
  }
}

const AVAILABILITY_DAYS = [
  ['MON', 'Monday'],
  ['TUE', 'Tuesday'],
  ['WED', 'Wednesday'],
  ['THU', 'Thursday'],
  ['FRI', 'Friday'],
  ['SAT', 'Saturday'],
  ['SUN', 'Sunday']
];
const AVAILABILITY_TIME_STEP_MINUTES = 15;

function formatAvailabilityTime(value) {
  const [hours, minutes] = String(value).split(':').map(Number);
  if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) {
    return '9:00 AM';
  }
  const period = hours >= 12 ? 'PM' : 'AM';
  return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${period}`;
}

function renderAvailabilityTimeOptions(selectedTime) {
  const options = [];
  let hasSelectedTime = false;
  for (let minutes = 0; minutes < 24 * 60; minutes += AVAILABILITY_TIME_STEP_MINUTES) {
    const hours = Math.floor(minutes / 60);
    const minute = minutes % 60;
    const value = `${String(hours).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
    const selected = value === selectedTime;
    if (selected) hasSelectedTime = true;
    options.push(`<option value="${value}"${selected ? ' selected' : ''}>${formatAvailabilityTime(value)}</option>`);
  }
  if (selectedTime && !hasSelectedTime && /^\d{2}:\d{2}$/.test(selectedTime)) {
    options.unshift(`<option value="${UI.escapeHtml(selectedTime)}" selected>${UI.escapeHtml(formatAvailabilityTime(selectedTime))}</option>`);
  }
  return options.join('');
}

function renderBusinessAppointmentsPage(db, business) {
  if (!business) return;
  const bookings = db.bookings.filter((booking) => booking.businessId === business.id);
  const today = new Date().toISOString().slice(0, 10);
  const upcoming = bookings.filter((booking) => {
    const slot = db.slots.find((item) => item.id === booking.slotId);
    return booking.status === 'CONFIRMED' && slot && slot.slotDate >= today;
  });
  document.getElementById('appointmentTotalCount').textContent = String(bookings.length);
  document.getElementById('appointmentPendingCount').textContent = String(
    bookings.filter((booking) => booking.status === 'PENDING_CONFIRMATION').length
  );
  document.getElementById('appointmentUpcomingCount').textContent = String(upcoming.length);

  const filter = document.getElementById('appointmentStatusFilter');
  const tbody = document.getElementById('businessAppointmentsBody');
  if (!filter || !tbody) return;
  const draw = (latestDb) => drawBusinessAppointments(latestDb, business, filter.value);
  if (!filter.dataset.bound) {
    filter.dataset.bound = 'true';
    filter.addEventListener('change', () => draw(MockBackend.init()));
  }
  if (!tbody.dataset.bound) {
    tbody.dataset.bound = 'true';
    tbody.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-reschedule-booking]');
      if (!button) return;
      const bookingId = Number(button.dataset.rescheduleBooking);
      const select = tbody.querySelector(`[data-reschedule-target="${bookingId}"]`);
      const slotId = Number(select && select.value);
      const latestDb = MockBackend.init();
      const booking = latestDb.bookings.find((item) =>
        item.id === bookingId && item.businessId === business.id && item.status === 'CONFIRMED'
      );
      const targetSlot = latestDb.slots.find((item) =>
        item.id === slotId && item.businessId === business.id && item.status === 'OPEN'
      );
      if (!booking || !targetSlot || targetSlot.serviceId !== booking.serviceId ||
          targetSlot.slotDate < new Date().toISOString().slice(0, 10)) {
        UI.showToast('Choose a future open slot for the same service.', 'error');
        draw(latestDb);
        return;
      }

      const conflict = latestDb.bookings.some((item) =>
        item.slotId === targetSlot.id &&
        item.id !== booking.id &&
        (item.status === 'CONFIRMED' || item.status === 'PENDING_CONFIRMATION')
      );
      if (conflict) {
        UI.showToast('That slot already has an active booking.', 'error');
        draw(latestDb);
        return;
      }
      const oldSlot = latestDb.slots.find((item) => item.id === booking.slotId && item.businessId === business.id);
      if (oldSlot) oldSlot.status = 'OPEN';
      targetSlot.status = 'BOOKED';
      booking.slotId = targetSlot.id;
      booking.rescheduledAt = new Date().toISOString();
      latestDb.notifications = latestDb.notifications || [];
      latestDb.notifications.push({
        id: Date.now(),
        userId: booking.customerId,
        type: 'BOOKING_RESCHEDULED',
        relatedBookingId: booking.id,
        message: `Your appointment has been rescheduled to ${targetSlot.slotDate} at ${targetSlot.startTime}.`,
        read: false,
        createdAt: new Date().toISOString()
      });
      await persistBusinessPanelData(latestDb, 'Appointment rescheduled and the patient was notified.');
      draw(latestDb);
    });
  }
  draw(db);
}

function drawBusinessAppointments(db, business, statusFilter) {
  const tbody = document.getElementById('businessAppointmentsBody');
  if (!tbody) return;
  const today = new Date().toISOString().slice(0, 10);
  const businessBookings = db.bookings.filter((booking) => booking.businessId === business.id);
  const relatedOfferForBooking = (booking) => db.offers.find((offer) =>
    offer.businessId === business.id &&
    offer.customerId === booking.customerId &&
    (booking.recoveryOfferId
      ? offer.id === booking.recoveryOfferId
      : booking.recovered && offer.status === 'ACCEPTED' && offer.slotId === booking.slotId)
  );
  const bookingRecords = businessBookings.map((booking) => ({
    type: 'BOOKING',
    booking,
    slot: db.slots.find((slot) => slot.id === booking.slotId)
  }));
  const linkedOfferIds = new Set(
    businessBookings.map(relatedOfferForBooking).filter(Boolean).map((offer) => offer.id)
  );
  const offerRecords = db.offers
    .filter((offer) => offer.businessId === business.id && !linkedOfferIds.has(offer.id))
    .map((offer) => {
      const expiredPendingOffer = offer.status === 'PENDING' &&
        offer.expiresAt && new Date(offer.expiresAt).getTime() <= Date.now();
      return {
        type: 'OFFER',
        offer,
        response: expiredPendingOffer ? 'EXPIRED' : offer.status,
        slot: db.slots.find((slot) => slot.id === offer.slotId)
      };
    });
  const records = [...bookingRecords, ...offerRecords]
    .filter((record) => {
      if (statusFilter === 'ALL') return true;
      if (record.type === 'BOOKING') {
        return record.booking.status === statusFilter ||
          (statusFilter === 'OFFER_ACCEPTED' &&
            Boolean(record.booking.recovered || relatedOfferForBooking(record.booking)));
      }
      return `OFFER_${record.response}` === statusFilter;
    })
    .sort((first, second) => {
      const firstSlot = first.slot;
      const secondSlot = second.slot;
      return `${secondSlot?.slotDate || ''} ${secondSlot?.startTime || ''}`
        .localeCompare(`${firstSlot?.slotDate || ''} ${firstSlot?.startTime || ''}`);
    });
  if (!records.length) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No appointments match this view.</td></tr>';
    return;
  }

  tbody.innerHTML = records.map((record) => {
    const slot = record.slot;
    if (record.type === 'OFFER') {
      const { offer, response } = record;
      const service = db.services.find((item) => item.id === offer.serviceId);
      const patient = db.users.find((item) => item.id === offer.customerId);
      const responseDetails = {
        PENDING: { status: 'OFFER PENDING', label: 'Waiting for patient response', className: 'badge-coral' },
        ACCEPTED: { status: 'OFFER ACCEPTED', label: 'Patient accepted this slot', className: 'badge-lime' },
        REJECTED: { status: 'OFFER DECLINED', label: 'Patient declined this slot', className: 'badge-neutral' },
        EXPIRED: { status: 'OFFER EXPIRED', label: 'Response window expired', className: 'badge-neutral' }
      }[response] || { status: 'OFFER UPDATE', label: 'Response recorded', className: 'badge-neutral' };
      return `<tr>
        <td><strong>${UI.escapeHtml(patient?.fullName || 'Patient')}</strong></td>
        <td>${UI.escapeHtml(service?.name || 'Appointment')}</td>
        <td class="mono-num">${slot ? `${UI.escapeHtml(slot.slotDate)} · ${UI.escapeHtml(slot.startTime)}` : 'Time unavailable'}</td>
        <td><span class="badge ${responseDetails.className}">${UI.escapeHtml(responseDetails.status)}</span></td>
        <td><span class="badge ${responseDetails.className}">${UI.escapeHtml(responseDetails.label)}</span></td>
      </tr>`;
    }

    const { booking } = record;
    const service = db.services.find((item) => item.id === booking.serviceId);
    const patient = db.users.find((item) => item.id === booking.customerId);
    const status = booking.status === 'CONFIRMED' && slot?.slotDate < today
      ? 'COMPLETED'
      : booking.status;
    const statusClass = status === 'CONFIRMED' || status === 'COMPLETED'
      ? 'badge-lime'
      : status === 'PENDING_CONFIRMATION'
        ? 'badge-coral'
        : 'badge-neutral';
    const availableSlots = booking.status === 'CONFIRMED'
      ? db.slots.filter((candidate) =>
          candidate.businessId === business.id &&
          candidate.serviceId === booking.serviceId &&
          candidate.status === 'OPEN' &&
          candidate.slotDate >= today
        )
      : [];
    const response = booking.status === 'PENDING_CONFIRMATION'
      ? { label: 'Patient requested this slot', className: 'badge-coral' }
      : booking.recovered || relatedOfferForBooking(booking)
        ? {
            label: booking.status === 'CANCELLED'
              ? 'Accepted offer · appointment cancelled'
              : 'Patient accepted this slot',
            className: booking.status === 'CANCELLED' ? 'badge-neutral' : 'badge-lime'
          }
        : booking.status === 'CONFIRMED'
          ? { label: 'Slot confirmed', className: 'badge-lime' }
          : booking.status === 'DECLINED'
            ? { label: 'Provider declined request', className: 'badge-neutral' }
            : booking.status === 'CANCELLED'
              ? { label: 'Appointment cancelled', className: 'badge-neutral' }
              : { label: 'Booking closed', className: 'badge-neutral' };
    const nextAction = booking.status === 'PENDING_CONFIRMATION'
      ? '<a href="schedule.html" class="btn btn-outline btn-sm">Review request</a>'
      : booking.status === 'CONFIRMED' && availableSlots.length
        ? `<div class="business-tool-form-grid" style="grid-template-columns:minmax(150px,1fr) auto;gap:6px;min-width:260px;"><select class="form-control" aria-label="Choose a new appointment time" data-reschedule-target="${UI.escapeHtml(booking.id)}"><option value="">Reschedule to…</option>${availableSlots.map((candidate) => `<option value="${UI.escapeHtml(candidate.id)}">${UI.escapeHtml(candidate.slotDate)} · ${UI.escapeHtml(candidate.startTime)}</option>`).join('')}</select><button type="button" class="btn btn-outline btn-sm" data-reschedule-booking="${UI.escapeHtml(booking.id)}">Move</button></div>`
        : booking.status === 'CONFIRMED'
          ? '<small class="appointment-no-reschedule">No reschedule slots available</small>'
          : '';
    return `<tr>
      <td><strong>${UI.escapeHtml(patient?.fullName || 'Patient')}</strong></td>
      <td>${UI.escapeHtml(service?.name || 'Appointment')}</td>
      <td class="mono-num">${slot ? `${UI.escapeHtml(slot.slotDate)} · ${UI.escapeHtml(slot.startTime)}` : 'Time unavailable'}</td>
      <td><span class="badge ${statusClass}">${UI.escapeHtml(status)}</span></td>
      <td><div class="appointment-action-cell"><span class="badge ${response.className}">${UI.escapeHtml(response.label)}</span>${nextAction}</div></td>
    </tr>`;
  }).join('');
}

function availabilityScheduleKey(doctorId) {
  return String(doctorId || 'HOSPITAL');
}

function renderDoctorAvailabilityPage(db, business) {
  if (!business) return;
  const doctorSelect = document.getElementById('availabilityDoctor');
  const daysContainer = document.getElementById('doctorAvailabilityDays');
  const availabilityForm = document.getElementById('doctorAvailabilityForm');
  const leaveForm = document.getElementById('availabilityLeaveForm');
  if (!doctorSelect || !daysContainer || !availabilityForm || !leaveForm) return;
  document.getElementById('availabilityLeaveDate').min = new Date().toISOString().slice(0, 10);

  const roster = (readHospitalTeam(business.id) || []).filter((member) => member.status === 'ACTIVE');
  const previousSelection = doctorSelect.value;
  doctorSelect.innerHTML = `<option value="HOSPITAL">Hospital-wide schedule</option>${roster.map((member) =>
    `<option value="${UI.escapeHtml(member.id)}">${UI.escapeHtml(member.name)} · ${UI.escapeHtml(member.department)}</option>`
  ).join('')}`;
  if (roster.some((member) => member.id === previousSelection)) doctorSelect.value = previousSelection;

  const readSchedule = () => {
    const schedules = business.doctorAvailability || {};
    return schedules[availabilityScheduleKey(doctorSelect.value)] || null;
  };
  const drawAvailability = () => {
    const saved = readSchedule();
    const days = saved?.days || {};
    daysContainer.innerHTML = `
      <div class="availability-day availability-day-header" aria-hidden="true">
        <span>Day</span><span>Open</span><span>Start time · IST</span><span>End time · IST</span>
      </div>
      ${AVAILABILITY_DAYS.map(([code, label], index) => {
      const day = days[code] || { enabled: index < 5, start: '09:00', end: '16:00' };
      return `<div class="availability-day">
        <label for="available-${code}">${label}</label>
        <input id="available-${code}" type="checkbox" data-availability-enabled="${code}" ${day.enabled ? 'checked' : ''} aria-label="${label} available" />
        <select data-availability-start="${code}" ${day.enabled ? '' : 'disabled'} aria-label="${label} start time">${renderAvailabilityTimeOptions(day.start || '09:00')}</select>
        <select data-availability-end="${code}" ${day.enabled ? '' : 'disabled'} aria-label="${label} end time">${renderAvailabilityTimeOptions(day.end || '16:00')}</select>
      </div>`;
    }).join('')}
    `;
    daysContainer.querySelectorAll('[data-availability-enabled]').forEach((checkbox) => {
      checkbox.addEventListener('change', () => {
        daysContainer.querySelector(`[data-availability-start="${checkbox.dataset.availabilityEnabled}"]`).disabled = !checkbox.checked;
        daysContainer.querySelector(`[data-availability-end="${checkbox.dataset.availabilityEnabled}"]`).disabled = !checkbox.checked;
      });
    });
    drawBlockedDates();
  };
  const drawBlockedDates = () => {
    const list = document.getElementById('availabilityBlockedDates');
    if (!list) return;
    const blockedDates = readSchedule()?.blockedDates || [];
    list.innerHTML = blockedDates.length
      ? blockedDates.map((item) => `<div class="support-ticket-card"><div class="support-ticket-header"><strong>${UI.escapeHtml(item.date)}</strong><button type="button" class="btn btn-outline btn-sm" data-remove-blocked-date="${UI.escapeHtml(item.date)}">Remove</button></div><small>${UI.escapeHtml(item.note || 'Unavailable')}</small></div>`).join('')
      : '<div class="business-empty">No blocked dates added.</div>';
  };
  const saveSchedule = async (mutate, publishAvailability) => {
    const latestDb = MockBackend.init();
    const targetBusiness = latestDb.businesses.find((item) => item.id === business.id);
    if (!targetBusiness) {
      UI.showToast('Hospital workspace could not be found.', 'error');
      return;
    }
    if (!targetBusiness.doctorAvailability) targetBusiness.doctorAvailability = {};
    const key = availabilityScheduleKey(doctorSelect.value);
    const schedule = targetBusiness.doctorAvailability[key] || { days: {}, blockedDates: [] };
    const selectedDoctor = roster.find((member) => member.id === doctorSelect.value);
    if (publishAvailability) {
      schedule.doctorId = selectedDoctor ? String(selectedDoctor.serverId || selectedDoctor.id) : null;
      schedule.doctorName = selectedDoctor ? selectedDoctor.name : targetBusiness.name;
      schedule.department = selectedDoctor ? selectedDoctor.department : 'Clinic hours';
      schedule.isHospitalWide = !selectedDoctor;
      schedule.doctors = selectedDoctor
        ? [{
          id: String(selectedDoctor.serverId || selectedDoctor.id),
          name: selectedDoctor.name,
          department: selectedDoctor.department
        }]
        : roster.map((member) => ({
          id: String(member.serverId || member.id),
          name: member.name,
          department: member.department
        }));
      schedule.timeZone = 'Asia/Kolkata';
      schedule.updatedAt = new Date().toISOString();
    }
    mutate(schedule);
    targetBusiness.doctorAvailability[key] = schedule;
    const saveMessage = !publishAvailability
      ? 'Availability settings saved.'
      : selectedDoctor
        ? `${selectedDoctor.name}'s availability published.`
        : roster.length
          ? `Hospital-wide hours published for ${roster.length} active doctors.`
          : 'Hospital-wide hours saved. No active doctors are available to show by name.';
    await persistBusinessPanelData(latestDb, saveMessage);
    renderDoctorAvailabilityPage(latestDb, targetBusiness);
  };

  if (!doctorSelect.dataset.bound) {
    doctorSelect.dataset.bound = 'true';
    doctorSelect.addEventListener('change', drawAvailability);
  }
  if (!availabilityForm.dataset.bound) {
    availabilityForm.dataset.bound = 'true';
    availabilityForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const days = {};
      let isValid = true;
      AVAILABILITY_DAYS.forEach(([code]) => {
        const enabled = daysContainer.querySelector(`[data-availability-enabled="${code}"]`).checked;
        const start = daysContainer.querySelector(`[data-availability-start="${code}"]`).value;
        const end = daysContainer.querySelector(`[data-availability-end="${code}"]`).value;
        if (enabled && (!start || !end || start >= end)) {
          isValid = false;
        }
        days[code] = { enabled, start, end };
      });
      if (!isValid) {
        UI.showToast('For each available day, the end time must be after the start time.', 'error');
        return;
      }
      await saveSchedule((schedule) => { schedule.days = days; }, true);
    });
  }
  if (!leaveForm.dataset.bound) {
    leaveForm.dataset.bound = 'true';
    leaveForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const date = document.getElementById('availabilityLeaveDate').value;
      const note = document.getElementById('availabilityLeaveNote').value.trim();
      if (!date || date < new Date().toISOString().slice(0, 10)) {
        UI.showToast('Choose a leave date that is today or later.', 'error');
        return;
      }
      await saveSchedule((schedule) => {
        schedule.blockedDates = schedule.blockedDates || [];
        if (!schedule.blockedDates.some((item) => item.date === date)) {
          schedule.blockedDates.push({ date, note });
        }
      });
      leaveForm.reset();
    });
  }
  const blockedList = document.getElementById('availabilityBlockedDates');
  if (blockedList && !blockedList.dataset.bound) {
    blockedList.dataset.bound = 'true';
    blockedList.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-remove-blocked-date]');
      if (!button) return;
      const date = button.dataset.removeBlockedDate;
      await saveSchedule((schedule) => {
        schedule.blockedDates = (schedule.blockedDates || []).filter((item) => item.date !== date);
      });
    });
  }
  drawAvailability();
}

function renderBusinessFeedbackPage(db, business) {
  if (!business) return;
  const container = document.getElementById('businessFeedbackList');
  if (!container) return;
  const reviews = (db.patientFeedback || [])
    .filter((review) => review.businessId === business.id)
    .slice()
    .sort((first, second) => new Date(second.submittedAt) - new Date(first.submittedAt));
  const average = reviews.length
    ? reviews.reduce((sum, review) => sum + Number(review.rating || 0), 0) / reviews.length
    : 0;
  document.getElementById('businessFeedbackCount').textContent = String(reviews.length);
  document.getElementById('businessFeedbackAverage').textContent = reviews.length ? average.toFixed(1) : '—';
  document.getElementById('businessFeedbackReplies').textContent = String(reviews.filter((review) => review.businessReply).length);
  container.innerHTML = reviews.length
    ? reviews.map((review) => {
        const customer = db.users.find((user) => user.id === review.customerId);
        const service = db.services.find((item) => item.id === review.serviceId);
        const submitted = review.submittedAt ? new Date(review.submittedAt).toLocaleDateString('en-IN') : 'Recently';
        return `<article class="feedback-card">
          <div class="feedback-card-header"><div><strong>${UI.escapeHtml(customer?.fullName || 'Patient')}</strong><small>${UI.escapeHtml(service?.name || 'Appointment')} · ${UI.escapeHtml(submitted)}</small></div><span class="feedback-stars" aria-label="${Number(review.rating)} out of 5 stars">${'★'.repeat(Math.max(0, Math.min(5, Number(review.rating) || 0)))}${'☆'.repeat(5 - Math.max(0, Math.min(5, Number(review.rating) || 0)))}</span></div>
          <p>${UI.escapeHtml(review.comment || 'No written comment.')}</p>
          ${review.businessReply
            ? `<div class="support-note"><strong>Your reply:</strong> ${UI.escapeHtml(review.businessReply)}</div>`
            : `<form class="feedback-reply-form" data-feedback-reply="${UI.escapeHtml(review.id)}"><input class="form-control" type="text" maxlength="500" required placeholder="Write a professional reply…" aria-label="Reply to patient feedback" /><button class="btn btn-outline btn-sm" type="submit">Reply</button></form>`}
        </article>`;
      }).join('')
    : '<div class="business-empty"><strong>No patient feedback yet</strong>Feedback from completed appointments will appear here.</div>';
  container.querySelectorAll('[data-feedback-reply]').forEach((form) => {
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const reply = form.querySelector('input').value.trim();
      const latestDb = MockBackend.init();
      const review = (latestDb.patientFeedback || []).find((item) =>
        String(item.id) === form.dataset.feedbackReply && item.businessId === business.id
      );
      if (!review || !reply) {
        UI.showToast('This feedback item is no longer available.', 'error');
        return;
      }
      review.businessReply = reply;
      review.repliedAt = new Date().toISOString();
      await persistBusinessPanelData(latestDb, 'Your reply was saved.');
      renderBusinessFeedbackPage(latestDb, business);
    });
  });
}

function renderBusinessSupportPage(db, business, user) {
  if (!business) return;
  const form = document.getElementById('businessSupportForm');
  const list = document.getElementById('businessSupportTickets');
  if (!form || !list) return;
  const drawTickets = (latestDb) => {
    const tickets = (latestDb.supportTickets || [])
      .filter((ticket) => ticket.businessId === business.id)
      .slice()
      .sort((first, second) => new Date(second.createdAt) - new Date(first.createdAt));
    list.innerHTML = tickets.length
      ? tickets.map((ticket) => `<article class="support-ticket-card">
          <div class="support-ticket-header"><strong>${UI.escapeHtml(ticket.subject)}</strong><span class="badge ${ticket.status === 'RESOLVED' ? 'badge-lime' : 'badge-neutral'}">${UI.escapeHtml(ticket.status || 'RECEIVED')}</span></div>
          <small>${UI.escapeHtml(ticket.category)} · Request #${UI.escapeHtml(String(ticket.id).slice(-6))} · ${UI.escapeHtml(new Date(ticket.createdAt).toLocaleDateString('en-IN'))}</small>
          <p>${UI.escapeHtml(ticket.message)}</p>
        </article>`).join('')
      : '<div class="business-empty"><strong>No support requests yet</strong>Requests you submit will be listed here for reference.</div>';
  };
  if (!form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const subject = document.getElementById('supportSubject').value.trim();
      const message = document.getElementById('supportMessage').value.trim();
      const category = document.getElementById('supportCategory').value;
      if (!subject || !message) {
        UI.showToast('Enter a subject and describe the issue.', 'error');
        return;
      }
      const latestDb = MockBackend.init();
      if (!Array.isArray(latestDb.supportTickets)) latestDb.supportTickets = [];
      latestDb.supportTickets.push({
        id: Date.now(),
        businessId: business.id,
        businessName: business.name,
        userId: user.id,
        contactEmail: user.email || '',
        category,
        subject,
        message,
        status: 'RECEIVED',
        createdAt: new Date().toISOString()
      });
      await persistBusinessPanelData(latestDb, 'Support request submitted.');
      form.reset();
      drawTickets(latestDb);
    });
  }
  drawTickets(db);
}

/* ==========================================================================
1. OVERVIEW DASHBOARD + ACTIONABLE OPERATIONS QUEUE
   ========================================================================== */
function renderDashboardPage(db, business) {
  if (!business) {
    document.getElementById('welcomeBizTitle').textContent = 'Welcome to SecondServe';
    return;
  }

  const bizSlots = db.slots.filter((s) => s.businessId === business.id);
  const totalSlots = bizSlots.length;
  const cancelledSlots = bizSlots.filter((s) => s.wasCancelled).length;
  const recoveredSlots = bizSlots.filter((s) => s.status === 'RECOVERED').length;
  const recoveryRate = cancelledSlots > 0 ? Math.round((recoveredSlots / cancelledSlots) * 100) : 100;

  document.getElementById('welcomeBizTitle').textContent = `Welcome back, ${business.name}`;
  document.getElementById('verifyBadge').innerHTML = business.verified
    ? '<span class="badge badge-lime"><span class="status-dot"></span>Verified Provider</span>'
    : '<span class="badge badge-coral"><span class="status-dot"></span>Pending Admin Verification</span>';

  document.getElementById('kpiTotalSlots').textContent = totalSlots;
  document.getElementById('kpiCancelledSlots').textContent = cancelledSlots;
  document.getElementById('kpiRecoveredSlots').textContent = recoveredSlots;
  document.getElementById('kpiRecoveryRate').textContent = `${recoveryRate}%`;

  // Render Recent Slot & Recovery Activity Table
  const tbody = document.getElementById('recentActivityBody');
  if (tbody) {
    if (bizSlots.length === 0) {
      tbody.innerHTML =
        '<tr><td colspan="4" class="empty-state">No slots published yet. Go to <strong>Schedule &amp; Recovery</strong> to publish your first appointment slot.</td></tr>';
    } else {
      tbody.innerHTML = bizSlots
        .slice()
        .reverse()
        .map((slot) => {
          const service = db.services.find((srv) => srv.id === slot.serviceId);
          const booking = db.bookings.find(
            (b) => b.slotId === slot.id &&
              (b.status === 'PENDING_CONFIRMATION' || b.status === 'CONFIRMED')
          );
          const customer = booking ? db.users.find((u) => u.id === booking.customerId) : null;

          return `
            <tr>
              <td class="mono-num">${slot.slotDate} · ${slot.startTime}</td>
              <td><strong>${UI.escapeHtml(service?.name || 'Service')}</strong></td>
              <td>${customer ? UI.escapeHtml(customer.fullName) : '<span style="color:var(--color-text-muted)">Awaiting match</span>'}</td>
              <td>${renderSlotStatusBadge(booking?.status === 'PENDING_CONFIRMATION' ? 'PENDING_CONFIRMATION' : slot.status)}</td>
            </tr>
          `;
        })
        .join('');
    }
  }

  renderOperationsQueue(db, business, bizSlots);
}

function getHospitalTeamStorageKey(businessId) {
  return `${HOSPITAL_TEAM_STORAGE_PREFIX}${businessId}`;
}

function getHospitalTeamCacheKey(businessId) {
  const user = Auth.getCurrentUser();
  return `secondserve_backend_team_${user?.backendUserId || user?.id}_${businessId}`;
}

function readLegacyHospitalTeam(businessId) {
  const savedTeam = localStorage.getItem(getHospitalTeamStorageKey(businessId));
  if (!savedTeam) return [];
  try {
    const team = JSON.parse(savedTeam);
    if (!Array.isArray(team)) throw new Error('Stored team data is not a list.');
    return team;
  } catch (error) {
    console.error('Legacy hospital team data could not be read:', error);
    UI.showToast('Legacy doctor invitation data could not be loaded.', 'error');
    return [];
  }
}

function readHospitalTeam(businessId) {
  if (!getBusinessPortalToken()) return [];
  const savedTeam = sessionStorage.getItem(getHospitalTeamCacheKey(businessId));
  if (!savedTeam) return [];
  try {
    const team = JSON.parse(savedTeam);
    if (!Array.isArray(team)) throw new Error('Stored team data is not a list.');
    return team;
  } catch (error) {
    console.error('Hospital team cache could not be read:', error);
    UI.showToast('Doctor team data could not be loaded. Refresh the hospital portal.', 'error');
    return [];
  }
}

function saveHospitalTeam(businessId, team) {
  sessionStorage.setItem(getHospitalTeamCacheKey(businessId), JSON.stringify(team));
}

async function refreshHospitalTeamFromBackend(business) {
  if (!business) return;
  if (!getBusinessPortalToken()) {
    throw new Error('Sign in through the secure hospital portal to load doctor access.');
  }
  const response = await BackendApi.request('/business/team');
  if (!Array.isArray(response)) throw new Error('The server returned an invalid doctor roster.');
  const team = response.map((member) => ({
    id: String(member.id),
    serverId: member.id,
    kind: member.kind,
    name: member.fullName,
    email: member.email,
    department: member.department,
    phone: member.phone,
    licenseNumber: member.licenseNumber,
    status: member.status,
    businessId: business.id,
    createdAt: member.createdAt
  }));
  saveHospitalTeam(business.id, team);
}

async function syncHospitalAppointmentsToBackend(db, business) {
  if (hospitalAppointmentSyncDisabled || !business || !getBusinessPortalToken()) return;
  const latestBookings = new Map();
  db.bookings
    .filter((booking) =>
      booking.businessId === business.id &&
      ['CONFIRMED', 'PENDING_CONFIRMATION', 'COMPLETED', 'DECLINED', 'CANCELLED'].includes(booking.status)
    )
    .forEach((booking) => {
      const current = latestBookings.get(String(booking.slotId));
      if (!current || (Date.parse(booking.createdAt || '') || Number(booking.id)) >
          (Date.parse(current.createdAt || '') || Number(current.id))) {
        latestBookings.set(String(booking.slotId), booking);
      }
    });

  const serverTeam = readHospitalTeam(business.id);
  const legacyTeam = readLegacyHospitalTeam(business.id);
  const appointments = [];
  for (const booking of latestBookings.values()) {
    const slot = db.slots.find((item) => item.id === booking.slotId && item.businessId === business.id);
    if (!slot) continue;
    const service = db.services.find((item) => item.id === booking.serviceId);
    const patient = db.users.find((item) => item.id === booking.customerId);
    const legacyDoctor = legacyTeam.find((member) =>
      String(member.id) === String(slot.doctorId)
    );
    const assignedDoctor = serverTeam.find((member) =>
      member.kind === 'DOCTOR' &&
      member.status === 'ACTIVE' &&
      (String(member.id) === String(slot.doctorId) ||
        (legacyDoctor && member.email.toLowerCase() === legacyDoctor.email.toLowerCase()))
    );
    const status = booking.status === 'CONFIRMED' && slot.slotDate < new Date().toISOString().slice(0, 10)
      ? 'COMPLETED'
      : booking.status;
    appointments.push({
      legacySlotId: String(slot.id),
      serviceName: service?.name || 'Appointment',
      slotTime: `${slot.slotDate}T${slot.startTime}:00`,
      price: Number(service?.price) || 0,
      patientName: patient?.fullName || slot.bookedCustomerName || 'Patient',
      status,
      doctorEmail: assignedDoctor ? assignedDoctor.email : null
    });
    if (legacyDoctor && legacyDoctor.status === 'ACTIVE' && !assignedDoctor) {
      appointments[appointments.length - 1].doctorEmail = null;
    }
  }

  for (let offset = 0; offset < appointments.length; offset += 500) {
    await BackendApi.request('/business/appointments/import', {
      method: 'POST',
      body: appointments.slice(offset, offset + 500)
    });
  }
}

function scheduleHospitalAppointmentSync(db, business) {
  if (hospitalAppointmentSyncDisabled) return;
  clearTimeout(hospitalAppointmentSyncTimeout);
  hospitalAppointmentSyncTimeout = setTimeout(() => {
    syncHospitalAppointmentsToBackend(db, business).catch((error) => {
      if (!handleMissingHospitalAccount(error)) {
        UI.showToast(`Appointment sync to the secure server failed: ${error.message}`, 'error');
      }
    });
  }, 800);
}

function handleMissingHospitalAccount(error) {
  if (error.status !== 400 || error.message !== 'Hospital account not found.') return false;
  hospitalAppointmentSyncDisabled = true;
  if (!missingHospitalAccountNotified) {
    missingHospitalAccountNotified = true;
    UI.showToast(
      'Your secure hospital session is out of sync. Sign out and sign in again to reconnect; your local changes are saved.',
      'error'
    );
  }
  return true;
}

function renderHospitalDashboardPage(db, business) {
  if (!business) return;

  const team = readHospitalTeam(business.id);
  const dashboardName = document.getElementById('hospitalDashboardName');
  if (dashboardName) dashboardName.textContent = business.name;

  const planName = document.getElementById('hospitalPlanName');
  const selectedPlan =
    localStorage.getItem('secondserve_business_plan') || business.subscriptionPlan || '';
  if (planName) {
    planName.textContent = selectedPlan || 'STARTER';
  }

  const activeTeam = team ? team.filter((member) => member.status === 'ACTIVE') : [];
  const pendingInvites = team ? team.filter((member) =>
    member.status === 'INVITED' || member.status === 'PENDING' ||
    member.status === 'APPROVED' || member.status === 'PENDING_APPROVAL'
  ) : [];
  const activeServices = db.services.filter((service) => service.businessId === business.id);
  const activeWaitlists = db.waitlist.filter(
    (entry) => entry.businessId === business.id && (entry.status === 'WAITING' || entry.status === 'OFFERED')
  );
  const pendingOffers = db.offers.filter(
    (offer) => {
      if (offer.businessId !== business.id || offer.status !== 'PENDING') return false;
      const expiresAt = Date.parse(offer.expiresAt || '');
      return !Number.isFinite(expiresAt) || expiresAt > Date.now();
    }
  );

  document.getElementById('hospitalActiveDoctors').textContent = team ? activeTeam.length : '—';
  document.getElementById('hospitalPendingInvites').textContent = team ? pendingInvites.length : '—';
  document.getElementById('hospitalWaitlistCount').textContent = activeWaitlists.length;
  document.getElementById('hospitalPendingOffers').textContent = pendingOffers.length;

  const setupStatus = {
    profile: Boolean(business.name && business.city && business.licenseNumber),
    subscription: Boolean(selectedPlan),
    team: activeTeam.length > 0,
    services: activeServices.length > 0
  };
  const setupCompleted = Object.values(setupStatus).filter(Boolean).length;
  const setupProgress = document.getElementById('hospitalSetupProgress');
  const setupProgressBadge = document.getElementById('hospitalSetupProgressBadge');
  const setupProgressText = document.getElementById('hospitalSetupProgressText');
  if (setupProgress) {
    setupProgress.setAttribute('aria-valuenow', String(setupCompleted));
    setupProgress.querySelector('span').style.width = `${(setupCompleted / 4) * 100}%`;
  }
  if (setupProgressBadge) {
    setupProgressBadge.textContent = setupCompleted === 4 ? 'SETUP COMPLETE' : `${setupCompleted} OF 4 COMPLETE`;
  }
  if (setupProgressText) setupProgressText.textContent = `${setupCompleted} of 4 steps complete`;
  document.querySelectorAll('[data-hospital-setup]').forEach((row) => {
    const complete = setupStatus[row.dataset.hospitalSetup];
    const step = row.querySelector('.hospital-setup-step');
    const description = row.querySelector('small');
    const arrow = row.querySelector('span:last-child');
    row.classList.toggle('is-complete', complete);
    if (step) step.textContent = complete ? '✓' : step.dataset.step;
    if (description) {
      description.textContent = complete ? description.dataset.setupComplete : description.dataset.setupPending;
    }
    if (arrow) arrow.textContent = complete ? '✓' : '→';
  });

  const responseBody = document.getElementById('hospitalRecentResponses');
  if (responseBody) {
    const recentOffers = db.offers
      .filter((offer) => offer.businessId === business.id)
      .slice()
      .sort((first, second) =>
        (Date.parse(second.createdAt || '') || Number(second.id) || 0) -
        (Date.parse(first.createdAt || '') || Number(first.id) || 0)
      )
      .slice(0, 6);

    responseBody.innerHTML = recentOffers.length
      ? recentOffers.map((offer) => {
          const patient = db.users.find((user) => user.id === offer.customerId);
          const slot = db.slots.find((item) => item.id === offer.slotId);
          const service = slot && db.services.find((item) => item.id === slot.serviceId);
          let status = ['PENDING', 'ACCEPTED', 'DECLINED', 'EXPIRED'].includes(offer.status)
            ? offer.status
            : 'PENDING';
          const expiresAt = Date.parse(offer.expiresAt || '');
          if (status === 'PENDING' && Number.isFinite(expiresAt) && expiresAt <= Date.now()) {
            status = 'EXPIRED';
          }
          const statusClass = status === 'ACCEPTED' ? 'badge-lime' : status === 'PENDING' ? 'badge-coral' : 'badge-neutral';
          const responseLabel = status === 'PENDING' ? 'Awaiting response' : status;
          const countdown = status === 'PENDING' && Number.isFinite(expiresAt)
            ? `<small class="hospital-response-time" data-hospital-offer-timer="${UI.escapeHtml(offer.expiresAt)}">${UI.formatCountdown(offer.expiresAt)} remaining</small>`
            : '';

          return `
            <tr>
              <td><strong>${UI.escapeHtml(patient?.fullName || 'Patient')}</strong></td>
              <td>${UI.escapeHtml(service?.name || 'Service')}</td>
              <td class="mono-num">${slot ? `${UI.escapeHtml(slot.slotDate)} · ${UI.escapeHtml(slot.startTime)}` : '—'}</td>
              <td><span class="badge hospital-response-badge ${statusClass}" data-hospital-offer-status="${status}">${responseLabel}</span>${countdown}</td>
            </tr>
          `;
        }).join('')
      : '<tr><td colspan="4" class="empty-state">No patient slot offers yet. Patient decisions will appear here.</td></tr>';
  }

  clearInterval(hospitalOfferTimerInterval);
  const hospitalOfferTimers = document.querySelectorAll('[data-hospital-offer-timer]');
  if (hospitalOfferTimers.length) {
    hospitalOfferTimerInterval = setInterval(() => {
      document.querySelectorAll('[data-hospital-offer-timer]').forEach((timer) => {
        const expiresAt = Date.parse(timer.dataset.hospitalOfferTimer);
        if (!Number.isFinite(expiresAt)) return;
        if (expiresAt <= Date.now()) {
          timer.textContent = 'Response window ended';
          timer.removeAttribute('data-hospital-offer-timer');
          const status = timer.parentElement.querySelector('[data-hospital-offer-status="PENDING"]');
          if (status) {
            status.textContent = 'EXPIRED';
            status.dataset.hospitalOfferStatus = 'EXPIRED';
            status.classList.remove('badge-coral');
            status.classList.add('badge-neutral');
            const pendingCount = document.getElementById('hospitalPendingOffers');
            if (pendingCount) pendingCount.textContent = String(Math.max(0, Number(pendingCount.textContent) - 1));
          }
          return;
        }
        timer.textContent = `${UI.formatCountdown(timer.dataset.hospitalOfferTimer)} remaining`;
      });
    }, 1000);
  }
}

function renderHospitalTeamPage(business) {
  if (!business) return;

  const team = readHospitalTeam(business.id);
  const form = document.getElementById('hospitalInviteForm');
  const teamBody = document.getElementById('hospitalTeamBody');
  const teamCount = document.getElementById('hospitalTeamCount');
  const shareOutput = document.getElementById('hospitalInviteShare');
  const migrateButton = document.getElementById('hospitalMigrateLegacyTeam');
  const noticeTitle = document.getElementById('hospitalTeamNoticeTitle');
  const noticeText = document.getElementById('hospitalTeamNoticeText');
  if (!form || !teamBody || !teamCount) return;

  if (noticeTitle && noticeText) {
    noticeTitle.textContent = APP_CONFIG.DEMO_MODE
      ? 'Demo access enabled'
      : 'Subscription-controlled access';
    noticeText.textContent = APP_CONFIG.DEMO_MODE
      ? 'Hospital subscriptions and doctor-seat limits are presentation concepts and do not block this demo. Invite a doctor, have the platform admin review the profile, then share the activation link so the doctor can finish setup.'
      : 'The server checks your active subscription and doctor-seat limit. Invitation links are shared manually; the doctor must open the link and create a password before the platform admin can approve the account.';
  }

  const activeTeamCount = team.filter((member) => member.status === 'ACTIVE').length;
  const pendingInviteCount = team.filter((member) =>
    member.status === 'PENDING' || member.status === 'INVITED' ||
    member.status === 'APPROVED' || member.status === 'PENDING_APPROVAL'
  ).length;
  const seatLimit = APP_CONFIG.DEMO_MODE
    ? -1
    : business.subscriptionStatus === 'ACTIVE'
      ? Number(business.subscriptionDoctorSeats ?? (business.subscriptionPlan === 'ENTERPRISE' ? -1 : business.subscriptionPlan === 'PRO' ? 10 : 1))
      : 0;
  teamCount.textContent = seatLimit < 0
    ? `${activeTeamCount} ACTIVE · ${pendingInviteCount} INVITED · ${APP_CONFIG.DEMO_MODE ? 'DEMO ACCESS · ' : ''}UNLIMITED SEATS`
    : `${activeTeamCount} ACTIVE · ${pendingInviteCount} INVITED · ${seatLimit} SEATS`;

  teamBody.innerHTML = team.length
    ? team.map((member) => `
        <tr>
          <td><strong>${UI.escapeHtml(member.name)}</strong><small class="hospital-team-email">${UI.escapeHtml(member.email)}</small></td>
          <td>${UI.escapeHtml(member.department)}</td>
          <td><span class="badge ${member.status === 'ACTIVE' ? 'badge-lime' : member.status === 'REVOKED' ? 'badge-neutral' : 'badge-coral'}">${member.status === 'ACTIVE' ? 'ACTIVE' : member.status === 'REVOKED' ? 'ACCESS REVOKED' : member.status === 'PENDING_APPROVAL' ? 'PLATFORM APPROVAL PENDING' : member.status === 'APPROVED' ? 'APPROVED · AWAITING ACTIVATION' : 'INVITATION PENDING'}</span></td>
          <td>
            <div class="hospital-team-actions">
              ${member.kind === 'INVITATION' && member.status === 'APPROVED' ? `<button type="button" class="btn btn-outline hospital-team-action" data-team-link="${UI.escapeHtml(member.serverId || member.id)}">Get activation link</button>` : ''}
              ${(member.status === 'ACTIVE' || (member.kind === 'INVITATION' && (member.status === 'PENDING' || member.status === 'APPROVED' || member.status === 'PENDING_APPROVAL'))) ? `<button type="button" class="btn btn-outline hospital-team-action" data-team-remove="${UI.escapeHtml(member.kind)}:${UI.escapeHtml(member.serverId || member.id)}">${member.status === 'ACTIVE' ? 'Revoke access' : 'Revoke invite'}</button>` : ''}
              ${member.kind === 'DOCTOR' && member.status === 'REVOKED' ? `<button type="button" class="btn btn-outline hospital-team-action" data-team-restore="${UI.escapeHtml(member.serverId || member.id)}">Restore access</button>` : ''}
            </div>
          </td>
        </tr>
      `).join('')
    : '<tr><td colspan="4" class="empty-state">No doctors added yet. Invite a doctor to start building your care team.</td></tr>';

  const legacyTeam = readLegacyHospitalTeam(business.id);
  const serverEmails = new Set(team.map((member) => member.email.toLowerCase()));
  const legacyToMigrate = legacyTeam.filter((member) =>
    member.email && !serverEmails.has(member.email.toLowerCase())
  );
  if (migrateButton) migrateButton.hidden = legacyToMigrate.length === 0;

  if (!form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const name = document.getElementById('doctorInviteName').value.trim();
      const email = document.getElementById('doctorInviteEmail').value.trim().toLowerCase();
      const phone = document.getElementById('doctorInvitePhone').value.trim();
      const department = document.getElementById('doctorInviteDepartment').value.trim();
      const licenseNumber = document.getElementById('doctorInviteLicense').value.trim();
      const latestTeam = readHospitalTeam(business.id);
      if (latestTeam.some((member) => member.email.toLowerCase() === email)) {
        UI.showToast('This email already has a team invitation.', 'error');
        return;
      }
      const submit = form.querySelector('button[type="submit"]');
      submit.disabled = true;
      try {
        const invitation = await BackendApi.request('/business/team/invitations', {
          method: 'POST',
          body: { fullName: name, email, phone, department, licenseNumber }
        });
        showDoctorInvitationLink(invitation.fullName, invitation.activationToken, shareOutput);
        await refreshHospitalTeamFromBackend(business);
        UI.showToast('Doctor profile sent to the platform admin for review. Share the activation link after approval.');
      } catch (error) {
        UI.showToast(`Doctor invitation failed: ${error.message}`, 'error');
      } finally {
        submit.disabled = false;
      }
      form.reset();
      renderHospitalTeamPage(business);
    });
  }

  if (!teamBody.dataset.bound) {
    teamBody.dataset.bound = 'true';
    teamBody.addEventListener('click', async (event) => {
      const button = event.target.closest('[data-team-link], [data-team-remove], [data-team-restore]');
      if (!button) return;

      if (button.dataset.teamLink) {
        button.disabled = true;
        try {
          const invitation = await BackendApi.request(
            `/business/team/invitations/${encodeURIComponent(button.dataset.teamLink)}/link`,
            { method: 'POST' }
          );
          showDoctorInvitationLink(invitation.fullName, invitation.activationToken, shareOutput);
          UI.showToast('A fresh secure activation link is ready to share.');
        } catch (error) {
          UI.showToast(`Could not create an activation link: ${error.message}`, 'error');
        } finally {
          button.disabled = false;
        }
        return;
      }

      if (button.dataset.teamRestore) {
        button.disabled = true;
        try {
          await BackendApi.request(
            `/business/team/doctors/${encodeURIComponent(button.dataset.teamRestore)}/restore`,
            { method: 'POST' }
          );
          await refreshHospitalTeamFromBackend(business);
          UI.showToast('Doctor access restored.');
        } catch (error) {
          UI.showToast(`Could not restore doctor access: ${error.message}`, 'error');
        } finally {
          button.disabled = false;
        }
        renderHospitalTeamPage(business);
        return;
      }

      const [kind, memberId] = button.dataset.teamRemove.split(':');
      button.disabled = true;
      try {
        await BackendApi.request(
          `/business/team/${encodeURIComponent(kind)}/${encodeURIComponent(memberId)}`,
          { method: 'DELETE' }
        );
        await refreshHospitalTeamFromBackend(business);
        UI.showToast(kind === 'DOCTOR' ? 'Doctor access revoked.' : 'Invitation revoked.');
      } catch (error) {
        UI.showToast(`Could not revoke access: ${error.message}`, 'error');
      } finally {
        button.disabled = false;
      }
      renderHospitalTeamPage(business);
    });
  }

  if (migrateButton && !migrateButton.dataset.bound) {
    migrateButton.dataset.bound = 'true';
    migrateButton.addEventListener('click', async () => {
      migrateButton.disabled = true;
      const links = [];
      const currentTeam = readHospitalTeam(business.id);
      const currentEmails = new Set(currentTeam.map((member) => member.email.toLowerCase()));
      const seenLegacyEmails = new Set();
      const currentLegacy = readLegacyHospitalTeam(business.id).filter((member) => {
        const email = String(member.email || '').toLowerCase();
        if (!email || currentEmails.has(email) || seenLegacyEmails.has(email)) return false;
        seenLegacyEmails.add(email);
        return true;
      });
      let migrationError = null;
      try {
        for (const member of currentLegacy) {
          try {
            const invitation = await BackendApi.request('/business/team/invitations', {
              method: 'POST',
              body: {
                fullName: member.name,
                email: member.email,
                department: member.department || 'Care team'
              }
            });
            links.push({ name: invitation.fullName, token: invitation.activationToken });
          } catch (error) {
            migrationError = error;
            break;
          }
        }
        try {
          await refreshHospitalTeamFromBackend(business);
        } catch (error) {
          migrationError = migrationError || error;
        }
        if (links.length) {
          const activationList = links.map((item) =>
            `<li><strong>${UI.escapeHtml(item.name)}</strong>: <a href="${UI.escapeHtml(getDoctorActivationUrl(item.token))}" target="_blank" rel="noopener">Open activation link</a></li>`
          ).join('');
          if (shareOutput) {
            shareOutput.hidden = false;
            shareOutput.innerHTML = `<strong>Share these secure doctor activation links</strong><ul>${activationList}</ul>`;
          }
        }
        if (migrationError) {
          UI.showToast(`Legacy team migration was partial: ${migrationError.message}`, 'error');
        } else if (links.length) {
          UI.showToast(`${links.length} legacy doctor invitation${links.length === 1 ? '' : 's'} moved to secure access.`);
        }
      } catch (error) {
        UI.showToast(`Legacy team migration stopped: ${error.message}`, 'error');
      } finally {
        migrateButton.disabled = false;
      }
      renderHospitalTeamPage(business);
    });
  }
}

function getDoctorActivationUrl(invitationToken) {
  return new URL(`../../doctor-access.html?invite=${encodeURIComponent(invitationToken)}`, window.location.href).href;
}

function showDoctorInvitationLink(doctorName, invitationToken, output) {
  if (!output) return;
  const url = getDoctorActivationUrl(invitationToken);
  output.hidden = false;
  output.innerHTML = `<strong>Activation link for ${UI.escapeHtml(doctorName)}</strong><a href="${UI.escapeHtml(url)}" target="_blank" rel="noopener">${UI.escapeHtml(url)}</a><small>Share this link after the platform admin approves the doctor profile. The token is shown only once.</small>`;
}

function renderBusinessNotificationsPage(db, business) {
  const list = document.getElementById('businessNotificationsList');
  const count = document.getElementById('businessNotificationsCount');
  if (!list || !count || !business) return;

  const ownerId = business.ownerUserId || business.ownerId;
  const entries = db.waitlist
    .filter((entry) => entry.businessId === business.id)
    .slice()
    .sort((first, second) => {
      const firstDate = Date.parse(first.createdAt || '') || Number(first.id) || 0;
      const secondDate = Date.parse(second.createdAt || '') || Number(second.id) || 0;
      return secondDate - firstDate;
    });
  const notifications = db.notifications.filter(
    (notification) =>
      notification.userId === ownerId &&
      notification.businessId === business.id &&
      notification.type === 'WAITLIST_JOINED'
  );
  const notificationByWaitlistId = new Map(
    notifications.map((notification) => [notification.relatedWaitlistId, notification])
  );
  const unreadCount = notifications.filter((notification) => !notification.read).length;
  count.textContent = `${unreadCount} NEW`;

  if (entries.length === 0) {
    list.innerHTML = '<div class="business-notification-empty">No patient requests yet. New waitlist joins for your services will appear here.</div>';
    return;
  }

  list.innerHTML = entries
    .map((entry) => {
      const notification = notificationByWaitlistId.get(entry.id);
      const patient = db.users.find((user) => user.id === entry.customerId);
      const service = db.services.find((item) => item.id === entry.serviceId);
      const status = entry.status || 'WAITING';
      const preferredWindow = `${entry.preferredDate || 'Any date'} · ${entry.timeStart || 'Any time'}–${entry.timeEnd || ''}`;
      const joinedAt = entry.createdAt && !Number.isNaN(new Date(entry.createdAt).getTime())
        ? new Date(entry.createdAt).toLocaleString()
        : 'Previous waitlist request';
      const requestAction = status === 'WAITING'
        ? `<a class="btn btn-primary btn-sm" href="schedule.html?serviceId=${encodeURIComponent(entry.serviceId)}">Review in Slots &amp; Recovery</a>`
        : status === 'OFFERED'
          ? '<a class="btn btn-outline btn-sm" href="waitlist.html">View active offer</a>'
          : '';

      return `
        <article class="business-notification${notification && !notification.read ? ' is-unread' : ''}">
          <span class="business-notification-mark" aria-hidden="true">${notification && !notification.read ? '!' : '↗'}</span>
          <div class="business-notification-copy">
            <div class="business-notification-heading">
              <strong>${UI.escapeHtml(patient?.fullName || 'Customer')} joined the waitlist</strong>
              <span class="badge ${status === 'WAITING' ? 'badge-lime' : 'badge-neutral'}">${UI.escapeHtml(status)}</span>
              ${notification && !notification.read ? '<span class="badge badge-coral">NEW</span>' : ''}
            </div>
            <p>Requested service: <strong>${UI.escapeHtml(service?.name || 'Service')}</strong> · Preferred: ${UI.escapeHtml(preferredWindow)} · Match score: ${Number(entry.priorityScore) || 0}%</p>
            <time>${UI.escapeHtml(joinedAt)}</time>
          </div>
          <div class="business-notification-actions">
            ${requestAction}
            ${notification && !notification.read ? `<button type="button" class="btn btn-outline btn-sm" data-mark-waitlist-notification="${UI.escapeHtml(notification.id)}">Mark seen</button>` : ''}
          </div>
        </article>
      `;
    })
    .join('');

  list.querySelectorAll('[data-mark-waitlist-notification]').forEach((button) => {
    button.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const notificationId = Number(button.dataset.markWaitlistNotification);
      const notification = latestDb.notifications.find(
        (item) => item.id === notificationId && item.userId === ownerId && item.type === 'WAITLIST_JOINED'
      );
      if (!notification) return;
      notification.read = true;
      MockBackend.save(latestDb);
    });
  });
}

function renderOperationsQueue(db, business, bizSlots) {
  const queue = document.getElementById('operationsQueue');
  const summary = document.getElementById('operationsSummary');
  const count = document.getElementById('operationsQueueCount');
  if (!queue || !summary || !count) return;

  const now = new Date();
  const pendingOffers = db.offers.filter(
    (offer) => offer.businessId === business.id && offer.status === 'PENDING'
  );
  const pendingBookings = db.bookings.filter(
    (booking) => booking.businessId === business.id && booking.status === 'PENDING_CONFIRMATION'
  );
  const upcomingOpenSlots = bizSlots
    .filter((slot) => {
      if (slot.status !== 'OPEN') return false;
      if (db.bookings.some(
        (booking) =>
          booking.slotId === slot.id &&
          (booking.status === 'PENDING_CONFIRMATION' || booking.status === 'CONFIRMED')
      )) return false;
      const start = new Date(`${slot.slotDate}T${slot.startTime}`);
      return !Number.isNaN(start.getTime()) && start >= now;
    })
    .sort((a, b) => new Date(`${a.slotDate}T${a.startTime}`) - new Date(`${b.slotDate}T${b.startTime}`));
  const waitingCustomers = db.waitlist.filter(
    (entry) => entry.businessId === business.id && entry.status === 'WAITING'
  );

  summary.innerHTML = `
    <div class="operations-metric">
      <span class="operations-metric-value">${pendingOffers.length}</span>
      <span class="operations-metric-label">Offers awaiting response</span>
    </div>
    <div class="operations-metric">
      <span class="operations-metric-value">${pendingBookings.length}</span>
      <span class="operations-metric-label">Bookings awaiting confirmation</span>
    </div>
    <div class="operations-metric">
      <span class="operations-metric-value">${upcomingOpenSlots.length}</span>
      <span class="operations-metric-label">Upcoming open slots</span>
    </div>
    <div class="operations-metric">
      <span class="operations-metric-value">${waitingCustomers.length}</span>
      <span class="operations-metric-label">Customers waiting</span>
    </div>
  `;

  const items = [
    ...pendingBookings.map((booking) => {
      const slot = db.slots.find((item) => item.id === booking.slotId);
      const customer = db.users.find((item) => item.id === booking.customerId);
      const service = db.services.find((item) => item.id === booking.serviceId);
      return {
        priority: Date.parse(booking.createdAt || '') || now.getTime(),
        urgent: true,
        title: 'Patient booking awaiting confirmation',
        detail: `${customer?.fullName || 'Customer'} · ${service?.name || 'Service'} · ${slot ? `${slot.slotDate} at ${slot.startTime}` : 'Slot details unavailable'}`,
        badge: 'CONFIRM BOOKING',
        timer: '',
        href: 'schedule.html',
        action: 'Review booking'
      };
    }),
    ...pendingOffers.map((offer) => {
      const slot = db.slots.find((item) => item.id === offer.slotId);
      const customer = db.users.find((item) => item.id === offer.customerId);
      const service = db.services.find((item) => item.id === offer.serviceId);
      const expired = new Date(offer.expiresAt) <= now;
      return {
        priority: expired ? 0 : new Date(offer.expiresAt).getTime(),
        urgent: true,
        title: expired ? 'Offer timed out — review the waitlist' : 'Recovery offer awaiting a response',
        detail: `${customer?.fullName || 'Customer'} · ${service?.name || 'Service'} · ${slot ? `${slot.slotDate} at ${slot.startTime}` : 'Slot details unavailable'}`,
        badge: expired ? 'EXPIRED' : 'EXPIRES IN',
        timer: expired ? '' : offer.expiresAt,
        href: 'waitlist.html',
        action: 'Review offers'
      };
    }),
    ...upcomingOpenSlots.map((slot) => {
      const service = db.services.find((item) => item.id === slot.serviceId);
      const matchingWaitlist = waitingCustomers.filter((entry) => entry.serviceId === slot.serviceId).length;
      return {
        priority: new Date(`${slot.slotDate}T${slot.startTime}`).getTime(),
        urgent: false,
        title: matchingWaitlist ? 'Open slot with waiting customers' : 'Upcoming slot is still open',
        detail: `${service?.name || 'Service'} · ${slot.slotDate} at ${slot.startTime}${matchingWaitlist ? ` · ${matchingWaitlist} matching ${matchingWaitlist === 1 ? 'customer' : 'customers'} waiting` : ''}`,
        badge: matchingWaitlist ? 'MATCH AVAILABLE' : 'OPEN SLOT',
        timer: '',
        href: matchingWaitlist ? 'waitlist.html' : 'schedule.html',
        action: matchingWaitlist ? 'Review waitlist' : 'Manage schedule'
      };
    })
  ].sort((a, b) => a.priority - b.priority);

  count.textContent = `${items.length} ${items.length === 1 ? 'ACTION' : 'ACTIONS'}`;
  if (!items.length) {
    queue.innerHTML = `
      <div class="operations-empty">
        <span class="operations-empty-mark" aria-hidden="true">✓</span>
        <div><strong>You're all caught up</strong><p>No pending bookings, recovery offers, or upcoming open slots need attention.</p></div>
      </div>
    `;
  } else {
    queue.innerHTML = items.slice(0, 8).map((item) => `
      <article class="operations-item${item.urgent ? ' is-urgent' : ''}">
        <span class="operations-item-mark" aria-hidden="true">${item.urgent ? '!' : '↗'}</span>
        <div class="operations-item-copy">
          <div class="operations-item-heading">
            <strong>${UI.escapeHtml(item.title)}</strong>
            ${item.timer
              ? `<span class="badge badge-coral" data-business-offer-timer="${UI.escapeHtml(item.timer)}">${UI.formatCountdown(item.timer)}</span>`
              : `<span class="badge ${item.urgent ? 'badge-coral' : 'badge-neutral'}">${UI.escapeHtml(item.badge)}</span>`}
          </div>
          <p>${UI.escapeHtml(item.detail)}</p>
        </div>
        <a class="btn btn-outline btn-sm operations-item-action" href="${item.href}">${UI.escapeHtml(item.action)}</a>
      </article>
    `).join('');
  }

  clearInterval(offerTimerInterval);
  if (pendingOffers.length) {
    offerTimerInterval = setInterval(() => {
      document.querySelectorAll('[data-business-offer-timer]').forEach((timer) => {
        timer.textContent = UI.formatCountdown(timer.dataset.businessOfferTimer);
      });
    }, 1000);
  }
}

/* ==========================================================================
2. SCHEDULE & AUTOMATIC CANCELLATION RECOVERY TRIGGER
   ========================================================================== */
function renderSchedulePage(db, business) {
  if (!business) return;

  const serviceSelect = document.getElementById('slotServiceId');
  const bizServices = db.services.filter((s) => s.businessId === business.id && s.active && !s.deleted);
  const doctorSelect = document.getElementById('slotDoctorId');
  if (doctorSelect) {
    const activeDoctors = (readHospitalTeam(business.id) || []).filter((member) => member.status === 'ACTIVE');
    doctorSelect.innerHTML = `<option value="">Hospital-wide availability</option>${activeDoctors.map((member) =>
      `<option value="${UI.escapeHtml(member.id)}">${UI.escapeHtml(member.name)}</option>`
    ).join('')}`;
  }

  if (serviceSelect) {
    serviceSelect.innerHTML = bizServices.length
      ? bizServices
          .map((s) => `<option value="${s.id}">${UI.escapeHtml(s.name)} (${s.durationMinutes}m)</option>`)
          .join('')
      : '<option value="">Add a service first in Services Catalog</option>';

    const requestedServiceId = Number(new URLSearchParams(window.location.search).get('serviceId'));
    if (bizServices.some((service) => service.id === requestedServiceId)) {
      serviceSelect.value = String(requestedServiceId);
    }
  }

  const dateInput = document.getElementById('slotDate');
  if (dateInput && !dateInput.value) {
    dateInput.value = new Date().toISOString().split('T')[0];
  }

  const createForm = document.getElementById('createSlotForm');
  if (createForm && !createForm.dataset.bound) {
    createForm.dataset.bound = 'true';
    createForm.addEventListener('submit', (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const serviceId = Number(serviceSelect.value);
      const slotDate = document.getElementById('slotDate').value;
      const startTime = document.getElementById('slotStartTime').value;
      const endTime = document.getElementById('slotEndTime').value;
      const doctorId = doctorSelect ? doctorSelect.value : '';

      if (!serviceId || !slotDate || !startTime || !endTime) {
        UI.showToast('Please add an active service and complete all slot fields.', 'error');
        return;
      }
      if (startTime >= endTime) {
        UI.showToast('The slot end time must be after its start time.', 'error');
        return;
      }
      const availability = business.doctorAvailability || {};
      const doctorSchedule = availability[availabilityScheduleKey(doctorId)] || availability.HOSPITAL;
      const assignedDoctor = doctorId
        ? readHospitalTeam(business.id).find((member) =>
          member.status === 'ACTIVE' && String(member.serverId || member.id) === String(doctorId)
        )
        : null;
      const weekDayCodes = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
      const dayCode = weekDayCodes[new Date(`${slotDate}T12:00:00`).getDay()];
      const daySchedule = doctorSchedule && doctorSchedule.days && doctorSchedule.days[dayCode];
      if (doctorSchedule && (doctorSchedule.blockedDates || []).some((item) => item.date === slotDate)) {
        UI.showToast('This date is blocked in the selected doctor’s availability.', 'error');
        return;
      }
      const hasWeeklySchedule = Boolean(
        doctorSchedule && doctorSchedule.days && Object.keys(doctorSchedule.days).length
      );
      if (hasWeeklySchedule && (!daySchedule || !daySchedule.enabled ||
          startTime < daySchedule.start || endTime > daySchedule.end)) {
        UI.showToast('The slot falls outside the selected doctor’s saved availability.', 'error');
        return;
      }

      const newSlot = {
        id: Date.now(),
        businessId: business.id,
        serviceId,
        doctorId: doctorId || null,
        doctorDetails: assignedDoctor ? {
          fullName: assignedDoctor.name,
          email: assignedDoctor.email,
          phone: assignedDoctor.phone,
          department: assignedDoctor.department,
          licenseNumber: assignedDoctor.licenseNumber
        } : null,
        slotDate,
        startTime,
        endTime,
        status: 'OPEN',
        wasCancelled: false
      };
      latestDb.slots.push(newSlot);

      const match = dispatchPriorityOffer(latestDb, newSlot);
      MockBackend.save(latestDb);
      UI.showToast(
        match
          ? `Slot published. ${match.user.fullName} received the top-ranked ${Number(match.candidate.priorityScore) || 0}% match offer.`
          : 'Slot published and open to customers. No matching waitlist requests were found.'
      );
      drawScheduleTable(latestDb, business);
    });
  }

  drawScheduleTable(db, business);
}

function drawScheduleTable(db, business) {
  const tbody = document.getElementById('scheduleTableBody');
  if (!tbody) return;

  const slots = db.slots.filter((s) => s.businessId === business.id && !s.deletedAt);
  const customers = db.users
    .filter((user) => user.role === 'CUSTOMER')
    .slice()
    .sort((first, second) => String(first.fullName || '').localeCompare(String(second.fullName || '')));
  if (slots.length === 0) {
    tbody.innerHTML =
      '<tr><td colspan="6" class="empty-state">No slots created yet. Use the form above to publish an open slot.</td></tr>';
    return;
  }

  tbody.innerHTML = slots
    .map((slot) => {
      const service = db.services.find((s) => s.id === slot.serviceId);
      const pendingBooking = db.bookings.find(
        (b) => b.slotId === slot.id && b.businessId === business.id && b.status === 'PENDING_CONFIRMATION'
      );
      const activeBooking = db.bookings.find(
        (b) => b.slotId === slot.id && b.businessId === business.id && b.status === 'CONFIRMED'
      );
      const customer = activeBooking ? db.users.find((u) => u.id === activeBooking.customerId) : null;
      const pendingOffer = db.offers.find((offer) => offer.slotId === slot.id && offer.status === 'PENDING');
      const offeredCustomer = pendingOffer
        ? db.users.find((user) => user.id === pendingOffer.customerId)
        : null;
      const pendingCustomer = pendingBooking ? db.users.find((u) => u.id === pendingBooking.customerId) : null;
      const displayedCustomer = pendingCustomer || customer || offeredCustomer;

      let actionBtn = '<span style="color:var(--color-text-muted);font-size:12px;">No actions</span>';
      if (pendingBooking) {
        actionBtn = `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            <button type="button" class="btn btn-primary btn-sm" data-confirm-booking="${UI.escapeHtml(pendingBooking.id)}">Confirm booking</button>
            <button type="button" class="btn btn-outline btn-sm" data-decline-booking="${UI.escapeHtml(pendingBooking.id)}">Decline</button>
          </div>
        `;
      } else if (activeBooking || slot.status === 'BOOKED' || slot.status === 'RECOVERED') {
        actionBtn = `<button type="button" class="btn btn-coral btn-sm" data-cancel-slot="${slot.id}">Cancel &amp; Trigger Recovery</button>`;
      } else if (slot.status === 'OPEN') {
        const serviceAvailable = Boolean(service && service.active && !service.deleted);
        const hasWaitingMatch = serviceAvailable && db.waitlist.some(
          (entry) =>
            entry.businessId === slot.businessId &&
            entry.serviceId === slot.serviceId &&
            entry.status === 'WAITING'
        );
        actionBtn = `
          <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
            ${!serviceAvailable
              ? '<span style="color:var(--color-text-muted);font-size:12px;">Service removed</span>'
              : hasWaitingMatch
              ? `<button type="button" class="btn btn-primary btn-sm" data-match-open-slot="${slot.id}">Match highest score</button>`
              : '<span style="color:var(--color-text-muted);font-size:12px;">Open to customers</span>'}
          </div>
        `;
      } else if (slot.status === 'RECOVERING') {
        actionBtn = `<span class="badge badge-coral mono-num">OFFER DISPATCHED</span>`;
      }

      return `
        <tr>
          <td class="mono-num">${slot.slotDate}</td>
          <td class="mono-num">${slot.startTime} – ${slot.endTime}</td>
          <td><strong>${UI.escapeHtml(service?.name || 'Service')}</strong></td>
          <td>${displayedCustomer ? `${UI.escapeHtml(displayedCustomer.fullName)}${offeredCustomer && !customer && !pendingCustomer ? ' <span class="badge badge-lime">OFFER PENDING</span>' : ''}` : '—'}</td>
          <td>${renderSlotStatusBadge(
            pendingBooking
              ? 'PENDING_CONFIRMATION'
              : activeBooking && slot.status === 'OPEN'
                ? 'BOOKED'
                : slot.status
          )}</td>
          <td>
            <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
              ${actionBtn}
              <button type="button" class="btn btn-outline btn-sm" data-delete-slot="${UI.escapeHtml(slot.id)}">Delete slot</button>
            </div>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-confirm-booking]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const bookingId = Number(btn.dataset.confirmBooking);
      const booking = latestDb.bookings.find(
        (item) =>
          item.id === bookingId &&
          item.businessId === business.id &&
          item.status === 'PENDING_CONFIRMATION'
      );
      const slot = booking && latestDb.slots.find(
        (item) => item.id === booking.slotId && item.businessId === business.id
      );
      if (!booking || !slot) {
        UI.showToast('This booking request is no longer available.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      const conflictingBooking = latestDb.bookings.find(
        (item) =>
          item.slotId === slot.id &&
          item.id !== booking.id &&
          (item.status === 'PENDING_CONFIRMATION' || item.status === 'CONFIRMED')
      );
      if (conflictingBooking) {
        UI.showToast('Another active booking already uses this slot.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      booking.status = 'CONFIRMED';
      booking.providerConfirmedAt = new Date().toISOString();
      slot.status = slot.status === 'RECOVERED' ? 'RECOVERED' : 'BOOKED';
      latestDb.notifications = latestDb.notifications || [];
      latestDb.notifications.push({
        id: Date.now(),
        userId: booking.customerId,
        type: 'BOOKING_CONFIRMED',
        relatedBookingId: booking.id,
        message: 'Your provider confirmed your appointment.',
        read: false,
        createdAt: new Date().toISOString()
      });
      MockBackend.save(latestDb);
      UI.showToast('Booking confirmed. The customer has been notified.');
      drawScheduleTable(latestDb, business);
    });
  });

  tbody.querySelectorAll('[data-decline-booking]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!window.confirm('Decline this booking request and reopen the slot?')) return;

      const latestDb = MockBackend.init();
      const bookingId = Number(btn.dataset.declineBooking);
      const booking = latestDb.bookings.find(
        (item) =>
          item.id === bookingId &&
          item.businessId === business.id &&
          item.status === 'PENDING_CONFIRMATION'
      );
      const slot = booking && latestDb.slots.find(
        (item) => item.id === booking.slotId && item.businessId === business.id
      );
      if (!booking || !slot) {
        UI.showToast('This booking request is no longer available.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      booking.status = 'DECLINED';
      booking.providerRespondedAt = new Date().toISOString();
      slot.status = 'OPEN';
      latestDb.notifications = latestDb.notifications || [];
      latestDb.notifications.push({
        id: Date.now(),
        userId: booking.customerId,
        type: 'BOOKING_DECLINED',
        relatedBookingId: booking.id,
        message: 'The provider could not confirm this appointment. Please choose another open slot.',
        read: false,
        createdAt: new Date().toISOString()
      });
      MockBackend.save(latestDb);
      UI.showToast('Booking declined. The slot is open to other customers.');
      drawScheduleTable(latestDb, business);
    });
  });

  // Bind Cancellation -> Automatic Matching Engine Execution
  tbody.querySelectorAll('[data-cancel-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.cancelSlot);
      executeAutomaticMatchingEngine(latestDb, slotId);
      drawScheduleTable(latestDb, business);
    });
  });

  tbody.querySelectorAll('[data-match-open-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.matchOpenSlot);
      const slot = latestDb.slots.find(
        (item) => item.id === slotId && item.businessId === business.id && item.status === 'OPEN'
      );
      if (!slot) {
        UI.showToast('This slot is no longer open.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      const match = dispatchPriorityOffer(latestDb, slot);
      if (!match) {
        UI.showToast('No matching waitlist requests are available for this slot.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      MockBackend.save(latestDb);
      UI.showToast(
        `${match.user.fullName} received the top-scoring offer (${Number(match.candidate.priorityScore) || 0}%).`
      );
      drawScheduleTable(latestDb, business);
    });
  });

  tbody.querySelectorAll('[data-delete-slot]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.deleteSlot);
      const slot = latestDb.slots.find(
        (item) => item.id === slotId && item.businessId === business.id && !item.deletedAt
      );
      if (!slot) {
        UI.showToast('This slot is no longer available to delete.', 'error');
        drawScheduleTable(latestDb, business);
        return;
      }

      const confirmed = await UI.confirmDialog({
        title: 'Delete this schedule slot?',
        message: 'Any active booking will be cancelled, pending offers withdrawn, and affected customers notified. Linked history will be preserved.',
        confirmText: 'Delete slot',
        tone: 'danger'
      });
      if (!confirmed) return;

      const now = new Date().toISOString();
      const affectedCustomers = new Set();
      const activeBookings = latestDb.bookings.filter(
        (booking) =>
          booking.slotId === slotId &&
          booking.businessId === business.id &&
          (booking.status === 'PENDING_CONFIRMATION' || booking.status === 'CONFIRMED')
      );
      for (const booking of activeBookings) {
        booking.status = 'CANCELLED';
        booking.providerRespondedAt = now;
        if (booking.customerId != null) affectedCustomers.add(booking.customerId);
      }

      const pendingOffers = latestDb.offers.filter(
        (offer) => offer.slotId === slotId && offer.businessId === business.id && offer.status === 'PENDING'
      );
      for (const offer of pendingOffers) {
        offer.status = 'CANCELLED';
        offer.cancelledAt = now;
        if (offer.customerId != null) affectedCustomers.add(offer.customerId);
        const waitlistEntry = latestDb.waitlist.find((entry) => entry.id === offer.waitlistId);
        if (waitlistEntry && waitlistEntry.status === 'OFFERED') waitlistEntry.status = 'WAITING';
      }

      latestDb.notifications = latestDb.notifications || [];
      for (const notification of latestDb.notifications) {
        if (pendingOffers.some((offer) => offer.id === notification.relatedOfferId)) {
          notification.read = true;
        }
      }
      for (const customerId of affectedCustomers) {
        latestDb.notifications.push({
          id: Date.now() + latestDb.notifications.length,
          userId: customerId,
          type: 'SLOT_CANCELLED',
          relatedSlotId: slotId,
          message: `Your appointment slot on ${slot.slotDate} at ${slot.startTime} was removed by the provider.`,
          read: false,
          createdAt: now
        });
      }

      slot.status = 'CANCELLED';
      slot.deletedAt = now;
      slot.wasCancelled = true;
      await persistBusinessPanelData(latestDb, 'Slot deleted from the schedule. Linked history was preserved.');
      drawScheduleTable(latestDb, business);
    });
  });
}

function dispatchPriorityOffer(db, slot) {
  const candidates = db.waitlist
    .filter(
      (entry) =>
        entry.businessId === slot.businessId &&
        entry.serviceId === slot.serviceId &&
        entry.status === 'WAITING' &&
        db.users.some((user) => user.id === entry.customerId && user.role === 'CUSTOMER')
    )
    .sort((first, second) => (Number(second.priorityScore) || 0) - (Number(first.priorityScore) || 0));

  if (candidates.length === 0) {
    slot.status = 'OPEN';
    return null;
  }

  const candidate = candidates[0];
  const user = db.users.find((customer) => customer.id === candidate.customerId);
  const offerId = Date.now();
  candidate.status = 'OFFERED';
  slot.status = 'RECOVERING';
  db.offers.push({
    id: offerId,
    slotId: slot.id,
    waitlistId: candidate.id,
    customerId: candidate.customerId,
    businessId: slot.businessId,
    serviceId: slot.serviceId,
    status: 'PENDING',
    expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
  });
  db.notifications.push({
    id: offerId + 1,
    userId: candidate.customerId,
    type: 'SLOT_OFFER',
    relatedOfferId: offerId,
    message: `A slot opened for ${db.services.find((service) => service.id === slot.serviceId)?.name || 'your requested service'} on ${slot.slotDate} at ${slot.startTime}. You are the top match (${Number(candidate.priorityScore) || 0}%). Accept within 15 minutes.`,
    read: false,
    createdAt: new Date().toISOString()
  });

  return { candidate, user };
}

/**
 * Core Automatic Matching Engine
 */
function executeAutomaticMatchingEngine(db, slotId) {
  const slot = db.slots.find((s) => s.id === slotId);
  if (!slot) return;

  // 1. Cancel existing confirmed booking
  const existingBooking = db.bookings.find((b) => b.slotId === slot.id && b.status === 'CONFIRMED');
  if (existingBooking) {
    existingBooking.status = 'CANCELLED';
  }

  slot.wasCancelled = true;

  // 2. Dispatch the slot to the highest-scoring eligible waitlist customer.
  const match = dispatchPriorityOffer(db, slot);
  if (!match) {
    MockBackend.save(db);
    UI.showToast('Appointment cancelled. No matching waitlist entries—slot reopened publicly.', 'error');
    return;
  }

  MockBackend.save(db);
  UI.showToast(
    `Matching Engine triggered. ${match.user.fullName} received the highest-scoring offer (${Number(match.candidate.priorityScore) || 0}%).`
  );
}

/* ==========================================================================
3. SERVICE CATALOG MANAGEMENT
   ========================================================================== */
function renderServicesPage(db, business) {
  if (!business) return;

  const form = document.getElementById('addServiceForm');
  if (form && !form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const name = document.getElementById('srvName').value.trim();
      const durationMinutes = Number(document.getElementById('srvDuration').value);
      const price = Number(document.getElementById('srvPrice').value);

      if (!name || durationMinutes <= 0) {
        UI.showToast('Enter a valid service name and duration.', 'error');
        return;
      }

      latestDb.services.push({
        id: Date.now(),
        businessId: business.id,
        name,
        durationMinutes,
        price: price || 0,
        active: true
      });

      const cloudConfigured = typeof FirebaseBridge !== 'undefined' && FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      form.reset();
      drawServicesGrid(latestDb, business);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Service saved on this device, but could not sync to customer portals. Check the connection and try again.', 'error');
        return;
      }
      UI.showToast('Service published and available to customers.');
    });
  }

  drawServicesGrid(db, business);
}

function drawServicesGrid(db, business) {
  const container = document.getElementById('servicesListGrid');
  if (!container) return;

  const services = db.services.filter((s) => s.businessId === business.id && !s.deleted);
  if (services.length === 0) {
    container.innerHTML =
      '<div class="empty-state">No services added yet. Use the form above to add your first service.</div>';
    return;
  }

  container.innerHTML = services
    .map(
      (srv) => `
      <div class="card">
        <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
          <span class="badge ${srv.active ? 'badge-lime' : 'badge-neutral'}">${srv.active ? 'ACTIVE' : 'PAUSED'}</span>
          <span class="mono-num" style="font-weight:700;">${UI.formatCurrency(srv.price)}</span>
        </div>
        <h3 style="font-size:1.1rem;margin-bottom:6px;">${UI.escapeHtml(srv.name)}</h3>
        <p style="font-size:13px;color:var(--color-text-secondary);margin-bottom:18px;">
          Duration: <strong class="mono-num">${srv.durationMinutes} mins</strong>
        </p>
        <div style="display:flex;gap:8px;flex-wrap:wrap;">
          <button type="button" class="btn btn-outline btn-sm" data-toggle-srv="${srv.id}">
            ${srv.active ? 'Pause Service' : 'Activate Service'}
          </button>
          <button type="button" class="btn btn-coral btn-sm" data-delete-srv="${srv.id}">Delete Service</button>
        </div>
      </div>
    `
    )
    .join('');

  container.querySelectorAll('[data-toggle-srv]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const id = Number(btn.dataset.toggleSrv);
      const srv = latestDb.services.find((s) => s.id === id && s.businessId === business.id && !s.deleted);
      if (srv) {
        srv.active = !srv.active;
        MockBackend.save(latestDb);
        drawServicesGrid(latestDb, business);
        UI.showToast(`Service ${srv.active ? 'activated' : 'paused'}.`);
      }
    });
  });

  container.querySelectorAll('[data-delete-srv]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const latestDb = MockBackend.init();
      const id = Number(btn.dataset.deleteSrv);
      const service = latestDb.services.find(
        (item) => item.id === id && item.businessId === business.id && !item.deleted
      );
      if (!service) {
        UI.showToast('This service is already removed.', 'error');
        drawServicesGrid(latestDb, business);
        return;
      }

      if (!window.confirm(
        `Remove "${service.name}" from your service catalog? Unused open slots will be removed, active waitlist requests will be closed, and existing appointment history will be preserved.`
      )) return;

      const relatedSlotIds = new Set(
        latestDb.slots.filter((slot) => slot.serviceId === id).map((slot) => slot.id)
      );
      const protectedSlotIds = new Set(
        latestDb.bookings
          .filter((booking) => booking.serviceId === id)
          .map((booking) => booking.slotId)
          .concat(latestDb.offers.filter((offer) => offer.serviceId === id).map((offer) => offer.slotId))
      );
      latestDb.slots = latestDb.slots.filter((slot) =>
        !relatedSlotIds.has(slot.id) || slot.status !== 'OPEN' || protectedSlotIds.has(slot.id)
      );

      latestDb.waitlist.forEach((entry) => {
        if (entry.serviceId === id && entry.status === 'WAITING') entry.status = 'CANCELLED';
      });

      const hasHistory = latestDb.bookings.some((booking) => booking.serviceId === id) ||
        latestDb.offers.some((offer) => offer.serviceId === id) ||
        latestDb.waitlist.some((entry) => entry.serviceId === id) ||
        latestDb.slots.some((slot) => slot.serviceId === id);
      if (hasHistory) {
        service.active = false;
        service.deleted = true;
        service.deletedAt = new Date().toISOString();
      } else {
        latestDb.services = latestDb.services.filter((item) => item.id !== id);
      }

      const cloudConfigured = FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      drawServicesGrid(latestDb, business);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Service removed on this device, but the change could not sync to customer portals.', 'error');
      } else {
        UI.showToast('Service removed from your active catalog. Appointment history is preserved.');
      }
    });
  });
}

/* ==========================================================================
4. WAITING-LIST & LIVE OFFERS MONITOR
   ========================================================================== */
function findBookingForRecoveryOffer(db, offer) {
  const linkedBooking = db.bookings.find((booking) => booking.recoveryOfferId === offer.id);
  if (linkedBooking) return linkedBooking;

  return db.bookings.find(
    (booking) =>
      booking.slotId === offer.slotId &&
      booking.customerId === offer.customerId &&
      booking.businessId === offer.businessId &&
      booking.status === 'PENDING_CONFIRMATION'
  ) || db.bookings.find(
    (booking) =>
      booking.slotId === offer.slotId &&
      booking.customerId === offer.customerId &&
      booking.businessId === offer.businessId
  );
}

function renderWaitlistPage(db, business) {
  if (!business) return;

  const waitlistBody = document.getElementById('bizWaitlistBody');
  const offersBody = document.getElementById('bizOffersBody');

  if (waitlistBody) {
    const rows = db.waitlist.filter((w) => w.businessId === business.id);
    waitlistBody.innerHTML = rows.length
      ? rows
          .map((w) => {
            const customer = db.users.find((u) => u.id === w.customerId);
            const service = db.services.find((s) => s.id === w.serviceId);
            return `
              <tr>
                <td><strong>${UI.escapeHtml(customer?.fullName || 'Customer')}</strong></td>
                <td>${UI.escapeHtml(service?.name || 'Service')}</td>
                <td class="mono-num">${w.preferredDate} (${w.timeStart}–${w.timeEnd})</td>
                <td class="mono-num"><strong>${w.priorityScore}%</strong></td>
                <td><span class="badge ${w.status === 'OFFERED' ? 'badge-lime' : 'badge-neutral'}">${w.status}</span></td>
              </tr>
            `;
          })
          .join('')
      : '<tr><td colspan="5" class="empty-state">No patients on your waiting list yet.</td></tr>';
  }

  if (offersBody) {
    const offers = db.offers.filter((o) => o.businessId === business.id);
    offersBody.innerHTML = offers.length
      ? offers
          .map((o) => {
            const customer = db.users.find((u) => u.id === o.customerId);
            const slot = db.slots.find((s) => s.id === o.slotId);
            const service = db.services.find((s) => s.id === o.serviceId);
            const waitlist = db.waitlist.find((w) => w.id === o.waitlistId);
            const booking = findBookingForRecoveryOffer(db, o);
            const patientDetails = booking?.patientDetails || customer || {};
            const patientEmail = patientDetails.email || customer?.email || 'Not provided';
            const patientPhone = patientDetails.phone || customer?.phone || 'Not provided';
            const isAwaitingDoctorResponse = o.status === 'ACCEPTED' && booking &&
              (booking.status === 'PENDING_CONFIRMATION' ||
                (booking.status === 'CONFIRMED' && booking.recovered && !booking.providerConfirmedAt));
            const isDoctorRejected = booking?.status === 'DECLINED';
            const responseStatus = isAwaitingDoctorResponse
              ? 'AWAITING DOCTOR RESPONSE'
              : isDoctorRejected
                ? 'DOCTOR REJECTED'
                : booking?.status === 'CONFIRMED'
                  ? 'CONFIRMED'
                  : o.status;
            return `
              <tr>
                <td><strong>${UI.escapeHtml(customer?.fullName || 'Customer')}</strong></td>
                <td class="mono-num">${slot ? `${slot.slotDate} · ${slot.startTime}` : '—'}</td>
                <td>
                  <strong>${UI.escapeHtml(patientDetails.fullName || customer?.fullName || 'Patient')}</strong>
                  <small class="hospital-team-email">${UI.escapeHtml(patientEmail)}</small>
                  <small class="hospital-team-email">${UI.escapeHtml(patientPhone)}</small>
                </td>
                <td>
                  <strong>${UI.escapeHtml(service?.name || 'Treatment')}</strong>
                  <small class="hospital-team-email">${waitlist?.preferredDate ? `Preferred: ${UI.escapeHtml(waitlist.preferredDate)} · ${UI.escapeHtml(waitlist.timeStart || '')}-${UI.escapeHtml(waitlist.timeEnd || '')}` : 'Accepted recovery slot'}</small>
                  ${slot ? `<small class="hospital-team-email">${UI.escapeHtml(slot.slotDate)} · ${UI.escapeHtml(slot.startTime)}${slot.endTime ? `-${UI.escapeHtml(slot.endTime)}` : ''}</small>` : ''}
                </td>
                <td><span class="badge ${isAwaitingDoctorResponse || isDoctorRejected ? 'badge-coral' : booking?.status === 'CONFIRMED' ? 'badge-lime' : 'badge-neutral'}">${responseStatus}</span></td>
                <td class="mono-num">${o.status === 'PENDING' ? UI.formatCountdown(o.expiresAt) : 'Completed'}</td>
                <td>
                  ${o.status === 'ACCEPTED' ? `
                    <div style="display:flex;align-items:center;gap:8px;flex-wrap:wrap;">
                      <button type="button" class="btn btn-outline btn-sm" data-view-patient-pdf="${o.id}" title="View patient and treatment PDF" aria-label="View patient and treatment PDF">
                        <span aria-hidden="true">PDF</span> View
                      </button>
                      ${isAwaitingDoctorResponse ? `
                        <button type="button" class="btn btn-lime btn-sm" data-accept-patient-response="${o.id}">Accept</button>
                        <button type="button" class="btn btn-coral btn-sm" data-reject-patient-response="${o.id}">Reject</button>
                      ` : `<span class="badge ${isDoctorRejected ? 'badge-neutral' : 'badge-lime'}">${isDoctorRejected ? 'REJECTED' : 'DECIDED'}</span>`}
                    </div>
                  ` : '<span style="color:var(--color-text-muted);font-size:12px;">No action</span>'}
                </td>
              </tr>
            `;
          })
          .join('')
      : '<tr><td colspan="7" class="empty-state">No recovery offers dispatched yet.</td></tr>';

    offersBody.querySelectorAll('[data-view-patient-pdf]').forEach((button) => {
      button.addEventListener('click', () => {
        const offerId = Number(button.dataset.viewPatientPdf);
        const offer = db.offers.find((item) => item.id === offerId);
        if (!offer) return;
        const patient = db.users.find((item) => item.id === offer.customerId);
        const slot = db.slots.find((item) => item.id === offer.slotId);
        const service = db.services.find((item) => item.id === offer.serviceId);
        const waitlist = db.waitlist.find((item) => item.id === offer.waitlistId);
        const booking = findBookingForRecoveryOffer(db, offer);
        const details = booking?.patientDetails || patient || {};
        UI.openPdf({
          reference: `SS-${offer.id}`,
          patientName: details.fullName || patient?.fullName || 'Not provided',
          email: details.email || patient?.email || 'Not provided',
          phone: details.phone || patient?.phone || 'Not provided',
          serviceName: service?.name || 'Not provided',
          preferredDate: waitlist?.preferredDate || 'Not specified',
          preferredTime: waitlist?.timeStart && waitlist?.timeEnd
            ? `${waitlist.timeStart} - ${waitlist.timeEnd}`
            : 'Not specified',
          appointmentDate: slot?.slotDate || 'Not provided',
          appointmentTime: slot
            ? `${slot.startTime || ''}${slot.endTime ? ` - ${slot.endTime}` : ''}`
            : 'Not provided',
          hospitalName: business.name,
          offerStatus: offer.status,
          bookingStatus: booking?.status === 'CONFIRMED' && (booking.providerConfirmedAt || !booking.recovered)
            ? 'CONFIRMED'
            : booking?.status === 'DECLINED'
              ? 'DECLINED BY DOCTOR'
              : 'PENDING CONFIRMATION'
        }, 'Patient Response');
      });
    });

    offersBody.querySelectorAll('[data-accept-patient-response]').forEach((button) => {
      button.addEventListener('click', async () => {
        const offerId = Number(button.dataset.acceptPatientResponse);
        const latestDb = MockBackend.init();
        const offer = latestDb.offers.find((item) =>
          item.id === offerId && item.businessId === business.id && item.status === 'ACCEPTED'
        );
        if (!offer) {
          UI.showToast('This patient response is no longer available.', 'error');
          renderWaitlistPage(latestDb, business);
          return;
        }
        const booking = findBookingForRecoveryOffer(latestDb, offer);
        const isAwaitingResponse = booking && (booking.status === 'PENDING_CONFIRMATION' ||
          (booking.status === 'CONFIRMED' && booking.recovered && !booking.providerConfirmedAt));
        if (!isAwaitingResponse) {
          UI.showToast('This appointment is no longer waiting for a doctor response.', 'error');
          renderWaitlistPage(latestDb, business);
          return;
        }
        const accepted = await UI.confirmDialog({
          title: 'Accept this appointment?',
          message: 'The patient will be notified that the doctor has accepted this appointment.',
          confirmText: 'Accept appointment'
        });
        if (!accepted) return;
        booking.status = 'CONFIRMED';
        booking.providerConfirmed = true;
        booking.providerConfirmedAt = new Date().toISOString();
        booking.providerConfirmedBy = getBusinessPortalUser()?.id || null;
        const acceptedSlot = latestDb.slots.find((slot) => slot.id === offer.slotId);
        if (acceptedSlot) acceptedSlot.status = 'BOOKED';
        latestDb.notifications.push({
          id: Date.now(),
          userId: offer.customerId,
          type: 'BOOKING_CONFIRMED',
          relatedBookingId: booking.id,
          message: `Doctor confirmed your appointment for ${latestDb.slots.find((slot) => slot.id === offer.slotId)?.slotDate || 'the accepted slot'}.`,
          read: false,
          createdAt: new Date().toISOString()
        });
        MockBackend.save(latestDb);
        UI.showToast('Appointment accepted. The patient has been notified.');
        renderWaitlistPage(latestDb, business);
      });
    });

    offersBody.querySelectorAll('[data-reject-patient-response]').forEach((button) => {
      button.addEventListener('click', async () => {
        const offerId = Number(button.dataset.rejectPatientResponse);
        const latestDb = MockBackend.init();
        const offer = latestDb.offers.find((item) =>
          item.id === offerId && item.businessId === business.id && item.status === 'ACCEPTED'
        );
        const booking = offer && findBookingForRecoveryOffer(latestDb, offer);
        const isAwaitingResponse = booking && (booking.status === 'PENDING_CONFIRMATION' ||
          (booking.status === 'CONFIRMED' && booking.recovered && !booking.providerConfirmedAt));
        if (!isAwaitingResponse) {
          UI.showToast('This appointment is no longer waiting for a doctor response.', 'error');
          renderWaitlistPage(latestDb, business);
          return;
        }
        const rejected = await UI.confirmDialog({
          title: 'Reject this appointment?',
          message: 'The patient will be notified, and this appointment slot will reopen.',
          confirmText: 'Reject appointment',
          tone: 'danger'
        });
        if (!rejected) return;
        booking.status = 'DECLINED';
        booking.providerRespondedAt = new Date().toISOString();
        const declinedSlot = latestDb.slots.find((slot) => slot.id === booking.slotId);
        if (declinedSlot) declinedSlot.status = 'OPEN';
        const waitlistEntry = latestDb.waitlist.find((entry) => entry.id === offer.waitlistId);
        if (waitlistEntry) waitlistEntry.status = 'WAITING';
        latestDb.notifications = latestDb.notifications || [];
        latestDb.notifications.push({
          id: Date.now(),
          userId: booking.customerId,
          type: 'BOOKING_DECLINED',
          relatedBookingId: booking.id,
          message: 'The doctor could not accept this appointment. Your request is back on the waiting list.',
          read: false,
          createdAt: new Date().toISOString()
        });
        MockBackend.save(latestDb);
        UI.showToast('Appointment rejected. The patient was notified and the slot reopened.');
        renderWaitlistPage(latestDb, business);
      });
    });
  }
}

/* ==========================================================================
5. BUSINESS PROFILE SETTINGS
   ========================================================================== */
function renderProfilePage(db, business) {
  const form = document.getElementById('bizProfileForm');
  if (!form || !business) return;

  document.getElementById('profBizName').value = business.name;
  document.getElementById('profCategory').value = business.category;
  document.getElementById('profCity').value = business.city;
  document.getElementById('profAddress').value = business.address;
  document.getElementById('profUpiId').value = business.upiId || '';
  document.getElementById('profLicense').value = business.licenseNumber;

  if (!form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      const latestDb = MockBackend.init();
      const targetBiz = latestDb.businesses.find((b) => b.id === business.id);
      if (!targetBiz) return;

      targetBiz.name = document.getElementById('profBizName').value.trim();
      targetBiz.category = document.getElementById('profCategory').value;
      targetBiz.city = document.getElementById('profCity').value.trim();
      targetBiz.address = document.getElementById('profAddress').value.trim();
      targetBiz.upiId = document.getElementById('profUpiId').value.trim();
      const cloudConfigured = FirebaseBridge.init();
      const cloudSaved = await MockBackend.save(latestDb);
      if (cloudConfigured && !cloudSaved) {
        UI.showToast('Profile saved in this browser, but could not sync to other devices. Check your connection and try again.', 'error');
      } else if (cloudConfigured) {
        UI.showToast('Business profile updated and synced to patient and admin portals.');
      } else {
        UI.showToast('Business profile updated in this browser. Cloud sync is unavailable.', 'error');
      }
    });
  }
}

function renderSlotStatusBadge(status) {
  const map = {
    OPEN: '<span class="badge badge-neutral">OPEN</span>',
    PENDING_CONFIRMATION: '<span class="badge badge-coral"><span class="status-dot"></span>AWAITING CONFIRMATION</span>',
    BOOKED: '<span class="badge badge-navy">BOOKED</span>',
    RECOVERING: '<span class="badge badge-coral"><span class="status-dot"></span>RECOVERING</span>',
    RECOVERED: '<span class="badge badge-lime"><span class="status-dot"></span>RECOVERED</span>'
  };
  return map[status] || `<span class="badge badge-neutral">${status}</span>`;
}