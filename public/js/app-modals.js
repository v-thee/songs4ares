import { iconSvg } from './icons.js';
import { escapeHtml, showToast } from './supabase-client.js';

export function openModal(title, contentHtml, onMount) {
  const root = document.getElementById('modal-root');
  if (!root) return () => {};

  root.innerHTML = `
    <div class="modal-backdrop" data-modal-backdrop>
      <div class="modal-panel" role="dialog" aria-modal="true" aria-label="${escapeHtml(title)}">
        <div class="modal-header">
          <h3>${escapeHtml(title)}</h3>
          <button type="button" class="btn btn-icon" data-modal-close aria-label="Close modal">${iconSvg('close')}</button>
        </div>
        <div data-modal-body>${contentHtml}</div>
      </div>
    </div>
  `;

  function close() {
    root.innerHTML = '';
    document.removeEventListener('keydown', onKeyDown);
  }

  function onKeyDown(e) {
    if (e.key === 'Escape') close();
  }

  document.addEventListener('keydown', onKeyDown);
  root.querySelector('[data-modal-close]')?.addEventListener('click', close);
  root.querySelector('[data-modal-backdrop]')?.addEventListener('click', (e) => {
    if (e.target.hasAttribute('data-modal-backdrop')) close();
  });

  if (typeof onMount === 'function') {
    onMount(root.querySelector('[data-modal-body]'), close);
  }

  return close;
}

export function openPersonaSwitcherModal(state, actions) {
  const html = `
    <div class="row-list" style="gap:12px;">
      <div class="row-list">
        ${state.personas
          .map(
            (p) => `
          <div class="row-item" style="${p.id === state.activePersona?.id ? 'border-color:#111111;' : ''}">
            ${
              p.avatar_url
                ? `<img src="${escapeHtml(p.avatar_url)}" alt="" class="row-item-thumb" style="border-radius:50%;">`
                : `<div class="row-item-thumb art-placeholder" style="border-radius:50%;">${iconSvg('user')}</div>`
            }
            <div class="row-item-info">
              <div class="row-item-title">${escapeHtml(p.display_name)}</div>
              <div class="row-item-sub">@${escapeHtml(p.username)} · ${p.is_public ? 'Public' : 'Private'}</div>
            </div>
            ${
              p.id === state.activePersona?.id
                ? `<span class="badge badge-dark">Active</span>`
                : `<button type="button" class="btn btn-sm" data-switch-persona="${p.id}">Switch</button>`
            }
          </div>
        `
          )
          .join('')}
      </div>

      <hr style="border:none;border-top:1px solid var(--border);width:100%;margin:4px 0;">

      <form id="new-persona-form" class="row-list" style="gap:10px;">
        <div style="font-size:13px;font-weight:700;">Create New Persona</div>
        <div class="grid-2" style="gap:10px;">
          <div class="field">
            <label for="np-display">Display Name</label>
            <input id="np-display" class="input" required placeholder="Midnight Ares" minlength="2" maxlength="60">
          </div>
          <div class="field">
            <label for="np-username">Unique Username</label>
            <input id="np-username" class="input" required placeholder="midnight.ares" minlength="2" maxlength="32">
          </div>
        </div>
        <div class="field">
          <label for="np-fav-artist">Favorite Artist</label>
          <input id="np-fav-artist" class="input" placeholder="Optional">
        </div>
        <div class="field">
          <label for="np-bio">Bio</label>
          <textarea id="np-bio" class="textarea" style="min-height:68px;" placeholder="Mood, era, or musical identity..."></textarea>
        </div>
        <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
          <input id="np-public" type="checkbox"> Make persona public with shareable URL
        </label>
        <button type="submit" class="btn btn-primary" style="width:100%;">Create Persona</button>
      </form>
    </div>
  `;

  openModal('Personas', html, (body, close) => {
    body.querySelectorAll('[data-switch-persona]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        await actions.switchPersona(btn.dataset.switchPersona);
        close();
      });
    });

    body.querySelector('#new-persona-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      try {
        await actions.createPersona({
          display_name: body.querySelector('#np-display').value,
          username: body.querySelector('#np-username').value,
          favorite_artist: body.querySelector('#np-fav-artist').value,
          bio: body.querySelector('#np-bio').value,
          is_public: body.querySelector('#np-public').checked
        });
        close();
      } catch (err) {
        showToast(err.message || 'Failed to create persona.', true);
        btn.disabled = false;
      }
    });
  });
}

