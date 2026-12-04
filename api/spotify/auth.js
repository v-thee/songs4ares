import crypto from 'node:crypto';
import { getEnvConfig, getOriginFromRequest, requireAuthUser, sendJson, signPayload } from './_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getEnvConfig();
  if (!cfg.spotifyConfigured) {
    return sendJson(res, 503, {
      error: 'Spotify integration is not configured. Set SPOTIFY_CLIENT_ID and SPOTIFY_CLIENT_SECRET in environment variables.'
    });
  }

  if (!cfg.sessionSecret) {
    return sendJson(res, 503, {
      error: 'Server session secret missing. Set APP_SESSION_SECRET in environment variables.'
    });
  }

  const auth = await requireAuthUser(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const origin = getOriginFromRequest(req);
  const redirectUri = cfg.spotifyRedirectUri || `${origin}/api/spotify/callback`;
  const nonce = crypto.randomBytes(16).toString('hex');
  const exp = Date.now() + 10 * 60 * 1000;

  const stateToken = signPayload({ nonce, userId: auth.user.id, exp }, cfg.sessionSecret);
  const cookieToken = signPayload({ nonce, userId: auth.user.id, exp, redirectUri }, cfg.sessionSecret);

  const isHttps = origin.startsWith('https://');
  const cookieFlags = [
    `s4a_sp_oauth=${encodeURIComponent(cookieToken)}`,
    'Path=/api/spotify',
    'HttpOnly',
    'SameSite=Lax',
    'Max-Age=600',
    ...(isHttps ? ['Secure'] : [])
  ].join('; ');

  const params = new URLSearchParams({
    client_id: cfg.spotifyClientId,
    response_type: 'code',
    redirect_uri: redirectUri,
    state: stateToken,
    scope: 'user-library-read playlist-read-private playlist-read-collaborative user-read-private user-read-email',
    show_dialog: 'true'
  });

  return sendJson(
    res,
    200,
    { authUrl: `https://accounts.spotify.com/authorize?${params.toString()}` },
    { 'Set-Cookie': cookieFlags }
  );
}
