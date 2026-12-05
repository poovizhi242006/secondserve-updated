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

  document.getElementById('doctorWorkspace').hidden = false;
  document.querySelectorAll('.doctor-hidden').forEach((item) => { item.hidden = true; });
  document.getElementById('doctorRefreshBtn').hidden = false;

  const name = document.getElementById('sidebarUserName');
  const avatar = document.getElementById('sidebarAvatar');
  const department = document.getElementById('sidebarBizName');
  const hospital = document.getElementById('hospitalDashboardDescription');
  const welcome = document.getElementById('hospitalDashboardName');
  const kicker = document.getElementById('hospitalDashboardKicker');
  const errorBox = document.getElementById('doctorDashboardError');
  const tbody = document.getElementById('doctorAppointmentsBody');

  name.textContent = user.fullName;
  avatar.textContent = user.fullName.slice(0, 2).toUpperCase();
  department.textContent = user.businessName || user.department || 'Doctor account';
  hospital.textContent = user.businessName || 'Your hospital';
  welcome.textContent = `Welcome, ${user.fullName.split(' ')[0]}`;
  kicker.textContent = 'HOSPITAL CARE TEAM';

  document.getElementById('logoutBtn').addEventListener('click', () => Auth.logout());
  document.getElementById('doctorRefreshBtn').addEventListener('click', loadAppointments);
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
      await loadAppointments();
    } catch (error) {
      message.textContent = error.message;
      message.hidden = false;
    } finally {
      submit.disabled = false;
      submit.textContent = 'Secure my account';
    }
  });

  async function loadAppointments() {
    errorBox.hidden = true;
    tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Loading your appointments...</td></tr>';
    try {
      const appointments = await BackendApi.request('/doctor/me/appointments');
      renderAppointments(Array.isArray(appointments) ? appointments : []);
    } catch (error) {
      if (error.status === 401 || error.status === 403) {
        Auth.logout();
        return;
      }
      errorBox.textContent = error.message;
      errorBox.hidden = false;
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">Appointments could not be loaded.</td></tr>';
    }
  }

  function renderAppointments(appointments) {
    const now = new Date();
    const today = now.toISOString().slice(0, 10);
    const upcoming = appointments.filter((appointment) =>
      new Date(appointment.slotTime).getTime() >= now.getTime() &&
      appointment.status !== 'CANCELLED' &&
      appointment.status !== 'DECLINED'
    );
    const todayAppointments = upcoming.filter((appointment) =>
      String(appointment.slotTime).slice(0, 10) === today
    );
    const pending = appointments.filter((appointment) =>
      appointment.status === 'PENDING_CONFIRMATION'
    );

    document.getElementById('doctorUpcomingCount').textContent = String(upcoming.length);
    document.getElementById('doctorTodayCount').textContent = String(todayAppointments.length);
    document.getElementById('doctorPendingCount').textContent = String(pending.length);

    const orderedAppointments = appointments.slice().sort((first, second) =>
      String(first.slotTime).localeCompare(String(second.slotTime))
    );
    if (!orderedAppointments.length) {
      tbody.innerHTML = '<tr><td colspan="4" class="empty-state">No appointments are assigned to you yet. Ask your hospital administrator to assign your schedule.</td></tr>';
      return;
    }

    tbody.innerHTML = orderedAppointments.map((appointment) => {
      const date = new Date(appointment.slotTime);
      const timeLabel = Number.isNaN(date.getTime())
        ? appointment.slotTime
        : date.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' });
      const status = appointment.status === 'BOOKED' ? 'CONFIRMED' : appointment.status.replaceAll('_', ' ');
      const statusClass = appointment.status === 'BOOKED' || appointment.status === 'COMPLETED'
        ? 'badge-lime'
        : appointment.status === 'PENDING_CONFIRMATION'
          ? 'badge-coral'
          : 'badge-neutral';
      return `<tr>
        <td><strong>${UI.escapeHtml(appointment.patientName || 'Patient')}</strong></td>
        <td>${UI.escapeHtml(appointment.serviceName || 'Appointment')}</td>
        <td class="mono-num">${UI.escapeHtml(timeLabel || 'Time unavailable')}</td>
        <td><span class="badge ${statusClass}">${UI.escapeHtml(status)}</span></td>
      </tr>`;
    }).join('');
  }

  if (!user.forcePasswordChange) await loadAppointments();
});