export function openAddSongModal(state, actions) {
  const html = `
    <form id="manual-song-form" class="row-list" style="gap:12px;">
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label for="ms-title">Song Title *</label>
          <input id="ms-title" class="input" required placeholder="Track title">
        </div>
        <div class="field">
          <label for="ms-artist">Artist *</label>
          <input id="ms-artist" class="input" required placeholder="Artist name">
        </div>
      </div>
      <div class="grid-2" style="gap:10px;">
        <div class="field">
          <label for="ms-album">Album</label>
          <input id="ms-album" class="input" placeholder="Album title">
        </div>
        <div class="field">
          <label for="ms-year">Release Year</label>
          <input id="ms-year" class="input" placeholder="2024" maxlength="10">
        </div>
      </div>
      <div class="field">
        <label for="ms-art-url">Album Artwork URL (or upload image below)</label>
        <input id="ms-art-url" type="url" class="input" placeholder="https://...">
      </div>
      <div class="field">
        <label for="ms-art-file">Upload Album Artwork</label>
        <input id="ms-art-file" type="file" accept="image/*" class="input" style="padding:8px;">
      </div>
      <div class="field">
        <label for="ms-spotify-url">Spotify Track Link (optional)</label>
        <input id="ms-spotify-url" type="url" class="input" placeholder="https://open.spotify.com/track/...">
      </div>
      <div class="field">
        <label for="ms-caption">Personal Caption</label>
        <textarea id="ms-caption" class="textarea" style="min-height:66px;" placeholder="Why this song belongs in your Ares collection..."></textarea>
      </div>
      <div class="field">
        <label for="ms-quote">Favorite Quotation</label>
        <input id="ms-quote" class="input" placeholder="A memorable line or personal quote">
      </div>
      <div class="field">
        <label for="ms-lyrics">User-Provided Lyrics (optional)</label>
        <textarea id="ms-lyrics" class="textarea" placeholder="Paste lyrics you own or have permission to store..."></textarea>
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Add to Library</button>
    </form>
  `;

  openModal('Add Song to Library', html, (body, close) => {
    body.querySelector('#manual-song-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;
      submitBtn.textContent = 'Saving...';

      try {
        let artworkUrl = body.querySelector('#ms-art-url').value.trim() || null;
        const artFile = body.querySelector('#ms-art-file').files[0];
        if (artFile) {
          artworkUrl = await actions.uploadMedia('artworks', artFile);
        }

        const spUrl = body.querySelector('#ms-spotify-url').value.trim();
        let spotifyTrackId = null;
        if (spUrl) {
          const m = spUrl.match(/track\/([a-zA-Z0-9]+)/);
          if (m) spotifyTrackId = m[1];
        }

        await actions.addSong({
          title: body.querySelector('#ms-title').value,
          artist_name: body.querySelector('#ms-artist').value,
          album_title: body.querySelector('#ms-album').value,
          release_year: body.querySelector('#ms-year').value,
          artwork_url: artworkUrl,
          spotify_url: spUrl || null,
          spotify_track_id: spotifyTrackId,
          caption: body.querySelector('#ms-caption').value.trim(),
          quote: body.querySelector('#ms-quote').value.trim(),
          lyrics_text: body.querySelector('#ms-lyrics').value.trim()
        });
        close();
      } catch (err) {
        showToast(err.message || 'Could not add song.', true);
        submitBtn.disabled = false;
        submitBtn.textContent = 'Add to Library';
      }
    });
  });
}

