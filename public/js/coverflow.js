import { iconSvg } from './icons.js';
import { escapeHtml } from './supabase-client.js';

/**
 * Interactive Cover Flow carousel for playlists or album artwork.
 * Supports click, swipe gestures, prev/next buttons, and keyboard arrows.
 */
export function mountCoverFlow(container, items, options = {}) {
  if (!container) return null;
  const onSelect = options.onSelect || (() => {});
  const emptyText = options.emptyText || 'No covers to display yet.';

  if (!items || !items.length) {
    container.innerHTML = `
      <div class="empty-state">
        ${iconSvg('disc')}
        <div>${escapeHtml(emptyText)}</div>
      </div>
    `;
    return { setItems: () => {} };
  }

  let activeIndex = Math.min(Math.max(0, options.initialIndex || 0), items.length - 1);

  container.innerHTML = `
    <div class="coverflow-section">
      <div class="coverflow-stage" tabindex="0" role="region" aria-label="Cover Flow browser">
        <div class="coverflow-track" data-cf-track></div>
      </div>
      <div class="coverflow-controls">
        <button type="button" class="btn btn-icon" data-cf-prev aria-label="Previous cover">${iconSvg('chevronLeft')}</button>
        <div class="coverflow-meta">
          <div class="coverflow-title" data-cf-title></div>
          <div class="coverflow-sub" data-cf-sub></div>
        </div>
        <button type="button" class="btn btn-icon" data-cf-next aria-label="Next cover">${iconSvg('chevronRight')}</button>
      </div>
    </div>
  `;

  const stage = container.querySelector('.coverflow-stage');
  const track = container.querySelector('[data-cf-track]');
  const titleEl = container.querySelector('[data-cf-title]');
  const subEl = container.querySelector('[data-cf-sub]');
  const prevBtn = container.querySelector('[data-cf-prev]');
  const nextBtn = container.querySelector('[data-cf-next]');

  // Build cover elements once so transitions stay silky smooth
  const cardEls = items.map((item, idx) => {
    const el = document.createElement('div');
    el.className = 'coverflow-item';
    el.dataset.idx = String(idx);
    el.innerHTML = item.artworkUrl
      ? `<img src="${escapeHtml(item.artworkUrl)}" alt="${escapeHtml(item.title)}" loading="lazy">`
      : `<div class="art-placeholder">${iconSvg('disc')}</div>`;

    el.addEventListener('click', () => {
      if (activeIndex === idx) {
        onSelect(item, idx);
      } else {
        setIndex(idx);
      }
    });
    track.appendChild(el);
    return el;
  });

  function updateLayout() {
    const compact = window.innerWidth < 600;
    const spacing = compact ? 92 : 128;

    cardEls.forEach((el, idx) => {
      const offset = idx - activeIndex;
      const abs = Math.abs(offset);

      if (abs > 4) {
        el.style.opacity = '0';
        el.style.pointerEvents = 'none';
        el.style.transform = `translateX(${offset * spacing}px) translateZ(-260px) scale(0.55)`;
        el.style.zIndex = '0';
        el.classList.remove('active');
        return;
      }

      el.style.pointerEvents = 'auto';
      if (offset === 0) {
        el.style.transform = 'translateX(0px) translateZ(90px) rotateY(0deg) scale(1)';
        el.style.opacity = '1';
        el.style.filter = 'none';
        el.style.zIndex = '20';
        el.classList.add('active');
      } else {
        const dir = offset < 0 ? -1 : 1;
        const x = dir * (spacing * 0.85 + (abs - 1) * (spacing * 0.56));
        const z = -60 - (abs - 1) * 48;
        const rot = dir * -46;
        const scale = Math.max(0.65, 0.84 - (abs - 1) * 0.08);
        el.style.transform = `translateX(${x}px) translateZ(${z}px) rotateY(${rot}deg) scale(${scale})`;
        el.style.opacity = String(Math.max(0.28, 0.9 - abs * 0.18));
        el.style.filter = 'brightness(0.96)';
        el.style.zIndex = String(15 - abs);
        el.classList.remove('active');
      }
    });

    const active = items[activeIndex];
    titleEl.textContent = active?.title || '';
    subEl.textContent = active?.subtitle || '';
    prevBtn.disabled = activeIndex === 0;
    nextBtn.disabled = activeIndex === items.length - 1;
  }

  function setIndex(nextIdx) {
    const clamped = Math.min(Math.max(0, nextIdx), items.length - 1);
    if (clamped === activeIndex && cardEls[clamped].classList.contains('active')) return;
    activeIndex = clamped;
    updateLayout();
  }

  prevBtn.addEventListener('click', () => setIndex(activeIndex - 1));
  nextBtn.addEventListener('click', () => setIndex(activeIndex + 1));

  stage.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      setIndex(activeIndex - 1);
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      setIndex(activeIndex + 1);
    } else if (e.key === 'Enter') {
      e.preventDefault();
      onSelect(items[activeIndex], activeIndex);
    }
  });

  // Touch & pointer horizontal swipe support
  let startX = null;
  let startY = null;
  stage.addEventListener('pointerdown', (e) => {
    startX = e.clientX;
    startY = e.clientY;
  });

  stage.addEventListener('pointerup', (e) => {
    if (startX === null) return;
    const dx = e.clientX - startX;
    const dy = e.clientY - startY;
    startX = null;
    startY = null;
    if (Math.abs(dx) > 36 && Math.abs(dx) > Math.abs(dy)) {
      if (dx < 0) setIndex(activeIndex + 1);
      else setIndex(activeIndex - 1);
    }
  });

  window.addEventListener('resize', updateLayout);
  updateLayout();

  return {
    setIndex,
    destroy: () => window.removeEventListener('resize', updateLayout)
  };
}
