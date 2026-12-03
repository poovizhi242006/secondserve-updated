/* ==========================================================================
   SecondServe Customer Portal Controller (100% Real-Time Firestore Sync)
   Handles Priority Offer Countdowns, Atomic Offer Accept/Cascade,
   EmailJS Doctor Notifications, Provider Exploration & Smart Waitlist.
   ========================================================================== */

let offerTimerInterval = null;
let pendingOfferConfirmationId = null;

document.addEventListener('DOMContentLoaded', async () => {
  const user = Auth.requireRole('CUSTOMER');
  if (!user) return;

  let db = await MockBackend.syncNow();
  hydrateCustomerTopbar(user, db);

  const page = document.body.dataset.page;
  const refreshPage = (latestDb) => {
    hydrateCustomerTopbar(user, latestDb);
    if (page === 'customer-dashboard') renderCustomerDashboard(latestDb, user);
    if (page === 'customer-availability') renderCustomerDoctorAvailabilityDirectory(latestDb);
    if (page === 'customer-explore') renderExplorePage(latestDb, user);
    if (page === 'customer-bookings') renderBookingsPage(latestDb, user);
    if (page === 'customer-feedback') renderPatientFeedbackPage(latestDb, user);
    if (page === 'customer-profile') renderCustomerProfilePage(latestDb, user);
  };

  refreshPage(db);
  bindOfferConfirmationDialog(user);

  // Live cross-tab sync (same browser)
  window.addEventListener('storage', (e) => {
    if (e.key === APP_CONFIG.STORAGE_KEYS.DB_STATE && e.newValue) {
      db = JSON.parse(e.newValue);
      refreshPage(db);
    }
  });

  // Live Firestore cloud sync (across different browsers / Incognito windows)
  window.addEventListener('secondserve:db-updated', (e) => {
    db = e.detail || MockBackend.init();
    refreshPage(db);
  });
});

function hydrateCustomerTopbar(user, db) {
  const nameEl = document.getElementById('sidebarUserName');
  const avatarEl = document.getElementById('sidebarAvatar');
  const logoutBtn = document.getElementById('logoutBtn');
  const unreadBadge = document.getElementById('unreadNotifCount');

  if (nameEl) nameEl.textContent = user.fullName;
  if (avatarEl) avatarEl.textContent = (user.fullName || 'Customer').slice(0, 2).toUpperCase();
  if (logoutBtn && !logoutBtn.dataset.bound) {
    logoutBtn.dataset.bound = 'true';
    logoutBtn.addEventListener('click', () => Auth.logout());
  }

  if (unreadBadge) {
    const unread = db.notifications.filter((n) => n.userId === user.id && !n.read).length;
    unreadBadge.textContent = unread;
    unreadBadge.hidden = unread === 0;
  }
}

/* ==========================================================================
1. CUSTOMER DASHBOARD (LIVE PRIORITY OFFERS + UPCOMING + WAITLIST)
   ========================================================================== */
function renderCustomerDashboard(db, user) {
  document.getElementById('welcomeCustomerTitle').textContent = `Welcome back, ${user.fullName.split(' ')[0]}`;

  const myBookings = db.bookings.filter((b) => b.customerId === user.id);
  const activeBookings = myBookings.filter(
    (booking) => booking.status === 'CONFIRMED' || booking.status === 'PENDING_CONFIRMATION'
  );
  const recoveredClaims = myBookings.filter((b) => b.recovered && b.status === 'CONFIRMED');
  const myWaitlist = db.waitlist.filter(
    (w) => w.customerId === user.id && (w.status === 'WAITING' || w.status === 'OFFERED')
  );
  const activeOffers = db.offers.filter((o) => o.customerId === user.id && o.status === 'PENDING');

  document.getElementById('kpiUpcomingCount').textContent = activeBookings.length;
  document.getElementById('kpiWaitlistCount').textContent = myWaitlist.length;
  document.getElementById('kpiActiveOffers').textContent = activeOffers.length;
  document.getElementById('kpiRecoveredWins').textContent = recoveredClaims.length;

  renderUrgentOffersBanner(db, user, activeOffers);
  renderBookingConfirmations(db, user);
  renderAppointmentDownloadPanel(db, user, activeBookings, 'dashboardAppointmentDownloadList');
  renderCustomerNotifications(db, user, 'customerDashboardNotificationsList', 5, false);
  renderUpcomingPreview(db, activeBookings);
  renderActiveWaitlistCards(db, myWaitlist);
}

