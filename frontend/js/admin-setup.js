document.addEventListener('DOMContentLoaded', async () => {
  const form = document.getElementById('adminSetupForm');
  const status = document.getElementById('adminSetupStatus');
  const submitButton = document.getElementById('adminSetupSubmit');
  const emailInput = document.getElementById('adminEmail');
  if (!form || !status || !submitButton) return;

  function showMessage(message, isError) {
    status.textContent = message;
    status.style.display = 'block';
    status.style.background = isError ? '#FFE4EC' : '#DCFCE7';
    status.style.color = isError ? '#8F2243' : '#166534';
  }

  emailInput.value = APP_CONFIG.ADMIN_EMAIL;
  emailInput.readOnly = true;
  await MockBackend.syncNow();
  if (!Auth.isAdminSetupAvailable()) {
    form.hidden = true;
    showMessage('The administrator account has already been created. Admin accounts cannot be added from this page.', true);
    return;
  }

  form.addEventListener('submit', async (event) => {
    event.preventDefault();
    const password = document.getElementById('adminPassword').value;
    const passwordConfirm = document.getElementById('adminPasswordConfirm').value;
    if (password !== passwordConfirm) {
      showMessage('The passwords do not match.', true);
      return;
    }

    submitButton.disabled = true;
    submitButton.textContent = 'Creating secure admin account…';
    const result = await Auth.setupAdmin({
      fullName: document.getElementById('adminFullName').value,
      email: document.getElementById('adminEmail').value,
      password
    });
    if (!result.ok) {
      submitButton.disabled = false;
      submitButton.textContent = 'Create Admin Account';
      showMessage(result.message, true);
      return;
    }

    showMessage('Admin account created. Opening the command center…', false);
    window.location.href = result.redirectUrl;
  });
});
