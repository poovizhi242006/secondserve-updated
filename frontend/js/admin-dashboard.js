/* ==========================================================================
   SecondServe Platform Admin Portal Controller
   Handles Macro Platform Telemetry, Business Verification, User Moderation,
   Recovered Slot Audit Trail, and Complaint Resolution.
   ========================================================================== */

let adminFinanceChart = null;
let adminSectorChart = null;
let adminFinanceRange = 6;

document.addEventListener('DOMContentLoaded', async () => {
  if (!Auth.requireRole('ADMIN')) return;

  let db = await MockBackend.syncNow();
  const user = Auth.requireRole('ADMIN');
  if (!user) return;
  hydrateAdminHeader(user);

  const page = document.body.dataset.page;
  if (page === 'admin-subscriptions') {
    await migrateExistingSubscriptionsToBackend(db);
  }
  const renderPage = (latestDb) => {
    db = latestDb;
    if (page === 'admin-dashboard') renderAdminDashboard(db);
    if (page === 'admin-businesses') renderAdminBusinesses(db);
    if (page === 'admin-users') renderAdminUsers(db);
    if (page === 'admin-reports') renderAdminReports(db);
    if (page === 'admin-subscriptions') renderAdminSubscriptions(db);
    if (page === 'admin-revenue-reports') renderAdminRevenueReports(db);
    if (page === 'admin-doctors') loadAdminDoctorAccounts();
  };
  renderPage(db);
  if (page === 'admin-businesses') {
    await loadDoctorVerificationQueue();
    window.setInterval(() => {
      if (document.visibilityState === 'visible') {
        loadDoctorVerificationQueue({ notifyError: false });
      }
    }, 15000);
  }

  window.addEventListener('storage', (event) => {
    if (event.key !== APP_CONFIG.STORAGE_KEYS.DB_STATE || !event.newValue) return;
    try {
      renderPage(JSON.parse(event.newValue));
    } catch (error) {
      console.warn('Updated admin portal data could not be read:', error);
      UI.showToast('Could not refresh platform data. Reload the admin portal to try again.', 'error');
    }
  });
  window.addEventListener('secondserve:db-updated', (event) => {
    renderPage(event.detail || MockBackend.init());
  });
});

async function migrateExistingSubscriptionsToBackend(db) {
  const businesses = db.businesses.filter((business) =>
    business.subscriptionStatus === 'ACTIVE' || business.subscriptionStatus === 'REVOKED'
  );
  const failures = [];
  for (const business of businesses) {
    const owner = db.users.find((user) =>
      user.id === business.ownerUserId || user.id === business.ownerId
    );
    if (!owner) {
      failures.push(`${business.name}: owner account missing`);
      continue;
    }
    try {
      await BackendApi.request('/admin/subscriptions', {
        method: 'PUT',
        body: {
          businessEmail: owner.email,
          plan: business.subscriptionPlan || 'STARTER',
          active: business.subscriptionStatus === 'ACTIVE'
        }
      });
    } catch (error) {
      failures.push(`${business.name}: ${error.message}`);
    }
  }
  if (failures.length) {
    UI.showToast(`Some hospital subscriptions need server sync: ${failures.slice(0, 3).join('; ')}`, 'error');
  }
}

function hydrateAdminHeader(user) {
  const nameEl = document.getElementById('adminUserName');
  const logoutBtn = document.getElementById('logoutBtn');
  const resetDemoBtn = document.getElementById('resetDemoStateBtn');

  if (nameEl) nameEl.textContent = user.fullName;
  if (logoutBtn) logoutBtn.addEventListener('click', () => Auth.logout());

  if (resetDemoBtn) {
    resetDemoBtn.addEventListener('click', async () => {
      if (!window.confirm('Reset business, customer, appointment, feedback, support, expense, and payment demo data? The administrator account will be kept.')) return;
      resetDemoBtn.disabled = true;
      const state = await MockBackend.resetToCleanDatabase();
      UI.showToast('Platform demo data reset. Admin account retained.');
      if (document.body.dataset.page === 'admin-dashboard') renderAdminDashboard(state);
      setTimeout(() => { resetDemoBtn.disabled = false; }, 500);
    });
  }
}

function renderAdminSubscriptions(db) {
    const body = document.getElementById('adminSubscriptionBody');
    if (!body) return;

    const businesses = db.businesses.filter((business) => !business.deleted);
    const subscribed = businesses.filter((business) =>
      business.subscriptionStatus === 'ACTIVE' || ['PRO', 'ENTERPRISE'].includes(business.subscriptionPlan)
    );
    const growthCount = businesses.filter((business) =>
      business.subscriptionStatus === 'ACTIVE' && business.subscriptionPlan === 'PRO'
    ).length;
    const enterpriseCount = businesses.filter((business) =>
      business.subscriptionStatus === 'ACTIVE' && business.subscriptionPlan === 'ENTERPRISE'
    ).length;

    document.getElementById('subscriptionActiveCount').textContent = subscribed.length;
    document.getElementById('subscriptionGrowthCount').textContent = growthCount;
    document.getElementById('subscriptionEnterpriseCount').textContent = enterpriseCount;

    body.innerHTML = businesses.length
      ? businesses.map((business) => {
          const plan = ['PRO', 'ENTERPRISE', 'STARTER'].includes(business.subscriptionPlan)
            ? business.subscriptionPlan
            : 'STARTER';
          const seatLimit = plan === 'ENTERPRISE'
            ? 'Unlimited'
            : plan === 'PRO'
              ? '10'
              : '1';
          const isActive = business.subscriptionStatus === 'ACTIVE';
          const planName = plan === 'PRO'
            ? 'Hospital Growth'
            : plan === 'ENTERPRISE'
              ? 'Hospital Enterprise'
              : 'Hospital Starter';

          return `
            <tr>
              <td><strong>${UI.escapeHtml(business.name)}</strong><small class="hospital-team-email">${UI.escapeHtml(business.category || 'Hospital')}</small></td>
              <td>${planName}</td>
              <td>${seatLimit} doctor${seatLimit === '1' ? '' : 's'}</td>
              <td><span class="badge ${isActive ? 'badge-lime' : 'badge-neutral'}">${isActive ? 'ACTIVE' : 'NOT ASSIGNED'}</span></td>
              <td>
                <select class="form-control" aria-label="Subscription plan for ${UI.escapeHtml(business.name)}" data-subscription-plan="${business.id}">
                  <option value="STARTER" ${plan === 'STARTER' ? 'selected' : ''}>Hospital Starter</option>
                  <option value="PRO" ${plan === 'PRO' ? 'selected' : ''}>Hospital Growth</option>
                  <option value="ENTERPRISE" ${plan === 'ENTERPRISE' ? 'selected' : ''}>Hospital Enterprise</option>
                </select>
                <button type="button" class="btn btn-lime btn-sm" data-subscription-save="${business.id}" style="margin-top:8px;">Assign &amp; Activate</button>
                ${isActive ? `<button type="button" class="btn btn-outline btn-sm" data-subscription-revoke="${business.id}" style="margin-left:6px;">Revoke</button>` : ''}
                <div class="subscription-row-message" data-subscription-message="${business.id}" role="status" aria-live="polite" hidden></div>
              </td>
            </tr>
          `;
        }).join('')
      : '<tr><td colspan="5" class="empty-state">No hospitals are registered yet.</td></tr>';

    body.querySelectorAll('[data-subscription-save]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = Number(button.dataset.subscriptionSave);
        const select = body.querySelector(`[data-subscription-plan="${id}"]`);
        const business = db.businesses.find((item) => item.id === id);
        if (!business || !select) return;
        const plan = select.value;
        const owner = db.users.find((user) =>
          user.id === business.ownerUserId || user.id === business.ownerId
        );
        if (!owner) {
          setSubscriptionRowMessage(body, id, 'The hospital owner account is missing; subscription access was not changed.');
          return;
        }
        setSubscriptionRowMessage(body, id, '');
        button.disabled = true;
        try {
          await BackendApi.request('/admin/subscriptions', {
            method: 'PUT',
            body: { businessEmail: owner.email, plan, active: true }
          });
        } catch (error) {
          button.disabled = false;
          const message = error.message === 'Hospital account not found.'
            ? 'Secure hospital account not found. Ask the hospital owner to sign in to the Business Portal once with the registered email, then retry.'
            : `Subscription activation failed: ${error.message}`;
          setSubscriptionRowMessage(body, id, message);
          return;
        }
        business.subscriptionPlan = plan;
        business.subscriptionStatus = 'ACTIVE';
        business.subscriptionAssignedAt = new Date().toISOString();
        business.subscriptionDoctorSeats = plan === 'ENTERPRISE' ? -1 : plan === 'PRO' ? 10 : 1;
        MockBackend.save(db);
        UI.showToast(`${business.name} subscribed to ${plan === 'PRO' ? 'Hospital Growth' : plan === 'ENTERPRISE' ? 'Hospital Enterprise' : 'Hospital Starter'}.`);
        renderAdminSubscriptions(MockBackend.init());
      });
    });

    body.querySelectorAll('[data-subscription-revoke]').forEach((button) => {
      button.addEventListener('click', async () => {
        const id = Number(button.dataset.subscriptionRevoke);
        const business = db.businesses.find((item) => item.id === id);
        if (!business) return;
        if (!window.confirm(`Revoke the subscription for ${business.name}? Their doctor access will be suspended.`)) return;
        const owner = db.users.find((user) =>
          user.id === business.ownerUserId || user.id === business.ownerId
        );
        if (!owner) {
          setSubscriptionRowMessage(body, id, 'The hospital owner account is missing; subscription access was not changed.');
          return;
        }
        setSubscriptionRowMessage(body, id, '');
        button.disabled = true;
        try {
          await BackendApi.request('/admin/subscriptions', {
            method: 'PUT',
            body: {
              businessEmail: owner.email,
              plan: business.subscriptionPlan || 'STARTER',
              active: false
            }
          });
        } catch (error) {
          button.disabled = false;
          setSubscriptionRowMessage(body, id, `Subscription revocation failed: ${error.message}`);
          return;
        }
        business.subscriptionStatus = 'REVOKED';
        business.subscriptionDoctorSeats = 0;
        business.subscriptionRevokedAt = new Date().toISOString();
        MockBackend.save(db);
        UI.showToast(`Subscription revoked for ${business.name}.`);
        renderAdminSubscriptions(MockBackend.init());
      });
    });
}