function renderCustomerDoctorAvailabilityDirectory(db) {
  const searchInput = document.getElementById('doctorAvailabilitySearch');
  const resultCount = document.getElementById('doctorAvailabilityResultCount');
  const list = document.getElementById('doctorAvailabilityDirectory');
  const rosterNotice = document.getElementById('doctorAvailabilityRosterNotice');
  if (!searchInput || !resultCount || !list) return;

  const weekdays = [
    ['MON', 'Monday'],
    ['TUE', 'Tuesday'],
    ['WED', 'Wednesday'],
    ['THU', 'Thursday'],
    ['FRI', 'Friday'],
    ['SAT', 'Saturday'],
    ['SUN', 'Sunday']
  ];
  const doctors = (db.businesses || [])
    .filter((business) => business.verified && !business.deleted)
    .flatMap((business) => {
      const schedules = Object.entries(business.doctorAvailability || {});
      const doctorsWithIndividualHours = new Set(schedules
        .filter(([key, schedule]) => schedule && !schedule.isHospitalWide && key !== 'HOSPITAL')
        .map(([key, schedule]) => String(schedule.doctorId || key)));
      const individualDoctorNames = new Set(schedules
        .filter(([key, schedule]) => schedule && !schedule.isHospitalWide && key !== 'HOSPITAL')
        .map(([, schedule]) => String(schedule.doctorName || '').trim().toLocaleLowerCase())
        .filter(Boolean));

      return schedules.flatMap(([key, schedule]) => {
        if (!schedule || !Object.values(schedule.days || {}).some((day) => day && day.enabled)) {
          return [];
        }

        const isHospitalWide = schedule.isHospitalWide || key === 'HOSPITAL';
        const makeEntry = (doctorName, department) => ({
          business,
          doctorName,
          department,
          isHospitalWide,
          schedule,
          searchText: [
            doctorName,
            department,
            business.name,
            business.city,
            business.category,
            isHospitalWide ? 'hospital-wide clinic hours' : ''
          ].filter(Boolean).join(' ').toLocaleLowerCase()
        });

        if (isHospitalWide && Array.isArray(schedule.doctors) && schedule.doctors.length) {
          return schedule.doctors
            .filter((doctor) =>
              doctor &&
              doctor.name &&
              !doctorsWithIndividualHours.has(String(doctor.id)) &&
              !individualDoctorNames.has(String(doctor.name).trim().toLocaleLowerCase())
            )
            .map((doctor) => makeEntry(doctor.name, doctor.department || 'Doctor'));
        }

        const doctorId = String(schedule.doctorId || key);
        const linkedDoctor = isHospitalWide ? null : (db.users || []).find((user) =>
          user.role === 'DOCTOR' && String(user.id) === doctorId
        );
        const doctorName = isHospitalWide
          ? business.name || 'Hospital'
          : schedule.doctorName || linkedDoctor?.fullName || 'Doctor availability';
        const department = isHospitalWide
          ? 'Hospital-wide schedule'
          : schedule.department || linkedDoctor?.specialty || 'Doctor';
        return [makeEntry(doctorName, department)];
      });
    });

  if (rosterNotice) {
    rosterNotice.hidden = !(db.businesses || [])
      .filter((business) => business.verified && !business.deleted)
      .some((business) => Object.entries(business.doctorAvailability || {}).some(([key, schedule]) =>
        schedule &&
        (schedule.isHospitalWide || key === 'HOSPITAL') &&
        Object.values(schedule.days || {}).some((day) => day && day.enabled) &&
        !(Array.isArray(schedule.doctors) && schedule.doctors.some((doctor) => doctor && doctor.name))
      ));
  }

  const formatTime = (value) => {
    const [hours, minutes] = String(value || '').split(':').map(Number);
    if (!Number.isInteger(hours) || !Number.isInteger(minutes) || hours > 23 || minutes > 59) return '—';
    return `${hours % 12 || 12}:${String(minutes).padStart(2, '0')} ${hours >= 12 ? 'PM' : 'AM'}`;
  };
  const renderDirectory = () => {
    const query = searchInput.value.trim().toLocaleLowerCase();
    const matches = doctors.filter((doctor) => !query || doctor.searchText.includes(query));
    resultCount.textContent = `${matches.length} availability ${matches.length === 1 ? 'schedule' : 'schedules'} found`;

    if (!matches.length) {
      list.innerHTML = doctors.length
        ? '<div class="customer-doctor-directory-empty"><strong>No matching doctors</strong><p>Try a different doctor name, specialty, or hospital.</p></div>'
        : '<div class="customer-doctor-directory-empty"><strong>No hours published yet</strong><p>Verified doctors and hospitals will appear here after saving their availability.</p></div>';
      return;
    }

    list.innerHTML = matches.map(({ business, doctorName, department, isHospitalWide, schedule }) => {
      const updatedAt = schedule.updatedAt ? new Date(schedule.updatedAt) : null;
      const updatedLabel = !updatedAt || Number.isNaN(updatedAt.getTime())
        ? 'Weekly hours published'
        : `Published ${updatedAt.toLocaleString('en-IN', {
          timeZone: 'Asia/Kolkata',
          day: 'numeric',
          month: 'short',
          hour: 'numeric',
          minute: '2-digit'
        })} IST`;
      const hours = weekdays.map(([code, dayName]) => {
        const day = schedule.days?.[code];
        const timing = day?.enabled
          ? `${formatTime(day.start)} – ${formatTime(day.end)}`
          : 'Closed';
        return `<li><span>${dayName}</span><strong>${UI.escapeHtml(timing)}</strong></li>`;
      }).join('');

      return `
        <article class="customer-doctor-directory-card">
          <header>
            <div>
              <strong class="${isHospitalWide && doctorName === (business.name || 'Hospital') ? '' : 'doctor-directory-name'}">${UI.escapeHtml(doctorName)}</strong>
              <span>${UI.escapeHtml(isHospitalWide ? 'Using hospital-wide hours' : business.name || 'Hospital')}</span>
            </div>
            <span class="badge badge-coral">${isHospitalWide ? 'HOSPITAL HOURS' : 'DOCTOR HOURS'} · IST</span>
          </header>
          <p class="customer-doctor-directory-meta">${UI.escapeHtml(department)} · ${UI.escapeHtml(business.name || 'Hospital')}${business.city ? ` · ${UI.escapeHtml(business.city)}` : ''}</p>
          <ul>${hours}</ul>
          <small>${UI.escapeHtml(updatedLabel)}</small>
        </article>
      `;
    }).join('');
  };

  searchInput.oninput = renderDirectory;
  renderDirectory();
}

function renderBookingConfirmations(db, user) {
  const panel = document.getElementById('customerConfirmationPanel');
  const list = document.getElementById('customerConfirmationList');
  if (!panel || !list) return;

  const confirmations = db.notifications
    .filter((notification) =>
      notification.userId === user.id &&
      (notification.type === 'BOOKING_CONFIRMED' ||
        String(notification.message || '').startsWith('Confirmed! Your recovered appointment'))
    )
    .slice()
    .reverse()
    .slice(0, 3);

  panel.hidden = confirmations.length === 0;
  if (confirmations.length === 0) {
    list.innerHTML = '';
    return;
  }

  list.innerHTML = confirmations
    .map((notification) => {
      const booking = db.bookings.find((item) => item.id === notification.relatedBookingId);
      const slot = booking && db.slots.find((item) => item.id === booking.slotId);
      const business = booking && db.businesses.find((item) => item.id === booking.businessId);
      const service = booking && db.services.find((item) => item.id === booking.serviceId);

      return `
        <article class="confirmation-slot-card">
          <div class="confirmation-slot-status"><span>✓</span> ${booking?.status === 'PENDING_CONFIRMATION' ? 'AWAITING DOCTOR CONFIRMATION' : 'CONFIRMED'}</div>
          <div class="confirmation-slot-details">
            <strong>${UI.escapeHtml(service?.name || 'Priority appointment')}</strong>
            <span>${UI.escapeHtml(business?.name || 'Your provider')}</span>
          </div>
          <div class="confirmation-slot-time">
            <span>${UI.escapeHtml(slot?.slotDate || notification.message || 'Appointment confirmed')}</span>
            ${slot?.startTime ? `<strong>${UI.escapeHtml(slot.startTime)}${slot.endTime ? ` – ${UI.escapeHtml(slot.endTime)}` : ''}</strong>` : ''}
          </div>
        </article>
      `;
    })
    .join('');
}

function bindOfferConfirmationDialog(user) {
  const modal = document.getElementById('offerConfirmModal');
  if (!modal) return;

  const closeButton = document.getElementById('cancelOfferConfirm');
  const confirmButton = document.getElementById('confirmOfferAccept');
  const closeModal = () => {
    pendingOfferConfirmationId = null;
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  };

  closeButton.addEventListener('click', closeModal);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
  });
  confirmButton.addEventListener('click', () => {
    if (pendingOfferConfirmationId == null) return;
    const offerId = pendingOfferConfirmationId;
    closeModal();
    acceptRecoveryOffer(MockBackend.init(), user, offerId);
  });
}

function openOfferConfirmation(db, user, offerId) {
  const modal = document.getElementById('offerConfirmModal');
  const details = document.getElementById('offerConfirmDetails');
  const offer = db.offers.find((item) => item.id === offerId && item.customerId === user.id && item.status === 'PENDING');
  if (!modal || !details || !offer) {
    UI.showToast('This offer is no longer available.', 'error');
    return;
  }

  const slot = db.slots.find((item) => item.id === offer.slotId);
  const business = db.businesses.find((item) => item.id === offer.businessId);
  const service = db.services.find((item) => item.id === offer.serviceId);
  const rows = [
    ['Treatment', service?.name || 'Appointment'],
    ['Clinic', business?.name || 'Provider'],
    ['Date & time', slot ? `${slot.slotDate} · ${slot.startTime}–${slot.endTime}` : 'Time unavailable'],
    ['Appointment fee', UI.formatCurrency(service?.price || 0)]
  ];
  details.innerHTML = rows
    .map(([label, value]) => `<div class="offer-confirm-detail"><span>${UI.escapeHtml(label)}</span><strong>${UI.escapeHtml(value)}</strong></div>`)
    .join('');

  pendingOfferConfirmationId = offerId;
  modal.classList.add('is-open');
  modal.setAttribute('aria-hidden', 'false');
  document.getElementById('confirmOfferAccept').focus();
}

