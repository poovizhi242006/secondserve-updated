/**
 * SecondServe Customer Simulated Checkout & Receipt Generator
 * Automatically applies active clinic rescue discounts and feeds live receipts to revenue.html
 */
(function () {
  function injectCheckoutModal() {
    if (document.getElementById('ssCheckoutModal')) return;

    const modalHTML = `
      <div id="ssCheckoutModal" style="display:none;position:fixed;inset:0;background:rgba(15,23,42,0.6);align-items:center;justify-content:center;z-index:9999;padding:16px;">
        <div style="background:#fff;border-radius:16px;max-width:440px;width:100%;padding:24px;box-shadow:0 24px 48px rgba(0,0,0,0.22);font-family:'Inter',sans-serif;">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;">
            <span style="background:#dcfce7;color:#166534;font-size:0.72rem;font-weight:700;padding:4px 10px;border-radius:999px;">
              SLOT RESERVED • COMPLETE CHECKOUT
            </span>
            <button type="button" id="ssCloseCheckout" style="background:none;border:none;font-size:1.25rem;cursor:pointer;color:#64748b;">&times;</button>
          </div>

          <h2 style="margin:0 0 4px;font-size:1.25rem;color:#0f172a;">Confirm Appointment Settlement</h2>
          <p style="margin:0 0 16px;font-size:0.86rem;color:#475569;">
            Lock your recovered slot instantly with zero real payment charges (Demo Sandbox).
          </p>

          <!-- Order Summary -->
          <div style="background:#f8fafc;border:1px solid #e2e8f0;border-radius:12px;padding:14px;margin-bottom:16px;font-size:0.88rem;">
            <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
              <span style="color:#64748b;">Service:</span>
              <strong id="chkServiceName" style="color:#0f172a;">Dental Consultation</strong>
            </div>
            <div style="display:flex;justify-content:space-between;margin-bottom:6px;">
              <span style="color:#64748b;">Standard Fee:</span>
              <span id="chkBasePrice">₹1,500</span>
            </div>
            <div id="chkDiscountRow" style="display:none;justify-content:space-between;margin-bottom:6px;color:#10b981;">
              <span>Last-Minute Rescue Discount:</span>
              <strong id="chkDiscountAmt">-₹0</strong>
            </div>
            <div style="border-top:1px dashed #cbd5e1;margin:8px 0;padding-top:8px;display:flex;justify-content:space-between;font-size:0.95rem;">
              <strong>Payable Amount:</strong>
              <strong id="chkFinalPrice" style="color:#e11d48;font-family:'JetBrains Mono',monospace;">₹1,500</strong>
            </div>
          </div>

          <!-- Payment Method Selection -->
          <div style="display:flex;flex-direction:column;gap:8px;margin-bottom:18px;">
            <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;cursor:pointer;">
              <input type="radio" name="ssPayMode" value="PAID ONLINE (UPI)" checked />
              <div>
                <strong style="font-size:0.88rem;color:#0f172a;">Instant UPI / QR (Simulated)</strong>
                <div style="font-size:0.76rem;color:#64748b;">GPay, PhonePe, Paytm • Instant digital receipt</div>
              </div>
            </label>
            <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;cursor:pointer;">
              <input type="radio" name="ssPayMode" value="PAID ONLINE (CARD)" />
              <div>
                <strong style="font-size:0.88rem;color:#0f172a;">Credit / Debit Card (Sandbox)</strong>
                <div style="font-size:0.76rem;color:#64748b;">Visa / Mastercard / RuPay test settlement</div>
              </div>
            </label>
            <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid #cbd5e1;border-radius:10px;cursor:pointer;">
              <input type="radio" name="ssPayMode" value="PAY AT CLINIC" />
              <div>
                <strong style="font-size:0.88rem;color:#0f172a;">Pay at Clinic Reception</strong>
                <div style="font-size:0.76rem;color:#64748b;">Settle directly after consultation</div>
              </div>
            </label>
          </div>

          <button type="button" id="ssConfirmPayBtn" style="width:100%;padding:12px;background:#1e1118;color:#fff;border:none;border-radius:10px;font-weight:700;font-size:0.92rem;cursor:pointer;">
            Confirm &amp; Generate Receipt
          </button>
        </div>
      </div>
    `;
    document.body.insertAdjacentHTML('beforeend', modalHTML);

    document.getElementById('ssCloseCheckout').addEventListener('click', () => {
      document.getElementById('ssCheckoutModal').style.display = 'none';
    });
  }

  let activeCheckoutData = null;

  /**
   * Opens the checkout modal for any booked/accepted slot.
   * Automatically reads active discount rules set in automation.html!
   */
  window.openSecondServeCheckout = function (details) {
    injectCheckoutModal();
    const rules = JSON.parse(localStorage.getItem('secondserve_automation_rules') || '{}');
    const plan = localStorage.getItem('secondserve_business_plan') || 'STARTER';
    const isPaidPlan = plan === 'PRO' || plan === 'ENTERPRISE';

    const baseFee = Number(details && details.baseFee) || 1500;
    const discountPct = isPaidPlan ? (Number(rules.discount) || 0) : 0;
    const discountSaving = Math.round(baseFee * (discountPct / 100));
    const finalFee = baseFee - discountSaving;

    const serviceName = (details && details.service) || 'Dental Consultation';
    const patientName = (details && details.patient) || localStorage.getItem('secondserve_user_name') || 'Walk-in / App Patient';
    const isCosmetic = /whitening|cosmetic|laser/i.test(serviceName);

    activeCheckoutData = {
      service: serviceName,
      patient: patientName,
      base: finalFee,
      gstRate: isCosmetic ? 18 : 0
    };

    document.getElementById('chkServiceName').textContent = serviceName;
    document.getElementById('chkBasePrice').textContent = `₹${baseFee.toLocaleString('en-IN')}`;

    const discRow = document.getElementById('chkDiscountRow');
    if (discountPct > 0) {
      discRow.style.display = 'flex';
      document.getElementById('chkDiscountAmt').textContent = `-₹${discountSaving.toLocaleString('en-IN')} (${discountPct}%)`;
    } else {
      discRow.style.display = 'none';
    }

    document.getElementById('chkFinalPrice').textContent = `₹${finalFee.toLocaleString('en-IN')}`;
    document.getElementById('ssCheckoutModal').style.display = 'flex';
  };

  document.addEventListener('click', function (e) {
    // 1. Confirm payment button inside modal
    if (e.target && e.target.id === 'ssConfirmPayBtn' && activeCheckoutData) {
      const selectedMode = document.querySelector('input[name="ssPayMode"]:checked').value;
      const receipt = {
        id: 'RCV-' + new Date().getFullYear() + '-' + Math.floor(200 + Math.random() * 799),
        date: new Date().toISOString().slice(0, 10),
        service: activeCheckoutData.service,
        patient: activeCheckoutData.patient,
        base: activeCheckoutData.base,
        gstRate: activeCheckoutData.gstRate,
        mode: selectedMode
      };

      const existing = JSON.parse(localStorage.getItem('secondserve_recovered_receipts') || '[]');
      existing.unshift(receipt);
      localStorage.setItem('secondserve_recovered_receipts', JSON.stringify(existing));

      document.getElementById('ssCheckoutModal').style.display = 'none';
      alert(`Booking Confirmed! Receipt ${receipt.id} (₹${receipt.base}) synced to Clinic Revenue Ledger.`);
      activeCheckoutData = null;
      return;
    }

    // 2. Auto-trigger checkout when customer clicks Accept Offer / Book Slot buttons
    const triggerBtn = e.target.closest('button, a');
    if (!triggerBtn) return;
    const label = (triggerBtn.textContent || '').trim();
    if (/accept\s*(&|and)?\s*confirm|accept\s*offer|claim\s*slot|book\s*now/i.test(label)) {
      const card = triggerBtn.closest('tr, .card, .offer-card, .slot-card');
      const serviceText = card ? (card.querySelector('strong, h3, h4, td')?.textContent || 'Recovered Slot') : 'Recovered Slot';
      setTimeout(() => {
        window.openSecondServeCheckout({
          service: serviceText.trim(),
          baseFee: 1500
        });
      }, 250);
    }
  });
})();