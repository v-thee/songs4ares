import { iconSvg } from './icons.js';
import { escapeHtml, getSupabase, registerServiceWorker, showToast } from './supabase-client.js';
import { createDataService } from './data-service.js';
import { createIpodBrowser } from './ipod.js';
import { mountCoverFlow } from './coverflow.js';
import {
  openAddSongModal,
  openAddSongsToPlaylistModal,
  openPersonaSwitcherModal,
  openPlaylistEditorModal,
  openSongNoteModal,
  openSpotifyImportModal
} from './app-modals.js';

registerServiceWorker();

const STORAGE_PERSONA_KEY = 'song4ares_active_persona_id';

const state = {
  supabase: null,
  config: null,
  data: null,
  user: null,
  profile: null,
  personas: [],
  activePersona: null,
  songs: [],
  notesMap: new Map(),
  favoritesSet: new Set(),
  playlists: [],
  spotifyStatus: { configured: false, connected: false, profile: null },
  activeTab: 'home',
  libraryView: 'grid', // grid | ipod
  librarySearch: '',
  libraryFilter: 'all', // all | favorites | quotes | lyrics
  librarySort: 'recent', // recent | title | artist
  activePlaylistId: null
};

function setupMobileNavIcons() {
  const map = {
    'mnav-home': ['home', 'HOME'],
    'mnav-persona': ['user', 'PERSONA'],
    'mnav-library': ['disc', 'LIBRARY'],
    'mnav-playlists': ['list', 'PLAYLISTS'],
    'mnav-settings': ['sliders', 'SETTINGS']
  };
  for (const [id, [icon, label]] of Object.entries(map)) {
    const el = document.getElementById(id);
    if (el) el.innerHTML = `${iconSvg(icon)}<span>${label}</span>`;
  }
}

function updateTopbarPersona() {
  const nameEl = document.getElementById('topbar-persona-name');
  const avatarEl = document.getElementById('topbar-persona-avatar');
  if (!nameEl || !avatarEl) return;

  if (!state.activePersona) {
    nameEl.textContent = 'No Persona';
    avatarEl.classList.add('hidden');
    return;
  }

  nameEl.textContent = state.activePersona.display_name;
  if (state.activePersona.avatar_url) {
    avatarEl.src = state.activePersona.avatar_url;
    avatarEl.classList.remove('hidden');
  } else {
    avatarEl.classList.add('hidden');
  }
}

function setActiveTab(tab) {
  state.activeTab = tab;
  if (tab !== 'playlists') {
    state.activePlaylistId = null;
  }
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.classList.toggle('active', btn.dataset.nav === tab);
  });
  const url = new URL(window.location.href);
  url.searchParams.set('tab', tab);
  window.history.replaceState({}, '', url);
  renderCurrentView();
}

function getPlaylistCover(pl) {
  return pl.cover_url || pl.songs?.[0]?.artwork_url || null;
}

function getActions() {
  return {
    switchPersona: async (personaId) => {
      const target = state.personas.find((p) => p.id === personaId);
      if (!target) return;
      state.activePersona = target;
      state.activePlaylistId = null;
      localStorage.setItem(STORAGE_PERSONA_KEY, target.id);
      updateTopbarPersona();
      await reloadCollection();
      renderCurrentView();
      showToast(`Switched to ${target.display_name}`);
    },
    createPersona: async (payload) => {
      const created = await state.data.createPersona(state.user.id, payload);
      state.personas.push(created);
      state.activePersona = created;
      localStorage.setItem(STORAGE_PERSONA_KEY, created.id);
      updateTopbarPersona();
      await reloadCollection();
      renderCurrentView();
      showToast(`Created persona "${created.display_name}"`);
    },
    uploadMedia: (folder, file) => state.data.uploadMediaFile(state.user.id, folder, file),
    addSong: async (payload) => {
      await state.data.addSong(state.user.id, state.activePersona.id, payload);
      await reloadCollection();
      renderCurrentView();
      showToast(`Added "${payload.title}" to library`);
    },
    importSpotifyTracks: async (tracks) => {
      let imported = 0;
      let skipped = 0;
      for (const t of tracks) {
        try {
          await state.data.addSong(state.user.id, state.activePersona.id, t);
          imported++;
        } catch {
          skipped++;
        }
      }
      await reloadCollection();
      renderCurrentView();
      showToast(`Imported ${imported} track(s)${skipped ? ` (${skipped} already in library)` : ''}.`);
    },
    deleteSong: async (songId) => {
      await state.data.deleteSong(songId);
      await reloadCollection();
      renderCurrentView();
      showToast('Song removed from library.');
    },
    saveSongNote: async (songId, fields) => {
      await state.data.upsertSongNote(state.user.id, state.activePersona.id, songId, fields);
      await reloadCollection();
      renderCurrentView();
      showToast('Saved song details.');
    },
    toggleFavorite: async (songId) => {
      const currentlyFav = state.favoritesSet.has(songId);
      const nextFav = await state.data.toggleFavorite(state.user.id, state.activePersona.id, songId, currentlyFav);
      if (nextFav) state.favoritesSet.add(songId);
      else state.favoritesSet.delete(songId);
      renderCurrentView();
    },
    createPlaylist: async (payload) => {
      const pl = await state.data.createPlaylist(state.user.id, state.activePersona.id, payload);
      await reloadCollection();
      state.activePlaylistId = pl.id;
      renderCurrentView();
      showToast(`Created playlist "${pl.title}"`);
    },
    updatePlaylist: async (playlistId, fields) => {
      await state.data.updatePlaylist(playlistId, fields);
      await reloadCollection();
      renderCurrentView();
      showToast('Playlist updated.');
    },
    deletePlaylist: async (playlistId) => {
      await state.data.deletePlaylist(playlistId);
      state.activePlaylistId = null;
      await reloadCollection();
      renderCurrentView();
      showToast('Playlist deleted.');
    },
    addSongToPlaylist: async (playlistId, songId) => {
      const pl = state.playlists.find((p) => p.id === playlistId);
      const pos = pl?.entries?.length || 0;
      try {
        await state.data.addSongToPlaylist(playlistId, songId, pos);
        await reloadCollection();
        renderCurrentView();
        showToast('Added song to playlist.');
      } catch (err) {
        showToast(err.message || 'Could not add song.', true);
      }
    },
    fetchSpotifyLibrary: (params) => state.data.fetchSpotifyLibrary(params),
    fetchLicensedLyrics: (title, artist) => state.data.fetchLicensedLyrics(title, artist)
  };
}

