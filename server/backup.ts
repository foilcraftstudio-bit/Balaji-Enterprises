import { backup as sqliteBackup, type DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import { todayISO } from './utils/format.ts';

export function getBackupsDir(): string {
  return process.env.CRM_BACKUPS_DIR
    ? path.resolve(process.env.CRM_BACKUPS_DIR)
    : path.resolve(process.cwd(), 'backups');
}

export interface BackupFileInfo {
  filename: string;
  sizeBytes: number;
  createdAt: string;
}

export function listBackups(): BackupFileInfo[] {
  const dir = getBackupsDir();
  if (!fs.existsSync(dir)) return [];
  const files = fs
    .readdirSync(dir)
    .filter((f) => f.endsWith('.db') && f.startsWith('crm-'))
    .map((filename) => {
      const st = fs.statSync(path.join(dir, filename));
      return {
        filename,
        sizeBytes: st.size,
        createdAt: st.mtime.toISOString(),
      };
    })
    .sort((a, b) => b.filename.localeCompare(a.filename));
  return files;
}

export function pruneOldBackups(maxKeep = 30): number {
  const files = listBackups().filter((f) => !f.filename.startsWith('crm-pre-'));
  if (files.length <= maxKeep) return 0;
  const dir = getBackupsDir();
  const toDelete = files.slice(maxKeep);
  for (const f of toDelete) {
    try {
      fs.unlinkSync(path.join(dir, f.filename));
    } catch {
      // ignore locked file
    }
  }
  return toDelete.length;
}

export async function runDailyBackup(
  db: DatabaseSync,
  options?: { force?: boolean; maxKeep?: number }
): Promise<{ created: boolean; filename: string; pruned: number }> {
  const dir = getBackupsDir();
  fs.mkdirSync(dir, { recursive: true });

  const today = todayISO();
  const dailyName = `crm-${today}.db`;
  const dailyPath = path.join(dir, dailyName);

  if (!options?.force && fs.existsSync(dailyPath)) {
    const pruned = pruneOldBackups(options?.maxKeep ?? 30);
    return { created: false, filename: dailyName, pruned };
  }

  let filename = dailyName;
  let targetPath = dailyPath;
  if (options?.force && fs.existsSync(dailyPath)) {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
    filename = `crm-${today}-${stamp}.db`;
    targetPath = path.join(dir, filename);
  }

  await sqliteBackup(db, targetPath);
  const pruned = pruneOldBackups(options?.maxKeep ?? 30);
  return { created: true, filename, pruned };
}

export function startBackupScheduler(getDbFn: () => DatabaseSync): NodeJS.Timeout {
  const runSafe = () => {
    try {
      const db = getDbFn();
      void runDailyBackup(db).catch((err) => {
        console.error('Automatic backup error:', err);
      });
    } catch (err) {
      console.error('Automatic backup check error:', err);
    }
  };

  runSafe();
  return setInterval(runSafe, 6 * 60 * 60 * 1000);
}
