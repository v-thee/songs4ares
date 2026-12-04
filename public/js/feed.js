import { iconSvg } from './icons.js';
import { escapeHtml, showToast } from './supabase-client.js';
import {
  openAddSongModal,
  openFeedPreviewModal,
  openPersonaSwitcherModal,
  openPlaylistEditorModal,
  openShareLyricModal,
  openSongNoteModal
} from './app-modals.js';

const LOCAL_BOOKMARKS_KEY = 'song4ares_local_bookmarks';

function readLocalBookmarks() {
  try {
    return new Set(JSON.parse(localStorage.getItem(LOCAL_BOOKMARKS_KEY) || '[]'));
  } catch {
    return new Set();
  }
}

function writeLocalBookmarks(set) {
  try {
    localStorage.setItem(LOCAL_BOOKMARKS_KEY, JSON.stringify(Array.from(set)));
  } catch {
    // ignore storage quota errors
  }
}

function formatRelativeTime(isoString) {
  if (!isoString) return '';
  const diffSec = Math.max(0, Math.floor((Date.now() - new Date(isoString).getTime()) / 1000));
  if (diffSec < 60) return 'Just now';
  const min = Math.floor(diffSec / 60);
  if (min < 60) return `${min}m ago`;
  const hr = Math.floor(min / 60);
  if (hr < 24) return `${hr}h ago`;
  const days = Math.floor(hr / 24);
  if (days < 7) return `${days}d ago`;
  return new Date(isoString).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

export function createFeedController(state, actions, callbacks) {
  const feedUi = {
    filter: 'all', // all | songs | playlists | lyrics
    searchOpen: false,
    searchQuery: '',
    notifOpen: false,
    fabOpen: false,
    openComments: new Set(),
    posts: [],
    reactionsSupported: true,
    commentsSupported: true,
    loaded: false
  };

  function getFilteredPosts() {
    const q = feedUi.searchQuery.trim().toLowerCase();
    return feedUi.posts.filter((post) => {
      if (feedUi.filter !== 'all' && post.filterGroup !== feedUi.filter) {
        return false;
      }
      if (!q) return true;
      const hay = [
        post.persona?.display_name,
        post.persona?.username,
        post.song?.title,
        post.song?.artist_name,
        post.song?.album_title,
        post.playlist?.title,
        post.playlist?.description,
        post.note?.caption,
        post.note?.quote
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }

  function buildNotifications() {
    const items = [];
    for (const post of feedUi.posts.slice(0, 12)) {
      if (post.comments?.length) {
        const latest = post.comments[post.comments.length - 1];
        items.push({
          text: `${latest.persona.display_name} commented: "${latest.body}"`,
          time: formatRelativeTime(latest.created_at)
        });
      }
    }
    for (const post of feedUi.posts.slice(0, 6)) {
      if (post.persona.user_id !== state.user.id) {
        const verb =
          post.targetType === 'song'
            ? `archived ${post.song.title}`
            : post.targetType === 'playlist'
              ? `created playlist ${post.playlist.title}`
              : post.targetType === 'playlist_update'
                ? `added ${post.song.title} to ${post.playlist.title}`
                : `shared a lyric from ${post.song.title}`;
        items.push({
          text: `${post.persona.display_name} ${verb}`,
          time: formatRelativeTime(post.timestamp)
        });
      }
    }
    return items.slice(0, 8);
  }

  function renderPostHtml(post, localBookmarks) {
    const p = post.persona;
    const isOwnPersona = p.user_id === state.user.id;
    const bookmarked = feedUi.reactionsSupported ? post.bookmarked : localBookmarks.has(post.postKey);
    const timeLabel = formatRelativeTime(post.timestamp);

    const typeLabels = {
      song: 'Song',
      playlist: 'Playlist',
      playlist_update: 'Playlist Update',
      lyric: 'Lyric'
    };

    const avatarHtml = p.avatar_url
      ? `<img src="${escapeHtml(p.avatar_url)}" alt="${escapeHtml(p.display_name)}" class="feed-post-avatar">`
      : `<div class="feed-post-avatar art-placeholder">${iconSvg('user')}</div>`;

    let bodyHtml = '';

    if (post.targetType === 'song') {
      const s = post.song;
      const caption = (post.note?.caption || '').trim();
      bodyHtml = `
        <div class="feed-song-media" data-open-post="${escapeHtml(post.postKey)}">
          ${
            s.artwork_url
              ? `<img src="${escapeHtml(s.artwork_url)}" alt="${escapeHtml(s.title)}" class="feed-song-artwork" loading="lazy">`
              : `<div class="feed-song-placeholder art-placeholder">${iconSvg('disc')}</div>`
          }
        </div>
        <div class="feed-song-meta">
          <div style="min-width:0;">
            <div class="feed-song-title">${escapeHtml(s.title)}</div>
            <div class="feed-song-artist">${escapeHtml(s.artist_name)}${s.album_title ? ` · ${escapeHtml(s.album_title)}` : ''}</div>
          </div>
          ${
            s.spotify_url
              ? `<a href="${escapeHtml(s.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm" title="View on Spotify">${iconSvg('external')} Spotify</a>`
              : ''
          }
        </div>
        ${caption ? `<p class="feed-caption">${escapeHtml(caption)}</p>` : ''}
      `;
    } else if (post.targetType === 'playlist') {
      const pl = post.playlist;
      bodyHtml = `
        <div class="feed-playlist-card" data-open-post="${escapeHtml(post.postKey)}">
          ${
            pl.coverUrl
              ? `<img src="${escapeHtml(pl.coverUrl)}" alt="${escapeHtml(pl.title)}" class="feed-playlist-cover" loading="lazy">`
              : `<div class="feed-playlist-cover art-placeholder">${iconSvg('list')}</div>`
          }
          <div class="feed-playlist-body">
            <div class="feed-playlist-kicker">Playlist · ${pl.songCount} ${pl.songCount === 1 ? 'song' : 'songs'}</div>
            <div class="feed-playlist-title">${escapeHtml(pl.title)}</div>
            ${pl.description ? `<p class="feed-caption" style="color:var(--text-secondary);">${escapeHtml(pl.description)}</p>` : ''}
          </div>
        </div>
      `;
    } else if (post.targetType === 'playlist_update') {
      const s = post.song;
      const pl = post.playlist;
      bodyHtml = `
        <div class="feed-update-card">
          ${
            s.artwork_url
              ? `<img src="${escapeHtml(s.artwork_url)}" alt="${escapeHtml(s.title)}" class="feed-update-art" loading="lazy">`
              : `<div class="feed-update-art art-placeholder">${iconSvg('disc')}</div>`
          }
          <div class="feed-update-info">
            <div class="row-item-title">${escapeHtml(s.title)}</div>
            <div class="row-item-sub">${escapeHtml(s.artist_name)}</div>
            <button type="button" class="feed-update-dest" data-open-post="${escapeHtml(post.postKey)}">
              ${iconSvg('list')} Added to ${escapeHtml(pl.title)}
            </button>
          </div>
        </div>
      `;
    } else if (post.targetType === 'lyric') {
      const s = post.song;
      const note = post.note;
      bodyHtml = `
        <div class="feed-lyric-card">
          <div class="feed-lyric-quote-area">
            <blockquote class="feed-lyric-quote">&ldquo;${escapeHtml(note.quote)}&rdquo;</blockquote>
          </div>
          <div class="feed-lyric-footer" data-open-post="${escapeHtml(post.postKey)}">
            ${
              s.artwork_url
                ? `<img src="${escapeHtml(s.artwork_url)}" alt="${escapeHtml(s.title)}" class="feed-lyric-thumb" loading="lazy">`
                : `<div class="feed-lyric-thumb art-placeholder">${iconSvg('disc')}</div>`
            }
            <div style="min-width:0;flex:1;">
              <div class="row-item-title">${escapeHtml(s.title)}</div>
              <div class="row-item-sub">${escapeHtml(s.artist_name)}</div>
            </div>
            ${iconSvg('chevronRight')}
          </div>
        </div>
        ${note.caption ? `<p class="feed-caption">${escapeHtml(note.caption)}</p>` : ''}
      `;
    }

    const commentsExpanded = feedUi.openComments.has(post.postKey);
    const commentCount = post.comments?.length || 0;
    const openLabel =
      post.targetType === 'playlist' || post.targetType === 'playlist_update'
        ? 'Open playlist'
        : 'Open song';

    return `
      <article class="feed-post" id="${escapeHtml(post.postKey)}" data-post-key="${escapeHtml(post.postKey)}">
        <header class="feed-post-head">
          <button type="button" class="feed-post-author" data-view-persona="${escapeHtml(p.id)}" title="View persona">
            ${avatarHtml}
            <div class="feed-post-author-meta">
              <div class="feed-post-name">
                <span>${escapeHtml(p.display_name)}</span>
                ${!p.is_public ? `<span title="Private persona">${iconSvg('lock')}</span>` : ''}
              </div>
              <div class="feed-post-handle-row">
                <span>@${escapeHtml(p.username)}</span>
                <span>·</span>
                <time datetime="${escapeHtml(post.timestamp)}">${escapeHtml(timeLabel)}</time>
              </div>
            </div>
          </button>
          <span class="feed-post-type-tag">${typeLabels[post.targetType]}</span>
        </header>

        ${bodyHtml}

        <div class="feed-actions">
          <div class="feed-actions-left">
            <button type="button" class="feed-action-btn ${post.liked ? 'active' : ''}" data-like-post="${escapeHtml(post.postKey)}" aria-pressed="${post.liked}">
              ${iconSvg(post.liked ? 'heartFilled' : 'heart')}
              <span>${post.likeCount > 0 ? post.likeCount : 'Like'}</span>
            </button>
            <button type="button" class="feed-action-btn ${bookmarked ? 'active' : ''}" data-bookmark-post="${escapeHtml(post.postKey)}" aria-pressed="${bookmarked}" aria-label="Bookmark">
              ${iconSvg(bookmarked ? 'bookmarkFilled' : 'bookmark')}
            </button>
            <button type="button" class="feed-action-btn ${commentsExpanded ? 'active' : ''}" data-comment-toggle="${escapeHtml(post.postKey)}" aria-label="Comments">
              ${iconSvg('messageCircle')}
              ${commentCount > 0 ? `<span>${commentCount}</span>` : ''}
            </button>
            <button type="button" class="feed-action-btn" data-share-post="${escapeHtml(post.postKey)}" aria-label="Share post">
              ${iconSvg('share')}
            </button>
          </div>

          <button type="button" class="btn btn-sm" data-open-post="${escapeHtml(post.postKey)}">
            ${openLabel}
          </button>
        </div>

        ${
          commentsExpanded
            ? `
            <div class="feed-comments-box">
              ${
                commentCount
                  ? post.comments
                      .map(
                        (c) => `
                    <div class="feed-comment-row">
                      <div>
                        <strong>${escapeHtml(c.persona.display_name)}</strong>
                        <span style="color:var(--text-secondary);">@${escapeHtml(c.persona.username)}</span>
                        <span style="margin-left:6px;">${escapeHtml(c.body)}</span>
                      </div>
                      ${
                        c.user_id === state.user.id
                          ? `<button type="button" class="hint" data-del-comment="${escapeHtml(c.id)}" title="Delete comment" aria-label="Delete comment">${iconSvg('close')}</button>`
                          : ''
                      }
                    </div>
                  `
                      )
                      .join('')
                  : `<div class="hint">${feedUi.commentsSupported ? 'No comments yet. Add a note below.' : 'Run supabase/feed_migration.sql in Supabase to enable persisted comments.'}</div>`
              }
              ${
                feedUi.commentsSupported && (isOwnPersona || p.is_public)
                  ? `
                  <form class="feed-comment-form" data-comment-form="${escapeHtml(post.postKey)}">
                    <input class="input" maxlength="600" placeholder="Comment as ${escapeHtml(state.activePersona?.display_name || 'your persona')}..." required>
                    <button type="submit" class="btn btn-sm btn-primary">Post</button>
                  </form>
                  `
                  : ''
              }
            </div>
            `
            : ''
        }
      </article>
    `;
  }

  function renderStream(main) {
    const streamEl = main.querySelector('#feed-stream-mount');
    if (!streamEl) return;

    const filtered = getFilteredPosts();
    const localBookmarks = readLocalBookmarks();

    if (!filtered.length) {
      const msg = feedUi.posts.length
        ? 'No posts match your current filter or search.'
        : 'Your feed is quiet. Add a song, create a playlist, or share a lyric to start your archive stream.';

      streamEl.innerHTML = `
        <div class="empty-state" style="margin-top:28px;">
          ${iconSvg('disc')}
          <div style="font-weight:600;color:var(--text);">${feedUi.posts.length ? 'Nothing matching here' : 'Start your music feed'}</div>
          <div>${escapeHtml(msg)}</div>
          ${
            !feedUi.posts.length
              ? `<button type="button" class="btn btn-primary btn-sm" id="empty-add-song">${iconSvg('plus')} Add First Song</button>`
              : `<button type="button" class="btn btn-sm" id="empty-reset-filter">Reset Filters</button>`
          }
        </div>
      `;

      streamEl.querySelector('#empty-add-song')?.addEventListener('click', () => {
        openAddSongModal(state, actions);
      });
      streamEl.querySelector('#empty-reset-filter')?.addEventListener('click', () => {
        feedUi.filter = 'all';
        feedUi.searchQuery = '';
        render(main);
      });
      return;
    }

    streamEl.innerHTML = filtered.map((post) => renderPostHtml(post, localBookmarks)).join('');
    bindStreamEvents(streamEl, main);
  }

  function bindStreamEvents(streamEl, main) {
    const postByKey = new Map(feedUi.posts.map((p) => [p.postKey, p]));

    // Open song or playlist
    streamEl.querySelectorAll('[data-open-post]').forEach((el) => {
      el.addEventListener('click', async () => {
        const post = postByKey.get(el.dataset.openPost);
        if (!post) return;
        const isOwn = post.persona.user_id === state.user.id;

        if (isOwn && (post.targetType === 'song' || post.targetType === 'lyric')) {
          if (state.activePersona?.id !== post.persona.id) {
            await actions.switchPersona(post.persona.id);
          }
          const song = state.songs.find((s) => s.id === post.song.id) || post.song;
          openSongNoteModal(
            song,
            state.notesMap.get(song.id) || post.note,
            post.targetType === 'lyric' ? 'quote' : 'caption',
            state,
            actions
          );
          return;
        }

        if (isOwn && (post.targetType === 'playlist' || post.targetType === 'playlist_update')) {
          if (state.activePersona?.id !== post.persona.id) {
            await actions.switchPersona(post.persona.id);
          }
          callbacks.openPlaylist(post.playlist.id);
          return;
        }

        openFeedPreviewModal(post);
      });
    });

    // View persona
    streamEl.querySelectorAll('[data-view-persona]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const post = feedUi.posts.find((item) => item.persona.id === btn.dataset.viewPersona);
        const persona = post?.persona;
        if (!persona) return;
        if (persona.is_public) {
          window.open(`/u/${encodeURIComponent(persona.username)}`, '_blank', 'noopener,noreferrer');
          return;
        }
        if (persona.user_id === state.user.id) {
          if (state.activePersona?.id !== persona.id) {
            await actions.switchPersona(persona.id);
          }
          callbacks.openPersonaTab();
        }
      });
    });

    // Like post
    streamEl.querySelectorAll('[data-like-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const post = postByKey.get(btn.dataset.likePost);
        if (!post) return;

        if (feedUi.reactionsSupported) {
          try {
            const next = await state.data.toggleFeedReaction(
              state.user.id,
              state.activePersona?.id,
              post.targetType,
              post.targetId,
              'like',
              post.liked
            );
            post.liked = next;
            post.likeCount = Math.max(0, post.likeCount + (next ? 1 : -1));
            renderStream(main);
          } catch (err) {
            showToast(err.message || 'Could not update like.', true);
          }
          return;
        }

        // Fallback if feed_reactions migration not yet applied: sync song favorites for own songs
        if (post.targetType === 'song' && post.persona.user_id === state.user.id) {
          await actions.toggleFavorite(post.song.id);
          post.liked = !post.liked;
          post.likeCount = post.liked ? 1 : 0;
          renderStream(main);
        } else {
          showToast('Run supabase/feed_migration.sql to persist likes across all post types.');
        }
      });
    });

    // Bookmark post
    streamEl.querySelectorAll('[data-bookmark-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const post = postByKey.get(btn.dataset.bookmarkPost);
        if (!post) return;

        if (feedUi.reactionsSupported) {
          try {
            const next = await state.data.toggleFeedReaction(
              state.user.id,
              state.activePersona?.id,
              post.targetType,
              post.targetId,
              'bookmark',
              post.bookmarked
            );
            post.bookmarked = next;
            renderStream(main);
            showToast(next ? 'Saved to bookmarks.' : 'Removed bookmark.');
          } catch (err) {
            showToast(err.message || 'Could not update bookmark.', true);
          }
          return;
        }

        const local = readLocalBookmarks();
        if (local.has(post.postKey)) {
          local.delete(post.postKey);
          showToast('Removed bookmark.');
        } else {
          local.add(post.postKey);
          showToast('Saved to bookmarks.');
        }
        writeLocalBookmarks(local);
        renderStream(main);
      });
    });

    // Toggle comments
    streamEl.querySelectorAll('[data-comment-toggle]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const key = btn.dataset.commentToggle;
        if (feedUi.openComments.has(key)) feedUi.openComments.delete(key);
        else feedUi.openComments.add(key);
        renderStream(main);
      });
    });

    // Submit comment
    streamEl.querySelectorAll('[data-comment-form]').forEach((form) => {
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        const post = postByKey.get(form.dataset.commentForm);
        const input = form.querySelector('input');
        const text = input.value.trim();
        if (!post || !text || !state.activePersona) return;

        const btn = form.querySelector('button[type="submit"]');
        btn.disabled = true;
        try {
          const inserted = await state.data.addFeedComment(
            state.user.id,
            state.activePersona.id,
            post.targetType,
            post.targetId,
            text
          );
          post.comments.push({ ...inserted, persona: state.activePersona });
          renderStream(main);
        } catch (err) {
          showToast(err.message || 'Could not post comment.', true);
          btn.disabled = false;
        }
      });
    });

    // Delete comment
    streamEl.querySelectorAll('[data-del-comment]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const commentId = btn.dataset.delComment;
        try {
          await state.data.deleteFeedComment(commentId);
          for (const post of feedUi.posts) {
            post.comments = (post.comments || []).filter((c) => c.id !== commentId);
          }
          renderStream(main);
        } catch (err) {
          showToast(err.message || 'Could not delete comment.', true);
        }
      });
    });

    // Share or copy post link
    streamEl.querySelectorAll('[data-share-post]').forEach((btn) => {
      btn.addEventListener('click', async () => {
        const post = postByKey.get(btn.dataset.sharePost);
        if (!post) return;
        if (!post.persona.is_public) {
          showToast('This persona is private. Set it to Public in PERSONA to share links.');
          return;
        }
        const url = `${window.location.origin}/u/${encodeURIComponent(post.persona.username)}#${encodeURIComponent(post.postKey)}`;
        if (navigator.share) {
          try {
            await navigator.share({
              title: `${post.persona.display_name} on SONG4ARES`,
              url
            });
            return;
          } catch {
            // fall through to clipboard
          }
        }
        await navigator.clipboard?.writeText(url);
        showToast('Post link copied to clipboard.');
      });
    });
  }

  function render(main) {
    const p = state.activePersona;
    const notifications = buildNotifications();

    main.innerHTML = `
      <div class="feed-shell">
        <header class="feed-header">
          <div class="feed-header-top">
            <div>
              <div class="feed-brand-kicker">SONG4ARES</div>
              <h1 class="feed-title">Your feed.</h1>
            </div>

            <div class="feed-header-actions">
              <button type="button" class="btn btn-icon" id="feed-search-toggle" aria-label="Search feed" aria-expanded="${feedUi.searchOpen}">
                ${iconSvg('search')}
              </button>
              <button type="button" class="btn btn-icon" id="feed-notif-toggle" aria-label="Notifications" aria-expanded="${feedUi.notifOpen}">
                ${iconSvg('bell')}
              </button>
              <button type="button" class="feed-avatar-btn" id="feed-persona-shortcut" title="${escapeHtml(p?.display_name || 'Switch Persona')}" aria-label="Active persona shortcut">
                ${
                  p?.avatar_url
                    ? `<img src="${escapeHtml(p.avatar_url)}" alt="${escapeHtml(p.display_name)}">`
                    : iconSvg('user')
                }
              </button>

              ${
                feedUi.notifOpen
                  ? `
                  <div class="feed-notif-popover" role="region" aria-label="Recent activity">
                    <div style="display:flex;justify-content:space-between;align-items:center;">
                      <strong style="font-size:13px;">Recent Activity</strong>
                      <button type="button" class="hint" id="feed-notif-close" aria-label="Close notifications">${iconSvg('close')}</button>
                    </div>
                    ${
                      notifications.length
                        ? notifications
                            .map(
                              (n) => `
                            <div class="feed-notif-item">
                              <div>${escapeHtml(n.text)}</div>
                              <div class="hint" style="font-size:11px;margin-top:2px;">${escapeHtml(n.time)}</div>
                            </div>
                          `
                            )
                            .join('')
                        : `<div class="hint">No new activity yet.</div>`
                    }
                  </div>
                  `
                  : ''
              }
            </div>
          </div>

          ${
            feedUi.searchOpen
              ? `
              <div class="feed-search-bar">
                <div class="toolbar-search">
                  ${iconSvg('search')}
                  <input id="feed-search-input" class="input" value="${escapeHtml(feedUi.searchQuery)}" placeholder="Search songs, artists, playlists, lyrics, or personas...">
                </div>
                ${feedUi.searchQuery ? `<button type="button" class="btn btn-sm" id="feed-search-clear">Clear</button>` : ''}
              </div>
              `
              : ''
          }
        </header>

        <div class="feed-filters-bar">
          <div class="feed-filter-pills" role="tablist" aria-label="Feed filters">
            <button type="button" class="feed-filter-pill ${feedUi.filter === 'all' ? 'active' : ''}" data-feed-filter="all">ALL</button>
            <button type="button" class="feed-filter-pill ${feedUi.filter === 'songs' ? 'active' : ''}" data-feed-filter="songs">SONGS</button>
            <button type="button" class="feed-filter-pill ${feedUi.filter === 'playlists' ? 'active' : ''}" data-feed-filter="playlists">PLAYLISTS</button>
            <button type="button" class="feed-filter-pill ${feedUi.filter === 'lyrics' ? 'active' : ''}" data-feed-filter="lyrics">LYRICS</button>
          </div>
          <span class="hint" style="font-size:11px;white-space:nowrap;">${escapeHtml(p?.display_name || '')}</span>
        </div>

        <section id="feed-stream-mount" class="feed-stream">
          ${!feedUi.loaded ? '<div class="empty-state" style="margin-top:24px;"><div>Loading activity feed...</div></div>' : ''}
        </section>
      </div>

      <div class="feed-fab-wrap">
        ${
          feedUi.fabOpen
            ? `
            <div class="feed-fab-menu" role="menu" aria-label="Create post actions">
              <button type="button" class="feed-fab-item" data-fab-action="song" role="menuitem">${iconSvg('disc')} ADD A SONG</button>
              <button type="button" class="feed-fab-item" data-fab-action="playlist" role="menuitem">${iconSvg('list')} CREATE A PLAYLIST</button>
              <button type="button" class="feed-fab-item" data-fab-action="lyric" role="menuitem">${iconSvg('quote')} SHARE A LYRIC</button>
            </div>
            `
            : ''
        }
        <button type="button" class="feed-fab-btn" id="feed-fab-toggle" aria-expanded="${feedUi.fabOpen}" aria-label="Create">
          ${iconSvg(feedUi.fabOpen ? 'close' : 'plus')}
          <span>CREATE</span>
        </button>
      </div>
    `;

    main.querySelector('#feed-search-toggle')?.addEventListener('click', () => {
      feedUi.searchOpen = !feedUi.searchOpen;
      feedUi.notifOpen = false;
      render(main);
      if (feedUi.searchOpen) {
        main.querySelector('#feed-search-input')?.focus();
      }
    });

    main.querySelector('#feed-search-input')?.addEventListener('input', (e) => {
      feedUi.searchQuery = e.target.value;
      renderStream(main);
    });

    main.querySelector('#feed-search-clear')?.addEventListener('click', () => {
      feedUi.searchQuery = '';
      render(main);
    });

    main.querySelector('#feed-notif-toggle')?.addEventListener('click', () => {
      feedUi.notifOpen = !feedUi.notifOpen;
      render(main);
    });

    main.querySelector('#feed-notif-close')?.addEventListener('click', () => {
      feedUi.notifOpen = false;
      render(main);
    });

    main.querySelector('#feed-persona-shortcut')?.addEventListener('click', () => {
      openPersonaSwitcherModal(state, actions);
    });

    main.querySelectorAll('[data-feed-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        feedUi.filter = btn.dataset.feedFilter;
        main.querySelectorAll('[data-feed-filter]').forEach((b) => {
          b.classList.toggle('active', b.dataset.feedFilter === feedUi.filter);
        });
        renderStream(main);
      });
    });

    main.querySelector('#feed-fab-toggle')?.addEventListener('click', () => {
      feedUi.fabOpen = !feedUi.fabOpen;
      render(main);
    });

    main.querySelectorAll('[data-fab-action]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const act = btn.dataset.fabAction;
        feedUi.fabOpen = false;
        render(main);
        if (act === 'song') openAddSongModal(state, actions);
        else if (act === 'playlist') openPlaylistEditorModal(null, state, actions);
        else if (act === 'lyric') openShareLyricModal(state, actions);
      });
    });

    if (feedUi.loaded) {
      renderStream(main);
    }
  }

  async function refreshAndRender(main) {
    render(main);
    try {
      const result = await state.data.loadActivityFeed(state.user.id);
      feedUi.posts = result.posts;
      feedUi.reactionsSupported = result.reactionsSupported;
      feedUi.commentsSupported = result.commentsSupported;
      feedUi.loaded = true;
      if (state.activeTab === 'home') {
        renderStream(main);
      }
    } catch (err) {
      feedUi.loaded = true;
      const streamEl = main.querySelector('#feed-stream-mount');
      if (streamEl) {
        streamEl.innerHTML = `<div class="alert alert-error" style="margin-top:20px;">${escapeHtml(err.message || 'Could not load activity feed.')}</div>`;
      }
    }
  }

  return {
    invalidate() {
      feedUi.loaded = false;
    },
    render(main) {
      if (!feedUi.loaded) {
        refreshAndRender(main);
      } else {
        render(main);
      }
    },
    refresh(main) {
      return refreshAndRender(main);
    }
  };
}
