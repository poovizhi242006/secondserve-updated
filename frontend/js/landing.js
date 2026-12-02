/* ==========================================================================
   SecondServe Landing Page Interactive Recovery Simulator
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const simBtn = document.getElementById('simulateCancellationBtn');
  const statusBadge = document.getElementById('simSlotStatusBadge');
  const slotAssignee = document.getElementById('simSlotAssignee');
  const step1 = document.getElementById('simStep1');
  const step2 = document.getElementById('simStep2');
  const step3 = document.getElementById('simStep3');

  if (!simBtn) return;

  let isSimulating = false;

  simBtn.addEventListener('click', () => {
    if (isSimulating) {
      // Reset back to initial state
      isSimulating = false;
      statusBadge.className = 'badge badge-navy';
      statusBadge.textContent = 'BOOKED';
      slotAssignee.innerHTML = 'Assigned to: <strong>Rohan M.</strong> (Confirmed)';
      [step1, step2, step3].forEach((s) => s.classList.remove('is-active'));
      simBtn.textContent = 'Simulate 4:00 PM Cancellation';
      return;
    }

    isSimulating = true;
    simBtn.disabled = true;
    simBtn.textContent = 'Running Matching Engine...';

    // Step 1: Cancellation Detected
    statusBadge.className = 'badge badge-coral';
    statusBadge.textContent = 'CANCELLED · RECOVERING';
    slotAssignee.innerHTML = 'Released by: <strong>Rohan M.</strong> · Scanning waitlist...';
    step1.classList.add('is-active');

    // Step 2: Waitlist Ranked
    setTimeout(() => {
      step2.classList.add('is-active');
    }, 650);

    // Step 3: Priority Offer Claimed
    setTimeout(() => {
      step3.classList.add('is-active');
      statusBadge.className = 'badge badge-lime';
      statusBadge.textContent = 'RECOVERED · LOCKED';
      slotAssignee.innerHTML = 'Claimed by: <strong>Varusha</strong> (94% Match · 14s response)';
      simBtn.disabled = false;
      simBtn.textContent = 'Reset Simulator';
    }, 1450);
  });
});