async function reloadCollection() {
  if (!state.activePersona) {
    state.songs = [];
    state.notesMap = new Map();
    state.favoritesSet = new Set();
    state.playlists = [];
    return;
  }
  const col = await state.data.loadPersonaCollection(state.activePersona.id);
  state.songs = col.songs;
  state.notesMap = col.notesMap;
  state.favoritesSet = col.favoritesSet;
  state.playlists = col.playlists;
}

function renderSongCardHtml(song) {
  const note = state.notesMap.get(song.id) || {};
  const isFav = state.favoritesSet.has(song.id);
  const addedDate = song.added_at ? new Date(song.added_at).toLocaleDateString() : '';

  return `
    <article class="song-card" data-song-card="${song.id}">
      <div class="song-art-box" data-open-song="${song.id}">
        ${
          song.artwork_url
            ? `<img src="${escapeHtml(song.artwork_url)}" alt="${escapeHtml(song.title)}" loading="lazy">`
            : `<div class="art-placeholder">${iconSvg('disc')}</div>`
        }
      </div>
      <div class="song-card-body">
        <div class="song-title" title="${escapeHtml(song.title)}">${escapeHtml(song.title)}</div>
        <div class="song-artist" title="${escapeHtml(song.artist_name)}">${escapeHtml(song.artist_name)}${song.album_title ? ` · ${escapeHtml(song.album_title)}` : ''}</div>
        ${note.quote ? `<div class="song-quote-snippet">"${escapeHtml(note.quote)}"</div>` : ''}
        <div class="hint" style="font-size:11px;">Added ${escapeHtml(addedDate)}</div>
        <div class="song-card-actions">
          <div style="display:flex;gap:4px;">
            <button type="button" class="btn btn-icon btn-sm" data-fav-song="${song.id}" title="Toggle favorite" aria-label="Toggle favorite">
              ${iconSvg(isFav ? 'heartFilled' : 'heart')}
            </button>
            <button type="button" class="btn btn-icon btn-sm" data-note-song="${song.id}" data-note-mode="caption" title="Caption" aria-label="Edit caption">
              ${iconSvg('edit')}
            </button>
            <button type="button" class="btn btn-icon btn-sm" data-note-song="${song.id}" data-note-mode="quote" title="Quote" aria-label="Edit quote">
              ${iconSvg('quote')}
            </button>
            <button type="button" class="btn btn-icon btn-sm" data-note-song="${song.id}" data-note-mode="lyrics" title="Lyrics" aria-label="View or edit lyrics">
              ${iconSvg('fileText')}
            </button>
          </div>
          ${
            song.spotify_url
              ? `<a href="${escapeHtml(song.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-icon btn-sm" title="Open in Spotify" aria-label="Open in Spotify">${iconSvg('external')}</a>`
              : ''
          }
        </div>
      </div>
    </article>
  `;
}

function bindSongCardEvents(rootEl) {
  const actions = getActions();
  rootEl.querySelectorAll('[data-open-song]').forEach((el) => {
    el.addEventListener('click', () => {
      const song = state.songs.find((s) => s.id === el.dataset.openSong);
      if (song) openSongNoteModal(song, state.notesMap.get(song.id), 'caption', state, actions);
    });
  });
  rootEl.querySelectorAll('[data-fav-song]').forEach((btn) => {
    btn.addEventListener('click', () => actions.toggleFavorite(btn.dataset.favSong));
  });
  rootEl.querySelectorAll('[data-note-song]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const song = state.songs.find((s) => s.id === btn.dataset.noteSong);
      if (song) {
        openSongNoteModal(song, state.notesMap.get(song.id), btn.dataset.noteMode || 'caption', state, actions);
      }
    });
  });
}

