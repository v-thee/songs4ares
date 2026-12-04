// Data Access & Business Logic Layer for SONG4ARES (Supabase + Spotify API)

export function createDataService(supabase) {
  async function getAuthHeaders() {
    const { data } = await supabase.auth.getSession();
    const token = data?.session?.access_token;
    return token ? { Authorization: `Bearer ${token}` } : {};
  }

  async function loadProfile(userId) {
    const { data, error } = await supabase
      .from('profiles')
      .select('*')
      .eq('id', userId)
      .maybeSingle();
    if (error) throw error;
    return data;
  }

  async function updateProfile(userId, fields) {
    const { data, error } = await supabase
      .from('profiles')
      .update(fields)
      .eq('id', userId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function loadPersonas(userId) {
    const { data, error } = await supabase
      .from('personas')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: true });
    if (error) throw error;
    return data || [];
  }

  async function checkUsernameAvailable(username, excludePersonaId = null) {
    const { data, error } = await supabase.rpc('is_username_available', {
      candidate: username.trim().toLowerCase(),
      exclude_persona_id: excludePersonaId
    });
    if (error) throw error;
    return Boolean(data);
  }

  async function createPersona(userId, payload) {
    const username = payload.username.trim().toLowerCase();
    const available = await checkUsernameAvailable(username);
    if (!available) {
      throw new Error(`Username "@${username}" is already taken or invalid.`);
    }

    const { data, error } = await supabase
      .from('personas')
      .insert({
        user_id: userId,
        display_name: payload.display_name.trim(),
        username,
        bio: (payload.bio || '').trim(),
        favorite_artist: (payload.favorite_artist || '').trim(),
        is_public: Boolean(payload.is_public)
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function updatePersona(personaId, fields) {
    if (fields.username !== undefined) {
      const clean = fields.username.trim().toLowerCase();
      const available = await checkUsernameAvailable(clean, personaId);
      if (!available) {
        throw new Error(`Username "@${clean}" is already taken or invalid.`);
      }
      fields.username = clean;
    }

    const { data, error } = await supabase
      .from('personas')
      .update(fields)
      .eq('id', personaId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deletePersona(personaId) {
    const { error } = await supabase.from('personas').delete().eq('id', personaId);
    if (error) throw error;
  }

  async function uploadMediaFile(userId, folder, file) {
    if (!file) return null;
    if (file.size > 5 * 1024 * 1024) {
      throw new Error('Image must be 5 MB or smaller.');
    }
    const ext = (file.name.split('.').pop() || 'png').toLowerCase().replace(/[^a-z0-9]/g, '');
    const path = `${userId}/${folder}/${crypto.randomUUID()}.${ext || 'png'}`;

    const { error } = await supabase.storage.from('media').upload(path, file, {
      cacheControl: '3600',
      upsert: false,
      contentType: file.type || 'image/png'
    });
    if (error) throw error;

    const { data } = supabase.storage.from('media').getPublicUrl(path);
    return data?.publicUrl || null;
  }

  async function loadPersonaCollection(personaId) {
    const [songsRes, notesRes, favsRes, playlistsRes] = await Promise.all([
      supabase.from('songs').select('*').eq('persona_id', personaId).order('added_at', { ascending: false }),
      supabase.from('song_notes').select('*').eq('persona_id', personaId),
      supabase.from('favorites').select('*').eq('persona_id', personaId),
      supabase.from('playlists').select('*').eq('persona_id', personaId).order('created_at', { ascending: false })
    ]);

    if (songsRes.error) throw songsRes.error;
    if (notesRes.error) throw notesRes.error;
    if (favsRes.error) throw favsRes.error;
    if (playlistsRes.error) throw playlistsRes.error;

    const songs = songsRes.data || [];
    const notesMap = new Map((notesRes.data || []).map((n) => [n.song_id, n]));
    const favoritesSet = new Set((favsRes.data || []).map((f) => f.song_id));
    const playlists = playlistsRes.data || [];

    let playlistSongs = [];
    if (playlists.length > 0) {
      const playlistIds = playlists.map((p) => p.id);
      const { data: psData, error: psErr } = await supabase
        .from('playlist_songs')
        .select('*')
        .in('playlist_id', playlistIds)
        .order('position', { ascending: true })
        .order('added_at', { ascending: true });
      if (psErr) throw psErr;
      playlistSongs = psData || [];
    }

    const songsById = new Map(songs.map((s) => [s.id, s]));
    const enrichedPlaylists = playlists.map((pl) => {
      const entries = playlistSongs
        .filter((ps) => ps.playlist_id === pl.id)
        .map((ps) => ({ ...ps, song: songsById.get(ps.song_id) }))
        .filter((ps) => Boolean(ps.song));
      return {
        ...pl,
        entries,
        songs: entries.map((e) => e.song)
      };
    });

    return { songs, notesMap, favoritesSet, playlists: enrichedPlaylists };
  }

  async function ensureArtistAndAlbum(track) {
    let artistId = null;
    let albumId = null;

    const artistName = (track.artist_name || '').trim();
    if (artistName) {
      const { data: existingArtist } = await supabase
        .from('artists')
        .select('id')
        .ilike('name', artistName)
        .maybeSingle();

      if (existingArtist?.id) {
        artistId = existingArtist.id;
      } else {
        const { data: createdArtist } = await supabase
          .from('artists')
          .insert({
            name: artistName,
            spotify_artist_id: track.spotify_artist_id || null
          })
          .select('id')
          .maybeSingle();
        artistId = createdArtist?.id || null;
      }
    }

    const albumTitle = (track.album_title || '').trim();
    if (albumTitle && artistName) {
      const { data: existingAlbum } = await supabase
        .from('albums')
        .select('id')
        .ilike('title', albumTitle)
        .ilike('artist_name', artistName)
        .maybeSingle();

      if (existingAlbum?.id) {
        albumId = existingAlbum.id;
      } else {
        const { data: createdAlbum } = await supabase
          .from('albums')
          .insert({
            title: albumTitle,
            artist_id: artistId,
            artist_name: artistName,
            artwork_url: track.artwork_url || null,
            release_date: track.release_year || null,
            spotify_album_id: track.spotify_album_id || null
          })
          .select('id')
          .maybeSingle();
        albumId = createdAlbum?.id || null;
      }
    }

    return { artistId, albumId };
  }

  async function addSong(userId, personaId, songPayload) {
    const title = (songPayload.title || '').trim();
    const artistName = (songPayload.artist_name || '').trim();
    if (!title || !artistName) {
      throw new Error('Song title and artist are required.');
    }

    const { artistId, albumId } = await ensureArtistAndAlbum(songPayload);

    const { data: inserted, error } = await supabase
      .from('songs')
      .insert({
        persona_id: personaId,
        user_id: userId,
        artist_id: artistId,
        album_id: albumId,
        title,
        artist_name: artistName,
        album_title: (songPayload.album_title || '').trim(),
        artwork_url: songPayload.artwork_url || null,
        spotify_track_id: songPayload.spotify_track_id || null,
        spotify_url: songPayload.spotify_url || null,
        duration_ms: songPayload.duration_ms || null,
        release_year: (songPayload.release_year || '').trim() || null
      })
      .select()
      .single();

    if (error) {
      if (error.code === '23505') {
        throw new Error(`"${title}" by ${artistName} is already in this persona's library.`);
      }
      throw error;
    }

    if (songPayload.caption || songPayload.quote || songPayload.lyrics_text) {
      await upsertSongNote(userId, personaId, inserted.id, {
        caption: songPayload.caption || '',
        quote: songPayload.quote || '',
        lyrics_text: songPayload.lyrics_text || '',
        lyrics_source: songPayload.lyrics_source || (songPayload.lyrics_text ? 'User-provided' : '')
      });
    }

    return inserted;
  }

  async function deleteSong(songId) {
    const { error } = await supabase.from('songs').delete().eq('id', songId);
    if (error) throw error;
  }

  async function upsertSongNote(userId, personaId, songId, noteFields) {
    const payload = {
      song_id: songId,
      persona_id: personaId,
      user_id: userId,
      caption: noteFields.caption ?? '',
      quote: noteFields.quote ?? '',
      lyrics_text: noteFields.lyrics_text ?? '',
      lyrics_source: noteFields.lyrics_source ?? ''
    };
    const { data, error } = await supabase
      .from('song_notes')
      .upsert(payload, { onConflict: 'song_id' })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function toggleFavorite(userId, personaId, songId, currentlyFav) {
    if (currentlyFav) {
      const { error } = await supabase
        .from('favorites')
        .delete()
        .eq('persona_id', personaId)
        .eq('song_id', songId);
      if (error) throw error;
      return false;
    }
    const { error } = await supabase.from('favorites').insert({
      persona_id: personaId,
      user_id: userId,
      song_id: songId
    });
    if (error && error.code !== '23505') throw error;
    return true;
  }

  async function createPlaylist(userId, personaId, payload) {
    const { data, error } = await supabase
      .from('playlists')
      .insert({
        persona_id: personaId,
        user_id: userId,
        title: payload.title.trim(),
        description: (payload.description || '').trim(),
        cover_url: payload.cover_url || null,
        is_featured: Boolean(payload.is_featured)
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function updatePlaylist(playlistId, fields) {
    const { data, error } = await supabase
      .from('playlists')
      .update(fields)
      .eq('id', playlistId)
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deletePlaylist(playlistId) {
    const { error } = await supabase.from('playlists').delete().eq('id', playlistId);
    if (error) throw error;
  }

  async function addSongToPlaylist(playlistId, songId, nextPosition = 0) {
    const { error } = await supabase.from('playlist_songs').insert({
      playlist_id: playlistId,
      song_id: songId,
      position: nextPosition
    });
    if (error) {
      if (error.code === '23505') {
        throw new Error('This song is already in the playlist.');
      }
      throw error;
    }
  }

  async function removeSongFromPlaylist(playlistId, songId) {
    const { error } = await supabase
      .from('playlist_songs')
      .delete()
      .eq('playlist_id', playlistId)
      .eq('song_id', songId);
    if (error) throw error;
  }

  async function reorderPlaylistSongs(playlistId, orderedSongIds) {
    await Promise.all(
      orderedSongIds.map((songId, idx) =>
        supabase
          .from('playlist_songs')
          .update({ position: idx })
          .eq('playlist_id', playlistId)
          .eq('song_id', songId)
      )
    );
  }

  // Spotify API wrappers
  async function getSpotifyStatus() {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/spotify/status', { headers });
    return res.json();
  }

  async function startSpotifyAuth() {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/spotify/auth', { method: 'POST', headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not initiate Spotify authorization.');
    return data.authUrl;
  }

  async function completeSpotifyAuth() {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/spotify/complete', { method: 'POST', headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not complete Spotify authorization.');
    return data;
  }

  async function disconnectSpotify() {
    const headers = await getAuthHeaders();
    const res = await fetch('/api/spotify/disconnect', { method: 'POST', headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Could not disconnect Spotify.');
    return data;
  }

  async function fetchSpotifyLibrary(params) {
    const headers = await getAuthHeaders();
    const qs = new URLSearchParams(params).toString();
    const res = await fetch(`/api/spotify/library?${qs}`, { headers });
    const data = await res.json();
    if (!res.ok) throw new Error(data.error || 'Spotify fetch failed.');
    return data;
  }

  async function fetchLicensedLyrics(title, artist) {
    const qs = new URLSearchParams({ title, artist }).toString();
    const res = await fetch(`/api/lyrics?${qs}`);
    return res.json();
  }

  async function loadActivityFeed(userId) {
    const [personasRes, songsRes, playlistsRes, psRes, notesRes, favsRes] = await Promise.all([
      supabase.from('personas').select('*').order('created_at', { ascending: true }),
      supabase.from('songs').select('*').order('added_at', { ascending: false }).limit(80),
      supabase.from('playlists').select('*').order('created_at', { ascending: false }).limit(50),
      supabase.from('playlist_songs').select('*').order('added_at', { ascending: false }).limit(80),
      supabase.from('song_notes').select('*').order('updated_at', { ascending: false }).limit(80),
      supabase.from('favorites').select('*').eq('user_id', userId)
    ]);

    if (personasRes.error) throw personasRes.error;
    if (songsRes.error) throw songsRes.error;
    if (playlistsRes.error) throw playlistsRes.error;
    if (psRes.error) throw psRes.error;
    if (notesRes.error) throw notesRes.error;

    let reactions = [];
    let comments = [];
    let reactionsSupported = true;
    let commentsSupported = true;

    const [reactRes, commentRes] = await Promise.all([
      supabase.from('feed_reactions').select('*').limit(400),
      supabase.from('feed_comments').select('*').order('created_at', { ascending: true }).limit(200)
    ]);

    if (reactRes.error) {
      reactionsSupported = false;
    } else {
      reactions = reactRes.data || [];
    }

    if (commentRes.error) {
      commentsSupported = false;
    } else {
      comments = commentRes.data || [];
    }

    const personasById = new Map((personasRes.data || []).map((p) => [p.id, p]));
    const songs = songsRes.data || [];
    const songsById = new Map(songs.map((s) => [s.id, s]));
    const playlists = playlistsRes.data || [];
    const playlistsById = new Map(playlists.map((pl) => [pl.id, pl]));
    const notes = notesRes.data || [];
    const notesBySongId = new Map(notes.map((n) => [n.song_id, n]));
    const userFavSongIds = new Set((favsRes.data || []).map((f) => f.song_id));

    // Precompute playlist song counts & fallback first-song artwork
    const plSongEntries = new Map();
    for (const ps of psRes.data || []) {
      if (!plSongEntries.has(ps.playlist_id)) plSongEntries.set(ps.playlist_id, []);
      const s = songsById.get(ps.song_id);
      if (s) plSongEntries.get(ps.playlist_id).push({ ...ps, song: s });
    }

    // Aggregate reaction counts + user reaction states
    const likeCounts = new Map();
    const userLikes = new Set();
    const userBookmarks = new Set();

    for (const r of reactions) {
      const key = `${r.target_type}:${r.target_id}`;
      if (r.reaction_type === 'like') {
        likeCounts.set(key, (likeCounts.get(key) || 0) + 1);
        if (r.user_id === userId) userLikes.add(key);
      } else if (r.reaction_type === 'bookmark' && r.user_id === userId) {
        userBookmarks.add(key);
      }
    }

    // Also reflect favorites on song posts when feed_reactions isn't initialized yet
    if (!reactionsSupported) {
      for (const sid of userFavSongIds) {
        userLikes.add(`song:${sid}`);
        likeCounts.set(`song:${sid}`, 1);
      }
    }

    const commentsByKey = new Map();
    for (const c of comments) {
      const key = `${c.target_type}:${c.target_id}`;
      const author = personasById.get(c.persona_id);
      if (!author) continue;
      if (!commentsByKey.has(key)) commentsByKey.set(key, []);
      commentsByKey.get(key).push({ ...c, persona: author });
    }

    const posts = [];
    const seenKeys = new Set();

    function pushUniquePost(post) {
      if (!post.persona) return;
      if (seenKeys.has(post.postKey)) return;
      seenKeys.add(post.postKey);
      post.likeCount = likeCounts.get(post.postKey) || 0;
      post.liked = userLikes.has(post.postKey);
      post.bookmarked = userBookmarks.has(post.postKey);
      post.comments = commentsByKey.get(post.postKey) || [];
      posts.push(post);
    }

    // 1. SONG POSTS
    for (const song of songs) {
      const persona = personasById.get(song.persona_id);
      const note = notesBySongId.get(song.id) || null;
      pushUniquePost({
        postKey: `song:${song.id}`,
        targetType: 'song',
        targetId: song.id,
        filterGroup: 'songs',
        timestamp: song.added_at || song.created_at,
        persona,
        song,
        note
      });
    }

    // 2. PLAYLIST POSTS
    for (const pl of playlists) {
      const persona = personasById.get(pl.persona_id);
      const entries = plSongEntries.get(pl.id) || [];
      const sortedEntries = [...entries].sort((a, b) => (a.position ?? 0) - (b.position ?? 0));
      const coverUrl = pl.cover_url || sortedEntries[0]?.song?.artwork_url || null;
      pushUniquePost({
        postKey: `playlist:${pl.id}`,
        targetType: 'playlist',
        targetId: pl.id,
        filterGroup: 'playlists',
        timestamp: pl.created_at,
        persona,
        playlist: {
          ...pl,
          coverUrl,
          songCount: sortedEntries.length,
          songs: sortedEntries.map((e) => e.song)
        }
      });
    }

    // 3. PLAYLIST UPDATE POSTS
    for (const ps of psRes.data || []) {
      const pl = playlistsById.get(ps.playlist_id);
      const song = songsById.get(ps.song_id);
      if (!pl || !song) continue;
      const persona = personasById.get(pl.persona_id);
      pushUniquePost({
        postKey: `playlist_update:${ps.id}`,
        targetType: 'playlist_update',
        targetId: ps.id,
        filterGroup: 'playlists',
        timestamp: ps.added_at,
        persona,
        song,
        playlist: pl
      });
    }

    // 4. LYRIC POSTS (from song_notes with saved quotes)
    for (const note of notes) {
      const quote = (note.quote || '').trim();
      if (!quote) continue;
      const song = songsById.get(note.song_id);
      if (!song) continue;
      const persona = personasById.get(note.persona_id);
      pushUniquePost({
        postKey: `lyric:${note.id}`,
        targetType: 'lyric',
        targetId: note.id,
        filterGroup: 'lyrics',
        timestamp: note.updated_at || note.created_at,
        persona,
        song,
        note
      });
    }

    posts.sort((a, b) => new Date(b.timestamp).getTime() - new Date(a.timestamp).getTime());

    return {
      posts,
      reactionsSupported,
      commentsSupported
    };
  }

  async function toggleFeedReaction(userId, personaId, targetType, targetId, reactionType, currentlyActive) {
    if (currentlyActive) {
      const { error } = await supabase
        .from('feed_reactions')
        .delete()
        .eq('user_id', userId)
        .eq('target_type', targetType)
        .eq('target_id', targetId)
        .eq('reaction_type', reactionType);
      if (error) throw error;
      return false;
    }

    const { error } = await supabase.from('feed_reactions').insert({
      user_id: userId,
      persona_id: personaId || null,
      target_type: targetType,
      target_id: targetId,
      reaction_type: reactionType
    });
    if (error && error.code !== '23505') throw error;
    return true;
  }

  async function addFeedComment(userId, personaId, targetType, targetId, bodyText) {
    const clean = (bodyText || '').trim();
    if (!clean) throw new Error('Comment cannot be empty.');
    const { data, error } = await supabase
      .from('feed_comments')
      .insert({
        user_id: userId,
        persona_id: personaId,
        target_type: targetType,
        target_id: targetId,
        body: clean
      })
      .select()
      .single();
    if (error) throw error;
    return data;
  }

  async function deleteFeedComment(commentId) {
    const { error } = await supabase.from('feed_comments').delete().eq('id', commentId);
    if (error) throw error;
  }

  return {
    loadProfile,
    updateProfile,
    loadPersonas,
    checkUsernameAvailable,
    createPersona,
    updatePersona,
    deletePersona,
    uploadMediaFile,
    loadPersonaCollection,
    addSong,
    deleteSong,
    upsertSongNote,
    toggleFavorite,
    createPlaylist,
    updatePlaylist,
    deletePlaylist,
    addSongToPlaylist,
    removeSongFromPlaylist,
    reorderPlaylistSongs,
    getSpotifyStatus,
    startSpotifyAuth,
    completeSpotifyAuth,
    disconnectSpotify,
    fetchSpotifyLibrary,
    fetchLicensedLyrics,
    loadActivityFeed,
    toggleFeedReaction,
    addFeedComment,
    deleteFeedComment
  };
}