function setSubscriptionRowMessage(container, businessId, message) {
  const status = container.querySelector(`[data-subscription-message="${businessId}"]`);
  if (!status) {
    if (message) UI.showToast(message, 'error');
    return;
  }
  status.textContent = message;
  status.hidden = !message;
}

/* ==========================================================================
   1. PLATFORM OVERVIEW + MACRO CHART.JS ANALYTICS
   ========================================================================== */
function renderAdminDashboard(db) {
  const totalBusinesses = db.businesses.filter((business) => !business.deleted).length;
  const totalCustomers = db.users.filter((u) => u.role === 'CUSTOMER').length;
  const recoveredSlots = db.slots.filter((s) => s.status === 'RECOVERED').length;
  const cancelledSlots = db.slots.filter((s) => s.wasCancelled).length;
  const recoveryRate = cancelledSlots + recoveredSlots > 0
    ? Math.round((recoveredSlots / Math.max(cancelledSlots, recoveredSlots)) * 100)
    : 0;
  const confirmedBookings = db.bookings.filter((booking) => booking.status === 'CONFIRMED').length;
  const refundCount = db.bookings.filter((booking) =>
    booking.payment && booking.payment.refundStatus === 'REQUESTED'
  ).length;
  const incomeRecords = getPlatformIncomeRecords(db);
  const platformIncome = incomeRecords.reduce((sum, record) => sum + record.amount, 0);

  document.getElementById('kpiTotalBusinesses').textContent = totalBusinesses;
  document.getElementById('kpiTotalCustomers').textContent = totalCustomers;
  document.getElementById('kpiConfirmedBookings').textContent = confirmedBookings;
  document.getElementById('kpiRecoveryRate').textContent = `${recoveryRate}%`;
  document.getElementById('kpiPlatformRecovered').textContent = recoveredSlots;
  document.getElementById('kpiPlatformRevenue').textContent = formatAdminCurrency(platformIncome);
  document.getElementById('kpiRefundRequests').textContent = refundCount;

  // Pending Business Verifications Queue
  const pendingBody = document.getElementById('adminPendingBizBody');
  if (pendingBody) {
    const pendingList = db.businesses.filter((b) => !b.verified && !b.deleted);
    pendingBody.innerHTML = pendingList.length
      ? pendingList
          .map(
            (b) => `
          <tr>
            <td><strong>${UI.escapeHtml(b.name)}</strong></td>
            <td>${UI.escapeHtml(b.category)}</td>
            <td class="mono-num">${UI.escapeHtml(b.licenseNumber)}</td>
            <td><span class="badge badge-coral">PENDING REVIEW</span></td>
            <td>
              <button type="button" class="btn btn-lime btn-sm" data-quick-verify="${b.id}">
                Approve &amp; Verify
              </button>
            </td>
          </tr>
        `
          )
          .join('')
      : '<tr><td colspan="5" class="empty-state">All registered businesses are currently verified.</td></tr>';

    pendingBody.querySelectorAll('[data-quick-verify]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = Number(btn.dataset.quickVerify);
        const biz = db.businesses.find((b) => b.id === id);
        if (biz) {
          biz.verified = true;
          biz.status = 'VERIFIED';
          MockBackend.save(db);
          UI.showToast(`${biz.name} is now a Verified Provider.`);
          renderAdminDashboard(db);
        }
      });
    });
  }

  renderFinancialPulse(db, incomeRecords);
  renderExpenseList(db);
  renderSectorChart(db);
  renderAdminActivity(db, incomeRecords);
  bindAdminDashboardControls();
}

function renderAdminRevenueReports(db) {
  const incomeRecords = getPlatformIncomeRecords(db);
  renderFinancialPulse(db, incomeRecords);
  renderExpenseList(db);
  bindAdminDashboardControls();
}

function renderActiveAdminFinance(db) {
  if (document.body.dataset.page === 'admin-revenue-reports') {
    renderAdminRevenueReports(db);
    return;
  }
  renderAdminDashboard(db);
}

function formatAdminCurrency(amount) {
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: 0
  }).format(Number(amount) || 0);
}