// =============================================================================
// VIEW: HOME
// =============================================================================
function renderHomeView(main) {
  const p = state.activePersona;
  if (!p) {
    main.innerHTML = `<div class="empty-state"><div>Create a persona to get started.</div></div>`;
    return;
  }

  const featuredSong = state.songs.find((s) => s.id === p.featured_song_id) || state.songs[0] || null;
  const recentSongs = state.songs.slice(0, 6);
  const featuredPlaylists = state.playlists.filter((pl) => pl.is_featured);
  const playlistsForHome = featuredPlaylists.length ? featuredPlaylists : state.playlists.slice(0, 4);
  const quotedEntries = state.songs
    .map((s) => ({ song: s, note: state.notesMap.get(s.id) }))
    .filter((item) => (item.note?.quote || '').trim().length > 0)
    .slice(0, 6);

  const shareUrl = `${window.location.origin}/u/${p.username}`;

  main.innerHTML = `
    <section class="persona-hero">
      <div class="persona-banner">
        ${p.banner_url ? `<img src="${escapeHtml(p.banner_url)}" alt="">` : ''}
      </div>
      <div class="persona-hero-body">
        <div class="persona-hero-id">
          ${
            p.avatar_url
              ? `<img src="${escapeHtml(p.avatar_url)}" alt="${escapeHtml(p.display_name)}" class="persona-avatar-lg">`
              : `<div class="persona-avatar-lg art-placeholder">${iconSvg('user')}</div>`
          }
          <div class="persona-meta">
            <h2>${escapeHtml(p.display_name)}</h2>
            <div class="persona-handle">@${escapeHtml(p.username)}${p.favorite_artist ? ` · Favorite Artist: ${escapeHtml(p.favorite_artist)}` : ''}</div>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;">
          <span class="badge">${iconSvg(p.is_public ? 'globe' : 'lock')} ${p.is_public ? 'Public' : 'Private'}</span>
          ${p.is_public ? `<button type="button" class="btn btn-sm" id="home-copy-share">${iconSvg('share')} Copy Share Link</button>` : ''}
          <button type="button" class="btn btn-sm btn-primary" id="home-add-song">${iconSvg('plus')} Add Song</button>
        </div>
      </div>
      ${p.bio ? `<div style="padding:0 22px 18px;font-size:14px;color:var(--text-secondary);">${escapeHtml(p.bio)}</div>` : ''}
    </section>

    <section style="margin-bottom:28px;">
      <div class="section-header">
        <div>
          <h2 class="section-title">iPod Archive Navigator</h2>
          <p class="section-subtitle">Spin or tap the Click Wheel to browse songs, albums, playlists, and quotes.</p>
        </div>
      </div>
      <div id="home-ipod-mount"></div>
    </section>

    <div class="grid-2" style="margin-bottom:28px;">
      <section class="card">
        <div class="section-header" style="margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:17px;">Featured Song</h3>
            <p class="section-subtitle">${p.featured_song_id ? 'Pinned on Persona' : 'Latest from library'}</p>
          </div>
          <button type="button" class="btn btn-sm" id="home-change-featured">Customize</button>
        </div>
        ${
          featuredSong
            ? `
            <div class="row-item" style="border:none;padding:0;">
              ${
                featuredSong.artwork_url
                  ? `<img src="${escapeHtml(featuredSong.artwork_url)}" alt="" class="row-item-thumb" style="width:72px;height:72px;">`
                  : `<div class="row-item-thumb art-placeholder" style="width:72px;height:72px;">${iconSvg('disc')}</div>`
              }
              <div class="row-item-info">
                <div class="row-item-title" style="font-size:16px;">${escapeHtml(featuredSong.title)}</div>
                <div class="row-item-sub">${escapeHtml(featuredSong.artist_name)}</div>
                <div class="hint" style="margin-top:4px;">${escapeHtml(featuredSong.album_title || 'Single')}</div>
              </div>
              ${
                featuredSong.spotify_url
                  ? `<a href="${escapeHtml(featuredSong.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">${iconSvg('external')} Spotify</a>`
                  : ''
              }
            </div>
            `
            : `<div class="hint">Add songs to your library to showcase a featured song.</div>`
        }
      </section>

      <section class="card">
        <div class="section-header" style="margin-bottom:14px;">
          <div>
            <h3 style="margin:0;font-size:17px;">Favorite Quotes</h3>
            <p class="section-subtitle">Lines and words archived in this persona</p>
          </div>
        </div>
        ${
          quotedEntries.length
            ? `<div class="row-list">
                ${quotedEntries
                  .slice(0, 3)
                  .map(
                    ({ song, note }) => `
                  <div class="quote-card" style="padding:12px;">
                    <p class="quote-text" style="font-size:13px;">"${escapeHtml(note.quote)}"</p>
                    <div class="quote-meta">${escapeHtml(song.title)} — ${escapeHtml(song.artist_name)}</div>
                  </div>
                `
                  )
                  .join('')}
              </div>`
            : `<div class="hint">Open any song and add a favorite quotation to see it featured here.</div>`
        }
      </section>
    </div>

    <section style="margin-bottom:28px;">
      <div class="section-header">
        <div>
          <h2 class="section-title">Featured Playlists</h2>
          <p class="section-subtitle">Swipe or use arrows to browse playlist artwork.</p>
        </div>
        <button type="button" class="btn btn-sm" id="home-goto-playlists">All Playlists</button>
      </div>
      <div id="home-coverflow-mount"></div>
    </section>

    <section>
      <div class="section-header">
        <div>
          <h2 class="section-title">Recently Added Music</h2>
          <p class="section-subtitle">${state.songs.length} total collected songs</p>
        </div>
        <button type="button" class="btn btn-sm" id="home-goto-library">View Full Library</button>
      </div>
      ${
        recentSongs.length
          ? `<div class="song-grid">${recentSongs.map(renderSongCardHtml).join('')}</div>`
          : `<div class="empty-state">${iconSvg('music')}<div>No songs collected yet. Add a song manually or import from Spotify.</div></div>`
      }
    </section>
  `;

  const actions = getActions();
  main.querySelector('#home-copy-share')?.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(shareUrl);
    showToast('Shareable persona URL copied.');
  });
  main.querySelector('#home-add-song')?.addEventListener('click', () => openAddSongModal(state, actions));
  main.querySelector('#home-change-featured')?.addEventListener('click', () => setActiveTab('persona'));
  main.querySelector('#home-goto-playlists')?.addEventListener('click', () => setActiveTab('playlists'));
  main.querySelector('#home-goto-library')?.addEventListener('click', () => setActiveTab('library'));

  const ipodMount = main.querySelector('#home-ipod-mount');
  if (ipodMount) {
    createIpodBrowser(ipodMount, {
      songs: state.songs,
      playlists: state.playlists,
      notesMap: state.notesMap,
      favoritesSet: state.favoritesSet,
      editable: true,
      onOpenNote: (song, mode) => openSongNoteModal(song, state.notesMap.get(song.id), mode, state, actions),
      onToggleFavorite: actions.toggleFavorite
    });
  }

  const cfMount = main.querySelector('#home-coverflow-mount');
  if (cfMount) {
    const cfItems = playlistsForHome.map((pl) => ({
      id: pl.id,
      title: pl.title,
      subtitle: `${pl.songs.length} songs${pl.description ? ` · ${pl.description}` : ''}`,
      artworkUrl: getPlaylistCover(pl)
    }));
    mountCoverFlow(cfMount, cfItems, {
      emptyText: 'Create a playlist in PLAYLISTS to browse it in Cover Flow.',
      onSelect: (item) => {
        state.activePlaylistId = item.id;
        setActiveTab('playlists');
      }
    });
  }

  bindSongCardEvents(main);
}

