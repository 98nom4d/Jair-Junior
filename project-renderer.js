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
    const title = typeof project.title === 'string' && project.title.trim()
      ? project.title.trim()
      : String(project.slug || '');
    const description = typeof project.description === 'string' ? project.description.trim() : '';
    const type = typeof project.type === 'string' ? project.type.trim() : '';
    const categoryLabel = project.category === 'client'
      ? messages.projectClient
      : project.category === 'own' ? messages.projectOwn : '';
    const images = Array.isArray(project.images) ? project.images : [];
    const listedCover = images.find((image) => image && image.key === project.cover_image) || images[0];
    const imageUrl = safeMediaUrl(project.cover_image_url) || safeMediaUrl(listedCover?.url);
    const imageAlt = listedCover?.alt_text || title;
    const art = imageUrl
      ? `<img class="project-image" src="${escapeHtml(imageUrl)}" alt="${escapeHtml(imageAlt)}" data-fallback-title="${escapeHtml(title)}">`
      : `<div class="project-placeholder" role="img" aria-label="${escapeHtml(`${title} — ${messages.projectImageUnavailable}`)}"><strong>${escapeHtml(title)}</strong><span class="art-tag">${escapeHtml(messages.projectImageUnavailable)}</span></div>`;
    const technologies = Array.isArray(project.technologies)
      ? project.technologies.filter((technology) => typeof technology === 'string' && technology.trim())
      : [];
    const externalUrl = safeExternalUrl(project.live_url) || safeExternalUrl(project.repository_url);
    const categoryMarkup = `${type ? `<span class="project-category">${escapeHtml(type)}</span>` : ''}${categoryLabel ? `<span class="project-kind">${escapeHtml(categoryLabel)}</span>` : ''}`;
    const descriptionMarkup = description ? `<p>${escapeHtml(description)}</p>` : '';
    const technologyMarkup = technologies.length
      ? `<span class="tags">${technologies.map(escapeHtml).join(' &nbsp;·&nbsp; ')}</span>`
      : '';
    const linkMarkup = externalUrl
      ? `<a class="project-external text-link" href="${escapeHtml(externalUrl)}" target="_blank" rel="noopener noreferrer">${escapeHtml(messages.projectLink)} <span class="i-arrow" aria-hidden="true"></span></a>`
      : '';

    return `<article class="project-card">
      <div class="project-art ${themeFor(project.slug)}">${art}</div>
      <div class="project-details">
        <div>${categoryMarkup ? `<div class="project-meta">${categoryMarkup}</div>` : ''}<h3>${escapeHtml(title)}</h3>${descriptionMarkup}</div>
        ${technologyMarkup}${linkMarkup}
      </div>
    </article>`;
  }

  function renderProjects(projects, messages, notice = '') {
    grid.setAttribute('aria-busy', 'false');
    if (!projects.length) {
      grid.innerHTML = `<p class="projects-state" role="status">${escapeHtml(messages.projectsEmpty)}</p>`;
      return;
    }
    grid.innerHTML = projects.map((project) => projectCard(project, messages)).join('')
      + (notice ? `<p class="projects-notice" role="status">${escapeHtml(notice)}</p>` : '');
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
