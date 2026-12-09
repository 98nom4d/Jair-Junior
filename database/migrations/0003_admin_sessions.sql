CREATE TABLE admin_sessions (
  session_hash TEXT PRIMARY KEY,
  expires_at INTEGER NOT NULL
);

CREATE INDEX idx_admin_sessions_expires_at ON admin_sessions(expires_at);

CREATE TABLE admin_login_attempts (
  source_hash TEXT PRIMARY KEY,
  window_started INTEGER NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts >= 0),
  blocked_until INTEGER
);

CREATE INDEX idx_admin_login_attempts_blocked_until ON admin_login_attempts(blocked_until);
