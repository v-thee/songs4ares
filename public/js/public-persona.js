import { iconSvg } from './icons.js';
import { escapeHtml, getSupabase, registerServiceWorker } from './supabase-client.js';
import { createDataService } from './data-service.js';
import { createIpodBrowser } from './ipod.js';
import { mountCoverFlow } from './coverflow.js';

registerServiceWorker();

function extractUsernameFromPath() {
  const parts = window.location.pathname.split('/').filter(Boolean);
  if (parts.length >= 2 && (parts[0] === 'u' || parts[0] === 'p')) {
    return decodeURIComponent(parts[1]).trim().toLowerCase();
  }
  const params = new URLSearchParams(window.location.search);
  return (params.get('u') || '').trim().toLowerCase();
}

async function initPublicPersona() {
  const main = document.getElementById('public-main');
  const username = extractUsernameFromPath();

  if (!username) {
    main.innerHTML = `<div class="empty-state">${iconSvg('user')}<div>No persona username specified.</div></div>`;
    return;
  }

  let supabaseRes;
  try {
    supabaseRes = await getSupabase();
  } catch (err) {
    main.innerHTML = `<div class="alert alert-error">${escapeHtml(err.message)}</div>`;
    return;
  }

  if (!supabaseRes.client) {
    main.innerHTML = `<div class="alert">Supabase is not configured on this deployment.</div>`;
    return;
  }

  const supabase = supabaseRes.client;
  const { data: persona, error } = await supabase
    .from('personas')
    .select('*')
    .ilike('username', username)
    .maybeSingle();

  if (error || !persona) {
    main.innerHTML = `
      <div class="empty-state" style="margin-top:40px;">
        ${iconSvg('lock')}
        <div style="font-weight:700;color:var(--text);">Persona Unavailable</div>
        <div>This persona either does not exist or is set to Private.</div>
        <a href="/" class="btn btn-sm" style="margin-top:6px;">Return to SONG4ARES</a>
      </div>
    `;
    return;
  }

  document.title = `${persona.display_name} (@${persona.username}) — SONG4ARES`;

  const dataService = createDataService(supabase);
  const collection = await dataService.loadPersonaCollection(persona.id);
  const { songs, notesMap, favoritesSet, playlists } = collection;
  const featuredSong = songs.find((s) => s.id === persona.featured_song_id) || songs[0] || null;
  const quotes = songs
    .map((s) => ({ song: s, note: notesMap.get(s.id) }))
    .filter((item) => (item.note?.quote || '').trim().length > 0);

  main.innerHTML = `
    <section class="persona-hero">
      <div class="persona-banner">
        ${persona.banner_url ? `<img src="${escapeHtml(persona.banner_url)}" alt="">` : ''}
      </div>
      <div class="persona-hero-body">
        <div class="persona-hero-id">
          ${
            persona.avatar_url
              ? `<img src="${escapeHtml(persona.avatar_url)}" alt="${escapeHtml(persona.display_name)}" class="persona-avatar-lg">`
              : `<div class="persona-avatar-lg art-placeholder">${iconSvg('user')}</div>`
          }
          <div class="persona-meta">
            <h2>${escapeHtml(persona.display_name)}</h2>
            <div class="persona-handle">@${escapeHtml(persona.username)}${persona.favorite_artist ? ` · Favorite Artist: ${escapeHtml(persona.favorite_artist)}` : ''}</div>
          </div>
        </div>
        <span class="badge">${iconSvg(persona.is_public ? 'globe' : 'lock')} ${persona.is_public ? 'Public Archive' : 'Private (Owner Preview)'}</span>
      </div>
      ${persona.bio ? `<div style="padding:0 22px 18px;font-size:14px;color:var(--text-secondary);">${escapeHtml(persona.bio)}</div>` : ''}
    </section>

    <section style="margin-bottom:28px;">
      <div class="section-header">
        <div>
          <h2 class="section-title">iPod Archive Navigator</h2>
          <p class="section-subtitle">Browse ${escapeHtml(persona.display_name)}'s collection with the Click Wheel.</p>
        </div>
      </div>
      <div id="pub-ipod-mount"></div>
    </section>

    <section style="margin-bottom:28px;">
      <div class="section-header">
        <div>
          <h2 class="section-title">Playlists Cover Flow</h2>
          <p class="section-subtitle">${playlists.length} curated playlists</p>
        </div>
      </div>
      <div id="pub-coverflow-mount"></div>
      <div id="pub-playlist-tracks" style="margin-top:16px;"></div>
    </section>

    ${
      featuredSong
        ? `
      <section class="card" style="margin-bottom:28px;">
        <div class="hint" style="margin-bottom:8px;">Featured Song</div>
        <div class="row-item" style="border:none;padding:0;">
          ${
            featuredSong.artwork_url
              ? `<img src="${escapeHtml(featuredSong.artwork_url)}" alt="" class="row-item-thumb" style="width:68px;height:68px;">`
              : `<div class="row-item-thumb art-placeholder" style="width:68px;height:68px;">${iconSvg('disc')}</div>`
          }
          <div class="row-item-info">
            <div class="row-item-title" style="font-size:16px;">${escapeHtml(featuredSong.title)}</div>
            <div class="row-item-sub">${escapeHtml(featuredSong.artist_name)} · ${escapeHtml(featuredSong.album_title || 'Single')}</div>
          </div>
          ${
            featuredSong.spotify_url
              ? `<a href="${escapeHtml(featuredSong.spotify_url)}" target="_blank" rel="noopener noreferrer" class="btn btn-sm">${iconSvg('external')} Spotify</a>`
              : ''
          }
        </div>
      </section>
      `
        : ''
    }

    ${
      quotes.length
        ? `
      <section style="margin-bottom:28px;">
        <div class="section-header">
          <h2 class="section-title">Favorite Quotes</h2>
        </div>
        <div class="grid-2">
          ${quotes
            .map(
              ({ song, note }) => `
            <div class="quote-card">
              <p class="quote-text">"${escapeHtml(note.quote)}"</p>
              <div class="quote-meta">${escapeHtml(song.title)} — ${escapeHtml(song.artist_name)}</div>
            </div>
          `
            )
            .join('')}
        </div>
      </section>
      `
        : ''
    }
  `;

  createIpodBrowser(main.querySelector('#pub-ipod-mount'), {
    songs,
    playlists,
    notesMap,
    favoritesSet,
    editable: false
  });

  const cfItems = playlists.map((pl) => ({
    id: pl.id,
    title: pl.title,
    subtitle: `${pl.songs.length} songs${pl.description ? ` · ${pl.description}` : ''}`,
    artworkUrl: pl.cover_url || pl.songs?.[0]?.artwork_url || null,
    playlist: pl
  }));

  const tracksEl = main.querySelector('#pub-playlist-tracks');
  mountCoverFlow(main.querySelector('#pub-coverflow-mount'), cfItems, {
    emptyText: 'No playlists in this persona yet.',
    onSelect: (item) => {
      const pl = item.playlist;
      tracksEl.innerHTML = `
        <div class="card">
          <h3 style="margin:0 0 10px;">${escapeHtml(pl.title)}</h3>
          ${
            pl.songs.length
              ? `<div class="row-list">
                  ${pl.songs
                    .map(
                      (s, i) => `
                    <div class="row-item">
                      <span class="hint" style="width:20px;text-align:center;">${i + 1}</span>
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
                    .join('')}
                </div>`
              : `<div class="hint">This playlist has no tracks yet.</div>`
          }
        </div>
      `;
    }
  });
}

initPublicPersona();