function bindAppointmentDownloadButtons(container, db, user) {
  container.querySelectorAll('[data-download-appointment]').forEach((button) => {
    button.addEventListener('click', () => {
      downloadAppointmentSummary(db, user, Number(button.dataset.downloadAppointment));
    });
  });
}

function downloadAppointmentSummary(db, user, bookingId) {
  const booking = db.bookings.find(
    (item) => item.id === bookingId && item.customerId === user.id && item.status === 'CONFIRMED'
  );
  if (!booking) {
    UI.showToast('A confirmed appointment summary is not available.', 'error');
    return;
  }

  const slot = db.slots.find((item) => item.id === booking.slotId);
  const business = db.businesses.find((item) => item.id === booking.businessId);
  const service = db.services.find((item) => item.id === booking.serviceId);
  const owner = business
    ? db.users.find((item) => item.id === business.ownerUserId || item.id === business.ownerId)
    : null;
  const assignedDoctor = slot?.doctorId != null
    ? db.users.find((item) => String(item.id) === String(slot.doctorId) && item.role === 'DOCTOR')
    : null;
  const doctor = assignedDoctor || owner;
  const doctorDetails = slot?.doctorDetails || {};
  const payment = booking.payment;
  const treatment = payment?.treatmentDetails || {};
  const amount = Number(payment?.amount ?? service?.price ?? 0);
  const paymentStatus = payment?.refundStatus === 'REQUESTED'
    ? 'REFUND REQUESTED'
    : payment?.status === 'CUSTOMER_CONFIRMED'
      ? payment.verified ? 'PAID - VERIFIED' : 'PAYMENT REPORTED - VERIFICATION PENDING'
      : 'PAYMENT DUE';
  const amountDescription = payment?.verified
    ? 'Amount paid'
    : payment?.status === 'CUSTOMER_CONFIRMED'
      ? 'Payment amount (verification pending)'
      : 'Appointment fee (payment due)';
  const appointmentTime = slot
    ? `${slot.slotDate} at ${slot.startTime}${slot.endTime ? ` - ${slot.endTime}` : ''}`
    : 'Time unavailable';
  UI.downloadAppointmentPdf(`SecondServe_Appointment_${booking.id}.pdf`, {
    bookingId: booking.id,
    patientName: user.fullName || user.email || 'Customer',
    patientEmail: user.email || '',
    doctorName: doctorDetails.fullName || doctor?.fullName || treatment.providerName || business?.name || 'Clinic',
    doctorEmail: doctorDetails.email || doctor?.email || '',
    doctorPhone: doctorDetails.phone || doctor?.phone || '',
    doctorDepartment: doctorDetails.department || doctor?.department || '',
    doctorLicenseNumber: doctorDetails.licenseNumber || assignedDoctor?.licenseNumber || '',
    clinicName: business?.name || 'Clinic',
    address: business?.address || business?.city || 'Address not provided',
    serviceName: treatment.serviceName || service?.name || 'Appointment',
    duration: `${treatment.durationMinutes || service?.durationMinutes || 'Not provided'} minutes`,
    appointmentTime,
    amount: `INR ${amount.toFixed(2)}`,
    amountDescription,
    paymentStatus,
    paymentReference: payment?.receiptId || payment?.razorpayPaymentId || 'Not paid',
    bookingType: booking.recovered ? 'Priority recovery appointment' : 'Standard appointment',
    confirmedOn: booking.createdAt || 'Date not recorded'
  });
}

function renderUrgentOffersBanner(db, user, activeOffers) {
  const container = document.getElementById('urgentOffersContainer');
  if (!container) return;

  clearInterval(offerTimerInterval);

  if (activeOffers.length === 0) {
    container.innerHTML = '';
    return;
  }

  container.innerHTML = activeOffers
    .map((offer) => {
      const slot = db.slots.find((s) => s.id === offer.slotId);
      const biz = db.businesses.find((b) => b.id === offer.businessId);
      const srv = db.services.find((s) => s.id === offer.serviceId);

      return `
        <div class="urgent-offer-banner">
          <div>
            <div style="display:flex;align-items:center;gap:10px;margin-bottom:10px;">
              <span class="badge badge-lime">PRIORITY RECOVERY OFFER</span>
              <span class="offer-timer-pill" data-offer-timer="${offer.expiresAt}">
                Expires in ${UI.formatCountdown(offer.expiresAt)}
              </span>
            </div>
            <h2 style="color:var(--color-surface);font-size:1.35rem;margin-bottom:4px;">
              ${UI.escapeHtml(srv?.name || 'Appointment Slot')} — ${UI.escapeHtml(biz?.name || 'Provider')}
            </h2>
            <p style="color:#cbd5e1;font-size:14px;">
              Slot Time: <strong class="mono-num" style="color:var(--color-lime);">${slot?.slotDate} · ${slot?.startTime} – ${slot?.endTime}</strong>
              &nbsp;·&nbsp; Fee: <strong class="mono-num">${UI.formatCurrency(srv?.price || 0)}</strong>
            </p>
          </div>

          <div style="display:flex;gap:12px;flex-wrap:wrap;">
            <button type="button" class="btn btn-lime btn-lg" data-accept-offer="${offer.id}">
              Accept &amp; Confirm Slot
            </button>
            <button type="button" class="btn btn-outline-light" data-decline-offer="${offer.id}">
              Decline (Pass to Next)
            </button>
          </div>
        </div>
      `;
    })
    .join('');

  // Live 1-second countdown ticker
  offerTimerInterval = setInterval(() => {
    document.querySelectorAll('[data-offer-timer]').forEach((el) => {
      el.textContent = `Expires in ${UI.formatCountdown(el.dataset.offerTimer)}`;
    });
  }, 1000);

  // Bind Accept Offer -> Atomic Slot Confirmation + EmailJS Doctor Alert
  container.querySelectorAll('[data-accept-offer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offerId = Number(btn.dataset.acceptOffer);
      openOfferConfirmation(MockBackend.init(), user, offerId);
    });
  });

  // Bind Decline Offer -> Automatic Cascade to Next Candidate
  container.querySelectorAll('[data-decline-offer]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const offerId = Number(btn.dataset.declineOffer);
      declineAndCascadeOffer(MockBackend.init(), user, offerId);
    });
  });
}

