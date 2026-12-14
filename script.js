'use strict';

/* ===== Configuración de contacto =====
   whatsapp: número con prefijo de país, sin "+" ni espacios.
   email: déjelo vacío ('') para ocultar el enlace de correo. */
const CONTACT = { whatsapp: '34653819815', email: 'jbarros848@gmail.com' };

const i18n = {
  es: {
    skip: 'Saltar al contenido', navLabel: 'Navegación principal', homeLabel: 'Jair Júnior, inicio', langLabel: 'Idioma', menuOpen: 'Abrir menú', menuClose: 'Cerrar menú',
    navServices: 'Servicios', navWork: 'Proyectos', navAbout: 'Sobre mí', navContact: 'Contacto', talk: 'Hablemos',
    heroEyebrow: 'JAIR JÚNIOR / DESARROLLO WEB Y DATOS · ESPAÑA', heroTitle1: 'Ideas claras.', heroTitle2: 'Webs bien hechas.',
    heroIntro: 'Creo webs, aplicaciones y dashboards a medida para negocios y profesionales. Claros, rápidos y fáciles de mantener.',
    viewWork: 'Ver proyectos', startProject: 'Cuéntame tu idea', scroll: 'DESLIZA PARA EXPLORAR',
    mockLabel: 'JAIR / TALLER DIGITAL', mockUrl: 'portfolio / trabajos', mockCaption: 'SELECCIÓN / TRABAJOS', mockBig1: 'Hecho a', mockBig2: 'medida.', mockSide: 'WEB + DATOS',
    servicesKicker: 'SERVICIOS', servicesTitle: 'Lo que puedo<br><i>hacer por ti.</i>',
    servicesLead: 'Cada negocio necesita algo distinto. Mi trabajo es encontrar una solución útil, sencilla de mantener y con una buena experiencia de uso.',
    service1Title: 'Páginas web', service1Desc: 'Sitios profesionales, rápidos y adaptados a móvil, con el contenido y la estructura que tu negocio necesita.',
    service2Title: 'Landing pages', service2Desc: 'Una página enfocada en presentar una oferta, un servicio o una idea de forma directa.',
    service3Title: 'Sistemas y aplicaciones web', service3Desc: 'Paneles de administración, áreas privadas, catálogos, reservas e integraciones a medida.',
    service4Title: 'Dashboards y datos', service4Desc: 'Cuadros de mando en Power BI, consultas SQL y automatización de informes, para decidir con datos fiables.',
    service5Title: 'Mejoras y mantenimiento', service5Desc: 'Ajustes de diseño, nuevas funciones, corrección de errores y mejoras de rendimiento.',
    quoteNote: 'Cada proyecto se presupuesta a medida. Cuéntame qué necesitas y te respondo con una propuesta.', quoteCta: 'Pedir presupuesto',
    processTitle: 'Cómo trabajamos juntos',
    step1Title: 'Conversación', step1Desc: 'Me cuentas qué necesitas y para quién es.',
    step2Title: 'Propuesta', step2Desc: 'Te envío alcance, plazo y presupuesto por escrito.',
    step3Title: 'Desarrollo', step3Desc: 'Voy compartiendo avances para que opines antes de la entrega.',
    step4Title: 'Entrega', step4Desc: 'Publicación y ajustes finales. Después, mantenimiento si lo necesitas.',
    projectsKicker: 'PROYECTOS', projectsTitle: 'Menos discurso.<br><i>Más trabajo.</i>',
    projectsLead: 'Algunos productos en los que he trabajado. Diferentes problemas, diferentes soluciones.',
    projectClient: 'PARA CLIENTE', projectOwn: 'PROYECTO PROPIO', projectLink: 'Ver proyecto',
    projectImageUnavailable: 'Imagen no disponible', galleryExpand: 'Ampliar imagen', galleryPrevious: 'Imagen anterior', galleryNext: 'Imagen siguiente', galleryThumbnails: 'Miniaturas del proyecto', galleryImage: 'Mostrar imagen', galleryClose: 'Cerrar imagen ampliada', projectsLoading: 'Cargando proyectos\u2026',
    projectsRefreshing: 'Actualizando proyectos\u2026', projectsEmpty: 'A\u00fan no hay proyectos publicados.',
    projectsError: 'No se pudieron cargar los proyectos en este momento.',
    projectsStale: 'No se pudo actualizar la lista; se muestran los últimos datos cargados.',
    projectNote: 'Los proyectos mostrados están publicados en el portafolio.', githubWork: 'Más código en GitHub',
    aboutKicker: 'SOBRE MÍ', aboutTitle: 'Tecnología con<br><i>sentido práctico.</i>',
    aboutP1: 'Soy Jair Júnior, desarrollador y analista de datos con experiencia en soporte técnico, automatización y creación de productos web.',
    aboutP2: 'Vengo de más de tres años en soporte técnico N2 y análisis de datos (SQL, Power BI, Python). Me gusta entender cómo funciona un negocio antes de escribir código; por eso trabajo tanto en frontend y backend como en cuadros de mando.',
    aboutP3: 'Actualmente estoy en España y colaboro en proyectos de forma remota.',
    contactKicker: 'CONTACTO', availability: 'ABIERTO A NUEVOS PROYECTOS', contactTitle1: '¿Tienes un', contactTitle2: 'proyecto en mente?',
    contactLead: 'Cuéntame qué necesitas. Podemos hablar de una web nueva, una mejora, un dashboard o una idea que todavía está tomando forma.',
    contactButton: 'Escríbeme por WhatsApp', contactEmailButton: 'Escríbeme por e-mail', base: 'ESPAÑA · TRABAJO REMOTO', footerMade: 'DISEÑO Y DESARROLLO PROPIO', backTop: 'VOLVER ARRIBA',
    waMsg: 'Hola Jair, he visto tu portafolio y me gustaría hablar sobre un proyecto.', waTopic: 'Servicio', mailSubject: 'Consulta sobre proyecto web',
    pageTitle: 'Jair Júnior | Desarrollador Web y Analista de Datos en España', meta: 'Desarrollador web y analista de datos en España. Creo páginas web, aplicaciones a medida y dashboards con Power BI, SQL y Python para negocios y profesionales.'
  },
  pt: {
    skip: 'Pular para o conteúdo', navLabel: 'Navegação principal', homeLabel: 'Jair Júnior, início', langLabel: 'Idioma', menuOpen: 'Abrir menu', menuClose: 'Fechar menu',
    navServices: 'Serviços', navWork: 'Projetos', navAbout: 'Sobre mim', navContact: 'Contato', talk: 'Vamos conversar',
    heroEyebrow: 'JAIR JÚNIOR / DESENVOLVIMENTO WEB E DADOS · ESPANHA', heroTitle1: 'Ideias claras.', heroTitle2: 'Sites bem feitos.',
    heroIntro: 'Crio sites, aplicações e dashboards sob medida para negócios e profissionais. Claros, rápidos e fáceis de manter.',
    viewWork: 'Ver projetos', startProject: 'Conte sua ideia', scroll: 'ROLE PARA EXPLORAR',
    mockLabel: 'JAIR / OFICINA DIGITAL', mockUrl: 'portfólio / trabalhos', mockCaption: 'SELEÇÃO / TRABALHOS', mockBig1: 'Sob', mockBig2: 'medida.', mockSide: 'WEB + DADOS',
    servicesKicker: 'SERVIÇOS', servicesTitle: 'O que posso<br><i>fazer por você.</i>',
    servicesLead: 'Cada negócio tem necessidades diferentes. Meu trabalho é encontrar uma solução útil, fácil de manter e agradável de usar.',
    service1Title: 'Sites', service1Desc: 'Sites profissionais, rápidos e responsivos, com o conteúdo e a estrutura que seu negócio precisa.',
    service2Title: 'Landing pages', service2Desc: 'Uma página direta, focada em apresentar uma oferta, um serviço ou uma ideia.',
    service3Title: 'Sistemas e aplicações web', service3Desc: 'Painéis administrativos, áreas restritas, catálogos, agendamentos e integrações sob medida.',
    service4Title: 'Dashboards e dados', service4Desc: 'Painéis em Power BI, consultas SQL e automação de relatórios, para decidir com dados confiáveis.',
    service5Title: 'Melhorias e manutenção', service5Desc: 'Ajustes visuais, novas funcionalidades, correção de erros e melhorias de desempenho.',
    quoteNote: 'Cada projeto é orçado sob medida. Conte o que você precisa e eu respondo com uma proposta.', quoteCta: 'Pedir orçamento',
    processTitle: 'Como trabalhamos juntos',
    step1Title: 'Conversa', step1Desc: 'Você conta o que precisa e para quem é.',
    step2Title: 'Proposta', step2Desc: 'Envio escopo, prazo e orçamento por escrito.',
    step3Title: 'Desenvolvimento', step3Desc: 'Vou compartilhando o andamento para você opinar antes da entrega.',
    step4Title: 'Entrega', step4Desc: 'Publicação e ajustes finais. Depois, manutenção se você precisar.',
    projectsKicker: 'PROJETOS', projectsTitle: 'Menos conversa.<br><i>Mais trabalho.</i>',
    projectsLead: 'Alguns produtos em que trabalhei. Problemas diferentes, solu\u00e7\u00f5es diferentes.',
    projectClient: 'PARA CLIENTE', projectOwn: 'PROJETO PR\u00d3PRIO', projectLink: 'Ver projeto',
    projectImageUnavailable: 'Imagem n\u00e3o dispon\u00edvel', galleryExpand: 'Ampliar imagem', galleryPrevious: 'Imagem anterior', galleryNext: 'Pr\u00f3xima imagem', galleryThumbnails: 'Miniaturas do projeto', galleryImage: 'Mostrar imagem', galleryClose: 'Fechar imagem ampliada', projectsLoading: 'Carregando projetos\u2026',
    projectsRefreshing: 'Atualizando projetos\u2026', projectsEmpty: 'Ainda n\u00e3o h\u00e1 projetos publicados.',
    projectsError: 'N\u00e3o foi poss\u00edvel carregar os projetos agora.',
    projectsStale: 'N\u00e3o foi poss\u00edvel atualizar a lista; mostrando os últimos dados carregados.',
    projectNote: 'Os projetos exibidos est\u00e3o publicados no portf\u00f3lio.', githubWork: 'Mais c\u00f3digo no GitHub',
    aboutKicker: 'SOBRE MIM', aboutTitle: 'Tecnologia com<br><i>sentido prático.</i>',
    aboutP1: 'Sou Jair Júnior, desenvolvedor e analista de dados com experiência em suporte técnico, automação e criação de produtos web.',
    aboutP2: 'Venho de mais de três anos em suporte técnico N2 e análise de dados (SQL, Power BI, Python). Gosto de entender o funcionamento de um negócio antes de escrever código; por isso trabalho tanto com frontend e backend quanto com painéis de dados.',
    aboutP3: 'Atualmente estou na Espanha e colaboro em projetos remotamente.',
    contactKicker: 'CONTATO', availability: 'DISPONÍVEL PARA NOVOS PROJETOS', contactTitle1: 'Tem um', contactTitle2: 'projeto em mente?',
    contactLead: 'Conte o que você precisa. Podemos conversar sobre um novo site, uma melhoria, um dashboard ou uma ideia ainda em desenvolvimento.',
    contactButton: 'Chame no WhatsApp', contactEmailButton: 'Envie um e-mail', base: 'ESPANHA · TRABALHO REMOTO', footerMade: 'DESIGN E DESENVOLVIMENTO PRÓPRIOS', backTop: 'VOLTAR AO TOPO',
    waMsg: 'Olá Jair, vi seu portfólio e gostaria de conversar sobre um projeto.', waTopic: 'Serviço', mailSubject: 'Contato sobre projeto web',
    pageTitle: 'Jair Júnior | Desenvolvedor Web e Analista de Dados na Espanha', meta: 'Desenvolvedor web e analista de dados na Espanha. Crio sites, aplicações sob medida e dashboards com Power BI, SQL e Python para empresas e profissionais.'
  },
  en: {
    skip: 'Skip to content', navLabel: 'Main navigation', homeLabel: 'Jair Júnior, home', langLabel: 'Language', menuOpen: 'Open menu', menuClose: 'Close menu',
    navServices: 'Services', navWork: 'Projects', navAbout: 'About', navContact: 'Contact', talk: "Let's talk",
    heroEyebrow: 'JAIR JÚNIOR / WEB DEVELOPMENT & DATA · SPAIN', heroTitle1: 'Clear ideas.', heroTitle2: 'Well-built websites.',
    heroIntro: 'I build custom websites, web apps and dashboards for businesses and professionals. Clear, fast and easy to maintain.',
    viewWork: 'See projects', startProject: 'Tell me your idea', scroll: 'SCROLL TO EXPLORE',
    mockLabel: 'JAIR / DIGITAL WORKSHOP', mockUrl: 'portfolio / work', mockCaption: 'SELECTED / WORKS', mockBig1: 'Built to', mockBig2: 'work.', mockSide: 'WEB + DATA',
    servicesKicker: 'SERVICES', servicesTitle: 'What I can<br><i>build for you.</i>',
    servicesLead: 'Every business is different. My job is to find a useful solution that is easy to maintain and enjoyable to use.',
    service1Title: 'Websites', service1Desc: 'Professional, fast and responsive websites, with the structure and content your business needs.',
    service2Title: 'Landing pages', service2Desc: 'Focused pages built to introduce an offer, a service or an idea clearly.',
    service3Title: 'Web apps and systems', service3Desc: 'Admin panels, private areas, catalogs, bookings and custom integrations.',
    service4Title: 'Dashboards and data', service4Desc: 'Power BI dashboards, SQL queries and report automation, so you can decide with reliable data.',
    service5Title: 'Improvements and maintenance', service5Desc: 'Design updates, new features, bug fixes and performance improvements.',
    quoteNote: 'Every project is quoted individually. Tell me what you need and I will reply with a proposal.', quoteCta: 'Request a quote',
    processTitle: 'How we work together',
    step1Title: 'Conversation', step1Desc: 'You tell me what you need and who it is for.',
    step2Title: 'Proposal', step2Desc: 'I send scope, timeline and quote in writing.',
    step3Title: 'Development', step3Desc: 'I share progress along the way so you can give feedback before delivery.',
    step4Title: 'Delivery', step4Desc: 'Launch and final adjustments. Maintenance afterwards if you need it.',
    projectsKicker: 'PROJECTS', projectsTitle: 'Less talk.<br><i>More building.</i>',
    projectsLead: 'A few products I have worked on. Different problems, different solutions.',
    projectClient: 'CLIENT PROJECT', projectOwn: 'OWN PROJECT', projectLink: 'View project',
    projectImageUnavailable: 'Image unavailable', galleryExpand: 'Expand image', galleryPrevious: 'Previous image', galleryNext: 'Next image', galleryThumbnails: 'Project thumbnails', galleryImage: 'Show image', galleryClose: 'Close enlarged image', projectsLoading: 'Loading projects\u2026',
    projectsRefreshing: 'Refreshing projects\u2026', projectsEmpty: 'There are no published projects yet.',
    projectsError: 'Projects could not be loaded right now.',
    projectsStale: 'The list could not be refreshed; showing the most recently loaded projects.',
    projectNote: 'The projects shown here are published on the portfolio.', githubWork: 'More code on GitHub',
    aboutKicker: 'ABOUT ME', aboutTitle: 'Technology with<br><i>a practical purpose.</i>',
    aboutP1: 'I’m Jair Júnior, a developer and data analyst with a background in technical support, automation and building web products.',
    aboutP2: 'I come from more than three years in L2 technical support and data analysis (SQL, Power BI, Python). I like to understand how a business works before writing code, which is why I work on frontend, backend and dashboards.',
    aboutP3: 'I’m currently based in Spain and collaborate on projects remotely.',
    contactKicker: 'CONTACT', availability: 'OPEN FOR NEW PROJECTS', contactTitle1: 'Have a project', contactTitle2: 'in mind?',
    contactLead: 'Tell me what you need. We can discuss a new website, an improvement, a dashboard, or an idea that is still taking shape.',
    contactButton: 'Message me on WhatsApp', contactEmailButton: 'Send me an email', base: 'SPAIN · REMOTE WORK', footerMade: 'INDEPENDENT DESIGN & DEVELOPMENT', backTop: 'BACK TO TOP',
    waMsg: 'Hi Jair, I saw your portfolio and would like to discuss a project.', waTopic: 'Service', mailSubject: 'Web project inquiry',
    pageTitle: 'Jair Júnior | Web Developer and Data Analyst in Spain', meta: 'Web developer and data analyst in Spain. I build websites, custom applications, and dashboards with Power BI, SQL, and Python for businesses and professionals.'
  }
};

