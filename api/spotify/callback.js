import {
  createAdminSupabaseClient,
  getEnvConfig,
  getOriginFromRequest,
  parseCookies,
  signPayload,
  verifyPayload
} from './_utils.js';

function redirectWith(res, path, extraHeaders = {}) {
  res.statusCode = 302;
  res.setHeader('Location', path);
  for (const [k, v] of Object.entries(extraHeaders)) {
    res.setHeader(k, v);
  }
  res.end();
}

export default async function handler(req, res) {
  const cfg = getEnvConfig();
  const origin = getOriginFromRequest(req);
  const url = new URL(req.url, origin);
  const code = url.searchParams.get('code');
  const state = url.searchParams.get('state');
  const oauthError = url.searchParams.get('error');

  if (oauthError) {
    return redirectWith(res, `/app?tab=settings&spotify_error=${encodeURIComponent(oauthError)}`);
  }

  if (!cfg.spotifyConfigured || !cfg.sessionSecret) {
    return redirectWith(res, '/app?tab=settings&spotify_error=not_configured');
  }

  const cookies = parseCookies(req);
  const stateData = verifyPayload(state, cfg.sessionSecret);
  const cookieData = verifyPayload(cookies.s4a_sp_oauth, cfg.sessionSecret);

  if (
    !code ||
    !stateData ||
    !cookieData ||
    stateData.nonce !== cookieData.nonce ||
    stateData.userId !== cookieData.userId ||
    Date.now() > stateData.exp
  ) {
    return redirectWith(res, '/app?tab=settings&spotify_error=invalid_state');
  }

  const redirectUri = cookieData.redirectUri || cfg.spotifyRedirectUri || `${origin}/api/spotify/callback`;
  const basic = Buffer.from(`${cfg.spotifyClientId}:${cfg.spotifyClientSecret}`).toString('base64');

  const tokenResp = await fetch('https://accounts.spotify.com/api/token', {
    method: 'POST',
    headers: {
      Authorization: `Basic ${basic}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: redirectUri
    }).toString()
  });

  const tokenJson = await tokenResp.json();
  if (!tokenResp.ok || !tokenJson.access_token) {
    return redirectWith(res, '/app?tab=settings&spotify_error=token_exchange_failed');
  }

  const profileResp = await fetch('https://api.spotify.com/v1/me', {
    headers: { Authorization: `Bearer ${tokenJson.access_token}` }
  });
  const profileJson = profileResp.ok ? await profileResp.json() : {};

  const connectionRow = {
    user_id: stateData.userId,
    spotify_user_id: profileJson.id || 'unknown',
    spotify_display_name: profileJson.display_name || profileJson.id || 'Spotify User',
    spotify_email: profileJson.email || null,
    access_token: tokenJson.access_token,
    refresh_token: tokenJson.refresh_token || null,
    token_expires_at: new Date(Date.now() + (tokenJson.expires_in || 3600) * 1000).toISOString(),
    scope: tokenJson.scope || ''
  };

  const clearOauthCookie = 's4a_sp_oauth=; Path=/api/spotify; HttpOnly; SameSite=Lax; Max-Age=0';
  const adminSupabase = createAdminSupabaseClient();

  if (adminSupabase) {
    const { error } = await adminSupabase
      .from('spotify_connections')
      .upsert(connectionRow, { onConflict: 'user_id' });

    if (error) {
      return redirectWith(res, `/app?tab=settings&spotify_error=${encodeURIComponent(error.message)}`, {
        'Set-Cookie': clearOauthCookie
      });
    }

    return redirectWith(res, '/app?tab=settings&spotify=connected', {
      'Set-Cookie': clearOauthCookie
    });
  }

  // Fallback when SUPABASE_SERVICE_ROLE_KEY is not configured:
  // Store signed pending payload in HttpOnly cookie and complete using the user's JWT.
  const isHttps = origin.startsWith('https://');
  const pendingToken = signPayload(
    { ...connectionRow, exp: Date.now() + 5 * 60 * 1000 },
    cfg.sessionSecret
  );
  const pendingCookie = [
    `s4a_sp_pending=${encodeURIComponent(pendingToken)}`,
    'Path=/api/spotify',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=300',
    ...(isHttps ? ['Secure'] : [])
  ].join('; ');

  res.statusCode = 302;
  res.setHeader('Location', '/app?tab=settings&spotify=complete');
  res.setHeader('Set-Cookie', [clearOauthCookie, pendingCookie]);
  res.end();
}