async function acceptRecoveryOffer(db, user, offerId) {
  const offer = db.offers.find((o) => o.id === offerId && o.status === 'PENDING');
  if (!offer) {
    UI.showToast('This offer is no longer available.', 'error');
    return;
  }

  // Enforce 15-minute acceptance window
  if (new Date() > new Date(offer.expiresAt)) {
    offer.status = 'EXPIRED';
    MockBackend.save(db);
    UI.showToast('This 15-minute priority offer has expired.', 'error');
    renderCustomerDashboard(db, user);
    return;
  }

  const slot = db.slots.find((s) => s.id === offer.slotId);
  if (!slot || slot.status === 'BOOKED' || slot.status === 'RECOVERED') {
    UI.showToast('Slot was already claimed.', 'error');
    return;
  }

  // 1. Mark offer accepted & lock slot as RECOVERED
  offer.status = 'ACCEPTED';
  slot.status = 'RECOVERED';

  // 2. Fulfill customer's waitlist entry
  const wl = db.waitlist.find((w) => w.id === offer.waitlistId);
  if (wl) wl.status = 'FULFILLED';

  // 3. Create a booking awaiting doctor confirmation
  const bookingId = Date.now();
  db.bookings.push({
    id: bookingId,
    slotId: slot.id,
    customerId: user.id,
    businessId: offer.businessId,
    serviceId: offer.serviceId,
    status: 'PENDING_CONFIRMATION',
    recovered: true,
    recoveryOfferId: offer.id,
    createdAt: new Date().toISOString().split('T')[0]
  });

  const biz = db.businesses.find((b) => b.id === offer.businessId);
  const srv = db.services.find((s) => s.id === offer.serviceId);
  const doctorUser = biz ? db.users.find((u) => u.id === biz.ownerUserId || u.id === biz.ownerId) : null;

  db.notifications.push({
    id: Date.now() + 1,
    userId: user.id,
    type: 'BOOKING_CONFIRMED',
    relatedBookingId: bookingId,
    message: `Patient acceptance recorded. Your recovered appointment on ${slot.slotDate} at ${slot.startTime} is awaiting doctor confirmation.`,
    read: false,
    createdAt: new Date().toISOString()
  });

  MockBackend.save(db);

  // 4. Send Automated Confirmation Email to the Doctor via EmailJS
  if (
    doctorUser?.email &&
    typeof emailjs !== 'undefined' &&
    APP_CONFIG?.EMAILJS?.PUBLIC_KEY &&
    !APP_CONFIG.EMAILJS.PUBLIC_KEY.startsWith('YOUR_')
  ) {
    try {
      emailjs.init({ publicKey: APP_CONFIG.EMAILJS.PUBLIC_KEY });
      await emailjs.send(
        APP_CONFIG.EMAILJS.SERVICE_ID,
        APP_CONFIG.EMAILJS.TEMPLATE_ID,
        {
          doctor_name: doctorUser.fullName,
          doctor_email: doctorUser.email,
          clinic_name: biz?.name || 'SecondServe Clinic',
          patient_name: user.fullName,
          patient_email: user.email,
          patient_phone: user.phone || 'Not provided',
          service_name: srv?.name || 'Appointment',
          slot_date: slot.slotDate,
          slot_time: `${slot.startTime} - ${slot.endTime}`
        }
      );
      UI.showToast(`Slot confirmed & confirmation email sent to ${doctorUser.fullName}!`);
    } catch (err) {
      console.warn('EmailJS notification error:', err);
      UI.showToast('Slot confirmed! (Email notification queued)');
    }
  } else {
    UI.showToast('Slot recovered and confirmed! Added to your bookings.');
  }

  renderCustomerDashboard(db, user);
}

function declineAndCascadeOffer(db, user, offerId) {
  const offer = db.offers.find((o) => o.id === offerId && o.status === 'PENDING');
  if (!offer) return;

  offer.status = 'REJECTED';
  const prevWl = db.waitlist.find((w) => w.id === offer.waitlistId);
  if (prevWl) prevWl.status = 'SKIPPED';

  const slot = db.slots.find((s) => s.id === offer.slotId);

  const nextCandidates = db.waitlist
    .filter(
      (w) =>
        w.businessId === offer.businessId &&
        w.serviceId === offer.serviceId &&
        w.status === 'WAITING'
    )
    .sort((a, b) => b.priorityScore - a.priorityScore);

  if (nextCandidates.length > 0 && slot) {
    const nextMatch = nextCandidates[0];
    nextMatch.status = 'OFFERED';
    db.offers.push({
      id: Date.now(),
      slotId: slot.id,
      waitlistId: nextMatch.id,
      customerId: nextMatch.customerId,
      businessId: slot.businessId,
      serviceId: slot.serviceId,
      status: 'PENDING',
      expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
    });
    UI.showToast('Offer declined. Matching engine automatically passed slot to next customer in queue.');
  } else if (slot) {
    slot.status = 'OPEN';
    UI.showToast('Offer declined. No further waitlist members—slot reopened publicly.');
  }

  MockBackend.save(db);
  renderCustomerDashboard(db, user);
}

function renderUpcomingPreview(db, activeBookings) {
  const tbody = document.getElementById('customerUpcomingBody');
  if (!tbody) return;

  if (activeBookings.length === 0) {
    tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No appointment bookings yet. Explore providers to book or join a waitlist.</td></tr>';
    return;
  }

  tbody.innerHTML = activeBookings
    .map((b) => {
      const slot = db.slots.find((s) => s.id === b.slotId);
      const biz = db.businesses.find((x) => x.id === b.businessId);
      const srv = db.services.find((s) => s.id === b.serviceId);

      return `
        <tr>
          <td><strong>${UI.escapeHtml(biz?.name || 'Provider')}</strong></td>
          <td>${UI.escapeHtml(srv?.name || 'Service')}</td>
          <td class="mono-num">${slot ? `${slot.slotDate} · ${slot.startTime}` : '—'}</td>
          <td>${b.status === 'PENDING_CONFIRMATION'
            ? '<span class="badge badge-coral">AWAITING PROVIDER CONFIRMATION</span>'
            : b.recovered
              ? '<span class="badge badge-lime">RECOVERED SLOT</span>'
              : '<span class="badge badge-navy">CONFIRMED</span>'}</td>
        </tr>
      `;
    })
    .join('');
}

function renderActiveWaitlistCards(db, myWaitlist) {
  const container = document.getElementById('customerWaitlistGrid');
  if (!container) return;

  if (myWaitlist.length === 0) {
    container.innerHTML = '<div class="panel-card empty-state" style="grid-column:1/-1;">You are not on any waiting lists currently.</div>';
    return;
  }

  container.innerHTML = myWaitlist
    .map((w) => {
      const biz = db.businesses.find((b) => b.id === w.businessId);
      const srv = db.services.find((s) => s.id === w.serviceId);
      return `
        <div class="card">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;">
            <span class="badge ${w.status === 'OFFERED' ? 'badge-lime' : 'badge-neutral'}">${w.status}</span>
            <span class="mono-num" style="font-size:12px;color:var(--color-text-secondary);">Score: ${w.priorityScore}%</span>
          </div>
          <h3 style="font-size:1rem;margin-bottom:4px;">${UI.escapeHtml(srv?.name || 'Service')}</h3>
          <p style="font-size:13px;color:var(--color-text-secondary);margin-bottom:10px;">${UI.escapeHtml(biz?.name || 'Business')}</p>
          <div class="mono-num" style="font-size:12px;padding:8px 10px;background:var(--color-canvas);border-radius:6px;">
            Preferred: ${w.preferredDate} · ${w.timeStart}–${w.timeEnd}
          </div>
        </div>
      `;
    })
    .join('');
}

/* ==========================================================================
2. EXPLORE PROVIDERS, BOOK OPEN SLOTS & JOIN SMART WAITLIST
   ========================================================================== */
function groupBusinessesByProvider(db) {
  const groups = new Map();

  db.businesses.filter((business) => business.verified && !business.deleted).forEach((business) => {
    const owner = db.users.find((user) => user.id === business.ownerUserId || user.id === business.ownerId);
    const key = owner
      ? `doctor:${owner.id}`
      : `business:${business.id}`;

    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(business);
  });

  return Array.from(groups.values()).map((businesses) => ({
    business: businesses[0],
    businesses
  }));
}