// =============================================================================
// VIEW: PERSONA
// =============================================================================
function renderPersonaView(main) {
  const p = state.activePersona;
  const actions = getActions();
  const shareUrl = p ? `${window.location.origin}/u/${p.username}` : '';

  main.innerHTML = `
    <div class="section-header">
      <div>
        <h1 class="section-title">Persona Management</h1>
        <p class="section-subtitle">Customize this persona independently, manage privacy, or switch between personas.</p>
      </div>
      <button type="button" class="btn btn-primary" id="persona-open-switcher">${iconSvg('plus')} Switch / Create Persona</button>
    </div>

    ${
      p
        ? `
      <div class="grid-2" style="align-items:start;">
        <form id="persona-edit-form" class="card row-list" style="gap:14px;">
          <h2 style="margin:0;font-size:17px;">Profile &amp; Music Identity</h2>

          <div class="grid-2" style="gap:10px;">
            <div class="field">
              <label for="pe-display">Display Name</label>
              <input id="pe-display" class="input" required value="${escapeHtml(p.display_name)}" minlength="2" maxlength="60">
            </div>
            <div class="field">
              <label for="pe-username">Unique Username</label>
              <input id="pe-username" class="input" required value="${escapeHtml(p.username)}" minlength="2" maxlength="32">
            </div>
          </div>

          <div class="field">
            <label for="pe-fav-artist">Favorite Artist</label>
            <input id="pe-fav-artist" class="input" value="${escapeHtml(p.favorite_artist || '')}" placeholder="Artist defining this persona">
          </div>

          <div class="field">
            <label for="pe-featured-song">Featured Song</label>
            <select id="pe-featured-song" class="select">
              <option value="">Latest collected song (auto)</option>
              ${state.songs
                .map(
                  (s) =>
                    `<option value="${s.id}" ${s.id === p.featured_song_id ? 'selected' : ''}>${escapeHtml(s.title)} — ${escapeHtml(s.artist_name)}</option>`
                )
                .join('')}
            </select>
          </div>

          <div class="field">
            <label for="pe-bio">Bio</label>
            <textarea id="pe-bio" class="textarea" placeholder="Describe this persona's sound, archive, or dedication to Ares...">${escapeHtml(p.bio || '')}</textarea>
          </div>

          <div class="grid-2" style="gap:10px;">
            <div class="field">
              <label for="pe-avatar-file">Profile Picture</label>
              <input id="pe-avatar-file" type="file" accept="image/*" class="input" style="padding:8px;">
            </div>
            <div class="field">
              <label for="pe-banner-file">Banner Image</label>
              <input id="pe-banner-file" type="file" accept="image/*" class="input" style="padding:8px;">
            </div>
          </div>

          <div style="display:flex;justify-content:space-between;align-items:center;gap:10px;padding-top:6px;">
            <button type="button" class="btn btn-danger btn-sm" id="pe-delete-btn" ${state.personas.length <= 1 ? 'disabled title="Keep at least one persona"' : ''}>
              ${iconSvg('trash')} Delete Persona
            </button>
            <button type="submit" class="btn btn-primary" id="pe-save-btn">Save Persona</button>
          </div>
        </form>

        <div class="row-list" style="gap:16px;">
          <div class="card row-list" style="gap:12px;">
            <h2 style="margin:0;font-size:17px;">Privacy &amp; Shareable URL</h2>
            <p class="hint" style="margin:0;">
              Privacy is enforced in PostgreSQL via Supabase Row Level Security. Private personas cannot be accessed by any other user or visitor.
            </p>
            <label style="display:flex;align-items:center;gap:10px;padding:10px 12px;border:1px solid var(--border);border-radius:var(--radius-sm);cursor:pointer;">
              <input id="pe-is-public" type="checkbox" ${p.is_public ? 'checked' : ''}>
              <div>
                <div style="font-size:14px;font-weight:600;">Public Persona</div>
                <div class="hint">Allow anyone with the URL to view this persona's archive.</div>
              </div>
            </label>
            <div class="field">
              <label>Shareable Public URL</label>
              <div style="display:flex;gap:8px;">
                <input class="input" readonly value="${escapeHtml(shareUrl)}">
                <button type="button" class="btn" id="pe-copy-url">${iconSvg('share')} Copy</button>
              </div>
            </div>
            ${
              p.is_public
                ? `<a href="/u/${encodeURIComponent(p.username)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm" style="align-self:flex-start;">${iconSvg('external')} Open Public Page</a>`
                : `<span class="hint">Switch visibility to Public and save to activate external sharing.</span>`
            }
          </div>

          <div class="card row-list" style="gap:10px;">
            <h2 style="margin:0;font-size:17px;">Collection Stats</h2>
            <div class="grid-2" style="gap:10px;">
              <div class="card card-tight"><div class="hint">Collected Songs</div><div style="font-size:22px;font-weight:700;">${state.songs.length}</div></div>
              <div class="card card-tight"><div class="hint">Playlists</div><div style="font-size:22px;font-weight:700;">${state.playlists.length}</div></div>
              <div class="card card-tight"><div class="hint">Favorites</div><div style="font-size:22px;font-weight:700;">${state.favoritesSet.size}</div></div>
              <div class="card card-tight"><div class="hint">Saved Quotes</div><div style="font-size:22px;font-weight:700;">${Array.from(state.notesMap.values()).filter((n) => n.quote?.trim()).length}</div></div>
            </div>
          </div>
        </div>
      </div>
    `
        : ''
    }
  `;

  main.querySelector('#persona-open-switcher')?.addEventListener('click', () => {
    openPersonaSwitcherModal(state, actions);
  });

  main.querySelector('#pe-copy-url')?.addEventListener('click', async () => {
    await navigator.clipboard?.writeText(shareUrl);
    showToast('Persona URL copied.');
  });

  main.querySelector('#pe-is-public')?.addEventListener('change', async (e) => {
    try {
      const updated = await state.data.updatePersona(p.id, { is_public: e.target.checked });
      Object.assign(p, updated);
      showToast(updated.is_public ? 'Persona is now public.' : 'Persona is now private.');
      renderPersonaView(main);
    } catch (err) {
      showToast(err.message || 'Could not update visibility.', true);
    }
  });

  main.querySelector('#pe-delete-btn')?.addEventListener('click', async () => {
    if (state.personas.length <= 1) return;
    if (!window.confirm(`Delete persona "${p.display_name}" and all of its songs and playlists?`)) return;
    try {
      await state.data.deletePersona(p.id);
      state.personas = state.personas.filter((item) => item.id !== p.id);
      state.activePersona = state.personas[0];
      localStorage.setItem(STORAGE_PERSONA_KEY, state.activePersona.id);
      updateTopbarPersona();
      await reloadCollection();
      renderPersonaView(main);
      showToast('Persona deleted.');
    } catch (err) {
      showToast(err.message || 'Failed to delete persona.', true);
    }
  });

  main.querySelector('#persona-edit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const saveBtn = main.querySelector('#pe-save-btn');
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving...';

    try {
      let avatarUrl = p.avatar_url;
      let bannerUrl = p.banner_url;
      const avatarFile = main.querySelector('#pe-avatar-file').files[0];
      const bannerFile = main.querySelector('#pe-banner-file').files[0];

      if (avatarFile) avatarUrl = await actions.uploadMedia('avatars', avatarFile);
      if (bannerFile) bannerUrl = await actions.uploadMedia('banners', bannerFile);

      const updated = await state.data.updatePersona(p.id, {
        display_name: main.querySelector('#pe-display').value.trim(),
        username: main.querySelector('#pe-username').value.trim().toLowerCase(),
        favorite_artist: main.querySelector('#pe-fav-artist').value.trim(),
        featured_song_id: main.querySelector('#pe-featured-song').value || null,
        bio: main.querySelector('#pe-bio').value.trim(),
        avatar_url: avatarUrl,
        banner_url: bannerUrl
      });

      Object.assign(p, updated);
      updateTopbarPersona();
      renderPersonaView(main);
      showToast('Persona profile saved.');
    } catch (err) {
      showToast(err.message || 'Failed to save persona.', true);
      saveBtn.disabled = false;
      saveBtn.textContent = 'Save Persona';
    }
  });
}

