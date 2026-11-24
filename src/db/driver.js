// Opens the database. Normally: one local SQLite file.
// With USE_TURSO=1 (the hosted app): a local copy that sends every write to Turso, so data survives a host that wipes its disk.
import Database from 'libsql';

/** libsql takes parameters as one array; the rest of the code passes them one by one. */
function wrap(raw) {
  return {
    exec: (sql) => raw.exec(sql),
    prepare(sql) {
      const st = raw.prepare(sql);
      return {
        run: (...args) => st.run(args),
        get: (...args) => st.get(args),
        all: (...args) => st.all(args),
      };
    },
  };
}

export function openDatabase(path) {
  const syncUrl = process.env.TURSO_DATABASE_URL;
  if (!usingTurso()) {
    const db = wrap(new Database(path));
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON; PRAGMA busy_timeout = 5000;');
    return db;
  }
  const raw = new Database(path, { syncUrl, authToken: process.env.TURSO_AUTH_TOKEN });
  raw.sync();
  return wrap(raw);
}

export function usingTurso() {
  if (process.env.USE_TURSO !== '1') return false;
  if (!process.env.TURSO_DATABASE_URL || !process.env.TURSO_AUTH_TOKEN) throw new Error('USE_TURSO=1 needs TURSO_DATABASE_URL and TURSO_AUTH_TOKEN.');
  return true;
}