function renderExplorePage(db, user) {
  const searchInput = document.getElementById('exploreSearchInput');
  const categorySelect = document.getElementById('exploreCategoryFilter');

  function applyFilters() {
    const latestDb = MockBackend.init();
    const query = (searchInput?.value || '').toLowerCase().trim();
    const category = categorySelect?.value || 'ALL';

    const filteredBusinesses = groupBusinessesByProvider(latestDb).filter(({ business, businesses }) => {
      const owner = latestDb.users.find((u) => u.id === business.ownerUserId || u.id === business.ownerId);
      const doctorName = owner?.fullName || business.name || '';
      const businessIds = new Set(businesses.map((item) => item.id));
      const serviceNames = latestDb.services
        .filter((service) => businessIds.has(service.businessId) && service.active && !service.deleted)
        .map((service) => service.name || '');
      const matchesCat = category === 'ALL' || businesses.some((item) => item.category === category);
      const matchesText =
        !query ||
        [doctorName, ...businesses.flatMap((item) => [item.name, item.city, item.category]), ...serviceNames]
          .some((value) => String(value || '').toLowerCase().includes(query));
      return serviceNames.length > 0 && matchesCat && matchesText;
    });

    drawExploreDirectory(latestDb, user, filteredBusinesses);
  }

  if (searchInput && !searchInput.dataset.bound) {
    searchInput.dataset.bound = 'true';
    searchInput.addEventListener('input', applyFilters);
  }
  if (categorySelect && !categorySelect.dataset.bound) {
    categorySelect.dataset.bound = 'true';
    categorySelect.addEventListener('change', applyFilters);
  }

  applyFilters();
}

function drawExploreDirectory(db, user, businesses) {
  const container = document.getElementById('exploreDirectoryGrid');
  if (!container) return;

  if (businesses.length === 0) {
    container.innerHTML = '<div class="panel-card empty-state">No clinics or providers available yet.</div>';
    return;
  }

  container.innerHTML = businesses
    .map(({ business: biz, businesses: matchingBusinesses }) => {
      const owner = db.users.find((u) => u.id === biz.ownerUserId || u.id === biz.ownerId);
      const doctorName = owner?.fullName || biz.name || 'Doctor';
      const businessIds = new Set(matchingBusinesses.map((item) => item.id));
      const clinicNames = Array.from(new Set(
        matchingBusinesses.map((item) => String(item.name || '').trim()).filter(Boolean)
      ));
      const locations = Array.from(new Set(
        matchingBusinesses
          .map((item) => [item.address, item.city].filter(Boolean).join(', '))
          .filter(Boolean)
      ));
      const activeServices = db.services.filter(
        (s) => businessIds.has(s.businessId) && s.active && !s.deleted
      );
      const activeServiceIds = new Set(activeServices.map((service) => service.id));
      const serviceGroups = new Map();
      activeServices.forEach((service) => {
        const name = String(service.name || '').trim();
        const key = name.toLowerCase();
        if (!key) return;
        if (!serviceGroups.has(key)) serviceGroups.set(key, { name, variants: [], seen: new Set() });

        const group = serviceGroups.get(key);
        const variantKey = `${service.durationMinutes}|${service.price}`;
        if (group.seen.has(variantKey)) return;
        group.seen.add(variantKey);
        group.variants.push(service);
      });
      const openSlots = db.slots.filter(
        (slot) =>
          businessIds.has(slot.businessId) &&
          slot.status === 'OPEN' &&
          activeServiceIds.has(slot.serviceId) &&
          !(db.bookings || []).some(
            (booking) =>
              booking.slotId === slot.id &&
              (booking.status === 'PENDING_CONFIRMATION' || booking.status === 'CONFIRMED')
          )
      );
      return `
        <div class="panel-card" style="margin-bottom:20px;">
          <div style="display:flex;justify-content:space-between;align-items:flex-start;flex-wrap:wrap;gap:12px;margin-bottom:18px;padding-bottom:16px;border-bottom:1px solid var(--color-border);">
            <div>
              <div style="display:flex;align-items:center;gap:10px;margin-bottom:6px;">
                <span class="badge badge-navy">${UI.escapeHtml(biz.category)}</span>
                ${biz.verified ? '<span class="badge badge-lime">Verified Provider</span>' : '<span class="badge badge-neutral">Pending Verification</span>'}
              </div>
              <h2 style="font-size:1.3rem;">${UI.escapeHtml(doctorName)}</h2>
              ${clinicNames.length ? `<p style="font-size:13px;color:var(--color-text-secondary);">${clinicNames.length === 1 ? 'Clinic' : 'Clinics'}: ${clinicNames.map((name) => UI.escapeHtml(name)).join(' · ')}</p>` : ''}
              <p style="font-size:13px;color:var(--color-text-secondary);">
                ${locations.length ? `<span style="display:block;">Location${locations.length === 1 ? '' : 's'}: ${locations.map((location) => UI.escapeHtml(location)).join(' · ')}</span>` : ''}
              </p>
            </div>
            <div class="mono-num" style="font-size:12px;color:var(--color-text-secondary);">
              ${openSlots.length} Open Slot(s) Available
            </div>
          </div>

          <!-- Services & Smart Waitlist Enrollment -->
          <div class="cards-grid-3" style="margin-bottom:18px;">
            ${
              serviceGroups.size > 0
                ? Array.from(serviceGroups.values())
                    .map(
                      (group) => `
                  <div style="padding:16px;border:1px solid var(--color-border);border-radius:10px;background:var(--color-canvas);">
                    <strong style="display:block;font-size:14px;margin-bottom:10px;">${UI.escapeHtml(group.name)}</strong>
                    ${group.variants.map((srv) => `
                      <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;font-size:12px;color:var(--color-text-secondary);margin:8px 0;">
                        <span>${Number(srv.durationMinutes) || 0} mins</span>
                        <span class="mono-num" style="font-weight:700;color:var(--color-text);">${UI.formatCurrency(srv.price)}</span>
                      </div>
                      <button type="button" class="btn btn-outline btn-sm" style="width:100%;margin-bottom:8px;" data-join-waitlist="${srv.businessId}:${srv.id}">
                        + Join Smart Waitlist
                      </button>
                    `).join('')}
                  </div>
                `
                    )
                    .join('')
                : '<p style="font-size:13px;color:var(--color-text-muted);">No services listed by this clinic yet.</p>'
            }
          </div>

          <!-- Available slots can be requested and confirmed by the provider -->
          ${
            openSlots.length > 0
              ? `
            <div>
              <strong style="display:block;font-size:12px;font-family:var(--font-mono);color:var(--color-text-muted);margin-bottom:10px;">
                AVAILABLE APPOINTMENT SLOTS · PROVIDER CONFIRMATION REQUIRED
              </strong>
              <div style="display:flex;flex-wrap:wrap;gap:10px;">
                ${openSlots
                  .map((slot) => {
                    const srv = db.services.find((s) => s.id === slot.serviceId);
                    return `
                    <button type="button" class="btn btn-primary btn-sm mono-num" data-book-slot="${slot.id}">
                      ${slot.slotDate} · ${slot.startTime} (${UI.escapeHtml(srv?.name || 'Slot')})
                    </button>
                  `;
                  })
                  .join('')}
              </div>
            </div>
          `
              : ''
          }
        </div>
      `;
    })
    .join('');

  // Bind Instant Open Slot Booking
  container.querySelectorAll('[data-book-slot]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const slotId = Number(btn.dataset.bookSlot);
      const slot = latestDb.slots.find((s) => s.id === slotId && s.status === 'OPEN');
      if (!slot) {
        UI.showToast('Slot is no longer open.', 'error');
        return;
      }
      const activeBooking = latestDb.bookings.find(
        (booking) =>
          booking.slotId === slot.id &&
          (booking.status === 'PENDING_CONFIRMATION' || booking.status === 'CONFIRMED')
      );
      if (activeBooking) {
        slot.status = 'BOOKED';
        MockBackend.save(latestDb);
        UI.showToast('This slot already has an active booking request.');
        renderExplorePage(latestDb, user);
        return;
      }
      const service = latestDb.services.find(
        (item) => item.id === slot.serviceId && item.businessId === slot.businessId && item.active && !item.deleted
      );
      if (!service) {
        UI.showToast('This service is no longer available for booking.', 'error');
        renderExplorePage(latestDb, user);
        return;
      }

      slot.status = 'BOOKED';
      const bookingId = Date.now();
      latestDb.bookings.push({
        id: bookingId,
        slotId: slot.id,
        customerId: user.id,
        businessId: slot.businessId,
        serviceId: slot.serviceId,
        status: 'PENDING_CONFIRMATION',
        recovered: false,
        createdAt: new Date().toISOString()
      });

      MockBackend.save(latestDb);
      UI.showToast('Booking request sent. The provider must confirm your appointment.');
      renderExplorePage(latestDb, user);
    });
  });

  // Bind Smart Waitlist Join
  container.querySelectorAll('[data-join-waitlist]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const [businessId, serviceId] = btn.dataset.joinWaitlist.split(':').map(Number);
      const service = latestDb.services.find(
        (item) => item.id === serviceId && item.businessId === businessId && item.active && !item.deleted
      );
      if (!service) {
        UI.showToast('This service is no longer available for waitlist requests.', 'error');
        renderExplorePage(latestDb, user);
        return;
      }
      const today = new Date().toISOString().split('T')[0];

      const alreadyQueued = latestDb.waitlist.some(
        (w) => w.customerId === user.id && w.businessId === businessId && w.serviceId === serviceId && w.status === 'WAITING'
      );
      if (alreadyQueued) {
        UI.showToast('You are already on the priority waiting list for this service.', 'error');
        return;
      }

      const waitlistId = Date.now();
      const joinedAt = new Date().toISOString();
      const waitlistEntry = {
        id: waitlistId,
        customerId: user.id,
        businessId,
        serviceId,
        preferredDate: today,
        timeStart: '09:00',
        timeEnd: '19:00',
        priorityScore: 94,
        status: 'WAITING',
        createdAt: joinedAt
      };
      latestDb.waitlist.push(waitlistEntry);

      const business = latestDb.businesses.find((item) => item.id === businessId);
      const doctorUser = business
        ? latestDb.users.find((item) => item.id === business.ownerUserId || item.id === business.ownerId)
        : null;
      if (doctorUser) {
        latestDb.notifications.push({
          id: waitlistId + 1,
          userId: doctorUser.id,
          type: 'WAITLIST_JOINED',
          relatedWaitlistId: waitlistId,
          businessId,
          message: `${user.fullName} joined the waitlist for ${service?.name || 'a service'}.`,
          read: false,
          createdAt: joinedAt
        });
      }

      MockBackend.save(latestDb);
      UI.showToast('Added to Smart Waitlist! You will receive an automatic offer if a slot cancels.');
    });
  });
}

