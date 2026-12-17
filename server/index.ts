import express from 'express';
import os from 'node:os';
import path from 'node:path';
import { createServer as createViteServer } from 'vite';
import { createApp } from './app.ts';
import { startBackupScheduler } from './backup.ts';
import { closeDb, getDb } from './db.ts';

function getLanIPv4(): string | null {
  const nets = os.networkInterfaces();
  for (const list of Object.values(nets)) {
    if (!list) continue;
    for (const net of list) {
      if (net.family === 'IPv4' && !net.internal) {
        return net.address;
      }
    }
  }
  return null;
}

async function startServer() {
  const app = createApp();
  const isProd = process.env.NODE_ENV === 'production' || process.argv.includes('--prod');

  if (!isProd) {
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  const backupTimer = startBackupScheduler(getDb);
  const PORT = Number(process.env.PORT) || 3000;

  const server = app.listen(PORT, '0.0.0.0', () => {
    const lanIp = getLanIPv4();
    console.log(`\nMurugan Enterprise CRM running locally:`);
    console.log(`  PC:    http://localhost:${PORT}`);
    if (lanIp) {
      console.log(`  Phone: http://${lanIp}:${PORT} (on same Wi-Fi)`);
    }
    console.log(`  DB:    ./data/crm.db\n`);
  });

  const shutdown = () => {
    clearInterval(backupTimer);
    server.close();
    closeDb();
    process.exit(0);
  };

  process.on('SIGINT', shutdown);
  process.on('SIGTERM', shutdown);
}

startServer().catch((err) => {
  console.error('Failed to start Murugan Enterprise CRM:', err);
  process.exit(1);
});
