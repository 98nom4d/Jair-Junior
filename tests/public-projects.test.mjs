import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { runInNewContext } from 'node:vm';
import test from 'node:test';

const renderer = await readFile(new URL('../project-renderer.js', import.meta.url), 'utf8');
const index = await readFile(new URL('../index.html', import.meta.url), 'utf8');
const css = await readFile(new URL('../styles.css', import.meta.url), 'utf8');

class FakeGrid {
  attributes = {};
  listeners = {};
  innerHTML = '';
  setAttribute(name, value) { this.attributes[name] = value; }
  addEventListener(name, callback) { this.listeners[name] = callback; }
}

function makeMessages(lang) {
  const values = {
    es: ['Cargando', 'Actualizando', 'No hay proyectos publicados', 'Error al cargar', 'Datos anteriores', 'Imagen no disponible', 'Ver proyecto', 'PARA CLIENTE', 'PROYECTO PROPIO'],
    pt: ['Carregando', 'Atualizando', 'Ainda não há projetos publicados', 'Falha ao carregar', 'Dados anteriores', 'Imagem não disponível', 'Ver projeto', 'PARA CLIENTE', 'PROJETO PRÓPRIO'],
    en: ['Loading', 'Refreshing', 'No published projects', 'Could not load projects', 'Showing cached projects', 'Image unavailable', 'View project', 'CLIENT PROJECT', 'OWN PROJECT'],
  }[lang];
  return Object.fromEntries(['projectsLoading', 'projectsRefreshing', 'projectsEmpty', 'projectsError', 'projectsStale', 'projectImageUnavailable', 'projectLink', 'projectClient', 'projectOwn'].map((key, index) => [key, values[index]]));
}

function boot(fetchImpl) {
  const grid = new FakeGrid();
  const window = { location: { origin: 'https://portfolio.example' } };
  const document = {
    getElementById: () => grid,
    createElement: () => ({ className: '', dataset: {}, alt: '', setAttribute(name, value) { this[name] = value; }, replaceWith() {} }),
  };
  class FakeImage {}
  runInNewContext(renderer, { window, document, fetch: fetchImpl, URL, Date, HTMLImageElement: FakeImage });
  return { grid, load: window.loadPublicProjects };
}

function project(overrides = {}) {
  return {
    slug: 'dni-security', title: 'DNI Security', category: 'client', type: null,
    description: null, technologies: [], cover_image: null, cover_image_url: null,
    images: [], live_url: 'https://dni-security.jbarros848.workers.dev/', repository_url: null,
    ...overrides,
  };
}

test('solicita e renderiza a listagem em espanhol, português e inglês', async () => {
  const requested = [];
  const { grid, load } = boot(async (url) => {
    const lang = new URL(url, 'https://portfolio.example').searchParams.get('lang');
    requested.push(lang);
    return Response.json({ language: lang, projects: [project()] });
  });
  for (const lang of ['es', 'pt', 'en']) {
    await load(lang, makeMessages(lang));
    assert.match(grid.innerHTML, /DNI Security/);
    assert.match(grid.innerHTML, new RegExp(makeMessages(lang).projectLink));
  }
  assert.deepEqual(requested, ['es', 'pt', 'en']);
  assert.match(grid.innerHTML, /rel="noopener noreferrer"/);
  assert.match(grid.innerHTML, /https:\/\/dni-security\.jbarros848\.workers\.dev\//);
});

test('renderiza somente projetos que a resposta publicada da API fornece', async () => {
  const { grid, load } = boot(async () => Response.json({ language: 'es', projects: [project(), project({ slug: 'sar', title: 'SAR' })] }));
  await load('es', makeMessages('es'));
  assert.match(grid.innerHTML, /DNI Security/);
  assert.match(grid.innerHTML, /SAR/);
  assert.doesNotMatch(grid.innerHTML, /BI|rascunho|draft/i);
});

test('não inventa imagem, descrição, tecnologia nem link ausente', async () => {
  const { grid, load } = boot(async () => Response.json({ language: 'pt', projects: [project({ live_url: null })] }));
  await load('pt', makeMessages('pt'));
  assert.match(grid.innerHTML, /Imagem não disponível/);
  assert.doesNotMatch(grid.innerHTML, /<img|<p>|<span class="tags"|project-external/);
});

test('trata lista vazia e indisponibilidade da API sem exceção', async () => {
  const empty = boot(async () => Response.json({ language: 'en', projects: [] }));
  await empty.load('en', makeMessages('en'));
  assert.match(empty.grid.innerHTML, /No published projects/);
  const unavailable = boot(async () => { throw new Error('offline'); });
  await assert.doesNotReject(unavailable.load('en', makeMessages('en')));
  assert.match(unavailable.grid.innerHTML, /Could not load projects/);
  assert.equal(unavailable.grid.attributes['aria-busy'], 'false');
});

test('escapa conteúdo e rejeita URL externa com protocolo perigoso', async () => {
  const { grid, load } = boot(async () => Response.json({ language: 'en', projects: [project({ title: '<script>bad</script>', live_url: 'javascript:alert(1)' })] }));
  await load('en', makeMessages('en'));
  assert.doesNotMatch(grid.innerHTML, /<script>/);
  assert.match(grid.innerHTML, /&lt;script&gt;/);
  assert.doesNotMatch(grid.innerHTML, /href="javascript:/);
});

test('mantém grid responsivo e as demais seções públicas existentes', () => {
  assert.match(css, /\.projects-grid\{display:grid;grid-template-columns:repeat\(2,minmax\(0,1fr\)\)/);
  assert.match(css, /@media\(max-width:760px\).*?\.projects-grid\{grid-template-columns:1fr;/s);
  for (const section of ['servicios', 'proyectos', 'sobre-mi', 'contacto']) assert.match(index, new RegExp(`id="${section}"`));
  assert.match(index, /id="projects-grid"/);
  assert.doesNotMatch(index, /class="project-card"|proyecto-datos-bi/);
});

test('mantém metadados públicos alinhados à URL canônica aprovada', () => {
  const expected = 'https://jair-junior-portfolio.jbarros848.workers.dev/';
  assert.match(index, new RegExp(`<link rel="canonical" href="${expected.replaceAll('/', '\\/')}">`));
  assert.match(index, new RegExp(`<meta property="og:url" content="${expected.replaceAll('/', '\\/')}">`));
  const jsonLd = index.match(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/)?.[1];
  assert.ok(jsonLd, 'structured data should be present');
  const graph = JSON.parse(jsonLd)['@graph'];
  assert.deepEqual(graph.map((entry) => entry['@type']), ['Person', 'WebSite']);
  assert.ok(graph.every((entry) => entry.url === expected));
  assert.doesNotMatch(index, /Personal-Web-Page/);
});