export function openSongNoteModal(song, note, initialTab = 'caption', state, actions) {
  const safeNote = note || {};
  let activeTab = initialTab;

  const html = `
    <div class="row-list" style="gap:14px;">
      <div class="row-item">
        ${
          song.artwork_url
            ? `<img src="${escapeHtml(song.artwork_url)}" alt="" class="row-item-thumb">`
            : `<div class="row-item-thumb art-placeholder">${iconSvg('disc')}</div>`
        }
        <div class="row-item-info">
          <div class="row-item-title">${escapeHtml(song.title)}</div>
          <div class="row-item-sub">${escapeHtml(song.artist_name)} · ${escapeHtml(song.album_title || 'Single')}</div>
        </div>
        ${
          song.spotify_url
            ? `<a href="${escapeHtml(song.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">${iconSvg('external')} Spotify</a>`
            : ''
        }
      </div>

      <div class="seg-group" role="tablist">
        <button type="button" class="seg-btn" data-note-tab="caption">Caption</button>
        <button type="button" class="seg-btn" data-note-tab="quote">Quote</button>
        <button type="button" class="seg-btn" data-note-tab="lyrics">Lyrics</button>
      </div>

      <form id="song-note-form" class="row-list" style="gap:12px;">
        <div class="field" data-pane="caption">
          <label for="sn-caption">Personal Caption</label>
          <textarea id="sn-caption" class="textarea" placeholder="Write personal context or memories tied to this song...">${escapeHtml(safeNote.caption || '')}</textarea>
        </div>

        <div class="field" data-pane="quote">
          <label for="sn-quote">Favorite Quotation</label>
          <textarea id="sn-quote" class="textarea" style="min-height:80px;" placeholder="Save your favorite short quotation or personal words...">${escapeHtml(safeNote.quote || '')}</textarea>
        </div>

        <div class="row-list" data-pane="lyrics" style="gap:10px;">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
            <span class="hint">Lyrics are never fabricated. Use user-provided lyrics or a licensed provider.</span>
            <button type="button" class="btn btn-sm" id="fetch-licensed-lyrics-btn">Check Licensed Provider</button>
          </div>
          <div class="field">
            <label for="sn-lyrics-source">Lyrics Source</label>
            <input id="sn-lyrics-source" class="input" value="${escapeHtml(safeNote.lyrics_source || '')}" placeholder="User-provided / Licensed source">
          </div>
          <div class="field">
            <label for="sn-lyrics-text">Lyrics</label>
            <textarea id="sn-lyrics-text" class="textarea" style="min-height:170px;" placeholder="Paste or write lyrics here...">${escapeHtml(safeNote.lyrics_text || '')}</textarea>
          </div>
        </div>

        <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;">
          <button type="button" class="btn btn-danger btn-sm" id="sn-delete-song">${iconSvg('trash')} Remove Song</button>
          <button type="submit" class="btn btn-primary">Save Changes</button>
        </div>
      </form>
    </div>
  `;

  openModal('Song Archive Entry', html, (body, close) => {
    function syncTab() {
      body.querySelectorAll('[data-note-tab]').forEach((btn) => {
        btn.classList.toggle('active', btn.dataset.noteTab === activeTab);
      });
      body.querySelectorAll('[data-pane]').forEach((pane) => {
        pane.classList.toggle('hidden', pane.dataset.pane !== activeTab);
      });
    }

    syncTab();
    body.querySelectorAll('[data-note-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeTab = btn.dataset.noteTab;
        syncTab();
      });
    });

    body.querySelector('#fetch-licensed-lyrics-btn')?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      btn.disabled = true;
      btn.textContent = 'Checking...';
      try {
        const res = await actions.fetchLicensedLyrics(song.title, song.artist_name);
        if (res.available && res.lyrics) {
          body.querySelector('#sn-lyrics-text').value = res.lyrics;
          body.querySelector('#sn-lyrics-source').value = res.source || 'Licensed Provider';
          showToast('Licensed lyrics loaded.');
        } else {
          showToast(res.message || 'No licensed lyrics available.');
        }
      } catch (err) {
        showToast(err.message || 'Failed to query lyrics provider.', true);
      } finally {
        btn.disabled = false;
        btn.textContent = 'Check Licensed Provider';
      }
    });

    body.querySelector('#sn-delete-song')?.addEventListener('click', async () => {
      await actions.deleteSong(song.id);
      close();
    });

    body.querySelector('#song-note-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const lyricsText = body.querySelector('#sn-lyrics-text').value.trim();
      let lyricsSource = body.querySelector('#sn-lyrics-source').value.trim();
      if (lyricsText && !lyricsSource) lyricsSource = 'User-provided';

      await actions.saveSongNote(song.id, {
        caption: body.querySelector('#sn-caption').value.trim(),
        quote: body.querySelector('#sn-quote').value.trim(),
        lyrics_text: lyricsText,
        lyrics_source: lyricsSource
      });
      close();
    });
  });
}

