import { DatabaseSync } from 'node:sqlite';
import { readFileSync, mkdirSync } from 'node:fs';
import path from 'node:path';

/** Local SQLite implements the subset of D1 used by the shared review service. */
export class LocalDatabase {
  constructor(filename = ':memory:') {
    if (filename !== ':memory:') mkdirSync(path.dirname(filename), { recursive: true });
    this.raw = new DatabaseSync(filename);
    this.raw.exec('PRAGMA foreign_keys = ON');
    this.raw.exec('PRAGMA busy_timeout = 5000');
  }

  /** Apply committed schema migrations at startup, never from an HTTP handler. */
  migrate(directory) {
    this.raw.exec('CREATE TABLE IF NOT EXISTS __vr_local_migrations (tag TEXT PRIMARY KEY NOT NULL)');
    const journal = JSON.parse(readFileSync(path.join(directory, 'meta/_journal.json'), 'utf8'));
    for (const entry of journal.entries) {
      if (this.raw.prepare('SELECT tag FROM __vr_local_migrations WHERE tag=?').get(entry.tag)) continue;
      this.raw.exec('BEGIN IMMEDIATE');
      try {
        this.raw.exec(readFileSync(path.join(directory, `${entry.tag}.sql`), 'utf8'));
        this.raw.prepare('INSERT INTO __vr_local_migrations (tag) VALUES (?)').run(entry.tag);
        this.raw.exec('COMMIT');
      } catch (error) { this.raw.exec('ROLLBACK'); throw error; }
    }
  }

  prepare(sql) { return new LocalStatement(this, sql); }

  /** Synchronous transaction execution prevents interleaved local request writes. */
  async batch(statements) {
    this.raw.exec('BEGIN IMMEDIATE');
    try {
      const results = statements.map(statement => statement.execute());
      this.raw.exec('COMMIT');
      return results;
    } catch (error) { this.raw.exec('ROLLBACK'); throw error; }
  }

  close() { this.raw.close(); }
}

/** A parameter-bound statement with D1-shaped results. */
class LocalStatement {
  constructor(database, sql, values = []) { Object.assign(this, { database, sql, values }); }
  bind(...values) { return new LocalStatement(this.database, this.sql, values); }
  async all() { return { results: this.database.raw.prepare(this.sql).all(...this.values), success: true, meta: {} }; }
  async first(column) { const row = this.database.raw.prepare(this.sql).get(...this.values); return column ? row?.[column] ?? null : row ?? null; }
  execute() { const result = this.database.raw.prepare(this.sql).run(...this.values); return { results: [], success: true, meta: { changes: Number(result.changes), last_row_id: Number(result.lastInsertRowid) } }; }
  async run() { return this.execute(); }
}
