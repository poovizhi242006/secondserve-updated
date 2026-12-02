/* Patient appointment payments and cancellation refund tracking. */
(function () {
  let user;
  let db;
  let filter = 'ALL';
  let activeBookingId = null;
  let checkoutInProgress = false;

  function money(amount) {
    return new Intl.NumberFormat('en-IN', {
      style: 'currency',
      currency: 'INR',
      maximumFractionDigits: 0
    }).format(Number(amount) || 0);
  }

  function findBookingDetails(booking) {
    return {
      business: db.businesses.find((item) => item.id === booking.businessId),
      service: db.services.find((item) => item.id === booking.serviceId),
      slot: db.slots.find((item) => item.id === booking.slotId)
    };
  }

  function requestRefundForCancelledBookings() {
    let updated = false;
    db.bookings
      .filter((booking) => booking.customerId === user.id && booking.status === 'CANCELLED')
      .forEach((booking) => {
        const payment = booking.payment;
        if (payment && payment.status === 'CUSTOMER_CONFIRMED' && payment.refundStatus !== 'REQUESTED') {
          payment.refundStatus = 'REQUESTED';
          payment.refundAmount = payment.amount;
          payment.refundRequestedAt = new Date().toISOString();
          updated = true;
        }
      });
    if (updated) MockBackend.save(db);
  }

  function paymentState(booking) {
    const payment = booking.payment;
    if (booking.status === 'PENDING_CONFIRMATION') {
      return {
        label: 'AWAITING PROVIDER CONFIRMATION',
        badge: 'badge-coral',
        filter: 'PENDING'
      };
    }
    if (payment && payment.refundStatus === 'REQUESTED') {
      return { label: 'REFUND REQUESTED', badge: 'badge-coral', filter: 'REFUND' };
    }
    if (payment && payment.status === 'CUSTOMER_CONFIRMED') {
      return {
        label: payment.verified ? 'PAID · VERIFIED' : 'PAID · AWAITING VERIFICATION',
        badge: 'badge-lime',
        filter: 'PAID'
      };
    }
    if (booking.status === 'CANCELLED') {
      return { label: 'CANCELLED · NO PAYMENT', badge: 'badge-neutral', filter: 'CLOSED' };
    }
    if (booking.status === 'DECLINED') {
      return { label: 'DECLINED · NO PAYMENT', badge: 'badge-neutral', filter: 'CLOSED' };
    }
    return { label: 'PAYMENT DUE', badge: 'badge-neutral', filter: 'DUE' };
  }

  function bookingCard(booking) {
    const details = findBookingDetails(booking);
    const payment = booking.payment;
    const state = paymentState(booking);
    const serviceName = details.service ? details.service.name : 'Appointment';
    const businessName = details.business ? details.business.name : 'Clinic';
    const appointmentTime = details.slot
      ? `${details.slot.slotDate} · ${details.slot.startTime}`
      : 'Appointment time unavailable';
    const amount = payment ? payment.amount : (details.service ? details.service.price : 0);
    const canPay = booking.status === 'CONFIRMED' && state.filter === 'DUE' && Number(amount) > 0;
    const action = canPay
      ? `<button type="button" class="btn btn-primary btn-sm" data-pay-booking="${UI.escapeHtml(booking.id)}">Pay ${money(amount)} securely</button>`
      : booking.status === 'PENDING_CONFIRMATION'
        ? '<span style="color:var(--color-text-muted);font-size:.8rem;">Payment will be available after provider confirmation.</span>'
      : payment && payment.refundStatus === 'REQUESTED'
        ? `<span class="badge badge-coral">Refund ${money(payment.refundAmount || payment.amount)} · awaiting clinic</span>`
        : state.filter === 'DUE' && booking.status === 'CONFIRMED'
          ? '<span style="color:var(--color-text-muted);font-size:.8rem;">Ask the clinic to add an appointment fee.</span>'
          : booking.status === 'CANCELLED' || booking.status === 'DECLINED'
            ? '<span style="color:var(--color-text-muted);font-size:.8rem;">No action needed.</span>'
            : '<span style="color:var(--color-text-muted);font-size:.8rem;">Payment recorded.</span>';
    const paymentMeta = booking.status === 'PENDING_CONFIRMATION'
      ? '<span class="badge badge-neutral">PAYMENT AFTER CONFIRMATION</span>'
      : booking.status === 'CANCELLED' || booking.status === 'DECLINED'
        ? '<span class="badge badge-neutral">NO PAYMENT TAKEN</span>'
      : payment && payment.status === 'CUSTOMER_CONFIRMED'
      ? `<span class="badge badge-neutral">${UI.escapeHtml(payment.method || 'PAYMENT')} · ${payment.verified ? 'VERIFIED' : 'CUSTOMER-REPORTED'}</span>`
      : '<span class="badge badge-neutral">RAZORPAY SECURE CHECKOUT</span>';
    const receiptButton = payment && payment.verified
      ? `<button type="button" class="btn btn-outline btn-sm" data-download-receipt="${UI.escapeHtml(booking.id)}">Download receipt PDF</button>`
      : '';
    const refundTimeline = payment && payment.refundStatus === 'REQUESTED'
      ? `<p style="margin-top:12px;padding:10px 12px;border-radius:10px;background:#fff2e8;color:#914516;font-size:.78rem;line-height:1.5;"><strong>Refund timeline:</strong> Full refund request created ${new Date(payment.refundRequestedAt).toLocaleString()}. Waiting for the clinic to return ${money(payment.refundAmount || payment.amount)} to the original payment source.</p>`
      : '';

    return `
      <article class="payment-card">
        <div class="payment-card-top">
          <div>
            <h3>${UI.escapeHtml(serviceName)} · ${UI.escapeHtml(businessName)}</h3>
            <p>${UI.escapeHtml(appointmentTime)}${booking.recovered ? ' · Recovered slot' : ''}</p>
          </div>
          <strong class="payment-card-amount">${money(amount)}</strong>
        </div>
        <div class="payment-meta">
          <span class="badge ${state.badge}">${state.label}</span>
          ${paymentMeta}
          <span class="badge badge-neutral">BOOKING #${UI.escapeHtml(booking.id)}</span>
        </div>
        <div class="payment-card-actions">${action}${receiptButton}</div>
        ${refundTimeline}
      </article>
    `;
  }

  function render() {
    requestRefundForCancelledBookings();
    const bookings = db.bookings
      .filter((booking) => booking.customerId === user.id)
      .slice()
      .reverse();
    const due = bookings.filter((booking) => paymentState(booking).filter === 'DUE' && booking.status === 'CONFIRMED');
    const paid = bookings.filter((booking) => booking.payment && booking.payment.status === 'CUSTOMER_CONFIRMED');
    const refunds = paid.filter((booking) => booking.payment.refundStatus === 'REQUESTED');
    const dueTotal = due.reduce((sum, booking) => {
      const { service } = findBookingDetails(booking);
      return sum + (Number(service && service.price) || 0);
    }, 0);
    const paidTotal = paid.reduce((sum, booking) => sum + (Number(booking.payment.amount) || 0), 0);
    const refundTotal = refunds.reduce((sum, booking) =>
      sum + (Number(booking.payment.refundAmount || booking.payment.amount) || 0), 0);

    document.getElementById('totalDueAmount').textContent = money(dueTotal);
    document.getElementById('dueAppointmentCount').textContent = `${due.length} appointment${due.length === 1 ? '' : 's'} waiting for payment`;
    document.getElementById('totalPaidAmount').textContent = money(paidTotal);
    document.getElementById('totalRefundAmount').textContent = money(refundTotal);
    document.getElementById('totalBookingCount').textContent = String(bookings.length);

    const visible = bookings.filter((booking) => {
      const state = paymentState(booking).filter;
      if (filter === 'ALL') return true;
      if (filter === 'PAID') return state === 'PAID';
      if (filter === 'REFUND') return state === 'REFUND';
      return state === 'DUE' && booking.status === 'CONFIRMED';
    });
    const container = document.getElementById('paymentTransactions');
    container.innerHTML = visible.length
      ? visible.map(bookingCard).join('')
      : `<div class="payment-empty"><strong>${bookings.length ? 'Nothing in this filter' : 'No appointments yet'}</strong>${bookings.length ? 'Choose another filter to see your transactions.' : 'Book an appointment and its payment details will appear here.'}</div>`;

    container.querySelectorAll('[data-pay-booking]').forEach((button) => {
      button.addEventListener('click', () => openPayment(Number(button.dataset.payBooking)));
    });
    container.querySelectorAll('[data-download-receipt]').forEach((button) => {
      button.addEventListener('click', () => downloadReceipt(Number(button.dataset.downloadReceipt)));
    });
  }

  function openPayment(bookingId) {
    const booking = db.bookings.find((item) => item.id === bookingId && item.customerId === user.id);
    if (!booking || booking.status !== 'CONFIRMED' || booking.payment) return;
    const { business, service, slot } = findBookingDetails(booking);
    const amount = Number(service && service.price);
    if (!Number.isFinite(amount) || amount <= 0) {
      UI.showToast('This appointment does not have a payable service fee.', 'error');
      return;
    }

    activeBookingId = bookingId;
    checkoutInProgress = false;
    document.getElementById('payClinicName').textContent = business.name;
    document.getElementById('payServiceName').textContent = service.name;
    document.getElementById('payAppointmentTime').textContent = slot
      ? `${slot.slotDate} · ${slot.startTime}${slot.endTime ? `–${slot.endTime}` : ''}`
      : 'Time unavailable';
    document.getElementById('payAppointmentAmount').textContent = money(amount);
    document.getElementById('checkoutPatientName').value = booking.patientDetails?.fullName || user.fullName || '';
    document.getElementById('checkoutPatientEmail').value = booking.patientDetails?.email || user.email || '';
    document.getElementById('checkoutPatientPhone').value = booking.patientDetails?.phone || user.phone || '';
    document.getElementById('checkoutMessage').textContent = '';
    const modal = document.getElementById('patientPaymentModal');
    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    document.getElementById('checkoutPatientName').focus();
  }

  function closePayment() {
    const modal = document.getElementById('patientPaymentModal');
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    activeBookingId = null;
    checkoutInProgress = false;
  }

  async function getFirebaseIdToken() {
    if (typeof FirebaseBridge === 'undefined' || !FirebaseBridge.init() ||
        !FirebaseBridge.auth || !FirebaseBridge.auth.currentUser) {
      throw new Error('Secure sign-in is required for online payment. Sign in again and retry.');
    }
    return FirebaseBridge.auth.currentUser.getIdToken();
  }

  async function postPaymentRequest(endpoint, idToken, body) {
    const response = await fetch(`${APP_CONFIG.API_BASE_URL}/payments/${endpoint}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${idToken}`
      },
      body: JSON.stringify(body)
    });
    const result = await response.json().catch(() => ({}));
    if (!response.ok) {
      throw new Error(result.detail || result.message || 'The payment service could not complete this request.');
    }
    return result;
  }

  async function startCheckout(event) {
    event.preventDefault();
    if (!activeBookingId || checkoutInProgress) return;
    if (typeof Razorpay === 'undefined') {
      document.getElementById('checkoutMessage').textContent = 'Razorpay Checkout could not be loaded. Check your connection and retry.';
      return;
    }

    const booking = db.bookings.find((item) => item.id === activeBookingId && item.customerId === user.id);
    if (!booking || booking.status !== 'CONFIRMED' || booking.payment) {
      document.getElementById('checkoutMessage').textContent = 'This appointment is no longer available for payment.';
      closePayment();
      render();
      return;
    }

    const patientDetails = {
      fullName: document.getElementById('checkoutPatientName').value.trim(),
      email: document.getElementById('checkoutPatientEmail').value.trim(),
      phone: document.getElementById('checkoutPatientPhone').value.trim()
    };
    checkoutInProgress = true;
    const submitButton = document.getElementById('startRazorpayCheckout');
    const message = document.getElementById('checkoutMessage');
    submitButton.disabled = true;
    message.textContent = 'Preparing secure checkout…';

    try {
      const idToken = await getFirebaseIdToken();
      const order = await postPaymentRequest('orders', idToken, {
        bookingId: booking.id,
        ...patientDetails
      });
      booking.patientDetails = patientDetails;
      const { business, service, slot } = findBookingDetails(booking);
      const checkout = new Razorpay({
        key: order.keyId,
        amount: order.amountPaise,
        currency: order.currency,
        order_id: order.orderId,
        name: 'SecondServe',
        description: `${service.name} · ${business.name}`,
        prefill: {
          name: patientDetails.fullName,
          email: patientDetails.email,
          contact: patientDetails.phone
        },
        notes: { bookingId: String(booking.id) },
        theme: { color: '#b8335a' },
        handler: (gatewayResponse) => completePayment(gatewayResponse, idToken, booking.id, patientDetails),
        modal: {
          ondismiss: () => {
            checkoutInProgress = false;
            submitButton.disabled = false;
            message.textContent = 'Checkout closed. Your appointment is still unpaid.';
          }
        }
      });
      checkout.on('payment.failed', (failure) => {
        checkoutInProgress = false;
        submitButton.disabled = false;
        const reason = failure.error && failure.error.description;
        message.textContent = reason || 'Payment was not completed. You can try again.';
      });
      message.textContent = '';
      checkout.open();
    } catch (error) {
      checkoutInProgress = false;
      submitButton.disabled = false;
      message.textContent = error.message || 'Could not start secure checkout. Please try again.';
    }
  }

  async function completePayment(gatewayResponse, idToken, bookingId, patientDetails) {
    const message = document.getElementById('checkoutMessage');
    message.textContent = 'Verifying your payment securely…';
    try {
      const result = await postPaymentRequest('verify', idToken, {
        bookingId,
        razorpayOrderId: gatewayResponse.razorpay_order_id,
        razorpayPaymentId: gatewayResponse.razorpay_payment_id,
        razorpaySignature: gatewayResponse.razorpay_signature
      });
      const booking = db.bookings.find((item) => item.id === bookingId && item.customerId === user.id);
      if (!booking) throw new Error('Payment was verified, but the appointment could not be refreshed. Reload the page to view your receipt.');
      booking.payment = result.payment;
      booking.patientDetails = result.patientDetails || patientDetails;
      localStorage.setItem(APP_CONFIG.STORAGE_KEYS.DB_STATE, JSON.stringify(db));
      window.dispatchEvent(new CustomEvent('secondserve:db-updated', { detail: db }));
      const receiptId = booking.payment.receiptId;
      closePayment();
      render();
      UI.showToast(`Payment verified. Your receipt ${receiptId} is ready to download.`);
    } catch (error) {
      checkoutInProgress = false;
      message.textContent = `${error.message || 'Payment verification failed.'} Do not pay again until you check your transaction status.`;
    }
  }

  function downloadReceipt(bookingId) {
    const booking = db.bookings.find((item) => item.id === bookingId && item.customerId === user.id);
    if (!booking || !booking.payment || !booking.payment.verified) {
      UI.showToast('A verified payment receipt is not available for this appointment.', 'error');
      return;
    }
    const { business, service, slot } = findBookingDetails(booking);
    const payment = booking.payment;
    const treatment = payment.treatmentDetails || {};
    const patient = payment.patientDetails || booking.patientDetails || {};
    const paidAt = payment.customerConfirmedAt
      ? new Date(payment.customerConfirmedAt).toLocaleString()
      : 'Verified by Razorpay';
    const receiptLines = [
      'SECOND SERVE - TREATMENT PAYMENT RECEIPT',
      '',
      `Receipt: ${payment.receiptId || payment.razorpayPaymentId}`,
      `Payment status: VERIFIED BY RAZORPAY`,
      `Patient: ${patient.fullName || user.fullName || 'Customer'}`,
      `Email: ${patient.email || user.email || 'Not provided'}`,
      `Phone: ${patient.phone || 'Not provided'}`,
      `Provider: ${treatment.providerName || business?.name || 'Clinic'}`,
      `Treatment: ${treatment.serviceName || service?.name || 'Appointment'}`,
      `Duration: ${treatment.durationMinutes || service?.durationMinutes || 'Not provided'} minutes`,
      `Appointment: ${treatment.appointmentDate
        ? `${treatment.appointmentDate} at ${treatment.startTime}${treatment.endTime ? ` - ${treatment.endTime}` : ''}`
        : slot ? `${slot.slotDate} at ${slot.startTime}${slot.endTime ? ` - ${slot.endTime}` : ''}` : 'Time unavailable'}`,
      `Amount paid: INR ${Number(payment.amount).toFixed(2)}`,
      `Method: Razorpay`,
      `Gateway payment ID: ${payment.razorpayPaymentId || 'Not provided'}`,
      `Paid on: ${paidAt}`,
      `Booking ID: ${booking.id}`
    ];
    UI.downloadPdf(`${payment.receiptId || `SecondServe-${booking.id}`}.pdf`, receiptLines);
  }

  async function initialize() {
    user = Auth.requireRole('CUSTOMER');
    if (!user) return;
    const userName = user.fullName || user.email || 'Customer';
    const nameElement = document.getElementById('sidebarUserName');
    const avatarElement = document.getElementById('sidebarAvatar');
    if (nameElement) nameElement.textContent = userName;
    if (avatarElement) avatarElement.textContent = userName.slice(0, 2).toUpperCase();
    document.getElementById('logoutBtn').addEventListener('click', () => Auth.logout());
    db = await MockBackend.syncNow();
    render();

    document.querySelectorAll('[data-payment-filter]').forEach((button) => {
      button.addEventListener('click', () => {
        filter = button.dataset.paymentFilter;
        document.querySelectorAll('[data-payment-filter]').forEach((item) => {
          item.setAttribute('aria-pressed', String(item === button));
        });
        render();
      });
    });

    document.getElementById('checkoutPatientForm').addEventListener('submit', startCheckout);
    document.getElementById('closePaymentModal').addEventListener('click', closePayment);
    document.getElementById('patientPaymentModal').addEventListener('click', (event) => {
      if (event.target === event.currentTarget) closePayment();
    });
    document.addEventListener('keydown', (event) => {
      if (event.key === 'Escape' && document.getElementById('patientPaymentModal').classList.contains('is-open')) {
        closePayment();
      }
    });

    window.addEventListener('storage', (event) => {
      if (event.key === APP_CONFIG.STORAGE_KEYS.DB_STATE && event.newValue) {
        try {
          db = JSON.parse(event.newValue);
          render();
        } catch (error) {
          console.warn('Updated payment data could not be read:', error);
          UI.showToast('Could not refresh payment details. Reload this page to try again.', 'error');
        }
      }
    });
    window.addEventListener('secondserve:db-updated', (event) => {
      db = event.detail || MockBackend.init();
      render();
    });
  }

  document.addEventListener('DOMContentLoaded', initialize);
})();
