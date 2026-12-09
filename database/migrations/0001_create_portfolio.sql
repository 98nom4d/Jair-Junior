CREATE TABLE projects (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  slug TEXT NOT NULL UNIQUE,
  category TEXT CHECK (category IS NULL OR category IN ('client', 'own')),
  cover_image TEXT,
  live_url TEXT,
  repository_url TEXT,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'published')),
  display_order INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
  updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
);

CREATE TABLE project_translations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  language TEXT NOT NULL CHECK (language IN ('es', 'pt', 'en')),
  title TEXT,
  type TEXT,
  description TEXT,
  UNIQUE (project_id, language)
);

CREATE TABLE project_technologies (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  technology TEXT NOT NULL CHECK (length(trim(technology)) > 0),
  UNIQUE (project_id, technology)
);

CREATE TABLE project_images (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  project_id INTEGER NOT NULL REFERENCES projects(id) ON DELETE CASCADE,
  image_key TEXT NOT NULL UNIQUE,
  alt_text TEXT,
  display_order INTEGER NOT NULL DEFAULT 0
);

CREATE INDEX idx_projects_public_order
  ON projects(status, display_order, id);
CREATE INDEX idx_project_translations_language
  ON project_translations(language, project_id);
CREATE INDEX idx_project_technologies_project
  ON project_technologies(project_id, id);
CREATE INDEX idx_project_images_project_order
  ON project_images(project_id, display_order, id);
