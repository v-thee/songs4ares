import { iconSvg } from './icons.js';
import { escapeHtml } from './supabase-client.js';

/**
 * Mounts an iPod-inspired Click Wheel music archive browser.
 * Supports mouse, touch wheel rotation, button taps, and keyboard navigation.
 */
export function createIpodBrowser(container, options = {}) {
  let songs = options.songs || [];
  let playlists = options.playlists || [];
  let notesMap = options.notesMap || new Map();
  let favoritesSet = options.favoritesSet || new Set();
  const editable = Boolean(options.editable);
  const onOpenNote = options.onOpenNote || (() => {});
  const onToggleFavorite = options.onToggleFavorite || (() => {});

  // Navigation stack: { type, title, items, selectedIndex, song }
  let stack = [];
  let selectedSong = null;
  let activeInspectorTab = 'overview'; // overview | lyrics | caption | quote

  function buildRootMenu() {
    const albumsMap = new Map();
    const artistsMap = new Map();

    for (const s of songs) {
      const albKey = s.album_title?.trim() || 'Singles & Loose Tracks';
      if (!albumsMap.has(albKey)) {
        albumsMap.set(albKey, { label: albKey, sub: s.artist_name, artwork: s.artwork_url, songs: [] });
      }
      albumsMap.get(albKey).songs.push(s);

      const artKey = s.artist_name?.trim() || 'Unknown Artist';
      if (!artistsMap.has(artKey)) {
        artistsMap.set(artKey, { label: artKey, artwork: s.artwork_url, songs: [] });
      }
      artistsMap.get(artKey).songs.push(s);
    }

    const favSongs = songs.filter((s) => favoritesSet.has(s.id));
    const quotedSongs = songs.filter((s) => (notesMap.get(s.id)?.quote || '').trim().length > 0);

    return {
      type: 'root',
      title: 'SONG4ARES',
      selectedIndex: 0,
      items: [
        {
          id: 'all-songs',
          label: `All Songs (${songs.length})`,
          artwork: songs[0]?.artwork_url || null,
          action: () => pushSongList('All Songs', songs)
        },
        {
          id: 'albums',
          label: `Albums (${albumsMap.size})`,
          artwork: Array.from(albumsMap.values())[0]?.artwork || null,
          action: () => {
            const albumItems = Array.from(albumsMap.values()).map((alb) => ({
              label: alb.label,
              artwork: alb.artwork,
              action: () => pushSongList(alb.label, alb.songs)
            }));
            pushMenu('Albums', albumItems);
          }
        },
        {
          id: 'artists',
          label: `Artists (${artistsMap.size})`,
          artwork: Array.from(artistsMap.values())[0]?.artwork || null,
          action: () => {
            const artistItems = Array.from(artistsMap.values()).map((art) => ({
              label: `${art.label} (${art.songs.length})`,
              artwork: art.artwork,
              action: () => pushSongList(art.label, art.songs)
            }));
            pushMenu('Artists', artistItems);
          }
        },
        {
          id: 'playlists',
          label: `Playlists (${playlists.length})`,
          artwork: playlists[0]?.cover_url || playlists[0]?.songs?.[0]?.artwork_url || null,
          action: () => {
            const plItems = playlists.map((pl) => ({
              label: pl.title,
              artwork: pl.cover_url || pl.songs?.[0]?.artwork_url || null,
              action: () => pushSongList(pl.title, pl.songs || [])
            }));
            pushMenu('Playlists', plItems);
          }
        },
        {
          id: 'favorites',
          label: `Favorites (${favSongs.length})`,
          artwork: favSongs[0]?.artwork_url || null,
          action: () => pushSongList('Favorites', favSongs)
        },
        {
          id: 'quotes',
          label: `Quotes (${quotedSongs.length})`,
          artwork: quotedSongs[0]?.artwork_url || null,
          action: () => pushSongList('Quoted Songs', quotedSongs)
        }
      ]
    };
  }

  function pushMenu(title, items) {
    stack.push({ type: 'menu', title, items, selectedIndex: 0 });
    render();
  }

  function pushSongList(title, list) {
    const items = list.map((song) => ({
      label: song.title,
      sub: song.artist_name,
      artwork: song.artwork_url,
      song,
      action: () => openSongView(song, list)
    }));
    stack.push({ type: 'songs', title, items, list, selectedIndex: 0 });
    render();
  }

  function openSongView(song, listContext = songs) {
    selectedSong = song;
    stack.push({
      type: 'detail',
      title: 'Archive Entry',
      song,
      listContext,
      selectedIndex: listContext.findIndex((s) => s.id === song.id)
    });
    render();
  }

  function goBack() {
    if (stack.length > 1) {
      stack.pop();
      render();
    }
  }

  function moveSelection(delta) {
    const current = stack[stack.length - 1];
    if (!current) return;

    if (current.type === 'detail') {
      const list = current.listContext || songs;
      if (!list.length) return;
      const idx = (current.selectedIndex + delta + list.length) % list.length;
      current.selectedIndex = idx;
      current.song = list[idx];
      selectedSong = current.song;
      render();
      return;
    }

    if (!current.items.length) return;
    current.selectedIndex = (current.selectedIndex + delta + current.items.length) % current.items.length;
    render();
  }

  function activateSelection() {
    const current = stack[stack.length - 1];
    if (!current) return;
    if (current.type === 'detail') {
      activeInspectorTab = activeInspectorTab === 'overview' ? 'lyrics' : 'overview';
      renderInspector();
      return;
    }
    const item = current.items[current.selectedIndex];
    if (item && typeof item.action === 'function') {
      item.action();
    }
  }

  function handleLyricsButton() {
    const current = stack[stack.length - 1];
    const targetSong =
      current?.type === 'detail'
        ? current.song
        : current?.items?.[current.selectedIndex]?.song || selectedSong;

    if (!targetSong) return;
    if (current?.type !== 'detail') {
      openSongView(targetSong, current?.list || songs);
    }
    activeInspectorTab = 'lyrics';
    renderInspector();
    if (editable) {
      onOpenNote(targetSong, 'lyrics');
    }
  }

  function renderScreen() {
    const viewport = container.querySelector('[data-ipod-viewport]');
    const titleEl = container.querySelector('[data-ipod-title]');
    const backBtn = container.querySelector('[data-ipod-back]');
    if (!viewport || !titleEl || !backBtn) return;

    const current = stack[stack.length - 1];
    titleEl.textContent = current?.title || 'SONG4ARES';
    backBtn.style.visibility = stack.length > 1 ? 'visible' : 'hidden';

    if (current.type === 'detail' && current.song) {
      const s = current.song;
      const note = notesMap.get(s.id) || {};
      const artHtml = s.artwork_url
        ? `<img src="${escapeHtml(s.artwork_url)}" alt="${escapeHtml(s.title)}" class="ipod-now-art">`
        : `<div class="ipod-now-art art-placeholder">${iconSvg('disc')}</div>`;

      viewport.innerHTML = `
        <div class="ipod-now-viewing">
          <div class="ipod-now-top">
            ${artHtml}
            <div class="ipod-now-meta">
              <div class="ipod-now-title">${escapeHtml(s.title)}</div>
              <div class="ipod-now-artist">${escapeHtml(s.artist_name)}</div>
              <div class="ipod-now-album">${escapeHtml(s.album_title || 'Single')}</div>
            </div>
          </div>
          <div style="font-size:11px;color:var(--text-secondary);line-height:1.4;overflow:hidden;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;">
            ${note.quote ? `"${escapeHtml(note.quote)}"` : (note.caption ? escapeHtml(note.caption) : 'Use Lyrics, Caption, or Quote below to annotate this entry.')}
          </div>
          <div class="ipod-now-actions">
            <button type="button" class="ipod-chip-btn ${activeInspectorTab === 'lyrics' ? 'active' : ''}" data-screen-tab="lyrics">Lyrics</button>
            <button type="button" class="ipod-chip-btn ${activeInspectorTab === 'caption' ? 'active' : ''}" data-screen-tab="caption">Caption</button>
            <button type="button" class="ipod-chip-btn ${activeInspectorTab === 'quote' ? 'active' : ''}" data-screen-tab="quote">Quote</button>
            ${s.spotify_url ? `<a href="${escapeHtml(s.spotify_url)}" target="_blank" rel="noopener noreferrer" class="ipod-chip-btn">Spotify</a>` : ''}
          </div>
        </div>
      `;

      viewport.querySelectorAll('[data-screen-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          activeInspectorTab = btn.dataset.screenTab;
          render();
          if (editable) onOpenNote(s, activeInspectorTab);
        });
      });
      return;
    }

    if (!current.items.length) {
      viewport.innerHTML = `
        <div style="margin:auto;padding:20px;text-align:center;font-size:12px;color:var(--text-secondary);">
          No entries in this section yet.
        </div>
      `;
      return;
    }

    const activeItem = current.items[current.selectedIndex];
    const previewArt = activeItem?.artwork
      ? `<img src="${escapeHtml(activeItem.artwork)}" alt="" class="ipod-preview-art">`
      : `<div class="ipod-preview-art art-placeholder">${iconSvg('disc')}</div>`;

    viewport.innerHTML = `
      <div class="ipod-split">
        <div class="ipod-menu-list" data-ipod-list>
          ${current.items
            .map(
              (item, idx) => `
              <button type="button" class="ipod-menu-item ${idx === current.selectedIndex ? 'selected' : ''}" data-menu-idx="${idx}">
                <span class="ipod-menu-item-label">${escapeHtml(item.label)}</span>
                ${iconSvg('chevronRight')}
              </button>
            `
            )
            .join('')}
        </div>
        <div class="ipod-preview-pane">
          ${previewArt}
          <div class="ipod-preview-caption">${escapeHtml(activeItem?.sub || activeItem?.label || '')}</div>
        </div>
      </div>
    `;

    const selectedEl = viewport.querySelector('.ipod-menu-item.selected');
    if (selectedEl) {
      selectedEl.scrollIntoView({ block: 'nearest' });
    }

    viewport.querySelectorAll('[data-menu-idx]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const idx = Number(btn.dataset.menuIdx);
        if (current.selectedIndex === idx) {
          activateSelection();
        } else {
          current.selectedIndex = idx;
          render();
        }
      });
    });
  }

  function renderInspector() {
    const inspector = container.querySelector('[data-ipod-inspector]');
    if (!inspector) return;

    const current = stack[stack.length - 1];
    const song =
      current?.type === 'detail'
        ? current.song
        : current?.items?.[current.selectedIndex]?.song || selectedSong || songs[0] || null;

    if (!song) {
      inspector.innerHTML = `
        <div class="empty-state">
          ${iconSvg('disc')}
          <div>Add songs to your persona library to browse them through the Click Wheel.</div>
        </div>
      `;
      return;
    }

    const note = notesMap.get(song.id) || {};
    const isFav = favoritesSet.has(song.id);
    const artHtml = song.artwork_url
      ? `<img src="${escapeHtml(song.artwork_url)}" alt="${escapeHtml(song.title)}" class="inspector-cover">`
      : `<div class="inspector-cover art-placeholder">${iconSvg('disc')}</div>`;

    let tabBody = '';
    if (activeInspectorTab === 'lyrics') {
      tabBody = `
        <div class="row-list" style="gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="hint">Source: ${escapeHtml(note.lyrics_source || 'User-provided')}</span>
            ${editable ? `<button type="button" class="btn btn-sm" data-insp-edit="lyrics">${iconSvg('edit')} Edit Lyrics</button>` : ''}
          </div>
          <div class="lyrics-box">${note.lyrics_text ? escapeHtml(note.lyrics_text) : 'No lyrics saved yet. Song lyrics are never fabricated—supply your own lyrics or connect a licensed provider.'}</div>
        </div>
      `;
    } else if (activeInspectorTab === 'caption') {
      tabBody = `
        <div class="row-list" style="gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="hint">Personal Song Caption</span>
            ${editable ? `<button type="button" class="btn btn-sm" data-insp-edit="caption">${iconSvg('edit')} Edit Caption</button>` : ''}
          </div>
          <div class="card card-tight" style="background:var(--bg-subtle);">
            ${note.caption ? escapeHtml(note.caption) : 'No personal caption written yet.'}
          </div>
        </div>
      `;
    } else if (activeInspectorTab === 'quote') {
      tabBody = `
        <div class="row-list" style="gap:10px;">
          <div style="display:flex;justify-content:space-between;align-items:center;">
            <span class="hint">Favorite Quotation</span>
            ${editable ? `<button type="button" class="btn btn-sm" data-insp-edit="quote">${iconSvg('edit')} Edit Quote</button>` : ''}
          </div>
          <div class="quote-card" style="background:var(--bg-subtle);">
            <p class="quote-text">${note.quote ? `"${escapeHtml(note.quote)}"` : 'No favorite quotation saved yet.'}</p>
          </div>
        </div>
      `;
    } else {
      tabBody = `
        <div class="row-list" style="gap:12px;">
          ${note.caption ? `<div><div class="hint" style="margin-bottom:4px;">Caption</div><div>${escapeHtml(note.caption)}</div></div>` : ''}
          ${note.quote ? `<div class="quote-card" style="background:var(--bg-subtle);"><p class="quote-text">"${escapeHtml(note.quote)}"</p></div>` : ''}
          ${!note.caption && !note.quote ? `<div class="hint">Select Caption, Quote, or Lyrics above to personalize this archived song.</div>` : ''}
        </div>
      `;
    }

    inspector.innerHTML = `
      <div class="card" style="display:flex;flex-direction:column;gap:16px;">
        <div class="inspector-art-header">
          ${artHtml}
          <div style="flex:1;min-width:180px;">
            <div style="font-size:20px;font-weight:700;letter-spacing:-0.02em;">${escapeHtml(song.title)}</div>
            <div style="font-size:14px;color:var(--text-secondary);margin-top:2px;">${escapeHtml(song.artist_name)}</div>
            <div style="font-size:13px;color:var(--text-muted);margin-top:2px;">
              ${escapeHtml(song.album_title || 'Single')}${song.release_year ? ` · ${escapeHtml(song.release_year)}` : ''}
            </div>
            <div style="display:flex;flex-wrap:wrap;gap:8px;margin-top:12px;">
              ${editable ? `
                <button type="button" class="btn btn-sm ${isFav ? 'btn-primary' : ''}" data-insp-fav>
                  ${iconSvg(isFav ? 'heartFilled' : 'heart')} ${isFav ? 'Favorited' : 'Favorite'}
                </button>
              ` : ''}
              ${song.spotify_url ? `
                <a href="${escapeHtml(song.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">
                  ${iconSvg('external')} View on Spotify
                </a>
              ` : ''}
            </div>
          </div>
        </div>

        <div class="seg-group" role="tablist">
          <button type="button" class="seg-btn ${activeInspectorTab === 'overview' ? 'active' : ''}" data-insp-tab="overview">Overview</button>
          <button type="button" class="seg-btn ${activeInspectorTab === 'caption' ? 'active' : ''}" data-insp-tab="caption">Caption</button>
          <button type="button" class="seg-btn ${activeInspectorTab === 'quote' ? 'active' : ''}" data-insp-tab="quote">Quote</button>
          <button type="button" class="seg-btn ${activeInspectorTab === 'lyrics' ? 'active' : ''}" data-insp-tab="lyrics">Lyrics</button>
        </div>

        ${tabBody}
      </div>
    `;

    inspector.querySelectorAll('[data-insp-tab]').forEach((btn) => {
      btn.addEventListener('click', () => {
        activeInspectorTab = btn.dataset.inspTab;
        renderInspector();
      });
    });

    const favBtn = inspector.querySelector('[data-insp-fav]');
    if (favBtn) {
      favBtn.addEventListener('click', () => onToggleFavorite(song.id));
    }

    inspector.querySelectorAll('[data-insp-edit]').forEach((btn) => {
      btn.addEventListener('click', () => onOpenNote(song, btn.dataset.inspEdit));
    });
  }

  function render() {
    renderScreen();
    renderInspector();
  }

  function bindWheelEvents() {
    const wheel = container.querySelector('[data-click-wheel]');
    const backBtn = container.querySelector('[data-ipod-back]');
    const menuBtn = container.querySelector('[data-wheel-menu]');
    const prevBtn = container.querySelector('[data-wheel-prev]');
    const nextBtn = container.querySelector('[data-wheel-next]');
    const lyricsBtn = container.querySelector('[data-wheel-lyrics]');
    const centerBtn = container.querySelector('[data-wheel-center]');

    backBtn?.addEventListener('click', goBack);
    menuBtn?.addEventListener('click', goBack);
    prevBtn?.addEventListener('click', () => moveSelection(-1));
    nextBtn?.addEventListener('click', () => moveSelection(1));
    lyricsBtn?.addEventListener('click', handleLyricsButton);
    centerBtn?.addEventListener('click', activateSelection);

    // Rotational pointer scrubbing around Click Wheel ring (touch & mouse)
    let tracking = false;
    let lastAngle = null;
    let accumulatedDeg = 0;
    const STEP_DEG = 24;

    function getAngle(clientX, clientY) {
      const rect = wheel.getBoundingClientRect();
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      return (Math.atan2(clientY - cy, clientX - cx) * 180) / Math.PI;
    }

    wheel?.addEventListener('pointerdown', (e) => {
      // Ignore clicks directly on action buttons
      if (e.target.closest('button')) return;
      tracking = true;
      lastAngle = getAngle(e.clientX, e.clientY);
      accumulatedDeg = 0;
      wheel.setPointerCapture?.(e.pointerId);
    });

    wheel?.addEventListener('pointermove', (e) => {
      if (!tracking || lastAngle === null) return;
      const angle = getAngle(e.clientX, e.clientY);
      let delta = angle - lastAngle;
      if (delta > 180) delta -= 360;
      if (delta < -180) delta += 360;
      lastAngle = angle;
      accumulatedDeg += delta;

      while (accumulatedDeg >= STEP_DEG) {
        moveSelection(1);
        accumulatedDeg -= STEP_DEG;
      }
      while (accumulatedDeg <= -STEP_DEG) {
        moveSelection(-1);
        accumulatedDeg += STEP_DEG;
      }
    });

    const stopTracking = () => {
      tracking = false;
      lastAngle = null;
      accumulatedDeg = 0;
    };
    wheel?.addEventListener('pointerup', stopTracking);
    wheel?.addEventListener('pointercancel', stopTracking);

    // Mouse wheel scroll on iPod screen
    const screen = container.querySelector('.ipod-screen');
    screen?.addEventListener(
      'wheel',
      (e) => {
        if (Math.abs(e.deltaY) < 6) return;
        e.preventDefault();
        moveSelection(e.deltaY > 0 ? 1 : -1);
      },
      { passive: false }
    );
  }

  function mountShell() {
    container.innerHTML = `
      <div class="ipod-layout">
        <div class="ipod-shell" tabindex="0" aria-label="iPod Archive Navigator">
          <div class="ipod-screen">
            <div class="ipod-statusbar">
              <button type="button" class="ipod-status-back" data-ipod-back>${iconSvg('chevronLeft')} Back</button>
              <span class="ipod-status-title" data-ipod-title>SONG4ARES</span>
              <span style="font-size:10px;color:var(--text-muted);">ARCHIVE</span>
            </div>
            <div class="ipod-viewport" data-ipod-viewport></div>
          </div>

          <div class="click-wheel-wrap">
            <div class="click-wheel" data-click-wheel>
              <button type="button" class="wheel-btn wheel-top" data-wheel-menu aria-label="Menu / Back">MENU</button>
              <button type="button" class="wheel-btn wheel-right" data-wheel-next aria-label="Next item">${iconSvg('chevronRight')}</button>
              <button type="button" class="wheel-btn wheel-bottom" data-wheel-lyrics aria-label="Lyrics">LYRICS</button>
              <button type="button" class="wheel-btn wheel-left" data-wheel-prev aria-label="Previous item">${iconSvg('chevronLeft')}</button>
              <button type="button" class="wheel-center" data-wheel-center aria-label="Select">SELECT</button>
            </div>
          </div>
        </div>

        <div class="ipod-inspector" data-ipod-inspector></div>
      </div>
    `;

    const shell = container.querySelector('.ipod-shell');
    shell?.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown' || e.key === 'ArrowRight') {
        e.preventDefault();
        moveSelection(1);
      } else if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') {
        e.preventDefault();
        moveSelection(-1);
      } else if (e.key === 'Enter') {
        e.preventDefault();
        activateSelection();
      } else if (e.key === 'Backspace' || e.key === 'Escape') {
        e.preventDefault();
        goBack();
      }
    });

    bindWheelEvents();
    stack = [buildRootMenu()];
    render();
  }

  mountShell();

  return {
    updateData(next) {
      songs = next.songs || songs;
      playlists = next.playlists || playlists;
      notesMap = next.notesMap || notesMap;
      favoritesSet = next.favoritesSet || favoritesSet;
      if (selectedSong) {
        selectedSong = songs.find((s) => s.id === selectedSong.id) || null;
      }
      stack = [buildRootMenu()];
      render();
    },
    inspectSong(song) {
      if (!song) return;
      openSongView(song, songs);
    }
  };
}