// =============================================================================
// VIEW: LIBRARY
// =============================================================================
function getFilteredLibrarySongs() {
  const q = state.librarySearch.trim().toLowerCase();
  let list = state.songs.filter((song) => {
    const note = state.notesMap.get(song.id) || {};
    if (state.libraryFilter === 'favorites' && !state.favoritesSet.has(song.id)) return false;
    if (state.libraryFilter === 'quotes' && !(note.quote || '').trim()) return false;
    if (state.libraryFilter === 'lyrics' && !(note.lyrics_text || '').trim()) return false;

    if (!q) return true;
    return [song.title, song.artist_name, song.album_title, note.caption, note.quote]
      .filter(Boolean)
      .some((val) => val.toLowerCase().includes(q));
  });

  if (state.librarySort === 'title') {
    list = [...list].sort((a, b) => a.title.localeCompare(b.title));
  } else if (state.librarySort === 'artist') {
    list = [...list].sort((a, b) => a.artist_name.localeCompare(b.artist_name));
  }
  return list;
}

function renderLibraryView(main) {
  const actions = getActions();
  const filtered = getFilteredLibrarySongs();

  main.innerHTML = `
    <div class="section-header">
      <div>
        <h1 class="section-title">Music Library</h1>
        <p class="section-subtitle">${state.songs.length} archived tracks in ${escapeHtml(state.activePersona?.display_name || '')}</p>
      </div>
      <div style="display:flex;flex-wrap:wrap;gap:8px;">
        <button type="button" class="btn" id="lib-spotify-btn">
          ${iconSvg('disc')} ${state.spotifyStatus.connected ? 'Import from Spotify' : 'Spotify Import'}
        </button>
        <button type="button" class="btn btn-primary" id="lib-add-btn">
          ${iconSvg('plus')} Add Song Manually
        </button>
      </div>
    </div>

    <div class="toolbar">
      <div class="toolbar-search">
        ${iconSvg('search')}
        <input id="lib-search-input" class="input" value="${escapeHtml(state.librarySearch)}" placeholder="Search songs, artists, albums, captions, or quotes...">
      </div>

      <div class="seg-group" role="group" aria-label="Filter songs">
        <button type="button" class="seg-btn ${state.libraryFilter === 'all' ? 'active' : ''}" data-lib-filter="all">All</button>
        <button type="button" class="seg-btn ${state.libraryFilter === 'favorites' ? 'active' : ''}" data-lib-filter="favorites">Favorites</button>
        <button type="button" class="seg-btn ${state.libraryFilter === 'quotes' ? 'active' : ''}" data-lib-filter="quotes">Quotes</button>
        <button type="button" class="seg-btn ${state.libraryFilter === 'lyrics' ? 'active' : ''}" data-lib-filter="lyrics">Lyrics</button>
      </div>

      <select id="lib-sort-select" class="select" style="width:auto;min-width:150px;">
        <option value="recent" ${state.librarySort === 'recent' ? 'selected' : ''}>Recently Added</option>
        <option value="title" ${state.librarySort === 'title' ? 'selected' : ''}>Title A–Z</option>
        <option value="artist" ${state.librarySort === 'artist' ? 'selected' : ''}>Artist A–Z</option>
      </select>

      <div class="seg-group" role="group" aria-label="View mode">
        <button type="button" class="seg-btn ${state.libraryView === 'grid' ? 'active' : ''}" data-lib-view="grid">Grid</button>
        <button type="button" class="seg-btn ${state.libraryView === 'ipod' ? 'active' : ''}" data-lib-view="ipod">iPod</button>
      </div>
    </div>

    <div id="lib-content"></div>
  `;

  main.querySelector('#lib-add-btn')?.addEventListener('click', () => openAddSongModal(state, actions));
  main.querySelector('#lib-spotify-btn')?.addEventListener('click', () => {
    if (!state.spotifyStatus.connected) {
      showToast('Connect your Spotify account in SETTINGS first to import tracks.');
      setActiveTab('settings');
      return;
    }
    openSpotifyImportModal(state, actions);
  });

  const searchInput = main.querySelector('#lib-search-input');
  searchInput?.addEventListener('input', (e) => {
    state.librarySearch = e.target.value;
    renderLibraryContent(main);
  });

  main.querySelectorAll('[data-lib-filter]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libraryFilter = btn.dataset.libFilter;
      renderLibraryView(main);
    });
  });

  main.querySelector('#lib-sort-select')?.addEventListener('change', (e) => {
    state.librarySort = e.target.value;
    renderLibraryContent(main);
  });

  main.querySelectorAll('[data-lib-view]').forEach((btn) => {
    btn.addEventListener('click', () => {
      state.libraryView = btn.dataset.libView;
      renderLibraryView(main);
    });
  });

  renderLibraryContent(main);
}

function renderLibraryContent(main) {
  const container = main.querySelector('#lib-content');
  if (!container) return;
  const actions = getActions();
  const filtered = getFilteredLibrarySongs();

  if (state.libraryView === 'ipod') {
    createIpodBrowser(container, {
      songs: filtered,
      playlists: state.playlists,
      notesMap: state.notesMap,
      favoritesSet: state.favoritesSet,
      editable: true,
      onOpenNote: (song, mode) => openSongNoteModal(song, state.notesMap.get(song.id), mode, state, actions),
      onToggleFavorite: actions.toggleFavorite
    });
    return;
  }

  if (!filtered.length) {
    container.innerHTML = `
      <div class="empty-state">
        ${iconSvg('disc')}
        <div>${state.songs.length ? 'No songs match your current search or filter.' : 'Your library is empty. Add a song manually or import from Spotify.'}</div>
      </div>
    `;
    return;
  }

  container.innerHTML = `<div class="song-grid">${filtered.map(renderSongCardHtml).join('')}</div>`;
  bindSongCardEvents(container);
}