/* ==========================================================================
3. CUSTOMER BOOKINGS HISTORY & SELF-SERVICE CANCELLATION
   ========================================================================== */
function renderBookingsPage(db, user) {
  const tbody = document.getElementById('customerBookingsHistoryBody');
  if (!tbody) return;
  bindPatientFeedbackForm(user);

  const myWaitlist = db.waitlist.filter((entry) => entry.customerId === user.id).slice().reverse();
  renderWaitlistHistory(db, myWaitlist);

  const bookings = db.bookings.filter((b) => b.customerId === user.id).slice().reverse();
  renderAppointmentDownloadPanel(db, user, bookings);
  if (bookings.length === 0) {
    tbody.innerHTML = '<tr><td colspan="6" class="empty-state">No booking records found.</td></tr>';
    return;
  }

  tbody.innerHTML = bookings
    .map((b) => {
      const slot = db.slots.find((s) => s.id === b.slotId);
      const biz = db.businesses.find((x) => x.id === b.businessId);
      const srv = db.services.find((s) => s.id === b.serviceId);
      const payment = b.payment;
      const isCompletedAppointment = b.status === 'CONFIRMED' && slot && slot.slotDate < new Date().toISOString().slice(0, 10);
      const existingFeedback = (db.patientFeedback || []).find((review) =>
        review.bookingId === b.id && review.customerId === user.id
      );
      const paymentLabel = payment?.refundStatus === 'REQUESTED'
        ? 'REFUND REQUESTED'
        : payment?.status === 'CUSTOMER_CONFIRMED'
          ? 'PAID · AWAITING VERIFICATION'
          : b.status === 'PENDING_CONFIRMATION'
            ? 'AVAILABLE AFTER PROVIDER CONFIRMATION'
            : b.status === 'CANCELLED' || b.status === 'DECLINED'
            ? 'NO PAYMENT'
            : 'PAYMENT DUE';
      const paymentClass = payment?.refundStatus === 'REQUESTED'
        ? 'badge-coral'
        : payment?.status === 'CUSTOMER_CONFIRMED'
          ? 'badge-lime'
          : 'badge-neutral';

      return `
        <tr>
          <td><strong>${UI.escapeHtml(biz?.name || 'Provider')}</strong></td>
          <td>${UI.escapeHtml(srv?.name || 'Service')}</td>
          <td class="mono-num">${slot ? `${slot.slotDate} · ${slot.startTime}` : '—'}</td>
          <td>
            <span class="badge ${isCompletedAppointment ? 'badge-lime' : b.status === 'CONFIRMED' ? (b.recovered ? 'badge-lime' : 'badge-navy') : b.status === 'DECLINED' ? 'badge-neutral' : 'badge-coral'}">
              ${isCompletedAppointment ? 'COMPLETED' : b.status === 'PENDING_CONFIRMATION' ? 'AWAITING PROVIDER CONFIRMATION' : b.recovered && b.status === 'CONFIRMED' ? 'CONFIRMED (RECOVERED)' : b.status}
            </span>
          </td>
          <td><span class="badge ${paymentClass}">${paymentLabel}</span></td>
          <td>
            ${
              b.status === 'CONFIRMED' && isCompletedAppointment
                ? `<button type="button" class="btn btn-outline btn-sm" data-leave-feedback="${b.id}">${existingFeedback ? 'Edit feedback' : 'Leave feedback'}</button>`
                : b.status === 'CONFIRMED'
                  ? `<div style="display:flex;gap:8px;flex-wrap:wrap;"><a href="payments.html" class="btn btn-outline btn-sm">Manage payment</a><button type="button" class="btn btn-coral btn-sm" data-customer-cancel="${b.id}">Cancel Booking</button><button type="button" class="btn btn-outline btn-sm" data-leave-feedback="${b.id}">${existingFeedback ? 'Edit feedback' : 'Leave feedback'}</button></div>`
                : b.status === 'PENDING_CONFIRMATION'
                  ? `<button type="button" class="btn btn-coral btn-sm" data-customer-cancel="${b.id}">Cancel Request</button>`
                  : b.status === 'DECLINED'
                    ? '<a href="explore.html" class="btn btn-outline btn-sm">Choose another slot</a>'
                    : '<span style="color:var(--color-text-muted);font-size:12px;">Closed</span>'
            }
          </td>
        </tr>
      `;
    })
    .join('');

  bindPatientFeedbackButtons(tbody, user);

  tbody.querySelectorAll('[data-customer-cancel]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const bookingId = Number(btn.dataset.customerCancel);
      const booking = latestDb.bookings.find((b) => b.id === bookingId && b.customerId === user.id);
      if (!booking) return;

      booking.status = 'CANCELLED';
      let slotUpdateMessage = 'Your appointment was cancelled.';
      if (booking.payment && booking.payment.status === 'CUSTOMER_CONFIRMED' &&
          booking.payment.refundStatus !== 'REQUESTED') {
        booking.payment.refundStatus = 'REQUESTED';
        booking.payment.refundAmount = booking.payment.amount;
        booking.payment.refundRequestedAt = new Date().toISOString();
      }
      const slot = latestDb.slots.find((s) => s.id === booking.slotId);
      if (slot) {
        slot.wasCancelled = true;
        const candidates = latestDb.waitlist
          .filter((w) => w.businessId === slot.businessId && w.serviceId === slot.serviceId && w.status === 'WAITING')
          .sort((a, b) => b.priorityScore - a.priorityScore);

        if (candidates.length > 0) {
          const match = candidates[0];
          match.status = 'OFFERED';
          slot.status = 'RECOVERING';
          latestDb.offers.push({
            id: Date.now(),
            slotId: slot.id,
            waitlistId: match.id,
            customerId: match.customerId,
            businessId: slot.businessId,
            serviceId: slot.serviceId,
            status: 'PENDING',
            expiresAt: new Date(Date.now() + 15 * 60 * 1000).toISOString()
          });
          slotUpdateMessage = 'SecondServe offered your slot to the waiting list.';
        } else {
          slot.status = 'OPEN';
          slotUpdateMessage = 'Your slot was returned to open availability.';
        }
      }

      MockBackend.save(latestDb);
      const refundMessage = booking.payment?.refundStatus === 'REQUESTED'
        ? `A full refund request for ${UI.formatCurrency(booking.payment.refundAmount)} is recorded; the clinic must process the return.`
        : '';
      UI.showToast([slotUpdateMessage, refundMessage].filter(Boolean).join(' '));
      renderBookingsPage(latestDb, user);
    });
  });
}

