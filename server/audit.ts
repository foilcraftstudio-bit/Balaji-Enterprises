import type { DatabaseSync } from 'node:sqlite';
import type { Response } from 'express';
import { nowIST } from './utils/format.ts';

export interface AuditActor {
  id: number | null;
  username: string;
}

export interface AuditEntry {
  id: number;
  timestamp: string;
  user_id: number | null;
  username: string;
  table_name: string;
  record_id: string;
  action: 'create' | 'update' | 'delete' | 'restore' | 'import';
  field_name: string;
  old_value: string | null;
  new_value: string | null;
  summary: string;
}

const sseClients = new Set<Response>();

export function registerSseClient(res: Response): void {
  sseClients.add(res);
  res.on('close', () => {
    sseClients.delete(res);
  });
}

export function broadcastAuditEntries(entries: AuditEntry[]): void {
  if (entries.length === 0 || sseClients.size === 0) return;
  for (const entry of entries) {
    const payload = `event: audit\ndata: ${JSON.stringify(entry)}\n\n`;
    for (const client of sseClients) {
      try {
        client.write(payload);
      } catch {
        sseClients.delete(client);
      }
    }
  }
}

export function withAuditActor<T>(
  db: DatabaseSync,
  actor: AuditActor,
  fn: () => T,
  options?: { suppressTriggers?: boolean }
): T {
  const beforeRow = db.prepare('SELECT COALESCE(MAX(id), 0) as max_id FROM audit_log').get() as {
    max_id: number;
  };
  const beforeMaxId = beforeRow.max_id;
  const ts = nowIST();
  const suppress = options?.suppressTriggers ? 1 : 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      'UPDATE _audit_context SET user_id = ?, username = ?, ts = ?, suppress_triggers = ? WHERE id = 1'
    ).run(actor.id, actor.username, ts, suppress);

    const result = fn();

    db.prepare(
      "UPDATE _audit_context SET user_id = NULL, username = 'system', ts = NULL, suppress_triggers = 0 WHERE id = 1"
    ).run();

    db.exec('COMMIT');

    const newRows = db
      .prepare('SELECT * FROM audit_log WHERE id > ? ORDER BY id ASC')
      .all(beforeMaxId) as unknown as AuditEntry[];
    broadcastAuditEntries(newRows);

    return result;
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback failure if not in transaction
    }
    try {
      db.prepare(
        "UPDATE _audit_context SET user_id = NULL, username = 'system', ts = NULL, suppress_triggers = 0 WHERE id = 1"
      ).run();
    } catch {
      // ignore reset failure
    }
    throw err;
  }
}

export function logImportAuditEntry(
  db: DatabaseSync,
  actor: AuditActor,
  summary: string,
  details: Record<string, unknown>
): AuditEntry {
  const ts = nowIST();
  const info = db
    .prepare(
      `INSERT INTO audit_log (timestamp, user_id, username, table_name, record_id, action, field_name, old_value, new_value, summary)
       VALUES (?, ?, ?, 'job_orders', 'excel-import', 'import', 'batch', NULL, ?, ?)`
    )
    .run(ts, actor.id, actor.username, JSON.stringify(details), summary);

  const inserted = db
    .prepare('SELECT * FROM audit_log WHERE id = ?')
    .get(Number(info.lastInsertRowid)) as unknown as AuditEntry;
  broadcastAuditEntries([inserted]);
  return inserted;
}