const DEFAULT_LANG = 'es';
const languageButtons = [...document.querySelectorAll('[data-lang]')];
const menuBtn = document.querySelector('.menu-toggle');
const nav = document.querySelector('.nav');
let language = DEFAULT_LANG;

function whatsappUrl(topicKey) {
  const t = i18n[language];
  const topic = topicKey && t[topicKey] ? '\n' + t.waTopic + ': ' + t[topicKey] : '';
  return 'https://wa.me/' + CONTACT.whatsapp + '?text=' + encodeURIComponent(t.waMsg + topic);
}

function formatPhone(n) {
  const m = /^(\d{2})(\d{3})(\d{3})(\d{3})$/.exec(n);
  return '+' + (m ? m.slice(1).join(' ') : n);
}

function updateMenuLabel() {
  const open = nav.classList.contains('is-open');
  menuBtn.setAttribute('aria-label', i18n[language][open ? 'menuClose' : 'menuOpen']);
}

function changeLanguage(lang, persist) {
  if (!i18n[lang]) lang = DEFAULT_LANG;
  language = lang;
  const t = i18n[lang];
  document.documentElement.lang = lang === 'pt' ? 'pt-BR' : lang;
  document.title = t.pageTitle;
  document.querySelector('meta[name="description"]').content = t.meta;
  document.querySelector('meta[property="og:title"]').content = t.pageTitle;
  document.querySelector('meta[property="og:description"]').content = t.meta;
  document.querySelector('meta[name="twitter:title"]').content = t.pageTitle;
  document.querySelector('meta[name="twitter:description"]').content = t.meta;
  document.querySelectorAll('[data-i18n]').forEach(el => {
    const value = t[el.dataset.i18n];
    if (value === undefined) return;
    if (value.indexOf('<') !== -1) el.innerHTML = value; else el.textContent = value;
  });
  document.querySelectorAll('[data-aria]').forEach(el => {
    const value = t[el.dataset.aria];
    if (value !== undefined) el.setAttribute('aria-label', value);
  });
  document.querySelectorAll('[data-whatsapp]').forEach(a => { a.href = whatsappUrl(a.dataset.waTopic); });
  document.querySelectorAll('[data-wa-text]').forEach(a => { a.textContent = formatPhone(CONTACT.whatsapp); });
  const hasEmail = Boolean(CONTACT.email);
  document.querySelectorAll('[data-email-wrap]').forEach(w => { w.hidden = !hasEmail; });
  document.querySelectorAll('[data-email]').forEach(a => {
    if (!hasEmail) return;
    a.href = 'mailto:' + CONTACT.email + '?subject=' + encodeURIComponent(t.mailSubject);
    if (a.hasAttribute('data-email-text')) a.textContent = CONTACT.email;
  });
  languageButtons.forEach(b => {
    const active = b.dataset.lang === lang;
    b.classList.toggle('active', active);
    b.setAttribute('aria-pressed', String(active));
  });
  updateMenuLabel();
  if (typeof window.loadPublicProjects === 'function') window.loadPublicProjects(lang, t);
  if (persist) { try { localStorage.setItem('jb-language', lang); } catch (e) {} }
}