// =============================================================================
// VIEW: PLAYLISTS + COVER FLOW
// =============================================================================
function renderPlaylistsView(main) {
  const actions = getActions();
  const activePlaylist = state.playlists.find((p) => p.id === state.activePlaylistId) || null;

  main.innerHTML = `
    <div class="section-header">
      <div>
        <h1 class="section-title">Playlists &amp; Cover Flow</h1>
        <p class="section-subtitle">Browse playlist covers in Cover Flow or organize track order and descriptions.</p>
      </div>
      <button type="button" class="btn btn-primary" id="pl-create-btn">${iconSvg('plus')} New Playlist</button>
    </div>

    <section style="margin-bottom:24px;">
      <div id="playlists-coverflow-mount"></div>
    </section>

    <div id="playlist-detail-mount"></div>

    <section style="margin-top:24px;">
      <h2 style="font-size:17px;margin:0 0 12px;">All Playlists (${state.playlists.length})</h2>
      ${
        state.playlists.length
          ? `<div class="grid-3">
              ${state.playlists
                .map((pl) => {
                  const cover = getPlaylistCover(pl);
                  const selected = pl.id === state.activePlaylistId;
                  return `
                  <article class="song-card" style="${selected ? 'border-color:#111111;' : ''}">
                    <div class="song-art-box" data-select-pl="${pl.id}">
                      ${
                        cover
                          ? `<img src="${escapeHtml(cover)}" alt="${escapeHtml(pl.title)}" loading="lazy">`
                          : `<div class="art-placeholder">${iconSvg('list')}</div>`
                      }
                    </div>
                    <div class="song-card-body">
                      <div class="song-title">${escapeHtml(pl.title)}</div>
                      <div class="song-artist">${pl.songs.length} songs${pl.is_featured ? ' · Featured' : ''}</div>
                      ${pl.description ? `<div class="hint" style="font-size:12px;">${escapeHtml(pl.description)}</div>` : ''}
                      <div class="song-card-actions">
                        <button type="button" class="btn btn-sm ${selected ? 'btn-primary' : ''}" data-select-pl="${pl.id}">Open</button>
                        <button type="button" class="btn btn-sm" data-edit-pl="${pl.id}">${iconSvg('edit')} Edit</button>
                      </div>
                    </div>
                  </article>
                `;
                })
                .join('')}
            </div>`
          : `<div class="empty-state">${iconSvg('list')}<div>Create your first playlist to arrange songs and browse them in Cover Flow.</div></div>`
      }
    </section>
  `;

  main.querySelector('#pl-create-btn')?.addEventListener('click', () => {
    openPlaylistEditorModal(null, state, actions);
  });

  const cfMount = main.querySelector('#playlists-coverflow-mount');
  if (cfMount) {
    const cfItems = state.playlists.map((pl) => ({
      id: pl.id,
      title: pl.title,
      subtitle: `${pl.songs.length} songs${pl.description ? ` · ${pl.description}` : ''}`,
      artworkUrl: getPlaylistCover(pl)
    }));
    const initialIdx = activePlaylist ? state.playlists.findIndex((p) => p.id === activePlaylist.id) : 0;
    mountCoverFlow(cfMount, cfItems, {
      initialIndex: Math.max(0, initialIdx),
      emptyText: 'Create a playlist to browse covers in Cover Flow.',
      onSelect: (item) => {
        state.activePlaylistId = item.id;
        renderPlaylistsView(main);
      }
    });
  }

  main.querySelectorAll('[data-select-pl]').forEach((el) => {
    el.addEventListener('click', () => {
      state.activePlaylistId = el.dataset.selectPl;
      renderPlaylistsView(main);
      main.querySelector('#playlist-detail-mount')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    });
  });

  main.querySelectorAll('[data-edit-pl]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const pl = state.playlists.find((p) => p.id === btn.dataset.editPl);
      if (pl) openPlaylistEditorModal(pl, state, actions);
    });
  });

  if (activePlaylist) {
    renderActivePlaylistDetail(main.querySelector('#playlist-detail-mount'), activePlaylist);
  }
}

