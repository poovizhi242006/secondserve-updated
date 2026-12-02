/* Business subscription selection and UPI payment handoff. */
(function () {
  const PLANS = {
    STARTER: {
      name: 'Starter',
      amount: 0,
      description: 'Essential slot recovery features at no monthly cost.'
    },
    PRO: {
      name: 'Growth Pro',
      amount: 1499,
      description: 'Unlimited recoveries, financial reports, exports, and priority placement.'
    },
    ENTERPRISE: {
      name: 'Clinic Enterprise',
      amount: 3999,
      description: 'Advanced recovery controls and priority routing for larger clinics.'
    }
  };
  const UPI_STORAGE_KEY = 'secondserve_platform_upi_id';
  const PLAN_STORAGE_KEY = 'secondserve_business_plan';
  const PAYMENT_STORAGE_KEY = 'secondserve_subscription_payment';

  let user;
  let business;
  let selectedPlan = null;
  let paymentStarted = false;

  function formatAmount(amount) {
    return `₹${Number(amount).toLocaleString('en-IN')}`;
  }

  function readPayment() {
    const raw = localStorage.getItem(PAYMENT_STORAGE_KEY);
    if (!raw) return null;
    try {
      return JSON.parse(raw);
    } catch (error) {
      console.warn('Subscription payment history could not be read:', error);
      return null;
    }
  }

  function getCurrentPlan() {
    const savedPlan = localStorage.getItem(PLAN_STORAGE_KEY) || (business && business.subscriptionPlan);
    return Object.prototype.hasOwnProperty.call(PLANS, savedPlan) ? savedPlan : 'STARTER';
  }

  function getUpiId() {
    return (localStorage.getItem(UPI_STORAGE_KEY) || '').trim();
  }

  function isValidUpiId(value) {
    return /^[A-Za-z0-9._-]{2,256}@[A-Za-z0-9.-]{2,64}$/.test(value);
  }

  function renderPlan() {
    const planCode = getCurrentPlan();
    const plan = PLANS[planCode];
    const payment = readPayment();
    const pill = document.getElementById('currentPlanPill');
    const bannerTitle = document.getElementById('bannerPlanTitle');
    const bannerDesc = document.getElementById('bannerPlanDesc');
    const bannerPrice = document.getElementById('bannerPlanPrice');
    const paymentStatus = document.getElementById('paymentStatusText');

    pill.textContent = `${plan.name.toUpperCase()} PLAN`;
    bannerTitle.textContent = plan.name;
    bannerDesc.textContent = plan.description;
    bannerPrice.textContent = `${formatAmount(plan.amount)} / month`;

    if (plan.amount === 0) {
      paymentStatus.textContent = 'No payment required';
    } else if (payment && payment.plan === planCode && payment.status === 'CUSTOMER_CONFIRMED') {
      paymentStatus.textContent = 'Customer-confirmed · not bank-verified';
    } else {
      paymentStatus.textContent = 'Monthly plan · payment is not automatically renewed';
    }

    document.querySelectorAll('[data-select-plan]').forEach((button) => {
      const isCurrent = button.dataset.selectPlan === planCode;
      button.disabled = isCurrent;
      button.textContent = isCurrent
        ? 'Current plan'
        : button.dataset.selectPlan === 'STARTER'
          ? 'Switch to Starter'
          : `Upgrade to ${PLANS[button.dataset.selectPlan].name}`;
      button.classList.toggle('btn-primary', !isCurrent && button.dataset.selectPlan === 'PRO');
    });

    const details = document.getElementById('lastPaymentDetails');
    if (payment && payment.status === 'CUSTOMER_CONFIRMED') {
      details.textContent = `Latest payment: ${payment.receiptId} · ${payment.planName} · ${formatAmount(payment.amount)} · customer-confirmed, not bank-verified.`;
    } else {
      details.textContent = 'No confirmed subscription payment is recorded for this browser.';
    }
  }

  function renderUpiSettings() {
    const upiId = getUpiId();
    const input = document.getElementById('platformUpiId');
    const badge = document.getElementById('upiConfigBadge');
    if (input.value !== upiId) input.value = upiId;
    badge.textContent = upiId ? 'UPI CONFIGURED' : 'UPI NOT SET';
    badge.classList.toggle('badge-lime', Boolean(upiId));
    badge.classList.toggle('badge-neutral', !upiId);
  }

  function makeUpiPaymentUrl(plan, upiId) {
    const params = new URLSearchParams({
      pa: upiId,
      pn: 'SecondServe',
      am: plan.amount.toFixed(2),
      cu: 'INR',
      tn: `SecondServe ${plan.name} monthly subscription`
    });
    return `upi://pay?${params.toString()}`;
  }

  function openPlanModal(planCode) {
    const plan = PLANS[planCode];
    if (!plan) return;
    selectedPlan = planCode;
    paymentStarted = false;

    const upiId = getUpiId();
    const payLink = document.getElementById('upiPayLink');
    const confirmButton = document.getElementById('confirmPaymentBtn');
    const copyButton = document.getElementById('copyUpiBtn');
    const missingUpi = document.getElementById('missingUpiMessage');
    const notice = document.getElementById('modalPaymentNotice');
    const modal = document.getElementById('planModal');

    document.getElementById('modalPlanName').textContent = plan.name;
    document.getElementById('modalAmount').textContent = formatAmount(plan.amount);
    document.getElementById('modalUpiId').textContent = upiId || 'Not configured';
    document.getElementById('modalDescription').textContent = plan.amount
      ? 'Review the exact amount, pay using your UPI app, then return here to confirm.'
      : 'This plan is free. Confirm to switch without making a payment.';

    missingUpi.hidden = !plan.amount || Boolean(upiId);
    notice.hidden = !plan.amount;
    payLink.hidden = !plan.amount || !upiId;
    copyButton.hidden = !plan.amount || !upiId;
    payLink.href = plan.amount && upiId ? makeUpiPaymentUrl(plan, upiId) : '#';
    payLink.setAttribute('aria-disabled', String(!plan.amount || !upiId));
    confirmButton.disabled = Boolean(plan.amount);
    confirmButton.textContent = plan.amount ? 'I have paid' : 'Activate Starter';

    modal.classList.add('is-open');
    modal.setAttribute('aria-hidden', 'false');
    confirmButton.focus();
  }

  function closePlanModal() {
    const modal = document.getElementById('planModal');
    modal.classList.remove('is-open');
    modal.setAttribute('aria-hidden', 'true');
    selectedPlan = null;
    paymentStarted = false;
  }

  function createReceiptId() {
    const datePart = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const randomPart = Math.floor(100000 + Math.random() * 900000);
    return `SUB-${datePart}-${randomPart}`;
  }

  function saveBusinessSubscription(planCode, receiptId, payment) {
    const db = MockBackend.init();
    const matchingBusiness = db.businesses.find((item) =>
      item.ownerUserId === user.id ||
      item.ownerId === user.id ||
      String(item.id) === String(user.businessId)
    );

    if (matchingBusiness) {
      matchingBusiness.subscriptionPlan = planCode;
      matchingBusiness.subscriptionReceipt = receiptId;
      matchingBusiness.subscriptionPayment = payment;
      matchingBusiness.planUpdatedAt = new Date().toISOString();
      if (payment) {
        if (!Array.isArray(db.subscriptionPayments)) db.subscriptionPayments = [];
        if (!db.subscriptionPayments.some((item) => item.receiptId === receiptId)) {
          db.subscriptionPayments.push({
            ...payment,
            businessId: matchingBusiness.id,
            businessName: matchingBusiness.name
          });
        }
      }
      MockBackend.save(db);
    }
    business = matchingBusiness || business;
  }

  function activateSelectedPlan() {
    if (!selectedPlan) return;
    const plan = PLANS[selectedPlan];
    const upiId = getUpiId();
    if (plan.amount && (!isValidUpiId(upiId) || !paymentStarted)) return;

    if (plan.amount && !window.confirm(
      'Confirm only if your UPI app shows this payment as successful. This demo cannot verify your bank transaction. Continue and activate the plan?'
    )) {
      return;
    }

    const receiptId = plan.amount ? createReceiptId() : null;
    const payment = plan.amount
      ? {
          receiptId,
          plan: selectedPlan,
          planName: plan.name,
          amount: plan.amount,
          currency: 'INR',
          method: 'UPI',
          upiId,
          status: 'CUSTOMER_CONFIRMED',
          verified: false,
          confirmedAt: new Date().toISOString(),
          customerEmail: user.email || ''
        }
      : null;

    localStorage.setItem(PLAN_STORAGE_KEY, selectedPlan);
    if (receiptId) {
      localStorage.setItem('secondserve_plan_receipt', receiptId);
      localStorage.setItem(PAYMENT_STORAGE_KEY, JSON.stringify(payment));
    } else {
      localStorage.removeItem(PAYMENT_STORAGE_KEY);
      localStorage.removeItem('secondserve_plan_receipt');
    }

    saveBusinessSubscription(selectedPlan, receiptId, payment);
    closePlanModal();
    renderPlan();
    if (typeof UI !== 'undefined') {
      UI.showToast(plan.amount ? `Plan activated. Confirmation ${receiptId} is not bank-verified.` : 'Starter plan activated.');
    }
  }

  function hydrateBusinessSidebar() {
    const userName = user.fullName || user.email || 'Business owner';
    const db = MockBackend.init();
    business = db.businesses.find((item) =>
      item.ownerUserId === user.id ||
      item.ownerId === user.id ||
      String(item.id) === String(user.businessId)
    ) || null;

    document.getElementById('sidebarUserName').textContent = userName;
    document.getElementById('sidebarBizName').textContent = business
      ? business.name
      : 'Clinic / Studio';
    document.getElementById('sidebarAvatar').textContent = userName.slice(0, 2).toUpperCase();
  }

  document.addEventListener('DOMContentLoaded', function () {
    user = Auth.requireRole('BUSINESS');
    if (!user) return;
    hydrateBusinessSidebar();
    if (!localStorage.getItem(PLAN_STORAGE_KEY) && business && business.subscriptionPlan) {
      localStorage.setItem(PLAN_STORAGE_KEY, business.subscriptionPlan);
    }
    renderUpiSettings();
    renderPlan();

    document.querySelectorAll('[data-select-plan]').forEach((button) => {
      button.addEventListener('click', () => openPlanModal(button.dataset.selectPlan));
    });

    document.getElementById('saveUpiBtn').addEventListener('click', function () {
      const input = document.getElementById('platformUpiId');
      const message = document.getElementById('upiConfigMessage');
      const upiId = input.value.trim();
      if (upiId && !isValidUpiId(upiId)) {
        message.textContent = 'Enter a valid UPI ID in the format name@bank.';
        message.style.color = '#b91c1c';
        input.focus();
        return;
      }
      localStorage.setItem(UPI_STORAGE_KEY, upiId);
      message.textContent = upiId
        ? 'UPI ID saved in this browser. Verify it belongs to SecondServe before accepting payments.'
        : 'UPI ID cleared. Paid plans cannot be paid until an ID is configured.';
      message.style.color = '';
      renderUpiSettings();
      if (selectedPlan) openPlanModal(selectedPlan);
    });

    document.getElementById('upiPayLink').addEventListener('click', function (event) {
      if (!selectedPlan || !getUpiId() || !isValidUpiId(getUpiId())) {
        event.preventDefault();
        return;
      }
      paymentStarted = true;
      document.getElementById('confirmPaymentBtn').disabled = false;
    });

    document.getElementById('copyUpiBtn').addEventListener('click', async function () {
      const upiId = getUpiId();
      try {
        await navigator.clipboard.writeText(upiId);
        if (typeof UI !== 'undefined') UI.showToast('UPI ID copied.');
      } catch (error) {
        console.warn('Clipboard access was unavailable:', error);
        if (typeof UI !== 'undefined') UI.showToast('Could not copy the UPI ID. Select and copy it manually.', 'error');
      }
    });

    document.getElementById('confirmPaymentBtn').addEventListener('click', activateSelectedPlan);
    document.getElementById('cancelPlanBtn').addEventListener('click', closePlanModal);
    document.getElementById('planModal').addEventListener('click', function (event) {
      if (event.target === event.currentTarget) closePlanModal();
    });
    document.addEventListener('keydown', function (event) {
      if (event.key === 'Escape' && document.getElementById('planModal').classList.contains('is-open')) {
        closePlanModal();
      }
    });

    document.getElementById('logoutBtn').addEventListener('click', () => Auth.logout());
  });
})();