function detectLanguage() {
  const fromUrl = new URLSearchParams(location.search).get('lang');
  if (fromUrl && i18n[fromUrl]) return fromUrl;
  let stored = null;
  try { stored = localStorage.getItem('jb-language'); } catch (e) {}
  if (stored && i18n[stored]) return stored;
  const preferred = navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language || DEFAULT_LANG];
  for (const code of preferred) {
    const base = String(code).toLowerCase().split('-')[0];
    if (i18n[base]) return base;
  }
  return DEFAULT_LANG;
}

languageButtons.forEach(b => b.addEventListener('click', () => changeLanguage(b.dataset.lang, true)));
changeLanguage(detectLanguage(), false);

menuBtn.addEventListener('click', () => {
  const open = nav.classList.toggle('is-open');
  menuBtn.setAttribute('aria-expanded', String(open));
  updateMenuLabel();
});
nav.querySelectorAll('a').forEach(a => a.addEventListener('click', () => {
  nav.classList.remove('is-open');
  menuBtn.setAttribute('aria-expanded', 'false');
  updateMenuLabel();
}));
document.addEventListener('keydown', e => {
  if (e.key === 'Escape' && nav.classList.contains('is-open')) {
    nav.classList.remove('is-open');
    menuBtn.setAttribute('aria-expanded', 'false');
    updateMenuLabel();
    menuBtn.focus();
  }
});
document.getElementById('year').textContent = String(new Date().getFullYear());

// La marca vuelve arriba sin depender del scroll suave.
const brandLink = document.querySelector('a.brand');
if (brandLink) {
  brandLink.addEventListener('click', event => {
    event.preventDefault();
    window.scrollTo({ top: 0, left: 0, behavior: 'instant' });
    if (location.hash) history.replaceState(null, '', location.pathname + location.search);
  });
}