function renderActivePlaylistDetail(container, pl) {
  if (!container) return;
  const actions = getActions();
  const cover = getPlaylistCover(pl);

  container.innerHTML = `
    <section class="card" style="display:flex;flex-direction:column;gap:18px;border-color:#111111;">
      <div style="display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:14px;">
        <div style="display:flex;align-items:center;gap:14px;">
          ${
            cover
              ? `<img src="${escapeHtml(cover)}" alt="" class="row-item-thumb" style="width:64px;height:64px;">`
              : `<div class="row-item-thumb art-placeholder" style="width:64px;height:64px;">${iconSvg('list')}</div>`
          }
          <div>
            <h2 style="margin:0;font-size:20px;">${escapeHtml(pl.title)}</h2>
            <div class="hint">${pl.songs.length} songs${pl.description ? ` · ${escapeHtml(pl.description)}` : ''}</div>
          </div>
        </div>
        <div style="display:flex;flex-wrap:wrap;gap:8px;">
          <button type="button" class="btn btn-sm" id="pld-edit">${iconSvg('edit')} Edit Details</button>
          <button type="button" class="btn btn-sm btn-primary" id="pld-add-songs">${iconSvg('plus')} Add Songs</button>
        </div>
      </div>

      ${
        pl.songs.length > 1
          ? `
          <div>
            <div class="hint" style="margin-bottom:8px;">Playlist Song Artwork Cover Flow (original album covers preserved)</div>
            <div id="pld-song-coverflow"></div>
          </div>
          `
          : ''
      }

      <div class="row-list">
        ${
          pl.songs.length
            ? pl.songs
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
                  <div class="row-item-sub">${escapeHtml(s.artist_name)}${s.album_title ? ` · ${escapeHtml(s.album_title)}` : ''}</div>
                </div>
                <div style="display:flex;gap:4px;">
                  <button type="button" class="btn btn-icon btn-sm" data-move-up="${idx}" ${idx === 0 ? 'disabled' : ''} title="Move up" aria-label="Move up">${iconSvg('chevronUp')}</button>
                  <button type="button" class="btn btn-icon btn-sm" data-move-down="${idx}" ${idx === pl.songs.length - 1 ? 'disabled' : ''} title="Move down" aria-label="Move down">${iconSvg('chevronDown')}</button>
                  <button type="button" class="btn btn-icon btn-sm" data-remove-pl-song="${s.id}" title="Remove from playlist" aria-label="Remove from playlist">${iconSvg('close')}</button>
                </div>
              </div>
            `
                )
                .join('')
            : `<div class="empty-state"><div>This playlist has no songs yet. Click "Add Songs" to curate it from your library.</div></div>`
        }
      </div>
    </section>
  `;

  container.querySelector('#pld-edit')?.addEventListener('click', () => {
    openPlaylistEditorModal(pl, state, actions);
  });
  container.querySelector('#pld-add-songs')?.addEventListener('click', () => {
    openAddSongsToPlaylistModal(pl, state, actions);
  });

  if (pl.songs.length > 1) {
    const scfMount = container.querySelector('#pld-song-coverflow');
    mountCoverFlow(
      scfMount,
      pl.songs.map((s) => ({
        id: s.id,
        title: s.title,
        subtitle: `${s.artist_name}${s.album_title ? ` · ${s.album_title}` : ''}`,
        artworkUrl: s.artwork_url,
        song: s
      })),
      {
        onSelect: (item) => {
          openSongNoteModal(item.song, state.notesMap.get(item.song.id), 'caption', state, actions);
        }
      }
    );
  }

  async function moveSong(index, delta) {
    const ids = pl.songs.map((s) => s.id);
    const target = index + delta;
    if (target < 0 || target >= ids.length) return;
    const [moved] = ids.splice(index, 1);
    ids.splice(target, 0, moved);
    await state.data.reorderPlaylistSongs(pl.id, ids);
    await reloadCollection();
    renderPlaylistsView(document.getElementById('app-main'));
  }

  container.querySelectorAll('[data-move-up]').forEach((btn) => {
    btn.addEventListener('click', () => moveSong(Number(btn.dataset.moveUp), -1));
  });
  container.querySelectorAll('[data-move-down]').forEach((btn) => {
    btn.addEventListener('click', () => moveSong(Number(btn.dataset.moveDown), 1));
  });
  container.querySelectorAll('[data-remove-pl-song]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      await state.data.removeSongFromPlaylist(pl.id, btn.dataset.removePlSong);
      await reloadCollection();
      renderPlaylistsView(document.getElementById('app-main'));
      showToast('Removed song from playlist.');
    });
  });
}

// =============================================================================
// VIEW: SETTINGS
// =============================================================================
function renderSettingsView(main) {
  const sp = state.spotifyStatus;
  const actions = getActions();

  main.innerHTML = `
    <div class="section-header">
      <div>
        <h1 class="section-title">Settings</h1>
        <p class="section-subtitle">Manage your account, password, Spotify connection, and privacy preferences.</p>
      </div>
      <button type="button" class="btn btn-danger" id="settings-logout-btn">${iconSvg('logout')} Log Out</button>
    </div>

    <div class="grid-2" style="align-items:start;">
      <form id="account-settings-form" class="card row-list" style="gap:14px;">
        <h2 style="margin:0;font-size:17px;">Account Information</h2>
        <div class="field">
          <label for="as-display">Display Name</label>
          <input id="as-display" class="input" required value="${escapeHtml(state.profile?.display_name || '')}">
        </div>
        <div class="field">
          <label for="as-username">Account Username</label>
          <input id="as-username" class="input" readonly value="${escapeHtml(state.profile?.username || '')}" style="background:var(--bg-subtle);">
        </div>
        <div class="field">
          <label for="as-email">Email</label>
          <input id="as-email" class="input" readonly value="${escapeHtml(state.user?.email || '')}" style="background:var(--bg-subtle);">
        </div>
        <button type="submit" class="btn btn-primary" style="align-self:flex-start;">Save Account Info</button>
      </form>

      <form id="password-settings-form" class="card row-list" style="gap:14px;">
        <h2 style="margin:0;font-size:17px;">Password Management</h2>
        <div class="field">
          <label for="pw-new">New Password</label>
          <div class="password-wrap">
            <input id="pw-new" type="password" class="input" minlength="8" required placeholder="At least 8 characters">
            <button type="button" class="password-toggle" data-pw-toggle="pw-new" aria-label="Show password">${iconSvg('eye')}</button>
          </div>
        </div>
        <div class="field">
          <label for="pw-confirm">Confirm New Password</label>
          <div class="password-wrap">
            <input id="pw-confirm" type="password" class="input" minlength="8" required placeholder="Re-enter new password">
            <button type="button" class="password-toggle" data-pw-toggle="pw-confirm" aria-label="Show password">${iconSvg('eye')}</button>
          </div>
        </div>
        <button type="submit" class="btn btn-primary" style="align-self:flex-start;">Update Password</button>
      </form>

      <div class="card row-list" style="gap:14px;">
        <h2 style="margin:0;font-size:17px;">Spotify Connection</h2>
        <p class="hint" style="margin:0;">
          Connect Spotify via OAuth to import saved tracks, playlists, and album metadata. SONG4ARES does not stream or play audio from Spotify.
        </p>

        ${
          !sp.configured
            ? `<div class="alert">Spotify API credentials (<code>SPOTIFY_CLIENT_ID</code> and <code>SPOTIFY_CLIENT_SECRET</code>) are not configured on the server. Manual song collection remains fully active.</div>`
            : sp.connected
              ? `
              <div class="alert alert-success">
                Connected as <strong>${escapeHtml(sp.profile?.spotify_display_name || sp.profile?.spotify_user_id)}</strong>
              </div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;">
                <button type="button" class="btn btn-primary" id="sp-open-import">${iconSvg('disc')} Import Music from Spotify</button>
                <button type="button" class="btn btn-danger" id="sp-disconnect-btn">Disconnect Spotify</button>
              </div>
              `
              : `
              <button type="button" class="btn btn-primary" id="sp-connect-btn" style="align-self:flex-start;">
                ${iconSvg('external')} Connect Spotify Account
              </button>
              `
        }
      </div>

      <div class="card row-list" style="gap:12px;">
        <h2 style="margin:0;font-size:17px;">Privacy &amp; Mobile Full-Screen</h2>
        <div class="row-list">
          ${state.personas
            .map(
              (p) => `
            <div class="row-item">
              <div class="row-item-info">
                <div class="row-item-title">${escapeHtml(p.display_name)}</div>
                <div class="row-item-sub">@${escapeHtml(p.username)}</div>
              </div>
              <span class="badge ${p.is_public ? 'badge-dark' : ''}">${p.is_public ? 'Public' : 'Private'}</span>
            </div>
          `
            )
            .join('')}
        </div>
        <div class="alert" style="margin-top:4px;">
          On iPhone Safari, tap Share then <strong>Add to Home Screen</strong> to launch SONG4ARES in true edge-to-edge full screen beneath the status bar without the bottom browser URL bar.
        </div>
      </div>
    </div>
  `;

  main.querySelectorAll('[data-pw-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const input = main.querySelector(`#${btn.dataset.pwToggle}`);
      if (!input) return;
      const show = input.type === 'password';
      input.type = show ? 'text' : 'password';
      btn.innerHTML = iconSvg(show ? 'eyeOff' : 'eye');
    });
  });

  main.querySelector('#account-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const displayName = main.querySelector('#as-display').value.trim();
    if (displayName.length < 2) {
      showToast('Display name must be at least 2 characters.', true);
      return;
    }
    try {
      state.profile = await state.data.updateProfile(state.user.id, { display_name: displayName });
      showToast('Account information updated.');
    } catch (err) {
      showToast(err.message || 'Update failed.', true);
    }
  });

  main.querySelector('#password-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pw = main.querySelector('#pw-new').value;
    const confirm = main.querySelector('#pw-confirm').value;
    if (pw.length < 8) {
      showToast('Password must be at least 8 characters.', true);
      return;
    }
    if (pw !== confirm) {
      showToast('Passwords do not match.', true);
      return;
    }
    const { error } = await state.supabase.auth.updateUser({ password: pw });
    if (error) {
      showToast(error.message || 'Could not update password.', true);
      return;
    }
    e.target.reset();
    showToast('Password updated.');
  });

  main.querySelector('#sp-connect-btn')?.addEventListener('click', async () => {
    try {
      const authUrl = await state.data.startSpotifyAuth();
      window.location.href = authUrl;
    } catch (err) {
      showToast(err.message || 'Could not start Spotify authorization.', true);
    }
  });

  main.querySelector('#sp-open-import')?.addEventListener('click', () => {
    openSpotifyImportModal(state, actions);
  });

  main.querySelector('#sp-disconnect-btn')?.addEventListener('click', async () => {
    try {
      await state.data.disconnectSpotify();
      state.spotifyStatus = await state.data.getSpotifyStatus();
      renderSettingsView(main);
      showToast('Spotify disconnected.');
    } catch (err) {
      showToast(err.message || 'Could not disconnect Spotify.', true);
    }
  });

  main.querySelector('#settings-logout-btn')?.addEventListener('click', async () => {
    await state.supabase.auth.signOut();
    window.location.href = '/';
  });
}

