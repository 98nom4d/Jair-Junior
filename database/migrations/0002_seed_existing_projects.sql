-- Preserve the three projects currently displayed by the portfolio.
INSERT INTO projects (id, slug, category, status, display_order) VALUES
  (1, 'sar', 'client', 'published', 1),
  (2, 'sav', 'client', 'published', 2),
  (3, 'vem-de-la', 'own', 'published', 3);

INSERT INTO project_translations
  (project_id, language, title, type, description)
VALUES
  (1, 'es', 'SAR', 'GESTIÓN / E-COMMERCE', 'Sistema de gestión para relojería: catálogo, taller, órdenes de servicio, stock y tienda online.'),
  (1, 'pt', 'SAR', 'GESTÃO / E-COMMERCE', 'Sistema de gestão para relojoarias: catálogo, oficina, ordens de serviço, estoque e loja online.'),
  (1, 'en', 'SAR', 'MANAGEMENT / E-COMMERCE', 'Watch shop management system: catalog, workshop, service orders, inventory and online store.'),
  (2, 'es', 'SAV', 'TRANSPORTE / OPERACIONES', 'Plataforma para la gestión de transporte: rutas, pasajeros, flota, billetes y operaciones.'),
  (2, 'pt', 'SAV', 'TRANSPORTE / OPERAÇÕES', 'Plataforma de gestão de transporte: rotas, passageiros, frota, passagens e operações.'),
  (2, 'en', 'SAV', 'TRANSPORT / OPERATIONS', 'Transport management platform covering routes, passengers, fleet, tickets and operations.'),
  (3, 'es', 'Vem de Lá', 'TIENDA ONLINE / PRODUCTO', 'Concepto de e-commerce de cajas de regalo, con catálogo, pedidos y opciones personalizadas.'),
  (3, 'pt', 'Vem de Lá', 'LOJA ONLINE / PRODUTO', 'Projeto de e-commerce de caixas de presentes, com catálogo, pedidos e opções personalizadas.'),
  (3, 'en', 'Vem de Lá', 'ONLINE STORE / PRODUCT', 'Gift box e-commerce concept with catalog, orders and customizable options.');

INSERT INTO project_technologies (project_id, technology) VALUES
  (1, 'Django'), (1, 'Next.js'), (1, 'PostgreSQL'),
  (2, 'Django'), (2, 'Next.js'), (2, 'API REST'),
  (3, 'Next.js'), (3, 'Django'), (3, 'PostgreSQL');

-- DNI Security: only seed details supplied by the site owner. The missing
-- translations, description, technologies and images remain editable/empty.
INSERT INTO projects (id, slug, category, live_url, status, display_order)
VALUES (4, 'dni-security', 'client', 'https://dni-security.jbarros848.workers.dev/', 'published', 4);

INSERT INTO project_translations (project_id, language, title)
VALUES
  (4, 'es', 'DNI Security'),
  (4, 'pt', 'DNI Security'),
  (4, 'en', 'DNI Security');

-- Preserve the commented BI card as a draft, including its original placeholder
-- copy and technologies. Its client/own category was not specified.
INSERT INTO projects (id, slug, status, display_order)
VALUES (5, 'proyecto-datos-bi', 'draft', 5);

INSERT INTO project_translations (project_id, language, title, type, description)
VALUES (5, 'es', 'Nombre del proyecto', 'DATOS / BI', 'Descripción en una o dos frases.');

INSERT INTO project_technologies (project_id, technology) VALUES
  (5, 'Python'), (5, 'Airflow'), (5, 'PostgreSQL'), (5, 'Power BI');