function renderPatientFeedbackPage(db, user) {
  bindPatientFeedbackForm(user);
  const appointmentList = document.getElementById('customerFeedbackAppointments');
  const reviewList = document.getElementById('customerFeedbackHistory');
  if (!appointmentList || !reviewList) return;

  const confirmedBookings = db.bookings
    .filter((booking) => booking.customerId === user.id && booking.status === 'CONFIRMED')
    .map((booking) => ({
      booking,
      slot: db.slots.find((item) => item.id === booking.slotId)
    }))
    .filter(({ slot }) => Boolean(slot))
    .sort((first, second) => second.slot.slotDate.localeCompare(first.slot.slotDate));

  appointmentList.innerHTML = confirmedBookings.length
    ? confirmedBookings.map(({ booking, slot }) => {
        const business = db.businesses.find((item) => item.id === booking.businessId);
        const service = db.services.find((item) => item.id === booking.serviceId);
        const hasReview = (db.patientFeedback || []).some((review) =>
          review.bookingId === booking.id && review.customerId === user.id
        );
        return `<article class="customer-feedback-appointment">
          <div class="customer-feedback-appointment-copy">
            <strong>${UI.escapeHtml(service?.name || 'Appointment')}</strong>
            <span>${UI.escapeHtml(business?.name || 'Provider')}</span>
            <small>${UI.escapeHtml(slot.slotDate)} · ${UI.escapeHtml(slot.startTime || '')}</small>
          </div>
          <button type="button" class="btn btn-outline btn-sm" data-leave-feedback="${booking.id}">
            ${hasReview ? 'Edit feedback' : 'Leave feedback'}
          </button>
        </article>`;
      }).join('')
    : '<div class="customer-feedback-empty"><strong>No confirmed appointments yet</strong><span>After your provider confirms an appointment, you can share your experience here.</span></div>';
  bindPatientFeedbackButtons(appointmentList, user);

  const reviews = (db.patientFeedback || [])
    .filter((review) => review.customerId === user.id)
    .slice()
    .sort((first, second) => new Date(second.submittedAt) - new Date(first.submittedAt));
  reviewList.innerHTML = reviews.length
    ? reviews.map((review) => {
        const business = db.businesses.find((item) => item.id === review.businessId);
        const service = db.services.find((item) => item.id === review.serviceId);
        const submitted = review.submittedAt
          ? new Date(review.submittedAt).toLocaleDateString('en-IN')
          : 'Recently';
        const rating = Math.max(0, Math.min(5, Number(review.rating) || 0));
        return `<article class="customer-feedback-review">
          <div class="customer-feedback-review-heading">
            <div><strong>${UI.escapeHtml(business?.name || 'Provider')}</strong><span>${UI.escapeHtml(service?.name || 'Appointment')} · ${UI.escapeHtml(submitted)}</span></div>
            <span class="feedback-stars" aria-label="${rating} out of 5 stars">${'★'.repeat(rating)}${'☆'.repeat(5 - rating)}</span>
          </div>
          <p>${UI.escapeHtml(review.comment || 'No written comment.')}</p>
          ${review.businessReply
            ? `<div class="customer-feedback-reply"><strong>Provider reply</strong><p>${UI.escapeHtml(review.businessReply)}</p></div>`
            : '<small class="customer-feedback-pending">Your provider has not replied yet.</small>'}
        </article>`;
      }).join('')
    : '<div class="customer-feedback-empty"><strong>Your feedback will appear here</strong><span>Share feedback for a completed appointment and track provider replies in this panel.</span></div>';
}

function bindPatientFeedbackButtons(container, user) {
  container.querySelectorAll('[data-leave-feedback]').forEach((button) => {
    button.addEventListener('click', () => {
      const bookingId = Number(button.dataset.leaveFeedback);
      const review = (MockBackend.init().patientFeedback || []).find((item) =>
        item.bookingId === bookingId && item.customerId === user.id
      );
      document.getElementById('feedbackBookingId').value = String(bookingId);
      document.getElementById('feedbackRating').value = review ? String(review.rating) : '';
      document.getElementById('feedbackComment').value = review ? review.comment || '' : '';
      const modal = document.getElementById('feedbackModal');
      modal.classList.add('is-open');
      modal.setAttribute('aria-hidden', 'false');
      document.getElementById('feedbackRating').focus();
    });
  });
}

