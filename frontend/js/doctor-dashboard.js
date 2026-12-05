document.addEventListener('DOMContentLoaded', async () => {
  const activeRole = sessionStorage.getItem(APP_CONFIG.STORAGE_KEYS.ACTIVE_ROLE);
  const doctorSession = Auth.getStoredSession('DOCTOR');
  const businessSession = Auth.getStoredSession('BUSINESS');
  const doctorIsActive = activeRole === 'DOCTOR' ||
    (!activeRole && doctorSession?.user && !businessSession?.user);

  if (document.body.dataset.page === 'doctor-dashboard') {
    if (doctorIsActive) window.location.replace(Auth.getPortalUrl('DOCTOR'));
    else Auth.requireRole('DOCTOR');
    return;
  }
  if (!doctorIsActive) return;

  const user = Auth.requireRole('DOCTOR');
  if (!user) return;

  document.title = 'Hospital Dashboard — SecondServe';

  const name = document.getElementById('sidebarUserName');
  const avatar = document.getElementById('sidebarAvatar');
  const department = document.getElementById('sidebarBizName');

  name.textContent = user.fullName;
  avatar.textContent = user.fullName.slice(0, 2).toUpperCase();
  department.textContent = user.businessName || user.department || 'Doctor account';

  const passwordDialog = document.getElementById('changeDoctorPasswordDialog');
  const passwordForm = document.getElementById('changeDoctorPasswordForm');

  if (user.forcePasswordChange && passwordDialog) {
    passwordDialog.addEventListener('cancel', (event) => event.preventDefault());
    passwordDialog.showModal();
  }

  passwordForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    const oldPassword = document.getElementById('doctorOldPassword').value;
    const newPassword = document.getElementById('doctorNewPassword').value;
    const confirmation = document.getElementById('doctorConfirmPassword').value;
    const message = document.getElementById('changeDoctorPasswordMessage');
    const submit = document.getElementById('changeDoctorPasswordSubmit');
    message.hidden = true;
    if (newPassword !== confirmation) {
      message.textContent = 'The new passwords do not match.';
      message.hidden = false;
      return;
    }
    submit.disabled = true;
    submit.textContent = 'Securing account...';
    try {
      await BackendApi.request('/doctor/change-password', {
        method: 'POST',
        body: { oldPassword, newPassword }
      });
      user.forcePasswordChange = false;
      Auth.updateCurrentUser(user);
      passwordForm.reset();
      passwordDialog.close();
      UI.showToast('Your SecondServe doctor account is secured.');
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Secure my account';
    }
  });
});
