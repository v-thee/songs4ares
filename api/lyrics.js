import { getEnvConfig, getOriginFromRequest, sendJson } from './spotify/_utils.js';

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const cfg = getEnvConfig();
  const origin = getOriginFromRequest(req);
  const url = new URL(req.url, origin);
  const title = (url.searchParams.get('title') || '').trim();
  const artist = (url.searchParams.get('artist') || '').trim();

  if (!title || !artist) {
    return sendJson(res, 400, { error: 'Both title and artist are required.' });
  }

  if (!cfg.lyricsConfigured) {
    return sendJson(res, 200, {
      available: false,
      providerConfigured: false,
      message: 'No licensed lyrics provider is configured. Add or paste user-supplied lyrics directly in the song Lyrics editor.'
    });
  }

  try {
    const baseUrl = process.env.LYRICS_PROVIDER_BASE_URL.replace(/\/+$/, '');
    const apiKey = process.env.LYRICS_PROVIDER_API_KEY;
    const providerUrl = `${baseUrl}?title=${encodeURIComponent(title)}&artist=${encodeURIComponent(artist)}`;

    const resp = await fetch(providerUrl, {
      headers: {
        Authorization: `Bearer ${apiKey}`,
        Accept: 'application/json'
      }
    });

    if (!resp.ok) {
      return sendJson(res, 200, {
        available: false,
        providerConfigured: true,
        message: 'Licensed lyrics provider did not return lyrics for this track.'
      });
    }

    const payload = await resp.json();
    const lyrics = payload.lyrics || payload.text || '';
    return sendJson(res, 200, {
      available: Boolean(lyrics),
      providerConfigured: true,
      lyrics,
      source: payload.source || 'Licensed Provider'
    });
  } catch {
    return sendJson(res, 200, {
      available: false,
      providerConfigured: true,
      message: 'Could not reach the configured lyrics provider.'
    });
  }
}