function renderCurrentView() {
  const main = document.getElementById('app-main');
  if (!main) return;
  if (state.activeTab === 'home') renderHomeView(main);
  else if (state.activeTab === 'persona') renderPersonaView(main);
  else if (state.activeTab === 'library') renderLibraryView(main);
  else if (state.activeTab === 'playlists') renderPlaylistsView(main);
  else if (state.activeTab === 'settings') renderSettingsView(main);
}

async function bootstrap() {
  setupMobileNavIcons();

  let supabaseRes;
  try {
    supabaseRes = await getSupabase();
  } catch (err) {
    document.getElementById('app-main').innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    return;
  }

  state.supabase = supabaseRes.client;
  state.config = supabaseRes.config;

  if (!state.supabase) {
    document.getElementById('app-main').innerHTML = `
      <div class="card">
        <h2 style="margin:0 0 8px;">Configuration Required</h2>
        <p class="hint" style="margin:0;">Set <code>SUPABASE_URL</code> and <code>SUPABASE_ANON_KEY</code> in your environment variables and run <code>supabase/schema.sql</code> in Supabase.</p>
      </div>
    `;
    return;
  }

  const { data: sessionData } = await state.supabase.auth.getSession();
  if (!sessionData?.session?.user) {
    window.location.replace('/login');
    return;
  }

  state.user = sessionData.session.user;
  state.data = createDataService(state.supabase);

  // Handle Spotify OAuth return
  const params = new URLSearchParams(window.location.search);
  const spState = params.get('spotify');
  const spErr = params.get('spotify_error');

  if (spState === 'complete') {
    try {
      await state.data.completeSpotifyAuth();
      showToast('Spotify connected successfully.');
    } catch (err) {
      showToast(err.message || 'Could not finish Spotify connection.', true);
    }
  } else if (spState === 'connected') {
    showToast('Spotify connected successfully.');
  } else if (spErr) {
    showToast(`Spotify authorization failed: ${spErr}`, true);
  }

  const [profile, personas, spStatus] = await Promise.all([
    state.data.loadProfile(state.user.id),
    state.data.loadPersonas(state.user.id),
    state.data.getSpotifyStatus().catch(() => ({ configured: false, connected: false, profile: null }))
  ]);

  state.profile = profile;
  state.personas = personas;
  state.spotifyStatus = spStatus;

  // Ensure user always has at least one persona
  if (!state.personas.length) {
    const fallbackUsername =
      (profile?.username || state.user.email.split('@')[0] || 'ares')
        .toLowerCase()
        .replace(/[^a-z0-9_.-]/g, '')
        .slice(0, 24) || 'ares_1';
    const created = await state.data.createPersona(state.user.id, {
      display_name: profile?.display_name || 'Ares',
      username: fallbackUsername,
      bio: 'Personal music archive dedicated to Ares.',
      is_public: false
    });
    state.personas = [created];
  }

  const savedPersonaId = localStorage.getItem(STORAGE_PERSONA_KEY);
  state.activePersona = state.personas.find((p) => p.id === savedPersonaId) || state.personas[0];
  updateTopbarPersona();
  await reloadCollection();

  // Bind navigation
  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => setActiveTab(btn.dataset.nav));
  });
  document.getElementById('persona-switcher-btn')?.addEventListener('click', () => {
    openPersonaSwitcherModal(state, getActions());
  });

  const initialTab = params.get('tab');
  if (['home', 'persona', 'library', 'playlists', 'settings'].includes(initialTab)) {
    setActiveTab(initialTab);
  } else {
    renderCurrentView();
  }
}

bootstrap();
