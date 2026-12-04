import crypto from 'node:crypto';
import { createClient } from '@supabase/supabase-js';

export function getEnvConfig() {
  const supabaseUrl = (process.env.SUPABASE_URL || '').trim();
  const supabaseAnonKey = (process.env.SUPABASE_ANON_KEY || '').trim();
  const supabaseServiceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  const spotifyClientId = (process.env.SPOTIFY_CLIENT_ID || '').trim();
  const spotifyClientSecret = (process.env.SPOTIFY_CLIENT_SECRET || '').trim();
  const spotifyRedirectUri = (process.env.SPOTIFY_REDIRECT_URI || '').trim();
  const sessionSecret = (process.env.APP_SESSION_SECRET || spotifyClientSecret || '').trim();

  return {
    supabaseUrl,
    supabaseAnonKey,
    supabaseServiceKey,
    spotifyClientId,
    spotifyClientSecret,
    spotifyRedirectUri,
    sessionSecret,
    supabaseConfigured: Boolean(supabaseUrl && supabaseAnonKey && !supabaseUrl.includes('your-project-id')),
    spotifyConfigured: Boolean(
      spotifyClientId &&
      spotifyClientSecret &&
      !spotifyClientId.includes('your-spotify') &&
      !spotifyClientSecret.includes('your-spotify')
    ),
    lyricsConfigured: Boolean(process.env.LYRICS_PROVIDER_BASE_URL && process.env.LYRICS_PROVIDER_API_KEY)
  };
}

export function sendJson(res, status, data, headers = {}) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  for (const [k, v] of Object.entries(headers)) {
    res.setHeader(k, v);
  }
  res.end(JSON.stringify(data));
}

export async function readJsonBody(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const chunks = [];
  for await (const chunk of req) {
    chunks.push(chunk);
  }
  const raw = Buffer.concat(chunks).toString('utf8').trim();
  if (!raw) return {};
  try {
    return JSON.parse(raw);
  } catch {
    return {};
  }
}

export function parseCookies(req) {
  const header = req.headers.cookie || '';
  const result = {};
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    if (key) {
      try {
        result[key] = decodeURIComponent(val);
      } catch {
        result[key] = val;
      }
    }
  }
  return result;
}

export function signPayload(payloadObj, secret) {
  const key = crypto.createHash('sha256').update(secret).digest();
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);
  const plaintext = JSON.stringify(payloadObj);
  const encrypted = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString('base64url');
}

export function verifyPayload(token, secret) {
  if (!token || !secret) return null;
  try {
    const raw = Buffer.from(token, 'base64url');
    if (raw.length < 28) return null;
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const encrypted = raw.subarray(28);
    const key = crypto.createHash('sha256').update(secret).digest();
    const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
    decipher.setAuthTag(tag);
    const decrypted = Buffer.concat([decipher.update(encrypted), decipher.final()]).toString('utf8');
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

export function getOriginFromRequest(req) {
  const proto = req.headers['x-forwarded-proto'] || 'http';
  const host = req.headers['x-forwarded-host'] || req.headers.host || 'localhost:3000';
  return `${proto}://${host}`;
}

export function createUserSupabaseClient(accessToken) {
  const cfg = getEnvConfig();
  if (!cfg.supabaseConfigured) return null;
  return createClient(cfg.supabaseUrl, cfg.supabaseAnonKey, {
    auth: { persistSession: false, autoRefreshToken: false },
    global: {
      headers: accessToken ? { Authorization: `Bearer ${accessToken}` } : {}
    }
  });
}

export function createAdminSupabaseClient() {
  const cfg = getEnvConfig();
  if (!cfg.supabaseConfigured || !cfg.supabaseServiceKey || cfg.supabaseServiceKey.includes('your-supabase')) {
    return null;
  }
  return createClient(cfg.supabaseUrl, cfg.supabaseServiceKey, {
    auth: { persistSession: false, autoRefreshToken: false }
  });
}

export async function requireAuthUser(req) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) return { error: 'Missing Authorization token', status: 401 };

  const supabase = createUserSupabaseClient(token);
  if (!supabase) return { error: 'Supabase is not configured on the server', status: 503 };

  const { data, error } = await supabase.auth.getUser(token);
  if (error || !data?.user) {
    return { error: 'Invalid or expired session', status: 401 };
  }

  return { user: data.user, token, supabase };
}

export async function getValidSpotifyToken(supabase, userId) {
  const cfg = getEnvConfig();
  if (!cfg.spotifyConfigured) {
    throw Object.assign(new Error('Spotify API credentials are not configured.'), { status: 503 });
  }

  const { data: conn, error } = await supabase
    .from('spotify_connections')
    .select('*')
    .eq('user_id', userId)
    .maybeSingle();

  if (error) {
    throw Object.assign(new Error(error.message), { status: 500 });
  }
  if (!conn) {
    throw Object.assign(new Error('Spotify account is not connected.'), { status: 404 });
  }

  const expiresAt = new Date(conn.token_expires_at).getTime();
  if (Date.now() < expiresAt - 60_000) {
    return { accessToken: conn.access_token, connection: conn };
  }

  if (!conn.refresh_token) {
    throw Object.assign(new Error('Spotify session expired. Please reconnect Spotify.'), { status: 401 });
  }

  const basic = Buffer.from(`${cfg.spotifyClientId}:${cfg.spotifyClientSecret}`).toString('base64');
  const body = new URLSearchParams({
    grant_type: 'refresh_token',
    refresh_token: conn.refresh_token
  });

  const resp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: body.toString()
  });

  const payload = await resp.json();
  if (!resp.ok || !payload.access_token) {
    throw Object.assign(new Error('Failed to refresh Spotify token. Please reconnect Spotify.'), { status: 401 });
  }

  const newExpiresAt = new Date(Date.now() + (payload.expires_in || 3600) * 1000).toISOString();
  const updateData = {
    access_token: payload.access_token,
    refresh_token: payload.refresh_token || conn.refresh_token,
    token_expires_at: newExpiresAt
  };

  await supabase
    .from('spotify_connections')
    .update(updateData)
    .eq('user_id', userId);

  return { accessToken: payload.access_token, connection: { ...conn, ...updateData } };
}
