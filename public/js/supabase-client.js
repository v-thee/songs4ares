let cachedConfig = null;
let cachedClient = null;

export async function getAppConfig() {
  if (cachedConfig) return cachedConfig;
  const resp = await fetch('/api/config', { cache: 'no-store' });
  if (!resp.ok) {
    throw new Error('Unable to load server configuration.');
  }
  cachedConfig = await resp.json();
  return cachedConfig;
}

export async function getSupabase() {
  if (cachedClient) return { client: cachedClient, config: cachedConfig };
  const config = await getAppConfig();
  if (!config.supabaseConfigured || !config.supabaseUrl || !config.supabaseAnonKey) {
    return { client: null, config };
  }
  if (!window.supabase || typeof window.supabase.createClient !== 'function') {
    throw new Error('Supabase client library failed to load.');
  }
  cachedClient = window.supabase.createClient(config.supabaseUrl, config.supabaseAnonKey, {
    auth: {
      persistSession: true,
      autoRefreshToken: true,
      detectSessionInUrl: true
    }
  });
  return { client: cachedClient, config };
}

export function registerServiceWorker() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('/sw.js').catch(() => {});
  }
}

export function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function showToast(message, isError = false) {
  let stack = document.getElementById('toast-stack');
  if (!stack) {
    stack = document.createElement('div');
    stack.id = 'toast-stack';
    stack.className = 'toast-stack';
    document.body.appendChild(stack);
  }
  const el = document.createElement('div');
  el.className = `toast${isError ? ' toast-error' : ''}`;
  el.textContent = message;
  stack.appendChild(el);
  setTimeout(() => {
    el.remove();
  }, 3600);
}