function getPlatformIncomeRecords(db) {
  const records = [];
  const seen = new Set();
  const addRecord = (payment, businessId, businessName, fallbackDate) => {
    if (!payment || payment.status !== 'CUSTOMER_CONFIRMED') return;
    const amount = Number(payment.amount);
    if (!Number.isFinite(amount) || amount <= 0) return;
    const receiptId = payment.receiptId || `SUB-${businessId}-${payment.confirmedAt || fallbackDate || amount}`;
    if (seen.has(receiptId)) return;
    seen.add(receiptId);
    records.push({
      receiptId,
      businessId,
      businessName: businessName || 'Provider',
      amount,
      date: payment.confirmedAt || payment.paidAt || fallbackDate || new Date().toISOString()
    });
  };

  (db.subscriptionPayments || []).forEach((payment) => {
    const business = db.businesses.find((item) => item.id === payment.businessId);
    addRecord(payment, payment.businessId, payment.businessName || business?.name, payment.planUpdatedAt);
  });
  db.businesses.forEach((business) => {
    addRecord(
      business.subscriptionPayment,
      business.id,
      business.name,
      business.planUpdatedAt
    );
  });
  return records;
}

function renderFinancialPulse(db, incomeRecords) {
  const months = Number(adminFinanceRange) || 6;
  const expensesList = db.platformExpenses || [];
  const isSamplePreview = incomeRecords.length === 0 && expensesList.length === 0;
  const currentMonth = new Date();
  const buckets = [];
  for (let offset = months - 1; offset >= 0; offset -= 1) {
    const date = new Date(currentMonth.getFullYear(), currentMonth.getMonth() - offset, 1);
    buckets.push({
      key: `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`,
      label: date.toLocaleDateString('en-IN', { month: 'short', year: '2-digit' }),
      income: 0,
      expenses: 0
    });
  }
  const bucketByKey = new Map(buckets.map((bucket) => [bucket.key, bucket]));
  incomeRecords.forEach((record) => {
    const date = new Date(record.date);
    if (Number.isNaN(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    if (bucketByKey.has(key)) bucketByKey.get(key).income += record.amount;
  });
  expensesList.forEach((expense) => {
    const date = new Date(`${expense.date}T12:00:00`);
    if (Number.isNaN(date.getTime())) return;
    const key = `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    if (bucketByKey.has(key)) bucketByKey.get(key).expenses += Number(expense.amount) || 0;
  });

  if (isSamplePreview) {
    buckets.forEach((bucket, index) => {
      const monthsAgo = buckets.length - index - 1;
      bucket.income = Math.max(8000, 36000 - monthsAgo * 2500);
      bucket.expenses = Math.max(5000, 22000 - monthsAgo * 1400);
    });
  }

  const income = buckets.reduce((sum, item) => sum + item.income, 0);
  const expenses = buckets.reduce((sum, item) => sum + item.expenses, 0);
  const net = income - expenses;
  document.getElementById('financeIncomeLabel').textContent =
    isSamplePreview ? 'SAMPLE INCOME' : 'REPORTED INCOME';
  document.getElementById('financeCostsLabel').textContent =
    isSamplePreview ? 'SAMPLE COSTS' : 'RECORDED COSTS';
  document.getElementById('financeIncome').textContent = formatAdminCurrency(income);
  document.getElementById('financeCosts').textContent = formatAdminCurrency(expenses);
  document.getElementById('financeNet').textContent = formatAdminCurrency(net);
  document.getElementById('financeNetLabel').textContent = isSamplePreview
    ? 'Illustrative net result'
    : net > 0 ? 'Operating profit · before tax' : net < 0 ? 'Operating loss' : 'Break-even';
  document.getElementById('financePreviewNotice').hidden = !isSamplePreview;
  document.getElementById('financeDisclaimer').textContent = isSamplePreview
    ? 'Sample values are for presentation only and are not saved to your platform ledger.'
    : 'Only customer-confirmed subscription records are counted as income; payment verification and tax accounting are not provided by this demo.';

  const canvas = document.getElementById('platformProfitLossChart');
  if (!canvas || typeof Chart === 'undefined') return;
  canvas.setAttribute('aria-label', isSamplePreview
    ? 'Illustrative sample monthly subscription income, costs and net result'
    : 'Monthly subscription income, costs and net result');
  if (adminFinanceChart) adminFinanceChart.destroy();

  const context = canvas.getContext('2d');
  const incomeGradient = context.createLinearGradient(0, 0, 0, 300);
  incomeGradient.addColorStop(0, 'rgba(227, 100, 136, 0.2)');
  incomeGradient.addColorStop(1, 'rgba(227, 100, 136, 0)');
  const netGradient = context.createLinearGradient(0, 0, 0, 300);
  netGradient.addColorStop(0, 'rgba(184, 51, 90, 0.1)');
  netGradient.addColorStop(1, 'rgba(184, 51, 90, 0)');
  const compactCurrency = (value) => {
    const amount = Number(value) || 0;
    if (Math.abs(amount) >= 1000000) return `₹${(amount / 1000000).toFixed(1)}m`;
    if (Math.abs(amount) >= 1000) return `₹${Math.round(amount / 1000)}k`;
    return `₹${amount}`;
  };
  adminFinanceChart = new Chart(canvas, {
    type: 'line',
    data: {
      labels: buckets.map((bucket) => bucket.label),
      datasets: [
        {
          type: 'line',
          label: isSamplePreview ? 'Sample subscription income' : 'Subscription income',
          data: buckets.map((bucket) => bucket.income),
          backgroundColor: incomeGradient,
          borderColor: '#e36488',
          borderWidth: 3.5,
          fill: true,
          tension: 0.42,
          cubicInterpolationMode: 'monotone',
          pointRadius: 4,
          pointHoverRadius: 7,
          pointBackgroundColor: '#e36488',
          pointBorderColor: '#fff',
          pointBorderWidth: 2.5,
          pointHitRadius: 12,
          borderJoinStyle: 'round'
        },
        {
          type: 'line',
          label: isSamplePreview ? 'Sample operating costs' : 'Recorded operating costs',
          data: buckets.map((bucket) => bucket.expenses),
          backgroundColor: 'rgba(41, 41, 41, 0.06)',
          borderColor: '#1e1118',
          borderWidth: 2.5,
          borderDash: [7, 5],
          fill: false,
          tension: 0.42,
          cubicInterpolationMode: 'monotone',
          pointRadius: 3,
          pointHoverRadius: 7,
          pointBackgroundColor: '#1e1118',
          pointBorderColor: '#fff',
          pointBorderWidth: 2,
          pointHitRadius: 12,
          borderJoinStyle: 'round'
        },
        {
          type: 'line',
          label: isSamplePreview ? 'Sample net result' : 'Net result',
          data: buckets.map((bucket) => bucket.income - bucket.expenses),
          borderColor: '#b8335a',
          backgroundColor: netGradient,
          fill: false,
          tension: 0.42,
          cubicInterpolationMode: 'monotone',
          borderWidth: 2.5,
          borderDash: [2, 4],
          pointRadius: 3,
          pointHoverRadius: 7,
          pointBackgroundColor: '#b8335a',
          pointBorderColor: '#fff',
          pointBorderWidth: 2.5,
          pointHitRadius: 12
        }
      ]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      animation: { duration: 900, easing: 'easeOutQuart' },
      interaction: { mode: 'index', intersect: false },
      plugins: {
        legend: {
          position: 'bottom',
          align: 'start',
          labels: {
            color: '#34434a',
            usePointStyle: true,
            pointStyle: 'circle',
            boxWidth: 9,
            boxHeight: 9,
            padding: 22,
            font: { family: 'Inter, sans-serif', size: 11, weight: '600' }
          }
        },
        tooltip: {
          backgroundColor: '#17272b',
          titleColor: '#fff',
          bodyColor: '#e4eff0',
          borderColor: 'rgba(184, 51, 90, 0.5)',
          borderWidth: 1,
          padding: 12,
          cornerRadius: 12,
          displayColors: true,
          callbacks: {
            label: (item) => `${item.dataset.label}: ${formatAdminCurrency(item.parsed.y)}`
          }
        }
      },
      layout: { padding: { top: 14, right: 12, bottom: 0, left: 5 } },
      scales: {
        x: {
          grid: { display: false },
          border: { display: false },
          ticks: {
            color: '#53636a',
            maxRotation: 0,
            padding: 10,
            font: { family: 'Inter, sans-serif', size: 11, weight: '500' }
          }
        },
        y: {
          beginAtZero: true,
          border: { display: false },
          grid: {
            color: (gridContext) => gridContext.tick.value === 0
              ? 'rgba(25, 50, 58, .22)'
              : 'rgba(25, 50, 58, .08)',
            drawTicks: false
          },
          ticks: {
            color: '#53636a',
            padding: 10,
            maxTicksLimit: 6,
            callback: (value) => compactCurrency(value),
            font: { family: 'JetBrains Mono, monospace', size: 10 }
          }
        }
      }
    }
  });
}

function renderSectorChart(db) {
  const canvas = document.getElementById('sectorDistributionChart');
  if (!canvas || typeof Chart === 'undefined') return;
  const emptyState = document.getElementById('sectorChartEmpty');
  const categories = {};
  db.businesses.forEach((business) => {
    const category = business.category || 'Uncategorized';
    categories[category] = (categories[category] || 0) + 1;
  });

  if (adminSectorChart) adminSectorChart.destroy();
  canvas.hidden = db.businesses.length === 0;
  emptyState.hidden = db.businesses.length > 0;
  if (db.businesses.length === 0) return;
  adminSectorChart = new Chart(canvas, {
    type: 'doughnut',
    data: {
      labels: Object.keys(categories),
      datasets: [{
        data: Object.values(categories),
        backgroundColor: ['#b8335a', '#e36488', '#f4b8c8', '#49303b', '#a7f3d0', '#facc78'],
        borderColor: '#fff',
        borderWidth: 3,
        hoverOffset: 8
      }]
    },
    options: {
      responsive: true,
      maintainAspectRatio: false,
      cutout: '68%',
      plugins: { legend: { position: 'bottom', labels: { usePointStyle: true, padding: 14 } } }
    }
  });
}

function renderAdminActivity(db, incomeRecords) {
  const container = document.getElementById('adminActivityFeed');
  if (!container) return;
  const activities = [];
  db.bookings.forEach((booking) => {
    const business = db.businesses.find((item) => item.id === booking.businessId);
    const customer = db.users.find((item) => item.id === booking.customerId);
    const service = db.services.find((item) => item.id === booking.serviceId);
    activities.push({
      title: booking.status === 'CANCELLED' ? 'Appointment cancelled' : 'Appointment updated',
      detail: `${customer?.fullName || 'Customer'} · ${service?.name || 'Service'} · ${business?.name || 'Provider'}`,
      date: booking.createdAt || booking.updatedAt
    });
    if (booking.payment && booking.payment.refundStatus === 'REQUESTED') {
      activities.push({
        title: 'Patient refund request',
        detail: `${formatAdminCurrency(booking.payment.refundAmount || booking.payment.amount)} · ${business?.name || 'Provider'}`,
        date: booking.payment.refundRequestedAt || booking.updatedAt
      });
    }
  });
  incomeRecords.forEach((record) => activities.push({
    title: 'Subscription payment reported',
    detail: `${record.businessName} · ${formatAdminCurrency(record.amount)} · ${record.receiptId}`,
    date: record.date
  }));
  db.businesses.forEach((business) => {
    if (business.createdAt) activities.push({
      title: 'Business joined the network',
      detail: `${business.name} · ${business.category || 'Provider'}`,
      date: business.createdAt
    });
  });

  activities.sort((first, second) => new Date(second.date || 0) - new Date(first.date || 0));
  const latest = activities.slice(0, 6);
  container.innerHTML = latest.length
    ? latest.map((item) => {
        const date = item.date && !Number.isNaN(new Date(item.date).getTime())
          ? new Date(item.date).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' })
          : 'Recent';
        return `<article class="admin-activity-item"><span class="admin-activity-dot"></span><div><strong>${UI.escapeHtml(item.title)}</strong><p>${UI.escapeHtml(item.detail)}</p></div><time>${date}</time></article>`;
      }).join('')
    : '<div class="admin-activity-empty">Activity from connected portals will appear here.</div>';
}

function bindAdminDashboardControls() {
  const rangeSelect = document.getElementById('adminFinancialRange');
  if (rangeSelect && !rangeSelect.dataset.bound) {
    rangeSelect.dataset.bound = 'true';
    rangeSelect.addEventListener('change', () => {
      adminFinanceRange = Number(rangeSelect.value) || 6;
      renderActiveAdminFinance(MockBackend.init());
    });
  }

  const expenseDate = document.getElementById('expenseDate');
  if (expenseDate && !expenseDate.value) expenseDate.value = new Date().toISOString().slice(0, 10);
  const form = document.getElementById('adminExpenseForm');
  if (!form || form.dataset.bound) return;
  form.dataset.bound = 'true';
  form.addEventListener('submit', (event) => {
    event.preventDefault();
    const description = document.getElementById('expenseDescription').value.trim();
    const amount = Number(document.getElementById('expenseAmount').value);
    const date = document.getElementById('expenseDate').value;
    if (!description || !Number.isFinite(amount) || amount <= 0 || !date) {
      UI.showToast('Enter an expense description, a positive amount, and a date.', 'error');
      return;
    }

    const latestDb = MockBackend.init();
    if (!Array.isArray(latestDb.platformExpenses)) latestDb.platformExpenses = [];
    latestDb.platformExpenses.push({
      id: Date.now(),
      description,
      amount,
      date,
      createdBy: Auth.getCurrentUser().id,
      createdAt: new Date().toISOString()
    });
    MockBackend.save(latestDb);
    form.reset();
    document.getElementById('expenseDate').value = new Date().toISOString().slice(0, 10);
    UI.showToast('Operating cost added to the platform ledger.');
    renderActiveAdminFinance(latestDb);
  });
}

function renderExpenseList(db) {
  const container = document.getElementById('adminExpenseList');
  if (!container) return;
  const expenses = (db.platformExpenses || []).slice().sort((first, second) =>
    new Date(second.date) - new Date(first.date)
  );
  document.getElementById('expenseRecordCount').textContent = String(expenses.length);
  container.innerHTML = expenses.length
    ? expenses.slice(0, 5).map((expense) => `
        <div class="expense-row">
          <div><strong>${UI.escapeHtml(expense.description)}</strong><small>${UI.escapeHtml(expense.date)}</small></div>
          <div class="expense-row-actions"><b>${formatAdminCurrency(expense.amount)}</b><button type="button" data-remove-expense="${UI.escapeHtml(expense.id)}" aria-label="Remove ${UI.escapeHtml(expense.description)}">×</button></div>
        </div>
      `).join('')
    : '<div class="expense-empty">No operating costs recorded.</div>';

  container.querySelectorAll('[data-remove-expense]').forEach((button) => {
    button.addEventListener('click', () => {
      if (!window.confirm('Remove this operating cost from the platform ledger?')) return;
      const latestDb = MockBackend.init();
      latestDb.platformExpenses = (latestDb.platformExpenses || []).filter(
        (expense) => String(expense.id) !== button.dataset.removeExpense
      );
      MockBackend.save(latestDb);
      renderActiveAdminFinance(latestDb);
      UI.showToast('Operating cost removed from the ledger.');
    });
  });
}

/* ==========================================================================
   2. BUSINESS VERIFICATION & ACCOUNT MANAGEMENT
   ========================================================================== */
let doctorVerificationQueueLoading = false;

async function loadDoctorVerificationQueue({ notifyError = true } = {}) {
  const body = document.getElementById('adminDoctorVerificationBody');
  if (!body || doctorVerificationQueueLoading) return;
  doctorVerificationQueueLoading = true;
  const dialog = document.getElementById('doctorVerificationDialog');
  let selectedDoctor = null;

  function closeDoctorDialog() {
    if (dialog && dialog.open) dialog.close();
    selectedDoctor = null;
  }

  function showDoctorDialog(doctor) {
    selectedDoctor = doctor;
    document.getElementById('doctorReviewName').textContent = doctor.fullName || 'Not provided';
    document.getElementById('doctorReviewEmail').textContent = doctor.email || 'Not provided';
    document.getElementById('doctorReviewHospital').textContent = doctor.hospitalName || 'Hospital';
    document.getElementById('doctorReviewDepartment').textContent = doctor.department || 'Not specified';
    document.getElementById('doctorReviewPhone').textContent = doctor.phone || 'Not provided';
    document.getElementById('doctorReviewLicense').textContent = doctor.licenseNumber || 'Not provided';
    document.getElementById('doctorReviewCreated').textContent = doctor.createdAt
      ? new Date(doctor.createdAt).toLocaleString()
      : 'Not available';
    document.getElementById('doctorReviewNextStep').textContent =
      doctor.status === 'PENDING_APPROVAL'
        ? 'This doctor has already activated their account. Approving will enable hospital access.'
        : 'Approving this profile lets the doctor use the shared invitation link to finish account activation.';
    dialog.showModal();
  }

  if (dialog && !dialog.dataset.bound) {
    dialog.dataset.bound = 'true';
    dialog.querySelector('[data-close-doctor-review]').addEventListener('click', closeDoctorDialog);
    dialog.querySelectorAll('[data-review-doctor]').forEach((button) => {
      button.addEventListener('click', async () => {
        if (!selectedDoctor) return;
        const action = button.dataset.reviewDoctor;
        const actionButtons = dialog.querySelectorAll('[data-review-doctor]');
        actionButtons.forEach((item) => { item.disabled = true; });
        try {
          await BackendApi.request(
            `/admin/doctor-verifications/${encodeURIComponent(selectedDoctor.invitationId)}/${action}`,
            { method: 'POST' }
          );
          const approvedBeforeActivation = action === 'approve' && selectedDoctor.status !== 'PENDING_APPROVAL';
          closeDoctorDialog();
          UI.showToast(action === 'approve'
            ? approvedBeforeActivation
              ? 'Doctor profile approved. They can now activate using the hospital invitation link.'
              : 'Doctor profile approved and hospital access activated.'
            : 'Doctor profile rejected.');
          await loadDoctorVerificationQueue();
        } catch (error) {
          UI.showToast(`Could not ${action} doctor profile: ${error.message}`, 'error');
        } finally {
          actionButtons.forEach((item) => { item.disabled = false; });
        }
      });
    });
  }

  try {
    const pending = await BackendApi.request('/admin/doctor-verifications');
    body.innerHTML = pending.length
      ? pending.map((doctor) => `
        <tr>
          <td><strong>${UI.escapeHtml(doctor.fullName)}</strong><small class="hospital-team-email">${UI.escapeHtml(doctor.email)}</small></td>
          <td>${UI.escapeHtml(doctor.hospitalName || 'Hospital')}</td>
          <td>${UI.escapeHtml(doctor.department || 'Not specified')}</td>
          <td><span class="badge badge-coral">${doctor.status === 'PENDING_APPROVAL' ? 'ACCOUNT · AWAITING APPROVAL' : 'PROFILE · AWAITING REVIEW'}</span></td>
          <td><button type="button" class="btn btn-outline btn-sm" data-view-doctor="${UI.escapeHtml(doctor.invitationId)}">View profile</button></td>
        </tr>
      `).join('')
      : '<tr><td colspan="5" class="empty-state">No doctor profiles are waiting for review.</td></tr>';

    body.querySelectorAll('[data-view-doctor]').forEach((button) => {
      button.addEventListener('click', () => {
        const doctor = pending.find((item) => String(item.invitationId) === button.dataset.viewDoctor);
        if (doctor) showDoctorDialog(doctor);
      });
    });
  } catch (error) {
    body.innerHTML = '<tr><td colspan="5" class="empty-state">Doctor verification requests could not be loaded.</td></tr>';
    if (notifyError) UI.showToast(`Could not load doctor verification requests: ${error.message}`, 'error');
  } finally {
    doctorVerificationQueueLoading = false;
  }
}

function renderAdminBusinesses(db) {
  const tbody = document.getElementById('adminBusinessesBody');
  if (!tbody) return;

  const visibleBusinesses = db.businesses.filter((business) => !business.deleted);
  tbody.innerHTML = visibleBusinesses.length
    ? visibleBusinesses.map(
      (b) => `
      <tr>
        <td>
          <strong>${UI.escapeHtml(b.name)}</strong>
          <div style="font-size:12px;color:var(--color-text-secondary);">
            ${b.address ? `<div>Address: ${UI.escapeHtml(b.address)}</div>` : ''}
            ${b.city ? `<div>City: ${UI.escapeHtml(b.city)}</div>` : ''}
            ${b.upiId ? `<div>Patient payment UPI: ${UI.escapeHtml(b.upiId)}</div>` : ''}
          </div>
        </td>
        <td>${UI.escapeHtml(b.category)}</td>
        <td class="mono-num">${UI.escapeHtml(b.licenseNumber)}</td>
        <td>
          <span class="badge ${b.verified ? 'badge-lime' : 'badge-coral'}">
            ${b.verified ? 'VERIFIED' : 'PENDING'}
          </span>
        </td>
        <td>
          ${
            !b.verified
              ? `<div style="display:flex;gap:8px;flex-wrap:wrap;"><button type="button" class="btn btn-lime btn-sm" data-verify-biz="${b.id}">Verify Business</button><button type="button" class="btn btn-coral btn-sm" data-delete-pending-biz="${b.id}">Delete Pending</button></div>`
              : `<button type="button" class="btn btn-outline btn-sm" data-revoke-biz="${b.id}">Revoke Verification</button>`
          }
        </td>
      </tr>
    `
    )
    .join('')
    : '<tr><td colspan="5" class="empty-state">No business listings are awaiting review.</td></tr>';

  tbody.querySelectorAll('[data-verify-biz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const biz = db.businesses.find((b) => b.id === Number(btn.dataset.verifyBiz));
      if (biz) {
        biz.verified = true;
        biz.status = 'VERIFIED';
        MockBackend.save(db);
        UI.showToast(`${biz.name} verified.`);
        renderAdminBusinesses(db);
      }
    });
  });

  tbody.querySelectorAll('[data-delete-pending-biz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const latestDb = MockBackend.init();
      const businessId = Number(btn.dataset.deletePendingBiz);
      const business = latestDb.businesses.find(
        (item) => item.id === businessId && !item.verified && !item.deleted
      );
      if (!business) {
        UI.showToast('This pending listing is no longer available.', 'error');
        renderAdminBusinesses(latestDb);
        return;
      }
      if (!window.confirm(
        `Remove ${business.name} from verification and the customer directory? Existing booking history will be preserved.`
      )) return;

      business.deleted = true;
      business.status = 'REMOVED';
      MockBackend.save(latestDb);
      UI.showToast(`${business.name} was removed from the provider directory.`);
      renderAdminBusinesses(latestDb);
    });
  });

  tbody.querySelectorAll('[data-revoke-biz]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const biz = db.businesses.find((b) => b.id === Number(btn.dataset.revokeBiz));
      if (biz) {
        biz.verified = false;
        biz.status = 'PENDING';
        MockBackend.save(db);
        UI.showToast(`${biz.name} set to pending review.`, 'error');
        renderAdminBusinesses(db);
      }
    });
  });
}

/* ==========================================================================
   3. PLATFORM-OWNED DOCTOR ACCOUNTS
   ========================================================================== */
let adminDoctorAccountsLoading = false;

async function loadAdminDoctorAccounts() {
  const body = document.getElementById('adminDoctorAccountsBody');
  const form = document.getElementById('doctorAccountForm');
  const recoveryForm = document.getElementById('adminSessionRecoveryForm');
  const businessSelect = document.getElementById('doctorAccountBusinessId');
  const businessHint = document.getElementById('doctorAccountHospitalHint');
  if (!body || !form || !recoveryForm || !businessSelect || adminDoctorAccountsLoading) return;
  adminDoctorAccountsLoading = true;
  const adminUser = Auth.getCurrentUser('ADMIN');
  const createButton = document.getElementById('doctorAccountSubmit');
  let pendingDoctorDeleteId = null;

  function showSessionRecovery(message = '') {
    recoveryForm.hidden = false;
    createButton.disabled = true;
    body.innerHTML = `<tr><td colspan="6" class="empty-state">${UI.escapeHtml(message || 'Reconnect your secure admin session to view doctor accounts.')}</td></tr>`;
  }

  async function loadHospitalOptions() {
    businessSelect.disabled = true;
    businessSelect.innerHTML = '<option value="">Loading hospitals...</option>';
    try {
      const hospitals = await BackendApi.request('/admin/doctor-verifications/hospitals');
      businessSelect.innerHTML = hospitals.length
        ? '<option value="">Select a hospital</option>' + hospitals.map((hospital) => `
            <option value="${UI.escapeHtml(String(hospital.id))}">${UI.escapeHtml(hospital.businessName || hospital.email)} — ${UI.escapeHtml(hospital.email)}</option>
          `).join('')
        : '<option value="">No eligible hospitals available</option>';
      businessSelect.disabled = hospitals.length === 0;
      createButton.disabled = hospitals.length === 0 || !Auth.getBackendToken('ADMIN');
      if (businessHint) {
        businessHint.textContent = hospitals.length
          ? 'Choose the hospital that should manage this doctor and their appointments.'
          : 'No eligible hospital accounts are connected to the secure server yet. Have the hospital sign in first and check its subscription capacity.';
      }
    } catch (error) {
      businessSelect.innerHTML = '<option value="">Hospital list unavailable</option>';
      businessSelect.disabled = true;
      createButton.disabled = true;
      if (businessHint) businessHint.textContent = `Hospitals could not be loaded: ${error.message}`;
      if (error.status === 403) {
        showSessionRecovery('Reconnect your secure admin access to load hospitals.');
      } else {
        UI.showToast(`Could not load hospitals: ${error.message}`, 'error');
      }
    }
  }

  if (!Auth.getBackendToken('ADMIN')) showSessionRecovery();
  else await loadHospitalOptions();

  async function renderDoctorAccounts() {
    if (!Auth.getBackendToken('ADMIN')) {
      showSessionRecovery();
      return;
    }
    try {
      const accounts = await BackendApi.request('/admin/doctor-verifications/accounts');
      body.innerHTML = accounts.length
        ? accounts.map((doctor) => `
          <tr>
            <td><strong>${UI.escapeHtml(doctor.fullName)}</strong></td>
            <td>${UI.escapeHtml(doctor.email)}</td>
            <td>${UI.escapeHtml(doctor.department || 'Not assigned')}</td>
            <td>${UI.escapeHtml(doctor.businessName || 'Not assigned')}</td>
            <td>
              <span class="badge ${doctor.active ? 'badge-lime' : 'badge-neutral'}">${doctor.active ? 'ACTIVE' : 'REMOVED'}</span>
              ${doctor.active && doctor.forcePasswordChange ? '<span class="badge badge-coral" style="margin-left:6px">PASSWORD CHANGE PENDING</span>' : ''}
            </td>
            <td>
              <div class="admin-doctor-actions">
              ${doctor.active
                ? `<button type="button" class="btn btn-coral btn-sm" data-remove-doctor="${doctor.id}">Remove access</button>`
                : ''}
              <button type="button" class="btn btn-coral btn-sm admin-doctor-delete" data-delete-doctor="${doctor.id}">Delete</button>
              </div>
            </td>
          </tr>
        `).join('')
        : '<tr><td colspan="6" class="empty-state">No doctor accounts have been created yet.</td></tr>';

      body.querySelectorAll('[data-remove-doctor]').forEach((button) => {
        button.addEventListener('click', async () => {
          const doctorId = Number(button.dataset.removeDoctor);
          const doctor = accounts.find((item) => item.id === doctorId);
          if (!doctor) return;
          const confirmed = await UI.confirmDialog({
            title: 'Remove Doctor Portal access?',
            message: `Revoke sign-in access for ${doctor.fullName} (${doctor.email})? The account will remain listed as removed.`,
            confirmText: 'Remove access',
            cancelText: 'Keep access',
            tone: 'danger',
            eyebrowText: 'SECONDSERVE · DOCTOR ACCESS',
            noteText: 'The account will remain listed as removed, and its appointment history will be kept.'
          });
          if (!confirmed) return;
          button.disabled = true;
          try {
            await BackendApi.request(`/admin/doctor-verifications/accounts/${doctorId}`, { method: 'DELETE' });
            UI.showToast('Doctor account removed.');
            await renderDoctorAccounts();
          } catch (error) {
            button.disabled = false;
            UI.showToast(`Could not remove doctor account: ${error.message}`, 'error');
          }
        });
      });

      body.querySelectorAll('[data-delete-doctor]').forEach((button) => {
        button.addEventListener('click', async () => {
          const doctorId = Number(button.dataset.deleteDoctor);
          const doctor = accounts.find((item) => item.id === doctorId);
          if (!doctor) return;
          const confirmed = await UI.confirmDialog({
            title: 'Permanently delete doctor account?',
            message: `Delete ${doctor.fullName} (${doctor.email}) and remove this email from the authorized doctor list? This cannot be undone.`,
            confirmText: 'Delete account',
            cancelText: 'Keep account',
            tone: 'danger',
            eyebrowText: 'SECONDSERVE · DOCTOR ACCESS',
            noteText: 'Accounts with linked appointment or invitation history cannot be deleted. Use Remove access to prevent sign-in while preserving that history.'
          });
          if (!confirmed) return;
          await permanentlyDeleteDoctor(doctorId, button);
        });
      });
    } catch (error) {
      const message = error.status === 403
        ? 'Your secure admin session is missing or expired. Sign out, sign in again, and retry. If it persists, deploy the latest backend.'
        : error.status === 404
          ? 'The doctor-account API is not available on the server yet. Deploy the latest backend and retry.'
        : `Doctor accounts could not be loaded: ${error.message}`;
      if (error.status === 403) {
        showSessionRecovery(message);
      } else {
        body.innerHTML = `<tr><td colspan="6" class="empty-state">${UI.escapeHtml(message)}</td></tr>`;
      }
      UI.showToast(message, 'error');
    }
  }

  async function permanentlyDeleteDoctor(doctorId, button = null, afterReconnect = false) {
    if (button) {
      button.disabled = true;
      button.textContent = 'Deleting...';
    }
    try {
      await BackendApi.request(`/admin/doctor-verifications/accounts/${doctorId}/permanent`, { method: 'DELETE' });
      pendingDoctorDeleteId = null;
      UI.showToast('Doctor account permanently deleted.');
      await renderDoctorAccounts();
    } catch (error) {
      if (button) {
        button.disabled = false;
        button.textContent = 'Delete';
      }
      if (error.status === 403 && !afterReconnect) {
        pendingDoctorDeleteId = doctorId;
        showSessionRecovery('Reconnect your secure admin access to finish deleting this doctor account.');
        UI.showToast('Reconnect admin access to complete the pending deletion.', 'error');
        return;
      }
      const message = error.status === 403
        ? 'Admin access was renewed, but the configured server still rejects permanent deletion. Deploy the latest backend and retry.'
        : error.status === 404
          ? 'Permanent deletion is not available on the configured backend yet. Deploy the latest backend and retry.'
          : `Could not delete doctor account: ${error.message}`;
      UI.showToast(message, 'error');
    }
  }

  if (!recoveryForm.dataset.bound) {
    recoveryForm.dataset.bound = 'true';
    recoveryForm.addEventListener('submit', async (event) => {
      event.preventDefault();
      const passwordInput = document.getElementById('adminSessionPassword');
      const message = document.getElementById('adminSessionRecoveryMessage');
      const submit = document.getElementById('adminSessionRecoverySubmit');
      message.hidden = true;
      submit.disabled = true;
      submit.textContent = 'Verifying admin access...';
      try {
        const password = passwordInput.value;
        const backendAuth = await BackendApi.login(adminUser.email, password);
        if (backendAuth.role !== 'ADMIN' ||
            backendAuth.email.toLowerCase() !== adminUser.email.toLowerCase()) {
          throw new Error('The secure account does not match this platform administrator.');
        }
        const localState = MockBackend.init();
        const localAdmin = localState.users.find((item) =>
          item.id === localState.adminUserId && item.role === 'ADMIN'
        );
        if (!localAdmin) {
          throw new Error('The local administrator record could not be found.');
        }
        const passwordRecord = await hashAdminPassword(password);
        localAdmin.passwordHash = passwordRecord.hash;
        localAdmin.passwordSalt = passwordRecord.salt;
        const cloudSaved = await MockBackend.save(localState);
        if (!cloudSaved) {
          const syncMessage = pendingDoctorDeleteId === null
            ? 'Secure admin access is reconnected. Firebase profile sync failed, but this admin session can continue.'
            : 'Secure admin access is reconnected. Firebase profile sync failed; the pending deletion will now retry.';
          UI.showToast(syncMessage, 'error');
        }
        Auth.saveSession({ ...adminUser, backendUserId: backendAuth.userId }, backendAuth.token);
        passwordInput.value = '';
        recoveryForm.hidden = true;
        await loadHospitalOptions();
        const doctorIdToDelete = pendingDoctorDeleteId;
        pendingDoctorDeleteId = null;
        await renderDoctorAccounts();
        if (doctorIdToDelete !== null) {
          await permanentlyDeleteDoctor(doctorIdToDelete, null, true);
        }
      } catch (error) {
        message.textContent = error.status === 401
          ? 'The backend does not recognize this password. Update SECOND_SERVE_ADMIN_PASSWORD on the backend, restart it, then retry with that password.'
          : error.message;
        message.hidden = false;
      } finally {
        submit.disabled = false;
        submit.textContent = 'Reconnect admin access';
      }
    });
  }

  if (!form.dataset.bound) {
    form.dataset.bound = 'true';
    form.addEventListener('submit', async (event) => {
      event.preventDefault();
      const submit = document.getElementById('doctorAccountSubmit');
      submit.disabled = true;
      submit.textContent = 'Creating account...';
      try {
        await BackendApi.request('/admin/doctor-verifications/accounts', {
          method: 'POST',
          body: {
            fullName: document.getElementById('doctorAccountName').value.trim(),
            email: document.getElementById('doctorAccountEmail').value.trim().toLowerCase(),
            department: document.getElementById('doctorAccountDepartment').value.trim(),
            businessId: Number(businessSelect.value),
            temporaryPassword: document.getElementById('doctorAccountPassword').value
          }
        });
        form.reset();
        UI.showToast('Doctor account created. Share the temporary password securely.');
        await renderDoctorAccounts();
      } catch (error) {
        const message = error.status === 403
          ? 'Your secure admin session is missing or expired. Sign out, sign in again, and retry. If it persists, deploy the latest backend.'
          : error.status === 404
            ? 'The doctor-account API is not available on the server yet. Deploy the latest backend and retry.'
          : `Could not create doctor account: ${error.message}`;
        if (error.status === 403) showSessionRecovery(message);
        UI.showToast(message, 'error');
      } finally {
        submit.disabled = businessSelect.disabled || !Auth.getBackendToken('ADMIN');
        submit.textContent = 'Create doctor account';
      }
    });
  }

  await renderDoctorAccounts();
  adminDoctorAccountsLoading = false;
}

/* ==========================================================================
   4. CUSTOMER DIRECTORY & MODERATION
   ========================================================================== */
function renderAdminUsers(db) {
  const tbody = document.getElementById('adminUsersBody');
  if (!tbody) return;

  const customers = db.users.filter((u) => u.role === 'CUSTOMER');
  tbody.innerHTML = customers
    .map((c) => {
      const bookingCount = db.bookings.filter((b) => b.customerId === c.id).length;
      return `
        <tr>
          <td><strong>${UI.escapeHtml(c.fullName)}</strong></td>
          <td>${UI.escapeHtml(c.email)}</td>
          <td class="mono-num">${UI.escapeHtml(c.phone || '—')}</td>
          <td class="mono-num">${bookingCount}</td>
          <td>
            <span class="badge ${c.status === 'ACTIVE' ? 'badge-lime' : 'badge-coral'}">
              ${c.status}
            </span>
          </td>
          <td>
            <button type="button" class="btn btn-outline btn-sm" data-toggle-user="${c.id}">
              ${c.status === 'ACTIVE' ? 'Suspend' : 'Reactivate'}
            </button>
          </td>
        </tr>
      `;
    })
    .join('');

  tbody.querySelectorAll('[data-toggle-user]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const target = db.users.find((u) => u.id === Number(btn.dataset.toggleUser));
      if (target) {
        target.status = target.status === 'ACTIVE' ? 'SUSPENDED' : 'ACTIVE';
        MockBackend.save(db);
        UI.showToast(`User ${target.fullName} is now ${target.status}.`);
        renderAdminUsers(db);
      }
    });
  });
}

/* ==========================================================================
   4. RECOVERED SLOTS AUDIT TRAIL & COMPLAINT RESOLUTION
   ========================================================================== */
function renderAdminReports(db) {
  const auditBody = document.getElementById('adminAuditSlotsBody');
  const complaintsBody = document.getElementById('adminComplaintsBody');
  const paymentsBody = document.getElementById('adminPaymentsBody');
  const supportBody = document.getElementById('adminSupportTicketsBody');

  if (supportBody) {
    const tickets = (db.supportTickets || []).slice().sort((first, second) =>
      new Date(second.createdAt) - new Date(first.createdAt)
    );
    supportBody.innerHTML = tickets.length
      ? tickets.map((ticket) => `
          <tr>
            <td><strong>${UI.escapeHtml(ticket.businessName || 'Hospital')}</strong><small>${UI.escapeHtml(ticket.contactEmail || '')}</small></td>
            <td>${UI.escapeHtml(ticket.category || 'OTHER')}</td>
            <td><strong>${UI.escapeHtml(ticket.subject)}</strong><small>${UI.escapeHtml(ticket.message)}</small></td>
            <td><span class="badge ${ticket.status === 'RESOLVED' ? 'badge-lime' : ticket.status === 'IN_PROGRESS' ? 'badge-coral' : 'badge-neutral'}">${UI.escapeHtml(ticket.status || 'RECEIVED')}</span></td>
            <td>
              ${ticket.status === 'RESOLVED'
                ? '<span style="color:var(--color-text-muted);font-size:12px;">Closed</span>'
                : `<button type="button" class="btn btn-outline btn-sm" data-support-status="${UI.escapeHtml(ticket.id)}" data-next-status="${ticket.status === 'IN_PROGRESS' ? 'RESOLVED' : 'IN_PROGRESS'}">${ticket.status === 'IN_PROGRESS' ? 'Resolve' : 'Start review'}</button>`}
            </td>
          </tr>
        `).join('')
      : '<tr><td colspan="5" class="empty-state">No hospital support requests have been submitted.</td></tr>';

    supportBody.querySelectorAll('[data-support-status]').forEach((button) => {
      button.addEventListener('click', async () => {
        const ticket = (db.supportTickets || []).find((item) =>
          String(item.id) === button.dataset.supportStatus
        );
        if (!ticket) {
          UI.showToast('This support request is no longer available.', 'error');
          return;
        }
        ticket.status = button.dataset.nextStatus;
        ticket.updatedAt = new Date().toISOString();
        const cloudConfigured = FirebaseBridge.init();
        const cloudSaved = await MockBackend.save(db);
        const successMessage = ticket.status === 'RESOLVED'
          ? 'Support request resolved.'
          : 'Support request moved to review.';
        if (!cloudConfigured) {
          UI.showToast(`${successMessage} The update is saved in this browser only.`, 'error');
        } else if (!cloudSaved) {
          UI.showToast(`${successMessage} The update could not sync across devices.`, 'error');
        } else {
          UI.showToast(successMessage);
        }
        renderAdminReports(db);
      });
    });
  }

  if (paymentsBody) {
    const bookingsWithPayments = db.bookings.filter((booking) => booking.payment);
    paymentsBody.innerHTML = bookingsWithPayments.length
      ? bookingsWithPayments.slice().reverse().map((booking) => {
          const customer = db.users.find((item) => item.id === booking.customerId);
          const business = db.businesses.find((item) => item.id === booking.businessId);
          const service = db.services.find((item) => item.id === booking.serviceId);
          const payment = booking.payment;
          const refundPending = payment.refundStatus === 'REQUESTED';
          const status = refundPending
            ? 'REFUND REQUESTED'
            : payment.verified ? 'VERIFIED' : 'CUSTOMER-REPORTED';
          const statusClass = refundPending ? 'badge-coral' : payment.verified ? 'badge-lime' : 'badge-neutral';
          return `
            <tr>
              <td class="mono-num">#${UI.escapeHtml(booking.id)} · ${UI.escapeHtml(payment.receiptId || 'UPI')}</td>
              <td>${UI.escapeHtml(customer?.fullName || 'Customer')}</td>
              <td><strong>${UI.escapeHtml(business?.name || 'Provider')}</strong><div style="font-size:12px;color:var(--color-text-secondary);">${UI.escapeHtml(service?.name || 'Appointment')}</div></td>
              <td class="mono-num">${formatAdminCurrency(payment.amount)}</td>
              <td><span class="badge ${statusClass}">${status}</span>${refundPending ? `<div style="font-size:11px;color:var(--color-text-secondary);margin-top:4px;">Refund requested: ${formatAdminCurrency(payment.refundAmount || payment.amount)}</div>` : ''}</td>
              <td class="mono-num">${UI.escapeHtml(payment.refundRequestedAt || payment.customerConfirmedAt || '—')}</td>
            </tr>
          `;
        }).join('')
      : '<tr><td colspan="6" class="empty-state">No patient payments or refunds recorded yet.</td></tr>';
  }

  if (auditBody) {
    auditBody.innerHTML = db.slots
      .map((s) => {
        const biz = db.businesses.find((b) => b.id === s.businessId);
        const srv = db.services.find((x) => x.id === s.serviceId);
        return `
          <tr>
            <td class="mono-num">#${s.id}</td>
            <td><strong>${UI.escapeHtml(biz?.name || 'Business')}</strong></td>
            <td>${UI.escapeHtml(srv?.name || 'Service')}</td>
            <td class="mono-num">${s.slotDate} · ${s.startTime}</td>
            <td><span class="badge ${s.status === 'RECOVERED' ? 'badge-lime' : 'badge-neutral'}">${s.status}</span></td>
          </tr>
        `;
      })
      .join('');
  }

  if (complaintsBody) {
    complaintsBody.innerHTML = db.complaints
      .map(
        (c) => `
        <tr>
          <td><strong>${UI.escapeHtml(c.reporterName)}</strong></td>
          <td>${UI.escapeHtml(c.targetName)}</td>
          <td>${UI.escapeHtml(c.subject)}</td>
          <td><span class="badge ${c.status === 'RESOLVED' ? 'badge-lime' : 'badge-coral'}">${c.status}</span></td>
          <td>
            ${
              c.status === 'OPEN'
                ? `<button type="button" class="btn btn-primary btn-sm" data-resolve-complaint="${c.id}">Mark Resolved</button>`
                : '<span style="color:var(--color-text-muted);font-size:12px;">Closed</span>'
            }
          </td>
        </tr>
      `
      )
      .join('');

    complaintsBody.querySelectorAll('[data-resolve-complaint]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const comp = db.complaints.find((c) => c.id === Number(btn.dataset.resolveComplaint));
        if (comp) {
          comp.status = 'RESOLVED';
          MockBackend.save(db);
          UI.showToast('Complaint marked as resolved.');
          renderAdminReports(db);
        }
      });
    });
  }
}