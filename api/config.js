import { getEnvConfig, sendJson } from './spotify/_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getEnvConfig();
  return sendJson(res, 200, {
    supabaseUrl: cfg.supabaseConfigured ? cfg.supabaseUrl : '',
    supabaseAnonKey: cfg.supabaseConfigured ? cfg.supabaseAnonKey : '',
    supabaseConfigured: cfg.supabaseConfigured,
    spotifyConfigured: cfg.spotifyConfigured,
    lyricsConfigured: cfg.lyricsConfigured
  });
}