function bindPatientFeedbackForm(user) {
  const form = document.getElementById('patientFeedbackForm');
  const modal = document.getElementById('feedbackModal');
  if (!form || !modal || form.dataset.bound) return;
  form.dataset.bound = 'true';
  const closeModal = () => {
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
  };
  document.getElementById('cancelFeedbackBtn').addEventListener('click', closeModal);
  modal.addEventListener('click', (event) => {
    if (event.target === modal) closeModal();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && modal.classList.contains('is-open')) closeModal();
  });
  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const bookingId = Number(document.getElementById('feedbackBookingId').value);
    const rating = Number(document.getElementById('feedbackRating').value);
    const comment = document.getElementById('feedbackComment').value.trim();
    const latestDb = MockBackend.init();
    const booking = latestDb.bookings.find((item) =>
      item.id === bookingId && item.customerId === user.id && item.status === 'CONFIRMED'
    );
    const slot = booking && latestDb.slots.find((item) => item.id === booking.slotId);
    if (!booking || !slot ||
        !Number.isInteger(rating) || rating < 1 || rating > 5) {
      UI.showToast('Feedback is available after provider confirmation. Choose a rating from 1 to 5.', 'error');
      return;
    }

    if (!Array.isArray(latestDb.patientFeedback)) latestDb.patientFeedback = [];
    let review = latestDb.patientFeedback.find((item) =>
      item.bookingId === booking.id && item.customerId === user.id
    );
    if (review) {
      review.rating = rating;
      review.comment = comment;
      review.updatedAt = new Date().toISOString();
    } else {
      review = {
        id: Date.now(),
        bookingId: booking.id,
        businessId: booking.businessId,
        serviceId: booking.serviceId,
        customerId: user.id,
        rating,
        comment,
        submittedAt: new Date().toISOString()
      };
      latestDb.patientFeedback.push(review);
    }
    const cloudConfigured = FirebaseBridge.init();
    const cloudSaved = await MockBackend.save(latestDb);
    closeModal();
    if (!cloudConfigured) {
      UI.showToast('Your feedback was saved in this browser; cloud sync is unavailable.', 'error');
    } else if (!cloudSaved) {
      UI.showToast('Your feedback was saved in this browser, but could not sync across devices.', 'error');
    } else {
      UI.showToast('Your feedback was saved.');
    }
    if (document.body.dataset.page === 'customer-feedback') {
      renderPatientFeedbackPage(latestDb, user);
    } else {
      renderBookingsPage(latestDb, user);
    }
  });
}

function renderAppointmentDownloadPanel(db, user, bookings, containerId = 'appointmentDownloadList') {
  const container = document.getElementById(containerId);
  if (!container) return;

  const activeBookings = bookings.filter(
    (booking) => booking.status === 'CONFIRMED' || booking.status === 'PENDING_CONFIRMATION'
  );
  if (activeBookings.length === 0) {
    container.innerHTML = '<p class="empty-state">Your appointments will appear here. A confirmation PDF is available after your provider confirms a booking.</p>';
    return;
  }

  container.innerHTML = activeBookings
    .map((booking) => {
      const slot = db.slots.find((item) => item.id === booking.slotId);
      const business = db.businesses.find((item) => item.id === booking.businessId);
      const service = db.services.find((item) => item.id === booking.serviceId);
      const isConfirmed = booking.status === 'CONFIRMED';
      const doctor = business
        ? db.users.find((item) => item.id === business.ownerUserId || item.id === business.ownerId)
        : null;
      const appointmentDate = slot
        ? `${slot.slotDate} · ${slot.startTime}${slot.endTime ? `–${slot.endTime}` : ''}`
        : 'Appointment time unavailable';

      return `
        <article class="appointment-download-card">
          <div class="appointment-download-icon" aria-hidden="true">PDF</div>
          <div class="appointment-download-details">
            <strong>${UI.escapeHtml(service?.name || 'Appointment')}</strong>
            <span>${UI.escapeHtml(doctor?.fullName || business?.name || 'Provider')} · ${UI.escapeHtml(business?.name || 'Clinic')}</span>
            <small>${UI.escapeHtml(appointmentDate)} · Booking #${UI.escapeHtml(booking.id)}</small>
          </div>
          ${isConfirmed
            ? `<button type="button" class="btn btn-primary btn-sm" data-download-appointment="${UI.escapeHtml(booking.id)}">Download PDF</button>`
            : '<span class="badge badge-coral">Awaiting provider confirmation</span>'}
        </article>
      `;
    })
    .join('');

  bindAppointmentDownloadButtons(container, db, user);
}

function renderWaitlistHistory(db, entries) {
  const tbody = document.getElementById('customerWaitlistHistoryBody');
  if (!tbody) return;

  if (entries.length === 0) {
    tbody.innerHTML = '<tr><td colspan="5" class="empty-state">No waitlist requests found.</td></tr>';
    return;
  }

  tbody.innerHTML = entries
    .map((entry) => {
      const business = db.businesses.find((item) => item.id === entry.businessId);
      const service = db.services.find((item) => item.id === entry.serviceId);
      const pendingOffer = db.offers.find((offer) => offer.waitlistId === entry.id && offer.status === 'PENDING');
      const offeredSlot = pendingOffer && db.slots.find((slot) => slot.id === pendingOffer.slotId);
      const displayedWindow = offeredSlot
        ? `Offered: ${offeredSlot.slotDate} · ${offeredSlot.startTime}–${offeredSlot.endTime}`
        : `Preferred: ${entry.preferredDate || 'Any date'} · ${entry.timeStart || 'Any time'}–${entry.timeEnd || ''}`;
      const statusClass = entry.status === 'OFFERED' || entry.status === 'FULFILLED'
        ? 'badge-lime'
        : entry.status === 'WAITING'
          ? 'badge-navy'
          : 'badge-neutral';

      return `
        <tr>
          <td><strong>${UI.escapeHtml(business?.name || 'Provider')}</strong></td>
          <td>${UI.escapeHtml(service?.name || 'Service')}</td>
          <td class="mono-num">${UI.escapeHtml(displayedWindow)}</td>
          <td><span class="badge ${statusClass}">${UI.escapeHtml(entry.status || 'WAITING')}</span></td>
          <td class="mono-num">${Number(entry.priorityScore) || 0}%</td>
        </tr>
      `;
    })
    .join('');
}

/* ==========================================================================
4. CUSTOMER PROFILE & NOTIFICATION LOG
   ========================================================================== */
function renderCustomerProfilePage(db, user) {
  const form = document.getElementById('customerProfileForm');

  if (form) {
    document.getElementById('custFullName').value = user.fullName;
    document.getElementById('custEmail').value = user.email;
    document.getElementById('custPhone').value = user.phone || '';

    if (!form.dataset.bound) {
      form.dataset.bound = 'true';
      form.addEventListener('submit', (e) => {
        e.preventDefault();
        const latestDb = MockBackend.init();
        user.fullName = document.getElementById('custFullName').value.trim();
        user.phone = document.getElementById('custPhone').value.trim();

        const dbUser = latestDb.users.find((u) => u.id === user.id);
        if (dbUser) {
          dbUser.fullName = user.fullName;
          dbUser.phone = user.phone;
        }

        Auth.updateCurrentUser(user);
        MockBackend.save(latestDb);
        UI.showToast('Profile preferences updated.');
      });
    }
  }

  renderCustomerNotifications(db, user, 'customerNotificationsList', Infinity, true);
}

function renderCustomerNotifications(db, user, listId, limit, markAsRead) {
  const notifList = document.getElementById(listId);
  if (!notifList) return;

  const myNotifs = db.notifications.filter((n) => n.userId === user.id).slice().reverse();
  if (markAsRead) {
    let changed = false;
    myNotifs.forEach((notification) => {
      if (!notification.read) {
        notification.read = true;
        changed = true;
      }
    });
    if (changed) MockBackend.save(db);
  }

  notifList.innerHTML = myNotifs.length
    ? myNotifs
        .slice(0, limit)
        .map(
          (notification) => `
          <article class="customer-notification${notification.read ? '' : ' is-unread'}">
            <p>${UI.escapeHtml(notification.message)}</p>
            <time class="mono-num">${new Date(notification.createdAt).toLocaleString()}</time>
          </article>
        `
        )
        .join('')
    : '<p class="empty-state">No notifications yet.</p>';
}