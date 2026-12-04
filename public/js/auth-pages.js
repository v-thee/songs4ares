import { iconSvg } from './icons.js';
import { getSupabase, registerServiceWorker } from './supabase-client.js';

registerServiceWorker();

const alertBox = document.getElementById('auth-alert');

function showAlert(message, type = 'error') {
  if (!alertBox) return;
  alertBox.textContent = message;
  alertBox.className = `alert ${type === 'success' ? 'alert-success' : 'alert-error'}`;
  alertBox.classList.remove('hidden');
}

function clearAlert() {
  if (!alertBox) return;
  alertBox.className = 'alert hidden';
  alertBox.textContent = '';
}

function bindPasswordToggle(buttonId, inputId) {
  const btn = document.getElementById(buttonId);
  const input = document.getElementById(inputId);
  if (!btn || !input) return;
  btn.innerHTML = iconSvg('eye');
  btn.addEventListener('click', () => {
    const isPassword = input.type === 'password';
    input.type = isPassword ? 'text' : 'password';
    btn.setAttribute('aria-pressed', String(isPassword));
    btn.setAttribute('aria-label', isPassword ? 'Hide password' : 'Show password');
    btn.innerHTML = iconSvg(isPassword ? 'eyeOff' : 'eye');
  });
}

function validateEmail(email) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
}

function normalizeUsername(raw) {
  return raw.trim().toLowerCase();
}

function isValidUsernameFormat(username) {
  return /^[a-z0-9_.-]{2,32}$/.test(username);
}

async function initAuthPage() {
  let supabaseClient = null;
  try {
    const { client, config } = await getSupabase();
    supabaseClient = client;
    if (!config.supabaseConfigured) {
      showAlert('Supabase environment variables (SUPABASE_URL and SUPABASE_ANON_KEY) are not configured yet. Add them to .env or Vercel project settings to enable authentication.');
    }
  } catch (err) {
    showAlert(err.message || 'Failed to initialize authentication client.');
  }

  if (supabaseClient) {
    const { data } = await supabaseClient.auth.getSession();
    if (data?.session) {
      window.location.replace('/app');
      return;
    }
  }

  // Login Form
  const loginForm = document.getElementById('login-form');
  if (loginForm) {
    bindPasswordToggle('toggle-login-password', 'login-password');
    const submitBtn = document.getElementById('login-submit');

    loginForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAlert();

      if (!supabaseClient) {
        showAlert('Supabase is not configured. Please set SUPABASE_URL and SUPABASE_ANON_KEY.');
        return;
      }

      const email = document.getElementById('login-email').value.trim();
      const password = document.getElementById('login-password').value;

      if (!validateEmail(email)) {
        showAlert('Please enter a valid email address.');
        return;
      }
      if (!password) {
        showAlert('Please enter your password.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'SIGNING IN...';

      const { error } = await supabaseClient.auth.signInWithPassword({ email, password });
      if (error) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'LOG IN';
        showAlert(error.message || 'Invalid email or password.');
        return;
      }

      window.location.href = '/app';
    });
  }

  // Registration Form
  const registerForm = document.getElementById('register-form');
  if (registerForm) {
    bindPasswordToggle('toggle-reg-password', 'reg-password');
    bindPasswordToggle('toggle-reg-confirm', 'reg-confirm');

    const usernameInput = document.getElementById('reg-username');
    const usernameStatus = document.getElementById('username-status');
    const submitBtn = document.getElementById('register-submit');
    let debounceTimer = null;
    let lastCheckedUsername = '';
    let lastUsernameAvailable = false;

    async function checkUsernameAvailability(rawVal) {
      const candidate = normalizeUsername(rawVal);
      if (!candidate) {
        usernameStatus.textContent = '2–32 characters: letters, numbers, underscores, dots, or hyphens.';
        usernameStatus.style.color = '';
        return false;
      }
      if (!isValidUsernameFormat(candidate)) {
        usernameStatus.textContent = 'Use 2–32 characters: a-z, 0-9, underscore, dot, or hyphen.';
        usernameStatus.style.color = 'var(--danger)';
        return false;
      }
      if (!supabaseClient) {
        usernameStatus.textContent = 'Username availability check requires Supabase configuration.';
        usernameStatus.style.color = '';
        return false;
      }
      if (candidate === lastCheckedUsername) {
        return lastUsernameAvailable;
      }

      usernameStatus.textContent = 'Checking username availability...';
      usernameStatus.style.color = 'var(--text-secondary)';

      const { data, error } = await supabaseClient.rpc('is_username_available', {
        candidate
      });

      if (error) {
        usernameStatus.textContent = 'Could not verify username uniqueness yet.';
        usernameStatus.style.color = 'var(--danger)';
        return false;
      }

      lastCheckedUsername = candidate;
      lastUsernameAvailable = Boolean(data);

      if (lastUsernameAvailable) {
        usernameStatus.textContent = `@${candidate} is available.`;
        usernameStatus.style.color = 'var(--success)';
      } else {
        usernameStatus.textContent = `@${candidate} is already taken. Choose another username.`;
        usernameStatus.style.color = 'var(--danger)';
      }
      return lastUsernameAvailable;
    }

    usernameInput.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      lastCheckedUsername = '';
      debounceTimer = setTimeout(() => {
        checkUsernameAvailability(usernameInput.value);
      }, 320);
    });

    registerForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      clearAlert();

      if (!supabaseClient) {
        showAlert('Supabase is not configured. Please set SUPABASE_URL and SUPABASE_ANON_KEY.');
        return;
      }

      const displayName = document.getElementById('reg-display-name').value.trim();
      const username = normalizeUsername(usernameInput.value);
      const email = document.getElementById('reg-email').value.trim();
      const password = document.getElementById('reg-password').value;
      const confirm = document.getElementById('reg-confirm').value;

      if (displayName.length < 2) {
        showAlert('Display name must be at least 2 characters.');
        return;
      }
      if (!isValidUsernameFormat(username)) {
        showAlert('Username must be 2–32 characters using letters, numbers, underscores, dots, or hyphens.');
        return;
      }
      if (!validateEmail(email)) {
        showAlert('Please enter a valid email address.');
        return;
      }
      if (password.length < 8) {
        showAlert('Password must be at least 8 characters.');
        return;
      }
      if (password !== confirm) {
        showAlert('Passwords do not match.');
        return;
      }

      submitBtn.disabled = true;
      submitBtn.textContent = 'CHECKING USERNAME...';

      const available = await checkUsernameAvailability(username);
      if (!available) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'REGISTER';
        showAlert(`The username "@${username}" is already taken or invalid.`);
        return;
      }

      submitBtn.textContent = 'CREATING ACCOUNT...';
      const { data, error } = await supabaseClient.auth.signUp({
        email,
        password,
        options: {
          data: {
            display_name: displayName,
            username
          },
          emailRedirectTo: `${window.location.origin}/app`
        }
      });

      if (error) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'REGISTER';
        showAlert(error.message || 'Registration failed.');
        return;
      }

      if (data?.session) {
        window.location.href = '/app';
        return;
      }

      submitBtn.disabled = false;
      submitBtn.textContent = 'REGISTER';
      showAlert(
        'Account created. Check your email inbox to confirm your address before logging in.',
        'success'
      );
      registerForm.reset();
    });
  }
}

initAuthPage();
