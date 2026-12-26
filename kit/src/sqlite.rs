//! Minimal SQLite wrapper shared by the services (bundled rusqlite, WAL, migrations).

use anyhow::{anyhow, Context, Result};
use rusqlite::Connection;
use std::path::Path;
use std::sync::{Arc, Mutex};

/// Shared database handle. SQLite is single-writer; a mutex keeps it simple and correct.
#[derive(Clone)]
pub struct Db {
    conn: Arc<Mutex<Connection>>,
    path: String,
}

impl Db {
    /// Open (creating parent directories if needed) and apply the standard pragmas.
    pub fn open(path: impl AsRef<Path>) -> Result<Self> {
        let p = path.as_ref();
        if let Some(parent) = p.parent() {
            if !parent.as_os_str().is_empty() {
                std::fs::create_dir_all(parent)
                    .with_context(|| format!("creating db dir {}", parent.display()))?;
            }
        }
        let conn =
            Connection::open(p).with_context(|| format!("opening sqlite db {}", p.display()))?;
        conn.execute_batch(
            "PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000;",
        )?;
        Ok(Self {
            conn: Arc::new(Mutex::new(conn)),
            path: p.display().to_string(),
        })
    }

    /// Database path (for logs/CLI output).
    pub fn path(&self) -> &str {
        &self.path
    }

    /// Run a closure with the locked connection.
    pub fn with<T>(&self, f: impl FnOnce(&mut Connection) -> Result<T>) -> Result<T> {
        let mut guard = self
            .conn
            .lock()
            .map_err(|_| anyhow!("database lock poisoned"))?;
        f(&mut guard)
    }

    /// Apply a set of idempotent migration statements (e.g. `CREATE TABLE IF NOT EXISTS …`).
    pub fn migrate(&self, statements: &[&str]) -> Result<()> {
        self.with(|conn| {
            for stmt in statements {
                conn.execute_batch(stmt)?;
            }
            Ok(())
        })
    }

    /// Run `PRAGMA integrity_check` and fail unless it returns `ok`.
    pub fn integrity_check(&self) -> Result<()> {
        self.with(|conn| {
            let result: String = conn.query_row("PRAGMA integrity_check", [], |row| row.get(0))?;
            if result == "ok" {
                Ok(())
            } else {
                Err(anyhow!("integrity_check returned: {result}"))
            }
        })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn opens_migrates_and_checks_integrity() {
        let dir = tempfile::tempdir().expect("tempdir");
        let db = Db::open(dir.path().join("test.db")).expect("open");
        db.migrate(&[
            "CREATE TABLE IF NOT EXISTS items (id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL);",
        ])
        .expect("migrate");
        db.with(|conn| {
            conn.execute("INSERT INTO items (name) VALUES (?1)", ["alpha"])?;
            let count: i64 = conn.query_row("SELECT count(*) FROM items", [], |r| r.get(0))?;
            assert_eq!(count, 1);
            Ok(())
        })
        .expect("insert");
        db.integrity_check().expect("integrity");
    }
}
