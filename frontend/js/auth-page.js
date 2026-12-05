/* ==========================================================================
   SecondServe Login & Registration Page Controller (Firebase Google + RBAC)
   ========================================================================== */

document.addEventListener('DOMContentLoaded', () => {
  const portalRole = document.body.dataset.portalRole || null;
  const authErrorBox = document.getElementById('authErrorBox');
  const showAuthError = (message) => {
    if (authErrorBox) {
      authErrorBox.textContent = message;
      authErrorBox.hidden = false;
      return;
    }
    if (window.UI?.showToast) UI.showToast(message, 'error');
    else alert(message);
  };
  if (window.MockBackend?.init) {
    MockBackend.init();
  }
  const adminSetupPrompt = document.getElementById('adminSetupPrompt');
  if (adminSetupPrompt && typeof Auth.isAdminSetupAvailable === 'function') {
    adminSetupPrompt.hidden = !Auth.isAdminSetupAvailable();
    MockBackend.syncNow().then(() => {
      adminSetupPrompt.hidden = !Auth.isAdminSetupAvailable();
    });
  }

  // 1. Real-Time Firebase Google Sign-In Handler
  let selectedGoogleRole = portalRole === 'BUSINESS' ? 'BUSINESS' : 'CUSTOMER';
  const googleRealBtn = document.getElementById('googleRealLoginBtn');

  if (googleRealBtn) {
    googleRealBtn.addEventListener('click', async () => {
      googleRealBtn.disabled = true;
      const originalHtml = googleRealBtn.innerHTML;
      googleRealBtn.textContent = 'Connecting to Google...';

      const res = await Auth.loginWithFirebaseGoogle(null, '', portalRole);

      googleRealBtn.disabled = false;
      googleRealBtn.innerHTML = originalHtml;

      if (res.needsRole) {
        const modal = document.getElementById('googleRoleModal');
        const emailLabel = document.getElementById('googleWelcomeEmail');
        if (emailLabel) {
          emailLabel.textContent = `Signed in as ${res.profile.email}. Complete your ${portalRole.toLowerCase()} profile.`;
        }
        const roleOptions = document.getElementById('googleRoleOptions');
        if (roleOptions) roleOptions.hidden = Boolean(portalRole);
        const bizField = document.getElementById('googleBizField');
        const bizNameInput = document.getElementById('googleBizNameInput');
        if (bizField) bizField.style.display = selectedGoogleRole === 'BUSINESS' ? 'block' : 'none';
        if (bizNameInput) bizNameInput.required = selectedGoogleRole === 'BUSINESS';
        if (modal) {
          modal.style.display = 'flex';
          modal.setAttribute('aria-hidden', 'false');
        }
        return;
      }

      if (!res.ok) {
        showAuthError(res.message);
        return;
      }

      if (window.UI?.showToast) UI.showToast(`Welcome, ${res.user.fullName}!`);
      window.location.href = res.redirectUrl;
    });
  }

  // First-Time Google Role Selection Modal
  document.querySelectorAll('[data-google-role]').forEach((btn) => {
    btn.addEventListener('click', () => {
      selectedGoogleRole = btn.dataset.googleRole;
      document.querySelectorAll('[data-google-role]').forEach((b) => {
        const active = b.dataset.googleRole === selectedGoogleRole;
        b.style.border = active ? '2px solid #C94A70' : '1px solid #E6D8DF';
        b.style.background = active ? '#FFF5F8' : '#fff';
      });
      const bizField = document.getElementById('googleBizField');
      if (bizField) bizField.style.display = selectedGoogleRole === 'BUSINESS' ? 'block' : 'none';
      const bizNameInput = document.getElementById('googleBizNameInput');
      if (bizNameInput) bizNameInput.required = selectedGoogleRole === 'BUSINESS';
    });
  });

  const confirmGoogleBtn = document.getElementById('confirmGoogleRoleBtn');
  if (confirmGoogleBtn) {
    confirmGoogleBtn.addEventListener('click', async () => {
      const bizName = document.getElementById('googleBizNameInput')?.value || '';
      if (selectedGoogleRole === 'BUSINESS' && !bizName.trim()) {
        showAuthError('Enter your clinic or studio name to continue.');
        return;
      }
      const defaultButtonText = confirmGoogleBtn.textContent;
      confirmGoogleBtn.disabled = true;
      confirmGoogleBtn.textContent = 'Setting up portal...';

      const res = await Auth.loginWithFirebaseGoogle(selectedGoogleRole, bizName, portalRole);
      if (res.ok) {
        window.location.href = res.redirectUrl;
      } else {
        confirmGoogleBtn.disabled = false;
        confirmGoogleBtn.textContent = defaultButtonText;
        showAuthError(res.message || 'Google setup failed.');
      }
    });
  }

  // 2. Show / Hide Password Toggle
  const toggleBtn = document.getElementById('togglePasswordBtn');
  const passInput = document.getElementById('loginPassword');
  if (toggleBtn && passInput) {
    toggleBtn.addEventListener('click', () => {
      const isHidden = passInput.type === 'password';
      passInput.type = isHidden ? 'text' : 'password';
      toggleBtn.textContent = isHidden ? 'HIDE' : 'SHOW';
    });
  }

  // 3. Login Form Handler
  const loginForm = document.getElementById('loginForm');
  if (loginForm) {
    const loginEmail = document.getElementById('loginEmail');
    const loginSubmitButton = document.getElementById('loginSubmitBtn');
    if (portalRole === 'BUSINESS' && loginEmail && loginSubmitButton) {
      loginEmail.addEventListener('input', () => {
        loginSubmitButton.textContent =
          loginEmail.value.trim().toLowerCase() === APP_CONFIG.ADMIN_EMAIL.toLowerCase()
            ? 'Open Admin Portal'
            : 'Continue to Portal';
      });
    }

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = loginSubmitButton;
      const email = document.getElementById('loginEmail')?.value || '';
      const password = document.getElementById('loginPassword')?.value || '';
      const defaultButtonText = submitBtn?.textContent || 'Sign In to Portal →';
      if (authErrorBox) authErrorBox.hidden = true;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Signing in...';
      }

      try {
        const res = portalRole === 'BUSINESS'
          ? await Auth.loginProvider(email, password)
          : await Auth.login(email, password, portalRole);
        if (!res.ok) {
          showAuthError(res.message || 'Sign in failed. Please check your details and try again.');
          return;
        }

        if (window.UI?.showToast) UI.showToast(`Welcome back, ${res.user.fullName}!`);
        window.location.href = res.redirectUrl;
      } catch (error) {
        showAuthError(error.message || 'Sign in failed. Please try again.');
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = defaultButtonText;
        }
      }
    });
  }

  // 4. Registration Form & Role Switcher
  const registerForm = document.getElementById('registerForm');
  if (registerForm) {
    const roleInput = document.getElementById('registerRole');
    const roleButtons = document.querySelectorAll('[data-select-role]');
    const businessNameGroup = document.getElementById('businessNameGroup');
    const businessNameInput = document.getElementById('registerBusinessName');
    const errorBox = document.getElementById('authErrorBox');
    const submitBtn = registerForm.querySelector('button[type="submit"]');

    registerForm.setAttribute('novalidate', 'true');

    const urlRole = new URLSearchParams(window.location.search).get('role');
    let selectedRole = urlRole === 'CUSTOMER' || urlRole === 'BUSINESS'
      ? urlRole
      : (roleInput?.value || 'BUSINESS');
    let isSubmitting = false;
    const roleSelector = registerForm.querySelector('.role-selector');
    const registerLoginLink = document.getElementById('registerLoginLink');
    if (roleSelector && urlRole) roleSelector.hidden = true;

    function showRegError(msg) {
      if (errorBox) {
        errorBox.textContent = msg;
        errorBox.style.display = 'block';
      } else {
        alert(msg);
      }
    }

    function syncRoleUI() {
      if (roleInput) roleInput.value = selectedRole;
      roleButtons.forEach((btn) => {
        btn.classList.toggle('is-active', btn.dataset.selectRole === selectedRole);
      });
      if (businessNameGroup) {
        businessNameGroup.style.display = selectedRole === 'BUSINESS' ? 'block' : 'none';
      }
      const businessNameField = document.getElementById('registerBusinessName');
      if (businessNameField) businessNameField.required = selectedRole === 'BUSINESS';
      if (registerLoginLink) {
        registerLoginLink.href = selectedRole === 'BUSINESS' ? 'business-login.html' : 'login.html';
      }
    }

    roleButtons.forEach((btn) => {
      btn.addEventListener('click', () => {
        selectedRole = btn.dataset.selectRole;
        if (errorBox) errorBox.style.display = 'none';
        syncRoleUI();
      });
    });
    syncRoleUI();

    async function handleRegister(e) {
      if (e) e.preventDefault();
      if (isSubmitting) return;
      if (errorBox) errorBox.style.display = 'none';

      const fullName = document.getElementById('registerName')?.value.trim() || '';
      const businessName = businessNameInput ? businessNameInput.value.trim() : '';
      const email = document.getElementById('registerEmail')?.value.trim() || '';
      const password = document.getElementById('registerPassword')?.value || '';

      if (!fullName) return showRegError('Please enter your Full Name.');
      if (selectedRole === 'BUSINESS' && !businessName) {
        return showRegError('Please enter your Studio / Clinic Name.');
      }
      if (!email || !email.includes('@')) return showRegError('Please enter a valid Email Address.');
      if (password.length < 6) return showRegError('Password must be at least 6 characters.');

      isSubmitting = true;
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Creating Account & Syncing...';
      }

      const res = await Auth.register({
        role: selectedRole,
        fullName,
        businessName,
        email,
        password,
        phone: '+91 98400 00000'
      });

      if (!res.ok) {
        isSubmitting = false;
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Create Account & Enter Portal →';
        }
        return showRegError(res.message);
      }

      if (window.UI?.showToast) UI.showToast('Account created! Redirecting to your portal...');
      window.location.href = res.redirectUrl;
    }

    registerForm.addEventListener('submit', handleRegister);
    if (submitBtn) submitBtn.addEventListener('click', handleRegister);
  }
});