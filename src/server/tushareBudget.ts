import { DatabaseSync } from 'node:sqlite';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * Shared with sidecar/tushare_bridge.py. Only request instants are stored.
 * Serialize reservation with BEGIN IMMEDIATE, then release the lock before waiting.
 */
export class SharedTushareBudget {
  private readonly db: DatabaseSync;
  private readonly limit: number;

  constructor(filename: string, limit: number) {
    this.limit = Math.max(1, Math.min(100, Math.floor(limit)));
    this.db = new DatabaseSync(filename);
    this.db.exec('PRAGMA busy_timeout = 1000; CREATE TABLE IF NOT EXISTS requests(at_ms INTEGER NOT NULL)');
  }

  reserve(now = Date.now(), priority=false): number {
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM requests WHERE at_ms <= ?').run(now - 60_000);
      const { count, first } = this.db.prepare('SELECT count(*) AS count, min(at_ms) AS first FROM requests')
        .get() as { count: number; first: number };
      // Hold back 12 of the ordinary rolling slots during market hours for the
      // two feeds every ten seconds. Never raise the configured hard ceiling.
      const minute=Math.floor((now+8*3600000)/60000)%1440;
      const active=(minute>=569&&minute<692)||(minute>=779&&minute<905);
      const ceiling=priority||!active?this.limit:this.limit-Math.min(12,Math.floor(this.limit/3));
      const wait = count < ceiling ? 0 : first + 60_000 - now;
      if (!wait) this.db.prepare('INSERT INTO requests VALUES (?)').run(now);
      this.db.exec('COMMIT');
      return wait;
    } catch (err) {
      this.db.exec('ROLLBACK');
      throw err;
    }
  }

  async acquire(priority=false) {
    for (;;) {
      const wait = this.reserve(Date.now(),priority);
      if (!wait) return;
      await sleep(wait + 5);
    }
  }

  count() {
    return Number(this.db.prepare('SELECT count(*) AS n FROM requests WHERE at_ms > ?').get(Date.now() - 60_000)?.n);
  }

  close() { this.db.close(); }
}