export function openSpotifyImportModal(state, actions) {
  let mode = 'tracks'; // tracks | playlists | search
  let tracks = [];
  let playlists = [];
  let selectedIds = new Set();

  const html = `
    <div class="row-list" style="gap:12px;">
      <div class="seg-group" style="align-self:flex-start;">
        <button type="button" class="seg-btn active" data-sp-mode="tracks">Saved Tracks</button>
        <button type="button" class="seg-btn" data-sp-mode="playlists">Playlists</button>
        <button type="button" class="seg-btn" data-sp-mode="search">Search Spotify</button>
      </div>

      <form id="sp-search-form" class="toolbar hidden" style="margin-bottom:0;">
        <div class="toolbar-search">
          ${iconSvg('search')}
          <input id="sp-search-input" class="input" placeholder="Search Spotify tracks...">
        </div>
        <button type="submit" class="btn btn-primary btn-sm">Search</button>
      </form>

      <div id="sp-import-list" class="row-list" style="max-height:340px;overflow-y:auto;">
        <div class="hint">Loading Spotify tracks...</div>
      </div>

      <div id="sp-import-footer" style="display:flex;justify-content:space-between;align-items:center;gap:10px;border-top:1px solid var(--border);padding-top:10px;">
        <span id="sp-selected-count" class="hint">0 selected</span>
        <button type="button" id="sp-import-confirm" class="btn btn-primary" disabled>Import Selected Songs</button>
      </div>
    </div>
  `;

  openModal('Import from Spotify', html, (body, close) => {
    const listEl = body.querySelector('#sp-import-list');
    const searchForm = body.querySelector('#sp-search-form');
    const searchInput = body.querySelector('#sp-search-input');
    const countEl = body.querySelector('#sp-selected-count');
    const importBtn = body.querySelector('#sp-import-confirm');

    const existingSpotifyIds = new Set(
      state.songs.map((s) => s.spotify_track_id).filter(Boolean)
    );

    function updateSelectionUi() {
      countEl.textContent = `${selectedIds.size} selected`;
      importBtn.disabled = selectedIds.size === 0;
    }

    function renderTracks() {
      if (!tracks.length) {
        listEl.innerHTML = '<div class="hint">No tracks found.</div>';
        return;
      }
      listEl.innerHTML = tracks
        .map((t) => {
          const already = existingSpotifyIds.has(t.spotify_track_id);
          const checked = selectedIds.has(t.spotify_track_id);
          return `
            <label class="row-item" style="cursor:${already ? 'default' : 'pointer'};opacity:${already ? '0.6' : '1'};">
              <input type="checkbox" data-sp-track="${escapeHtml(t.spotify_track_id)}" ${checked ? 'checked' : ''} ${already ? 'disabled' : ''}>
              ${
                t.artwork_url
                  ? `<img src="${escapeHtml(t.artwork_url)}" alt="" class="row-item-thumb">`
                  : `<div class="row-item-thumb art-placeholder">${iconSvg('disc')}</div>`
              }
              <div class="row-item-info">
                <div class="row-item-title">${escapeHtml(t.title)}</div>
                <div class="row-item-sub">${escapeHtml(t.artist_name)} · ${escapeHtml(t.album_title)}</div>
              </div>
              ${already ? '<span class="badge">In Library</span>' : ''}
            </label>
          `;
        })
        .join('');

      listEl.querySelectorAll('[data-sp-track]').forEach((cb) => {
        cb.addEventListener('change', () => {
          const id = cb.dataset.spTrack;
          if (cb.checked) selectedIds.add(id);
          else selectedIds.delete(id);
          updateSelectionUi();
        });
      });
    }

    function renderPlaylists() {
      if (!playlists.length) {
        listEl.innerHTML = '<div class="hint">No Spotify playlists found.</div>';
        return;
      }
      listEl.innerHTML = playlists
        .map(
          (pl) => `
          <div class="row-item">
            ${
              pl.cover_url
                ? `<img src="${escapeHtml(pl.cover_url)}" alt="" class="row-item-thumb">`
                : `<div class="row-item-thumb art-placeholder">${iconSvg('list')}</div>`
            }
            <div class="row-item-info">
              <div class="row-item-title">${escapeHtml(pl.title)}</div>
              <div class="row-item-sub">${pl.track_count} tracks · ${escapeHtml(pl.owner_name || 'Spotify')}</div>
            </div>
            <button type="button" class="btn btn-sm" data-open-sp-pl="${escapeHtml(pl.spotify_playlist_id)}">View Tracks</button>
          </div>
        `
        )
        .join('');

      listEl.querySelectorAll('[data-open-sp-pl]').forEach((btn) => {
        btn.addEventListener('click', async () => {
          listEl.innerHTML = '<div class="hint">Loading playlist tracks...</div>';
          try {
            const res = await actions.fetchSpotifyLibrary({
              type: 'playlist_tracks',
              playlistId: btn.dataset.openSpPl,
              limit: 50
            });
            tracks = res.items || [];
            selectedIds.clear();
            updateSelectionUi();
            renderTracks();
          } catch (err) {
            listEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
          }
        });
      });
    }

    async function loadMode(nextMode) {
      mode = nextMode;
      selectedIds.clear();
      updateSelectionUi();

      body.querySelectorAll('[data-sp-mode]').forEach((b) => {
        b.classList.toggle('active', b.dataset.spMode === mode);
      });
      searchForm.classList.toggle('hidden', mode !== 'search');

      if (mode === 'search') {
        listEl.innerHTML = '<div class="hint">Enter a track or artist query above to search Spotify.</div>';
        return;
      }

      listEl.innerHTML = '<div class="hint">Fetching from Spotify...</div>';
      try {
        const res = await actions.fetchSpotifyLibrary({ type: mode, limit: 35 });
        if (mode === 'tracks') {
          tracks = res.items || [];
          renderTracks();
        } else {
          playlists = res.items || [];
          renderPlaylists();
        }
      } catch (err) {
        listEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    }

    body.querySelectorAll('[data-sp-mode]').forEach((btn) => {
      btn.addEventListener('click', () => loadMode(btn.dataset.spMode));
    });

    searchForm.addEventListener('submit', async (e) => {
      e.preventDefault();
      const q = searchInput.value.trim();
      if (!q) return;
      listEl.innerHTML = '<div class="hint">Searching Spotify...</div>';
      try {
        const res = await actions.fetchSpotifyLibrary({ type: 'search', q, limit: 25 });
        tracks = res.items || [];
        selectedIds.clear();
        updateSelectionUi();
        renderTracks();
      } catch (err) {
        listEl.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
      }
    });

    importBtn.addEventListener('click', async () => {
      const toImport = tracks.filter((t) => selectedIds.has(t.spotify_track_id));
      if (!toImport.length) return;
      importBtn.disabled = true;
      importBtn.textContent = 'Importing...';
      try {
        await actions.importSpotifyTracks(toImport);
        close();
      } catch (err) {
        showToast(err.message || 'Import error.', true);
        importBtn.disabled = false;
        importBtn.textContent = 'Import Selected Songs';
      }
    });

    loadMode('tracks');
  });
}

export function openPlaylistEditorModal(playlist, state, actions) {
  const isEdit = Boolean(playlist);
  const html = `
    <form id="playlist-editor-form" class="row-list" style="gap:12px;">
      <div class="field">
        <label for="pl-title">Playlist Title *</label>
        <input id="pl-title" class="input" required value="${escapeHtml(playlist?.title || '')}" placeholder="Late Night Ares">
      </div>
      <div class="field">
        <label for="pl-desc">Description</label>
        <textarea id="pl-desc" class="textarea" placeholder="Curated notes or atmosphere for this playlist...">${escapeHtml(playlist?.description || '')}</textarea>
      </div>
      <div class="field">
        <label for="pl-cover-file">Custom Playlist Cover (optional — defaults to first song's artwork)</label>
        <input id="pl-cover-file" type="file" accept="image/*" class="input" style="padding:8px;">
      </div>
      ${
        playlist?.cover_url
          ? `<label style="display:flex;align-items:center;gap:8px;font-size:13px;"><input id="pl-clear-cover" type="checkbox"> Remove custom cover (use first song's artwork)</label>`
          : ''
      }
      <label style="display:flex;align-items:center;gap:8px;font-size:13px;cursor:pointer;">
        <input id="pl-featured" type="checkbox" ${playlist?.is_featured ? 'checked' : ''}> Feature this playlist on Home
      </label>
      <div style="display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-top:4px;">
        ${isEdit ? `<button type="button" class="btn btn-danger btn-sm" id="pl-delete-btn">${iconSvg('trash')} Delete Playlist</button>` : '<span></span>'}
        <button type="submit" class="btn btn-primary">${isEdit ? 'Save Playlist' : 'Create Playlist'}</button>
      </div>
    </form>
  `;

  openModal(isEdit ? 'Edit Playlist' : 'New Playlist', html, (body, close) => {
    body.querySelector('#pl-delete-btn')?.addEventListener('click', async () => {
      await actions.deletePlaylist(playlist.id);
      close();
    });

    body.querySelector('#playlist-editor-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const submitBtn = e.target.querySelector('button[type="submit"]');
      submitBtn.disabled = true;

      try {
        let coverUrl = playlist?.cover_url || null;
        if (body.querySelector('#pl-clear-cover')?.checked) {
          coverUrl = null;
        }
        const coverFile = body.querySelector('#pl-cover-file').files[0];
        if (coverFile) {
          coverUrl = await actions.uploadMedia('playlist-covers', coverFile);
        }

        const payload = {
          title: body.querySelector('#pl-title').value,
          description: body.querySelector('#pl-desc').value,
          cover_url: coverUrl,
          is_featured: body.querySelector('#pl-featured').checked
        };

        if (isEdit) {
          await actions.updatePlaylist(playlist.id, payload);
        } else {
          await actions.createPlaylist(payload);
        }
        close();
      } catch (err) {
        showToast(err.message || 'Could not save playlist.', true);
        submitBtn.disabled = false;
      }
    });
  });
}

export function openAddSongsToPlaylistModal(playlist, state, actions) {
  const existingIds = new Set((playlist.songs || []).map((s) => s.id));
  const available = state.songs.filter((s) => !existingIds.has(s.id));

  const html = available.length
    ? `
      <div class="row-list" style="max-height:360px;overflow-y:auto;">
        ${available
          .map(
            (s) => `
          <div class="row-item">
            ${
              s.artwork_url
                ? `<img src="${escapeHtml(s.artwork_url)}" alt="" class="row-item-thumb">`
                : `<div class="row-item-thumb art-placeholder">${iconSvg('disc')}</div>`
            }
            <div class="row-item-info">
              <div class="row-item-title">${escapeHtml(s.title)}</div>
              <div class="row-item-sub">${escapeHtml(s.artist_name)}</div>
            </div>
            <button type="button" class="btn btn-sm btn-primary" data-add-song-pl="${s.id}">Add</button>
          </div>
        `
          )
          .join('')}
      </div>
    `
    : `<div class="empty-state"><div>All songs in this persona's library are already in this playlist.</div></div>`;

  openModal(`Add Songs to "${playlist.title}"`, html, (body) => {
    body.querySelectorAll('[data-add-song-pl]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        btn.disabled = true;
        btn.textContent = 'Added';
        await actions.addSongToPlaylist(playlist.id, btn.dataset.addSongPl);
      });
    });
  });
}

