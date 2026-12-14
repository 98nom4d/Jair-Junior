(() => {
  'use strict';

  const LANGUAGES = [
    ['es', 'Español'],
    ['pt', 'Português'],
    ['en', 'English'],
  ];
  const state = {
    view: 'dashboard',
    projects: [],
    totals: { all: 0, published: 0, draft: 0 },
    project: null,
    language: 'pt',
    filter: 'all',
    search: '',
    loading: false,
    saving: false,
  };

  const app = document.querySelector('#app');
  const notice = document.querySelector('#notice');
  const pageTitle = document.querySelector('#page-title');
  const previewDialog = document.querySelector('#preview-dialog');
  const previewContent = document.querySelector('#preview-content');
  const loginScreen = document.querySelector('#login-screen');
  const loginForm = document.querySelector('#login-form');
  const loginError = document.querySelector('#login-error');
  const passwordInput = document.querySelector('#admin-password');
  const loginSubmit = document.querySelector('#login-submit');
  const sidebar = document.querySelector('.sidebar');
  const mainArea = document.querySelector('.main-area');

  function showLogin(message = '') {
    loginScreen.hidden = false;
    sidebar.hidden = true;
    mainArea.hidden = true;
    loginError.textContent = message;
    loginError.hidden = !message;
    passwordInput.value = '';
  }

  async function showDashboard() {
    loginScreen.hidden = true;
    sidebar.hidden = false;
    mainArea.hidden = false;
    try {
      await refreshProjects();
    } catch (error) {
      app.innerHTML = `<div class="empty-state"><strong>Não foi possível carregar o painel.</strong><p>${escapeHtml(error.message)}</p><button type="button" class="button secondary" data-action="reload">Tentar de novo</button></div>`;
      pageTitle.textContent = 'Painel indisponível';
    }
  }

  function escapeHtml(value = '') {
    return String(value).replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character]));
  }

  function slugTitle(project) {
    const translations = project.translations || {};
    const preferred = translations[state.language]?.title
      || translations.pt?.title || translations.es?.title || translations.en?.title;
    return preferred || project.slug || 'Sem título';
  }

  function categoryLabel(category) {
    if (category === 'client') return 'Projeto para cliente';
    if (category === 'own') return 'Projeto próprio';
    return 'Sem categoria';
  }

  function notify(message, type = 'success') {
    notice.textContent = message;
    notice.className = `notice ${type}`;
    notice.hidden = false;
    window.clearTimeout(notify.timeout);
    notify.timeout = window.setTimeout(() => { notice.hidden = true; }, 5500);
  }

  async function api(path, options = {}) {
    const headers = new Headers(options.headers || {});
    const request = { ...options, headers, credentials: 'same-origin' };
    if (options.body && !(options.body instanceof FormData) && typeof options.body !== 'string') {
      headers.set('Content-Type', 'application/json');
      request.body = JSON.stringify(options.body);
    }
    const response = await fetch(path, request);
    const contentType = response.headers.get('content-type') || '';
    const payload = contentType.includes('application/json') ? await response.json() : null;
    if (!response.ok) {
      if (response.status === 401 && !path.startsWith('/api/auth/')) showLogin('Sua sessão expirou. Entre novamente.');
      const error = new Error(payload?.error?.message || `A API respondeu com HTTP ${response.status}.`);
      error.status = response.status;
      error.code = payload?.error?.code || 'request_failed';
      throw error;
    }
    return payload;
  }

  async function refreshProjects() {
    const result = await api('/api/admin/projects');
    state.projects = result.projects || [];
    state.totals = result.totals || { all: state.projects.length, published: 0, draft: 0 };
    render();
  }

  function statusBadge(status) {
    const published = status === 'published';
    return `<span class="badge ${published ? 'published' : 'draft'}"><i></i>${published ? 'Publicado' : 'Rascunho'}</span>`;
  }

  function coverMarkup(project, className = 'project-thumb') {
    const cover = project.images?.find((image) => image.key === project.cover_image);
    const source = cover?.admin_url || (cover ? `/api/admin/images/${cover.id}/content` : '');
    return `<div class="${className}">${source
      ? `<img src="${escapeHtml(source)}" alt="${escapeHtml(cover.alt_text || `Capa de ${slugTitle(project)}`)}">`
      : '<span>SEM CAPA</span>'}</div>`;
  }

  function projectCard(project) {
    return `<article class="project-row">
      ${coverMarkup(project)}
      <div class="project-main"><h3>${escapeHtml(slugTitle(project))}</h3><p>${escapeHtml(project.slug)} · ${escapeHtml(categoryLabel(project.category))}</p></div>
      <div class="project-meta">${statusBadge(project.status)}<small>Ordem ${Number(project.display_order) || 0}</small></div>
      <div class="project-controls">
        <input class="order-input" type="number" min="0" max="100000" aria-label="Ordem de ${escapeHtml(slugTitle(project))}" value="${Number(project.display_order) || 0}" data-order-input="${project.id}">
        <button type="button" class="button secondary small" data-action="save-order" data-id="${project.id}">Salvar ordem</button>
      </div>
      <div class="project-controls"><button type="button" class="button secondary small" data-action="edit" data-id="${project.id}">Editar</button>
      <button type="button" class="button secondary small" data-action="toggle-status" data-id="${project.id}">${project.status === 'published' ? 'Despublicar' : 'Publicar'}</button></div>
    </article>`;
  }

  function renderDashboard() {
    pageTitle.textContent = 'Visão geral';
    const latest = [...state.projects].sort((a, b) => String(b.created_at || '').localeCompare(String(a.created_at || ''))).slice(0, 5);
    app.innerHTML = `<div class="page-heading"><div><span class="eyebrow">SEU PORTFÓLIO</span><h1>Visão geral</h1><p>Acompanhe seus projetos e atualizações.</p></div><button type="button" class="button primary" data-action="new-project">＋ Novo projeto</button></div>
      <div class="stats-grid">
        <article class="stat-card"><div><span>Total de projetos</span><strong>${Number(state.totals.all) || 0}</strong></div><div class="stat-icon">▤</div></article>
        <article class="stat-card"><div><span>Publicados</span><strong>${Number(state.totals.published) || 0}</strong></div><div class="stat-icon">↗</div></article>
        <article class="stat-card"><div><span>Rascunhos</span><strong>${Number(state.totals.draft) || 0}</strong></div><div class="stat-icon">◷</div></article>
      </div>
      <div class="dashboard-grid">
        <section class="panel"><div class="panel-heading"><div><h2>Atualizados recentemente</h2><p>Seus últimos projetos no painel.</p></div><button class="text-button" data-action="projects">Ver todos →</button></div>
          <div class="recent-list">${latest.length ? latest.map((project) => `<div class="recent-item">${coverMarkup(project, 'recent-thumb')}<div class="recent-info"><strong>${escapeHtml(slugTitle(project))}</strong><small>${escapeHtml(categoryLabel(project.category))}</small></div>${statusBadge(project.status)}</div>`).join('') : '<div class="empty-state">Ainda não há projetos no banco de dados.</div>'}</div>
        </section>
        <section class="panel"><div class="panel-heading"><div><h2>Ações rápidas</h2><p>Gerencie o conteúdo do portfólio.</p></div></div>
          <div class="quick-card"><strong>Criar um projeto</strong><p>Adicione conteúdo e traduções antes de publicar.</p><button class="button secondary small" data-action="new-project">＋ Novo projeto</button></div>
          <div class="quick-card"><strong>Revisar rascunhos</strong><p>Confira o conteúdo salvo que ainda não está público.</p><button class="button secondary small" data-action="filter-drafts">Ver rascunhos</button></div>
        </section>
      </div>`;
    setActiveNav('dashboard');
  }

  function renderProjects() {
    pageTitle.textContent = 'Projetos';
    const visible = state.projects.filter((project) => {
      const matchesStatus = state.filter === 'all' || project.status === state.filter;
      const term = state.search.trim().toLowerCase();
      const matchesText = !term || `${project.slug} ${slugTitle(project)} ${categoryLabel(project.category)}`.toLowerCase().includes(term);
      return matchesStatus && matchesText;
    });
    app.innerHTML = `<div class="page-heading"><div><span class="eyebrow">CONTEÚDO</span><h1>Projetos</h1><p>Edite os dados, estados de publicação e ordem de exibição.</p></div><button type="button" class="button primary" data-action="new-project">＋ Novo projeto</button></div>
      <div class="list-toolbar"><div class="filter-tabs" role="group" aria-label="Filtrar projetos">
        <button class="filter-tab ${state.filter === 'all' ? 'active' : ''}" data-action="filter-all">Todos (${state.totals.all || 0})</button>
        <button class="filter-tab ${state.filter === 'published' ? 'active' : ''}" data-action="filter-published">Publicados (${state.totals.published || 0})</button>
        <button class="filter-tab ${state.filter === 'draft' ? 'active' : ''}" data-action="filter-drafts">Rascunhos (${state.totals.draft || 0})</button>
      </div><label class="search-box"><span>⌕</span><input type="search" id="project-search" value="${escapeHtml(state.search)}" placeholder="Buscar projeto…" aria-label="Buscar projeto"></label></div>
      <div class="project-list">${visible.length ? visible.map(projectCard).join('') : '<div class="empty-state">Nenhum projeto encontrado com este filtro.</div>'}</div>`;
    setActiveNav('projects');
  }

  function blankProject() {
    return {
      id: null, slug: '', category: null, cover_image: null, live_url: null, repository_url: null,
      status: 'draft', display_order: state.projects.length * 10,
      translations: { es: { title: '', type: '', description: '' }, pt: { title: '', type: '', description: '' }, en: { title: '', type: '', description: '' } },
      technologies: [], images: [],
    };
  }

  function field(label, key, value, options = {}) {
    const type = options.type || 'text';
    const placeholder = options.placeholder ? ` placeholder="${escapeHtml(options.placeholder)}"` : '';
    const attrs = options.attrs || '';
    return `<div class="field ${options.full ? 'full' : ''}"><label for="field-${key}">${label}</label>${options.textarea
      ? `<textarea id="field-${key}" data-field="${key}"${attrs}${placeholder}>${escapeHtml(value || '')}</textarea>`
      : `<input id="field-${key}" type="${type}" data-field="${key}" value="${escapeHtml(value ?? '')}"${attrs}${placeholder}>`}</div>`;
  }

  function imageManager(project) {
    if (!project.id) {
      return `<section class="editor-card"><div class="editor-card-head"><div><h2>Imagens</h2><p>O gerenciamento de arquivos começa depois de salvar o projeto.</p></div></div><div class="empty-state">Salve o projeto para habilitar o envio e a seleção de imagens.</div></section>`;
    }
    const images = project.images || [];
    return `<section class="editor-card"><div class="editor-card-head"><div><h2>Imagens</h2><p>Envie arquivos e escolha a capa do projeto.</p></div></div>
      <div id="image-upload" class="upload-box">
        <div class="field"><label for="upload-file">Arquivo</label><input id="upload-file" name="file" type="file" accept=".jpg,.jpeg,.png,.webp,.avif,image/jpeg,image/png,image/webp,image/avif"></div>
        <div class="field" style="margin-top:9px"><label for="upload-alt">Texto alternativo</label><input id="upload-alt" name="alt_text" type="text" maxlength="300" placeholder="Descreva a imagem"></div>
        <label class="cover-choice"><input type="checkbox" name="cover" value="true"> Usar como capa após o envio</label>
        <button class="button secondary small" type="button" data-action="upload-image" style="margin-top:11px">Enviar imagem</button>
        <p class="upload-note">JPG, JPEG, PNG, WebP ou AVIF. Um envio s\u00f3 ser\u00e1 confirmado quando a API concluir.</p>
      </div>
      <p class="upload-note">A seleção de capa é gravada ao salvar o projeto.</p>
      <div class="image-list">${images.length ? images.map((image) => `<div class="image-item">
        <div class="image-thumb"><img src="${escapeHtml(image.admin_url || `/api/admin/images/${image.id}/content`)}" alt="${escapeHtml(image.alt_text || '')}"></div>
        <div><div class="image-name">${escapeHtml(image.key.split('/').pop())}</div><small>${Number(image.display_order) || 0}${project.cover_image === image.key ? ' · Capa atual' : ''}</small><label><input type="radio" name="cover-image" value="${escapeHtml(image.key)}" data-cover-key="${escapeHtml(image.key)}" ${project.cover_image === image.key ? 'checked' : ''}> Selecionar capa</label></div>
        <button class="button danger small" type="button" data-action="delete-image" data-id="${image.id}" aria-label="Excluir imagem">Excluir</button>
      </div>`).join('') : '<p class="upload-note">Este projeto ainda não tem imagens registradas.</p>'}</div>
    </section>`;
  }

  function renderEditor() {
    const project = state.project;
    const editing = Boolean(project.id);
    pageTitle.textContent = editing ? 'Editar projeto' : 'Novo projeto';
    const translation = project.translations?.[state.language] || { title: '', type: '', description: '' };
    const languageTabs = LANGUAGES.map(([code, label]) => `<button type="button" class="language-tab ${state.language === code ? 'active' : ''}" data-action="language" data-language="${code}">${label}</button>`).join('');
    app.innerHTML = `<div class="page-heading"><div><span class="eyebrow">${editing ? 'EDIÇÃO' : 'NOVO CONTEÚDO'}</span><h1>${editing ? 'Editar projeto' : 'Criar projeto'}</h1><p>Os campos são salvos no D1 por meio da API administrativa.</p></div><button type="button" class="button secondary" data-action="cancel-editor">← Voltar</button></div>
      <form id="project-form" class="editor-layout">
        <div class="editor-main">
          <section class="editor-card"><div class="editor-card-head"><div><h2>Informações principais</h2><p>Identificação, categoria e links.</p></div>${editing ? statusBadge(project.status) : statusBadge('draft')}</div>
            <div class="form-grid">
              ${field('Slug', 'slug', project.slug, { placeholder: 'ex.: meu-projeto', attrs: editing ? ' readonly' : '' })}
              <div class="field"><label for="field-category">Categoria</label><select id="field-category" data-field="category"><option value="">Sem categoria</option><option value="client" ${project.category === 'client' ? 'selected' : ''}>Projeto para cliente</option><option value="own" ${project.category === 'own' ? 'selected' : ''}>Projeto próprio</option></select></div>
              ${field('URL do projeto', 'live_url', project.live_url, { type: 'url', placeholder: 'https://' })}
              ${field('URL do repositório', 'repository_url', project.repository_url, { type: 'url', placeholder: 'https://' })}
              ${field('Ordem de exibição', 'display_order', project.display_order, { type: 'number', attrs: ' min="0" max="100000"' })}
            </div>
          </section>
          <section class="editor-card"><div class="editor-card-head"><div><h2>Conteúdo e idiomas</h2><p>Preencha apenas informações confirmadas para cada idioma.</p></div></div>
            <div class="language-tabs" role="tablist">${languageTabs}</div>
            <div class="translation-fields">
              ${field('Título', `translation-title`, translation.title, { full: true, attrs: ` data-translation="title" data-language="${state.language}"` })}
              ${field('Tipo ou subtítulo', `translation-type`, translation.type, { full: true, attrs: ` data-translation="type" data-language="${state.language}"` })}
              ${field('Descrição', 'translation-description', translation.description, { full: true, textarea: true, attrs: ` data-translation="description" data-language="${state.language}"` })}
            </div>
          </section>
          <section class="editor-card"><div class="editor-card-head"><div><h2>Tecnologias</h2><p>Gerencie as tecnologias associadas ao projeto.</p></div></div>
            <div class="tech-entry"><input type="text" id="technology-input" maxlength="50" placeholder="Adicionar tecnologia" aria-label="Adicionar tecnologia"><button class="button secondary" type="button" data-action="add-technology">Adicionar</button></div>
            <div class="tech-list">${(project.technologies || []).length ? project.technologies.map((technology, index) => `<span class="tech-chip">${escapeHtml(technology)}<button type="button" data-action="remove-technology" data-index="${index}" aria-label="Remover ${escapeHtml(technology)}">×</button></span>`).join('') : '<span class="upload-note">Nenhuma tecnologia cadastrada.</span>'}</div>
          </section>
          ${imageManager(project)}
        </div>
        <aside class="editor-side">
          <section class="editor-card"><div class="editor-card-head"><div><h2>Publicação</h2><p>${editing ? `Estado atual: ${project.status === 'published' ? 'publicado' : 'rascunho'}.` : 'Novos projetos começam como rascunho.'}</p></div></div>
            <div class="side-section"><div class="field"><label for="field-status">Status ao salvar</label><select id="field-status" data-field="status"><option value="draft" ${project.status === 'draft' ? 'selected' : ''}>Rascunho</option><option value="published" ${project.status === 'published' ? 'selected' : ''}>Publicado</option></select></div></div>
            <div class="editor-actions"><button class="button primary" type="submit" ${state.saving ? 'disabled' : ''}>${state.saving ? 'Salvando…' : 'Salvar projeto'}</button><button class="button secondary" type="button" data-action="preview">Pré-visualizar</button><button class="button secondary" type="button" data-action="cancel-editor">Cancelar</button>${editing ? '<button class="button danger" type="button" data-action="delete-project">Excluir projeto</button>' : ''}</div>
          </section>
        </aside>
      </form>`;
    setActiveNav('projects');
  }

  function render() {
    if (state.view === 'editor') return renderEditor();
    if (state.view === 'projects') return renderProjects();
    renderDashboard();
  }

  function setActiveNav(view) {
    document.querySelectorAll('.nav-item').forEach((item) => item.classList.toggle('active', item.dataset.action === view));
  }

  function openNewProject() {
    state.project = blankProject();
    state.language = 'pt';
    state.view = 'editor';
    render();
  }

  async function openEditor(id) {
    try {
      const result = await api(`/api/admin/projects/${id}`);
      state.project = result.project;
      state.language = 'pt';
      for (const [language] of LANGUAGES) {
        state.project.translations[language] ||= { title: '', type: '', description: '' };
      }
      state.view = 'editor';
      render();
    } catch (error) {
      notify(error.message, 'error');
    }
  }

  function updateProjectField(target) {
    if (!state.project) return;
    if (target.dataset.translation) {
      const language = target.dataset.language;
      state.project.translations[language] ||= { title: '', type: '', description: '' };
      state.project.translations[language][target.dataset.translation] = target.value;
      return;
    }
    const key = target.dataset.field;
    if (!key) return;
    let value = target.value;
    if (key === 'category' && !value) value = null;
    if (key === 'display_order') value = value === '' ? '' : Number(value);
    state.project[key] = value;
  }

  function currentPayload() {
    const project = state.project;
    return {
      slug: project.slug,
      category: project.category || null,
      cover_image: project.cover_image || null,
      live_url: project.live_url || null,
      repository_url: project.repository_url || null,
      status: project.status,
      display_order: project.display_order === '' ? 0 : Number(project.display_order),
      translations: project.translations,
      technologies: project.technologies,
    };
  }

  async function saveProject(event) {
    event.preventDefault();
    if (state.saving) return;
    state.saving = true;
    renderEditor();
    const existingId = state.project.id;
    try {
      const result = await api(existingId ? `/api/admin/projects/${existingId}` : '/api/admin/projects', {
        method: existingId ? 'PUT' : 'POST',
        body: currentPayload(),
      });
      state.project = result.project;
      await refreshProjects();
      state.project = result.project;
      state.view = 'editor';
      state.saving = false;
      render();
      notify(existingId ? 'Projeto atualizado.' : 'Projeto criado como rascunho ou no estado escolhido.');
    } catch (error) {
      state.saving = false;
      render();
      if (error.code === 'r2_not_configured') notify('Armazenamento de imagens indispon\u00edvel. O projeto n\u00e3o foi salvo.', 'error');
      else notify(error.message, 'error');
    }
  }

  async function uploadImage(container) {
    const file = container.querySelector('[name="file"]').files[0];
    if (!file) {
      notify('Escolha um arquivo para enviar.', 'error');
      return;
    }
    const data = new FormData();
    data.append('file', file);
    data.append('alt_text', container.querySelector('[name="alt_text"]').value);
    data.append('cover', container.querySelector('[name="cover"]').checked ? 'true' : 'false');
    try {
      await api(`/api/admin/projects/${state.project.id}/images`, { method: 'POST', body: data });
      await openEditor(state.project.id);
      notify('Imagem enviada e registrada.');
    } catch (error) {
      if (error.code === 'r2_not_configured' || error.code === 'r2_unavailable') {
        notify('Armazenamento de imagens indisponível. Nenhum upload foi confirmado.', 'error');
      } else {
        notify(error.message, 'error');
      }
    }
  }

  function showPreview() {
    const project = state.project;
    const content = project.translations?.[state.language] || {};
    const cover = project.images?.find((image) => image.key === project.cover_image);
    const imageSrc = cover ? `/api/admin/images/${cover.id}/content` : '';
    const hasText = content.title || content.type || content.description;
    previewContent.innerHTML = `<div class="preview-body"><div class="preview-warning">Prévia do conteúdo salvo no formulário. As regras finais são validadas pelo Worker ao salvar.</div>
      ${imageSrc ? `<img class="preview-image" src="${escapeHtml(imageSrc)}" alt="${escapeHtml(cover.alt_text || '')}">` : `<div class="preview-placeholder">${project.cover_image ? 'Prévia da capa indisponível nesta configuração.' : 'Nenhuma imagem de capa selecionada.'}</div>`}
      ${hasText ? `<div class="preview-type">${escapeHtml(content.type || categoryLabel(project.category))}</div><h3>${escapeHtml(content.title || '')}</h3><p>${escapeHtml(content.description || '')}</p>` : '<div class="empty-state" style="margin-top:14px">Nenhum título ou texto foi preenchido neste idioma.</div>'}
      <div class="preview-tech">${(project.technologies || []).map((technology) => `<span>${escapeHtml(technology)}</span>`).join('')}</div></div>`;
    previewDialog.showModal();
  }

  async function handleAction(button) {
    const action = button.dataset.action;
    const id = Number(button.dataset.id);
    if (action === 'dashboard') {
      state.view = 'dashboard'; state.project = null; render(); return;
    }
    if (action === 'projects') {
      state.view = 'projects'; state.project = null; render(); return;
    }
    if (action === 'new-project') { openNewProject(); return; }
    if (action === 'edit') { await openEditor(id); return; }
    if (action === 'cancel-editor') { state.view = 'projects'; state.project = null; render(); return; }
    if (action === 'language') { state.language = button.dataset.language; render(); return; }
    if (action === 'preview') { showPreview(); return; }
    if (action === 'close-preview') { previewDialog.close(); return; }
    if (action === 'reload') { window.location.reload(); return; }
    if (action === 'filter-all') { state.filter = 'all'; state.view = 'projects'; render(); return; }
    if (action === 'filter-published') { state.filter = 'published'; state.view = 'projects'; render(); return; }
    if (action === 'filter-drafts') { state.filter = 'draft'; state.view = 'projects'; render(); return; }
    if (action === 'add-technology') {
      const input = document.querySelector('#technology-input');
      const value = input.value.trim();
      if (!value) return;
      state.project.technologies.push(value);
      renderEditor();
      document.querySelector('#technology-input')?.focus();
      return;
    }
    if (action === 'remove-technology') {
      state.project.technologies.splice(Number(button.dataset.index), 1);
      renderEditor(); return;
    }
    if (action === 'save-order') {
      const input = document.querySelector(`[data-order-input="${id}"]`);
      try {
        await api(`/api/admin/projects/${id}/order`, { method: 'PATCH', body: { display_order: Number(input.value) } });
        await refreshProjects();
        state.view = 'projects';
        notify('Ordem atualizada.');
      } catch (error) { notify(error.message, 'error'); }
      return;
    }
    if (action === 'toggle-status') {
      const project = state.projects.find((item) => item.id === id);
      const nextStatus = project.status === 'published' ? 'draft' : 'published';
      try {
        await api(`/api/admin/projects/${id}/status`, { method: 'PATCH', body: { status: nextStatus } });
        await refreshProjects();
        state.view = 'projects';
        notify(nextStatus === 'published' ? 'Projeto publicado.' : 'Projeto movido para rascunhos.');
      } catch (error) { notify(error.message, 'error'); }
      return;
    }
    if (action === 'delete-project') {
      if (!window.confirm('Excluir este projeto? A exclusão é permanente e a API não permite remover projetos que ainda tenham imagens.')) return;
      try {
        await api(`/api/admin/projects/${state.project.id}`, { method: 'DELETE' });
        await refreshProjects();
        state.project = null; state.view = 'projects'; render();
        notify('Projeto excluído.');
      } catch (error) { notify(error.message, 'error'); }
      return;
    }
    if (action === 'delete-image') {
      const image = state.project.images.find((item) => item.id === id);
      if (!image) return;
      const isCover = state.project.cover_image === image.key;
      let body;
      if (isCover) {
        const replacements = state.project.images.filter((item) => item.id !== id);
        const nextImage = replacements[0];
        const choice = window.prompt(
          `Esta imagem \u00e9 a capa. Digite 1 para usar a pr\u00f3xima imagem${nextImage ? ` (${nextImage.key.split('/').pop()})` : ''} como capa${replacements.length > 1 ? ', ou o n\u00famero de outra imagem da lista' : ''}. Digite 0 para remover a capa. Cancele para n\u00e3o excluir.\n${replacements.map((item, index) => `${index + 1}: ${item.key.split('/').pop()}`).join('\n')}`,
          nextImage ? '1' : '0',
        );
        if (choice === null) return;
        const selected = Number(choice);
        if (selected === 0) body = { confirm_cover_removal: true };
        else if (Number.isInteger(selected) && selected >= 1 && selected <= replacements.length) {
          body = { replacement_image_id: replacements[selected - 1].id };
        } else {
          notify('Escolha uma imagem v\u00e1lida ou 0 para remover a capa.', 'error');
          return;
        }
        if (!window.confirm('Excluir esta imagem permanentemente?')) return;
      } else if (!window.confirm('Excluir esta imagem permanentemente?')) return;
      try {
        await api(`/api/admin/images/${id}`, { method: 'DELETE', ...(body ? { body } : {}) });
        await openEditor(state.project.id);
        notify('Imagem exclu\u00edda.');
      } catch (error) { notify(error.message, 'error'); }
    }
  }

  document.addEventListener('click', (event) => {
    const actionButton = event.target.closest('[data-action]');
    if (actionButton?.dataset.action === 'upload-image') {
      const uploadContainer = document.querySelector('#image-upload');
      if (uploadContainer) uploadImage(uploadContainer);
    } else if (actionButton?.dataset.action === 'logout') {
      api('/api/auth/logout', { method: 'POST' })
        .then(() => showLogin('Você saiu do painel.'))
        .catch((error) => showLogin(`Não foi possível confirmar o logout. O painel foi ocultado por segurança. ${error.message}`));
    } else if (actionButton) handleAction(actionButton);
  });
  document.addEventListener('input', (event) => {
    if (event.target.id === 'project-search') {
      state.search = event.target.value;
      const position = event.target.selectionStart;
      renderProjects();
      const replacement = document.querySelector('#project-search');
      replacement.focus(); replacement.setSelectionRange(position, position);
      return;
    }
    if (event.target.matches('[data-field], [data-translation]')) updateProjectField(event.target);
  });
  document.addEventListener('change', (event) => {
    if (event.target.matches('[data-field], [data-translation]')) updateProjectField(event.target);
    if (event.target.matches('[data-cover-key]')) state.project.cover_image = event.target.value;
  });
  document.addEventListener('submit', (event) => {
    if (event.target.id === 'project-form') saveProject(event);
  });
  document.addEventListener('keydown', (event) => {
    if (event.target.id === 'technology-input' && event.key === 'Enter') {
      event.preventDefault();
      document.querySelector('[data-action="add-technology"]').click();
    }
  });
  document.addEventListener('error', (event) => {
    const image = event.target;
    if (!(image instanceof HTMLImageElement)) return;
    const fallback = document.createElement('span');
    fallback.className = 'image-unavailable';
    fallback.textContent = 'Imagem indisponível';
    image.replaceWith(fallback);
    if (!state.imageUnavailableNotified) {
      state.imageUnavailableNotified = true;
      notify('Uma miniatura n\u00e3o p\u00f4de ser carregada. O armazenamento de imagens pode estar indispon\u00edvel.', 'info');
    }
  }, true);

  loginForm.addEventListener('submit', async (event) => {
    event.preventDefault();
    loginError.hidden = true;
    loginSubmit.disabled = true;
    try {
      await api('/api/auth/login', { method: 'POST', body: { password: passwordInput.value } });
      passwordInput.value = '';
      await showDashboard();
    } catch (error) {
      showLogin(error.code === 'invalid_credentials' ? 'Senha incorreta. Tente novamente.' : error.message);
      passwordInput.focus();
    } finally {
      loginSubmit.disabled = false;
    }
  });

  api('/api/auth/session').then((result) => result.authenticated ? showDashboard() : showLogin())
    .catch((error) => {
      showLogin(error.code === 'auth_not_configured'
        ? 'A autenticação ainda não foi configurada no Worker.'
        : 'Não foi possível verificar a sessão. Atualize a página para tentar novamente.');
    });

})();
