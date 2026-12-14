(() => {
  'use strict';

  const CACHE_TTL_MS = 60_000;
  const grid = document.getElementById('projects-grid');
  const cache = new Map();
  let latestRequest = 0;
  let currentMessages = {};

  if (!grid) return;

  function escapeHtml(value) {
    return String(value ?? '').replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function safeExternalUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, window.location.origin);
      if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function safeMediaUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return null;
    try {
      const url = new URL(value, window.location.origin);
      if (url.origin !== window.location.origin || !url.pathname.startsWith('/media/projects/')) return null;
      return url.href;
    } catch {
      return null;
    }
  }

  function stateMessage(message, busy = false) {
    grid.setAttribute('aria-busy', String(busy));
    grid.innerHTML = `<p class="projects-state" role="status">${escapeHtml(message)}</p>`;
  }

  function themeFor(slug) {
    if (slug === 'sar') return 'art-sar';
    if (slug === 'sav') return 'art-sav';
    if (slug === 'vem-de-la') return 'art-vem';
    return 'art-default';
  }

  function projectCard(project, messages) {
    const title = typeof project.title === 'string' && project.title.trim() ? project.title.trim() : String(project.slug || '');
    const description = typeof project.description === 'string' ? project.description.trim() : '';
    const type = typeof project.type === 'string' ? project.type.trim() : '';
    const categoryLabel = project.category === 'client' ? messages.projectClient : project.category === 'own' ? messages.projectOwn : '';
    const images = (Array.isArray(project.images) ? project.images : []).filter((image) => safeMediaUrl(image?.url))
      .sort((a, b) => (Number(a.display_order) || 0) - (Number(b.display_order) || 0) || (Number(a.id) || 0) - (Number(b.id) || 0));
    const coverIndex = images.findIndex((image) => image.key === project.cover_image);
    const activeIndex = coverIndex >= 0 ? coverIndex : 0;
    const active = images[activeIndex];
    const imageAlt = (image, index) => image.alt_text?.trim() || `${title} ${index + 1}`;
    const visualizer = images.length === 0
      ? `<div class="project-placeholder" role="img" aria-label="${escapeHtml(`${title} \u2014 ${messages.projectImageUnavailable}`)}"><strong>${escapeHtml(title)}</strong><span class="art-tag">${escapeHtml(messages.projectImageUnavailable)}</span></div>`
      : images.length === 1
        ? `<img class="project-image" src="${escapeHtml(active.url)}" alt="${escapeHtml(imageAlt(active, 0))}" data-fallback-title="${escapeHtml(title)}" loading="lazy" decoding="async">`
        : `<div class="project-carousel" data-carousel data-title="${escapeHtml(title)}" data-index="${activeIndex}">
            <div class="carousel-stage" data-carousel-stage>
              <img class="project-image carousel-main" src="${escapeHtml(active.url)}" alt="${escapeHtml(imageAlt(active, activeIndex))}" data-fallback-title="${escapeHtml(title)}" decoding="async" data-main-image role="button" tabindex="0" aria-label="${escapeHtml(messages.galleryExpand)}">
              <button type="button" class="carousel-expand" data-expand aria-label="${escapeHtml(messages.galleryExpand)}">\u2922</button>
              <button type="button" class="carousel-arrow carousel-prev" data-step="-1" aria-label="${escapeHtml(messages.galleryPrevious)}">\u2039</button>
              <button type="button" class="carousel-arrow carousel-next" data-step="1" aria-label="${escapeHtml(messages.galleryNext)}">\u203a</button>
              <span class="carousel-count" aria-live="polite" data-count>${activeIndex + 1} / ${images.length}</span>
            </div>
            <div class="carousel-thumbs" role="group" aria-label="${escapeHtml(messages.galleryThumbnails)}">${images.map((image, index) => `<button type="button" class="carousel-thumb${index === activeIndex ? ' active' : ''}" data-thumb="${index}" aria-label="${escapeHtml(messages.galleryImage)} ${index + 1}" aria-pressed="${index === activeIndex}" tabindex="${index === activeIndex ? '0' : '-1'}"><img src="${escapeHtml(image.url)}" alt="" loading="lazy" decoding="async"></button>`).join('')}</div>
            <span hidden data-gallery-data="${escapeHtml(JSON.stringify(images.map((image, index) => ({ url: image.url, alt: imageAlt(image, index) }))))}"></span>
          </div>`;
    const technologies = Array.isArray(project.technologies) ? project.technologies.filter((x) => typeof x === 'string' && x.trim()) : [];
    const externalUrl = safeExternalUrl(project.live_url) || safeExternalUrl(project.repository_url);
    const categoryMarkup = `${type ? `<span class="project-category">${escapeHtml(type)}</span>` : ''}${categoryLabel ? `<span class="project-kind">${escapeHtml(categoryLabel)}</span>` : ''}`;
    const linkMarkup = externalUrl ? `<a class="project-external text-link" href="${escapeHtml(externalUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(messages.projectLink)} <span class="i-arrow" aria-hidden="true"></span></a>` : '';
    return `<article class="project-card"><div class="project-art ${themeFor(project.slug)}">${visualizer}</div><div class="project-details"><div>${categoryMarkup ? `<div class="project-meta">${categoryMarkup}</div>` : ''}<h3>${escapeHtml(title)}</h3>${description ? `<p>${escapeHtml(description)}</p>` : ''}</div>${technologies.length ? `<span class="tags">${technologies.map(escapeHtml).join(' &nbsp;' + String.fromCharCode(183) + '&nbsp; ')}</span>` : ''}${linkMarkup}</div></article>`;
  }

  function renderProjects(projects, messages, notice = '') {
    grid.setAttribute('aria-busy', 'false');
    if (!projects.length) {
      grid.innerHTML = `<p class="projects-state" role="status">${escapeHtml(messages.projectsEmpty)}</p>`;
      return;
    }
    grid.innerHTML = projects.map((project) => projectCard(project, messages)).join('')
      + (notice ? `<p class="projects-notice" role="status">${escapeHtml(notice)}</p>` : '');
    grid.querySelectorAll('[data-carousel]').forEach((carousel) => setGallery(carousel, Number(carousel.dataset.index)));
  }

  async function requestProjects(language) {
    const response = await fetch(`/api/projects?lang=${encodeURIComponent(language)}`, {
      method: 'GET',
      headers: { Accept: 'application/json' },
      cache: 'no-store',
    });
    if (!response.ok) throw new Error(`Projects API returned HTTP ${response.status}.`);
    const payload = await response.json();
    if (!payload || payload.language !== language || !Array.isArray(payload.projects)) {
      throw new Error('Projects API response has an invalid shape.');
    }
    return payload.projects;
  }

  function loadPublicProjects(language, messages) {
    if (!['es', 'pt', 'en'].includes(language)) return Promise.resolve();
    currentMessages = messages;
    const requestId = ++latestRequest;
    const cached = cache.get(language);
    if (cached?.data && cached.expiresAt > Date.now()) {
      renderProjects(cached.data, messages);
      return Promise.resolve(cached.data);
    }

    if (cached?.data) renderProjects(cached.data, messages, messages.projectsRefreshing);
    else stateMessage(messages.projectsLoading, true);

    let entry = cached || { data: null, expiresAt: 0, pending: null };
    if (!entry.pending) {
      entry.pending = requestProjects(language);
      cache.set(language, entry);
      entry.pending.then((projects) => {
        entry.data = projects;
        entry.expiresAt = Date.now() + CACHE_TTL_MS;
        entry.pending = null;
      }, () => {
        entry.pending = null;
        entry.expiresAt = 0;
      });
    }

    return entry.pending.then((projects) => {
      if (requestId === latestRequest) renderProjects(projects, messages);
      return projects;
    }).catch(() => {
      if (requestId === latestRequest) {
        if (entry.data) renderProjects(entry.data, messages, messages.projectsStale);
        else stateMessage(messages.projectsError, false);
      }
      return null;
    });
  }

  const lightbox = document.createElement('dialog');
  lightbox.className = 'gallery-lightbox';
  lightbox.setAttribute('aria-label', '');
  lightbox.innerHTML = '<button type="button" class="lightbox-close" data-lightbox-close></button><button type="button" class="lightbox-arrow" data-lightbox-step="-1"></button><img class="lightbox-image" alt=""><button type="button" class="lightbox-arrow" data-lightbox-step="1"></button><span class="lightbox-count"></span>';
  document.body.append(lightbox);
  let lightboxImages = [], lightboxIndex = 0, lightboxReturn = null, lightboxCarousel = null;
  function setGallery(carousel, index) {
    const data = JSON.parse(carousel.querySelector('[data-gallery-data]').getAttribute('data-gallery-data'));
    index = (index + data.length) % data.length;
    carousel.dataset.index = String(index);
    const main = carousel.querySelector('[data-main-image]');
    main.src = data[index].url; main.alt = data[index].alt;
    carousel.querySelector('[data-count]').textContent = `${index + 1} / ${data.length}`;
    carousel.querySelectorAll('[data-thumb]').forEach((thumb, i) => { const active = i === index; thumb.classList.toggle('active', active); thumb.setAttribute('aria-pressed', String(active)); thumb.tabIndex = active ? 0 : -1; });
    for (const neighbor of [(index + 1) % data.length]) { const img = new Image(); img.src = data[neighbor].url; }
    return data;
  }
  function showLightbox(carousel) {
    lightboxImages = JSON.parse(carousel.querySelector('[data-gallery-data]').getAttribute('data-gallery-data'));
    lightbox.setAttribute('aria-label', currentMessages.galleryExpand);
    lightbox.querySelector('[data-lightbox-close]').setAttribute('aria-label', currentMessages.galleryClose);
    const modalButtons = lightbox.querySelectorAll('[data-lightbox-step]'); modalButtons[0].textContent = '\u2039'; modalButtons[0].setAttribute('aria-label', currentMessages.galleryPrevious); modalButtons[1].textContent = '\u203a'; modalButtons[1].setAttribute('aria-label', currentMessages.galleryNext);
    lightboxCarousel = carousel;
    lightboxReturn = (carousel.contains(document.activeElement) ? document.activeElement : carousel.querySelector('[data-expand]')); lightboxIndex = Number(carousel.dataset.index);
    paintLightbox(); lightbox.showModal(); lightbox.querySelector('[data-lightbox-close]').focus();
  }
  function paintLightbox() { const item = lightboxImages[lightboxIndex]; const img = lightbox.querySelector('.lightbox-image'); img.src = item.url; img.alt = item.alt; lightbox.querySelector('.lightbox-count').textContent = `${lightboxIndex + 1} / ${lightboxImages.length}`; if (lightboxCarousel?.isConnected) setGallery(lightboxCarousel, lightboxIndex); }

  lightbox.addEventListener('click', (event) => { if (event.target === lightbox || event.target.closest('[data-lightbox-close]')) lightbox.close(); else if (event.target.closest('[data-lightbox-step]')) { lightboxIndex = (lightboxIndex + Number(event.target.closest('[data-lightbox-step]').dataset.lightboxStep) + lightboxImages.length) % lightboxImages.length; paintLightbox(); } });
  lightbox.addEventListener('close', () => lightboxReturn?.focus());
  document.addEventListener('keydown', (event) => { if (!lightbox.open) return; if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); lightboxIndex = (lightboxIndex + (event.key === 'ArrowRight' ? 1 : -1) + lightboxImages.length) % lightboxImages.length; paintLightbox(); } if (event.key === 'Tab') { const controls = [...lightbox.querySelectorAll('button')]; const first = controls[0], last = controls[controls.length - 1]; if (event.shiftKey && document.activeElement === first) { event.preventDefault(); last.focus(); } else if (!event.shiftKey && document.activeElement === last) { event.preventDefault(); first.focus(); } } });
  grid.addEventListener('click', (event) => {
    const carousel = event.target.closest('[data-carousel]'); if (!carousel) return;
    if (event.target.closest('[data-step]')) { const step = Number(event.target.closest('[data-step]').dataset.step); setGallery(carousel, Number(carousel.dataset.index) + step); }
    else if (event.target.closest('[data-thumb]')) setGallery(carousel, Number(event.target.closest('[data-thumb]').dataset.thumb));
    else if (event.target.closest('[data-expand]') || event.target.matches('[data-main-image]')) showLightbox(carousel);
  });
  grid.addEventListener('keydown', (event) => { if (!event.target.closest('[data-carousel]') || lightbox.open) return; const carousel = event.target.closest('[data-carousel]'); if (event.key === 'Enter' && event.target.matches('[data-main-image]')) { event.preventDefault(); showLightbox(carousel); } else if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); setGallery(carousel, Number(carousel.dataset.index) + (event.key === 'ArrowRight' ? 1 : -1)); } });
  let swipeStart = null;
  grid.addEventListener('pointerdown', (event) => { if (event.target.closest('[data-carousel-stage]')) swipeStart = { x: event.clientX, y: event.clientY, target: event.target.closest('[data-carousel]') }; });
  grid.addEventListener('pointerup', (event) => { if (!swipeStart) return; const delta = event.clientX - swipeStart.x; if (Math.abs(delta) > 40 && Math.abs(event.clientY - swipeStart.y) < 70) setGallery(swipeStart.target, Number(swipeStart.target.dataset.index) + (delta < 0 ? 1 : -1)); swipeStart = null; });
  let modalSwipe = null;
  lightbox.addEventListener('pointerdown', (event) => { modalSwipe = event.clientX; });
  lightbox.addEventListener('pointerup', (event) => { if (modalSwipe !== null && Math.abs(event.clientX - modalSwipe) > 40) { lightboxIndex = (lightboxIndex + (event.clientX < modalSwipe ? 1 : -1) + lightboxImages.length) % lightboxImages.length; paintLightbox(); } modalSwipe = null; });

  grid.addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement) || !image.classList.contains('project-image')) return;
    const fallback = document.createElement('span');
    fallback.className = 'project-image-failed';
    fallback.setAttribute('role', 'img');
    fallback.setAttribute('aria-label', `${image.dataset.fallbackTitle || image.alt} — ${currentMessages.projectImageUnavailable || ''}`);
    fallback.textContent = currentMessages.projectImageUnavailable || '';
    image.replaceWith(fallback);
  }, true);

  window.loadPublicProjects = loadPublicProjects;
})();
