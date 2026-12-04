import { getEnvConfig, parseCookies, requireAuthUser, sendJson, verifyPayload } from './_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getEnvConfig();
  const auth = await requireAuthUser(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const cookies = parseCookies(req);
  const pending = verifyPayload(cookies.s4a_sp_pending, cfg.sessionSecret);
  if (!pending || pending.user_id !== auth.user.id || Date.now() > pending.exp) {
    return sendJson(res, 400, { error: 'No valid pending Spotify authorization found.' });
  }

  const { exp, ...connectionRow } = pending;
  const { error } = await auth.supabase
    .from('spotify_connections')
    .upsert(connectionRow, { onConflict: 'user_id' });

  const clearPending = 's4a_sp_pending=; Path=/api/spotify; HttpOnly; SameSite=Lax; Max-Age=0';
  if (error) {
    return sendJson(res, 500, { error: error.message }, { 'Set-Cookie': clearPending });
  }

  return sendJson(
    res,
    200,
    {
      connected: true,
      profile: {
        spotify_user_id: connectionRow.spotify_user_id,
        spotify_display_name: connectionRow.spotify_display_name
      }
    },
    { 'Set-Cookie': clearPending }
  );
}
