import { getOriginFromRequest, getValidSpotifyToken, requireAuthUser, sendJson } from './_utils.js';

function normalizeTrack(track, addedAt = null) {
  if (!track || !track.id) return null;
  const artists = Array.isArray(track.artists) ? track.artists : [];
  const album = track.album || {};
  const images = Array.isArray(album.images) ? album.images : [];
  return {
    spotify_track_id: track.id,
    spotify_url: track.external_urls?.spotify || `https://open.spotify.com/track/${track.id}`,
    title: track.name || 'Untitled Track',
    artist_name: artists.map((a) => a.name).filter(Boolean).join(', ') || 'Unknown Artist',
    spotify_artist_id: artists[0]?.id || null,
    album_title: album.name || '',
    spotify_album_id: album.id || null,
    artwork_url: images[0]?.url || images[1]?.url || null,
    release_year: album.release_date ? String(album.release_date).slice(0, 4) : '',
    duration_ms: track.duration_ms || null,
    added_at: addedAt || null
  };
}

export default async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const auth = await requireAuthUser(req);
  if (auth.error) {
    return sendJson(res, auth.status, { error: auth.error });
  }

  const origin = getOriginFromRequest(req);
  const url = new URL(req.url, origin);
  const type = url.searchParams.get('type') || 'tracks';
  const offset = Math.max(0, Number.parseInt(url.searchParams.get('offset') || '0', 10) || 0);
  const limit = Math.min(50, Math.max(1, Number.parseInt(url.searchParams.get('limit') || '30', 10) || 30));

  try {
    const { accessToken } = await getValidSpotifyToken(auth.supabase, auth.user.id);
    let spotifyEndpoint = '';

    if (type === 'tracks') {
      spotifyEndpoint = `https://api.spotify.com/v1/me/tracks?limit=${limit}&offset=${offset}`;
    } else if (type === 'playlists') {
      spotifyEndpoint = `https://api.spotify.com/v1/me/playlists?limit=${limit}&offset=${offset}`;
    } else if (type === 'playlist_tracks') {
      const playlistId = url.searchParams.get('playlistId');
      if (!playlistId) {
        return sendJson(res, 400, { error: 'Missing playlistId parameter.' });
      }
      spotifyEndpoint = `https://api.spotify.com/v1/playlists/${encodeURIComponent(playlistId)}/tracks?limit=${limit}&offset=${offset}`;
    } else if (type === 'search') {
      const q = (url.searchParams.get('q') || '').trim();
      if (!q) {
        return sendJson(res, 400, { error: 'Missing search query q.' });
      }
      spotifyEndpoint = `https://api.spotify.com/v1/search?type=track&limit=${limit}&offset=${offset}&q=${encodeURIComponent(q)}`;
    } else {
      return sendJson(res, 400, { error: 'Unsupported Spotify library query type.' });
    }

    const spRes = await fetch(spotifyEndpoint, {
      headers: { Authorization: `Bearer ${accessToken}` }
    });
    const spJson = await spRes.json();

    if (!spRes.ok) {
      return sendJson(res, spRes.status, {
        error: spJson?.error?.message || 'Spotify Web API returned an error.'
      });
    }

    if (type === 'tracks' || type === 'playlist_tracks') {
      const items = (spJson.items || [])
        .map((item) => normalizeTrack(item.track, item.added_at))
        .filter(Boolean);
      return sendJson(res, 200, {
        items,
        total: spJson.total ?? items.length,
        offset,
        limit,
        hasMore: Boolean(spJson.next)
      });
    }

    if (type === 'search') {
      const tracksPage = spJson.tracks || {};
      const items = (tracksPage.items || [])
        .map((track) => normalizeTrack(track))
        .filter(Boolean);
      return sendJson(res, 200, {
        items,
        total: tracksPage.total ?? items.length,
        offset,
        limit,
        hasMore: Boolean(tracksPage.next)
      });
    }

    // type === 'playlists'
    const playlists = (spJson.items || []).map((pl) => ({
      spotify_playlist_id: pl.id,
      title: pl.name || 'Untitled Playlist',
      description: pl.description || '',
      cover_url: pl.images?.[0]?.url || null,
      track_count: pl.tracks?.total ?? 0,
      owner_name: pl.owner?.display_name || ''
    }));

    return sendJson(res, 200, {
      items: playlists,
      total: spJson.total ?? playlists.length,
      offset,
      limit,
      hasMore: Boolean(spJson.next)
    });
  } catch (err) {
    return sendJson(res, err.status || 500, { error: err.message || 'Spotify request failed.' });
  }
}
