import { requireAuthUser, sendJson } from './_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const auth = await requireAuthUser(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const { error } = await auth.supabase
    .from('spotify_connections')
    .delete()
    .eq('user_id', auth.user.id);

  if (error) {
    return sendJson(res, 500, { error: error.message });
  }

  return sendJson(res, 200, { connected: false });
}