export function openShareLyricModal(state, actions) {
  if (!state.songs.length) {
    openModal(
      'Share a Lyric',
      `
        <div class="empty-state">
          ${iconSvg('quote')}
          <div>Add a song to your active persona's library before sharing a lyric quote.</div>
          <button type="button" class="btn btn-primary btn-sm" id="sl-add-first">Add a Song</button>
        </div>
      `,
      (body, close) => {
        body.querySelector('#sl-add-first')?.addEventListener('click', () => {
          close();
          openAddSongModal(state, actions);
        });
      }
    );
    return;
  }

  const html = `
    <form id="share-lyric-form" class="row-list" style="gap:12px;">
      <div class="field">
        <label for="sl-song">Song *</label>
        <select id="sl-song" class="select" required>
          ${state.songs
            .map(
              (s) =>
                `<option value="${s.id}">${escapeHtml(s.title)} — ${escapeHtml(s.artist_name)}</option>`
            )
            .join('')}
        </select>
      </div>
      <div class="field">
        <label for="sl-quote">Lyric / Quotation *</label>
        <textarea id="sl-quote" class="textarea" required placeholder="Type or paste the line you want to share..." style="min-height:110px;"></textarea>
      </div>
      <div class="field">
        <label for="sl-caption">Personal Caption (optional)</label>
        <input id="sl-caption" class="input" placeholder="Why this line resonates...">
      </div>
      <button type="submit" class="btn btn-primary" style="width:100%;">Share to Feed</button>
    </form>
  `;

  openModal('Share a Lyric', html, (body, close) => {
    const songSelect = body.querySelector('#sl-song');
    const quoteInput = body.querySelector('#sl-quote');
    const captionInput = body.querySelector('#sl-caption');

    function prefillFromSelected() {
      const existing = state.notesMap.get(songSelect.value) || {};
      if (existing.quote && !quoteInput.value) quoteInput.value = existing.quote;
      if (existing.caption && !captionInput.value) captionInput.value = existing.caption;
    }

    songSelect.addEventListener('change', () => {
      const existing = state.notesMap.get(songSelect.value) || {};
      quoteInput.value = existing.quote || '';
      captionInput.value = existing.caption || '';
    });
    prefillFromSelected();

    body.querySelector('#share-lyric-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const quote = quoteInput.value.trim();
      if (!quote) {
        showToast('Please enter a lyric or quotation.', true);
        return;
      }
      const btn = e.target.querySelector('button[type="submit"]');
      btn.disabled = true;
      btn.textContent = 'Sharing...';

      try {
        const songId = songSelect.value;
        const existing = state.notesMap.get(songId) || {};
        await actions.saveSongNote(songId, {
          caption: captionInput.value.trim(),
          quote,
          lyrics_text: existing.lyrics_text || '',
          lyrics_source: existing.lyrics_source || ''
        });
        close();
      } catch (err) {
        showToast(err.message || 'Could not share lyric.', true);
        btn.disabled = false;
        btn.textContent = 'Share to Feed';
      }
    });
  });
}

