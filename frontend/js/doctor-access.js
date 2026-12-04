document.addEventListener('DOMContentLoaded', () => {
  const loginForm = document.getElementById('doctorLoginForm');
  const activationForm = document.getElementById('doctorActivationForm');
  const switchButton = document.getElementById('doctorSwitchButton');
  const message = document.getElementById('doctorAccessMessage');
  const title = document.getElementById('doctorAccessTitle');
  const description = document.getElementById('doctorAccessDescription');
  const invitationToken = new URLSearchParams(window.location.search).get('invite');

  function showMessage(text) {
    message.textContent = text;
    message.hidden = false;
  }

  function showLogin() {
    loginForm.hidden = false;
    activationForm.hidden = true;
    switchButton.textContent = 'Activate account';
    switchButton.setAttribute('aria-label', 'Activate doctor account');
    title.textContent = 'Doctor sign in';
    description.textContent = 'Use the authorized email address entered when your doctor account was created.';
    message.hidden = true;
  }

  function showActivation() {
    if (!invitationToken) {
      showMessage('Open the secure invitation link shared by your hospital to activate your account.');
      return;
    }
    loginForm.hidden = true;
    activationForm.hidden = false;
    switchButton.textContent = 'Back to sign in';
    switchButton.setAttribute('aria-label', 'Return to doctor sign in');
    title.textContent = 'Activate your account';
    description.textContent = 'Choose a password to accept your hospital invitation.';
    message.hidden = true;
  }

  if (invitationToken) {
    switchButton.hidden = false;
    showActivation();
  }

  switchButton.addEventListener('click', () => {
    if (loginForm.hidden) showLogin();
    else showActivation();
  });

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    const submit = document.getElementById('doctorLoginSubmit');
    submit.disabled = true;
    submit.textContent = 'Signing in...';
    const result = await Auth.login(
      document.getElementById('doctorLoginEmail').value,
      document.getElementById('doctorLoginPassword').value,
      'DOCTOR'
    );
    if (!result.ok) {
      submit.disabled = false;
      submit.textContent = 'Sign in to Doctor Portal';
      showMessage(result.message);
      return;
    }
    window.location.href = result.redirectUrl;
  });

  activationForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    message.hidden = true;
    const password = document.getElementById('doctorActivationPassword').value;
    const confirmation = document.getElementById('doctorActivationConfirmPassword').value;
    if (password !== confirmation) {
      showMessage('The passwords do not match.');
      return;
    }
    const submit = document.getElementById('doctorActivationSubmit');
    submit.disabled = true;
    submit.textContent = 'Activating account...';
    try {
      const backendAuth = await BackendApi.request('/auth/doctor/activate', {
        method: 'POST',
        token: false,
        body: { invitationToken, password }
      });
      const result = Auth.startBackendSession(backendAuth);
      window.location.href = result.redirectUrl;
    } catch (error) {
      submit.disabled = false;
      submit.textContent = 'Activate doctor account';
      showMessage(error.message);
    }
  });
});
