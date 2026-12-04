import { getEnvConfig, requireAuthUser, sendJson } from './_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getEnvConfig();
  const auth = await requireAuthUser(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const { data, error } = await auth.supabase
    .from('spotify_connections')
    .select('spotify_user_id, spotify_display_name, spotify_email, connected_at, updated_at')
    .eq('user_id', auth.user.id)
    .maybeSingle();

  if (error) {
    return sendJson(res, 500, { error: error.message });
  }

  return sendJson(res, 200, {
    configured: cfg.spotifyConfigured,
    connected: Boolean(data),
    profile: data || null
  });
}