export function openFeedPreviewModal(post) {
  const isPlaylist = post.targetType === 'playlist' || post.targetType === 'playlist_update';
  if (isPlaylist && post.playlist) {
    const pl = post.playlist;
    const songs = pl.songs || (post.song ? [post.song] : []);
    const html = `
      <div class="row-list" style="gap:14px;">
        <div class="row-item">
          ${
            pl.coverUrl || pl.cover_url
              ? `<img src="${escapeHtml(pl.coverUrl || pl.cover_url)}" alt="" class="row-item-thumb" style="width:64px;height:64px;">`
              : `<div class="row-item-thumb art-placeholder" style="width:64px;height:64px;">${iconSvg('list')}</div>`
          }
          <div class="row-item-info">
            <div class="row-item-title" style="font-size:17px;">${escapeHtml(pl.title)}</div>
            <div class="row-item-sub">Curated by ${escapeHtml(post.persona.display_name)} (@${escapeHtml(post.persona.username)})</div>
            ${pl.description ? `<div class="hint" style="margin-top:4px;">${escapeHtml(pl.description)}</div>` : ''}
          </div>
        </div>
        <div class="row-list" style="max-height:300px;overflow-y:auto;">
          ${
            songs.length
              ? songs
                  .map(
                    (s, idx) => `
                  <div class="row-item">
                    <span class="hint" style="width:20px;text-align:center;">${idx + 1}</span>
                    ${
                      s.artwork_url
                        ? `<img src="${escapeHtml(s.artwork_url)}" alt="" class="row-item-thumb">`
                        : `<div class="row-item-thumb art-placeholder">${iconSvg('disc')}</div>`
                    }
                    <div class="row-item-info">
                      <div class="row-item-title">${escapeHtml(s.title)}</div>
                      <div class="row-item-sub">${escapeHtml(s.artist_name)}</div>
                    </div>
                  </div>
                `
                  )
                  .join('')
              : '<div class="hint">No tracks listed yet.</div>'
          }
        </div>
        ${
          post.persona.is_public
            ? `<a href="/u/${encodeURIComponent(post.persona.username)}" class="btn btn-primary" style="width:100%;">${iconSvg('external')} View Persona Archive</a>`
            : ''
        }
      </div>
    `;
    openModal(pl.title, html);
    return;
  }

  const s = post.song;
  if (!s) return;
  const note = post.note || {};
  const html = `
    <div class="row-list" style="gap:14px;">
      <div class="row-item">
        ${
          s.artwork_url
            ? `<img src="${escapeHtml(s.artwork_url)}" alt="" class="row-item-thumb" style="width:76px;height:76px;">`
            : `<div class="row-item-thumb art-placeholder" style="width:76px;height:76px;">${iconSvg('disc')}</div>`
        }
        <div class="row-item-info">
          <div class="row-item-title" style="font-size:17px;">${escapeHtml(s.title)}</div>
          <div class="row-item-sub">${escapeHtml(s.artist_name)}</div>
          <div class="hint">${escapeHtml(s.album_title || 'Single')}${s.release_year ? ` · ${escapeHtml(s.release_year)}` : ''}</div>
        </div>
      </div>
      ${note.quote ? `<div class="quote-card"><p class="quote-text">"${escapeHtml(note.quote)}"</p></div>` : ''}
      ${note.caption ? `<div class="card card-tight" style="background:var(--bg-subtle);font-size:13px;">${escapeHtml(note.caption)}</div>` : ''}
      ${note.lyrics_text ? `<div class="lyrics-box">${escapeHtml(note.lyrics_text)}</div>` : ''}
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        ${
          s.spotify_url
            ? `<a href="${escapeHtml(s.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">${iconSvg('external')} Open in Spotify</a>`
            : ''
        }
        ${
          post.persona.is_public
            ? `<a href="/u/${encodeURIComponent(post.persona.username)}" class="btn btn-sm btn-primary">${iconSvg('user')} View @${escapeHtml(post.persona.username)}</a>`
            : ''
        }
      </div>
    </div>
  `;
  openModal(s.title, html);
}
