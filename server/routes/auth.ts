import bcrypt from 'bcryptjs';
import express from 'express';
import {
  SESSION_COOKIE_NAME,
  createSession,
  destroySession,
  requireAdmin,
  requireAuth,
} from '../auth.ts';
import { getDb } from '../db.ts';
import { nowIST } from '../utils/format.ts';

export const authRouter = express.Router();

authRouter.post('/auth/login', (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';

  if (!username || !password) {
    res.status(400).json({ error: 'Username and password are required.' });
    return;
  }

  const db = getDb();
  const user = db
    .prepare('SELECT id, username, full_name, password_hash, role, is_active FROM users WHERE username = ?')
    .get(username) as
    | {
        id: number;
        username: string;
        full_name: string;
        password_hash: string;
        role: 'Admin' | 'Staff';
        is_active: number;
      }
    | undefined;

  if (!user || !user.is_active || !bcrypt.compareSync(password, user.password_hash)) {
    res.status(401).json({ error: 'Invalid username or password.' });
    return;
  }

  const token = createSession(user.id);
  res.cookie(SESSION_COOKIE_NAME, token, {
    httpOnly: true,
    sameSite: 'lax',
    path: '/',
    maxAge: 7 * 24 * 60 * 60 * 1000,
  });

  res.json({
    user: {
      id: user.id,
      username: user.username,
      full_name: user.full_name,
      role: user.role,
    },
  });
});

authRouter.post('/auth/logout', requireAuth, (req, res) => {
  destroySession(req.sessionToken);
  res.clearCookie(SESSION_COOKIE_NAME, { path: '/' });
  res.json({ ok: true });
});

authRouter.get('/auth/me', requireAuth, (req, res) => {
  res.json({ user: req.user });
});

authRouter.get('/users', requireAuth, requireAdmin, (_req, res) => {
  const db = getDb();
  const users = db
    .prepare('SELECT id, username, full_name, role, is_active, created_at FROM users ORDER BY id ASC')
    .all();
  res.json(users);
});

authRouter.post('/users', requireAuth, requireAdmin, (req, res) => {
  const username = typeof req.body?.username === 'string' ? req.body.username.trim().toLowerCase() : '';
  const fullName = typeof req.body?.full_name === 'string' ? req.body.full_name.trim() : '';
  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  const role = req.body?.role === 'Admin' ? 'Admin' : req.body?.role === 'Staff' ? 'Staff' : null;

  if (!username || username.length < 3) {
    res.status(400).json({ error: 'Username must be at least 3 characters.' });
    return;
  }
  if (!fullName) {
    res.status(400).json({ error: 'Full name is required.' });
    return;
  }
  if (!password || password.length < 6) {
    res.status(400).json({ error: 'Password must be at least 6 characters.' });
    return;
  }
  if (!role) {
    res.status(400).json({ error: 'Role must be Admin or Staff.' });
    return;
  }

  const db = getDb();
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    res.status(409).json({ error: `Username "${username}" already exists.` });
    return;
  }

  const hash = bcrypt.hashSync(password, 10);
  const info = db
    .prepare(
      'INSERT INTO users (username, full_name, password_hash, role, is_active, created_at) VALUES (?, ?, ?, ?, 1, ?)'
    )
    .run(username, fullName, hash, role, nowIST());

  res.status(201).json({ id: Number(info.lastInsertRowid) });
});

authRouter.patch('/users/:id', requireAuth, requireAdmin, (req, res) => {
  const id = Number(req.params.id);
  const db = getDb();
  const existing = db.prepare('SELECT * FROM users WHERE id = ?').get(id) as any;
  if (!existing) {
    res.status(404).json({ error: 'User not found.' });
    return;
  }

  const fullName =
    typeof req.body?.full_name === 'string' && req.body.full_name.trim()
      ? req.body.full_name.trim()
      : existing.full_name;
  const role = req.body?.role === 'Admin' || req.body?.role === 'Staff' ? req.body.role : existing.role;
  const isActive = req.body?.is_active !== undefined ? (req.body.is_active ? 1 : 0) : existing.is_active;

  if (req.user?.id === id && isActive === 0) {
    res.status(400).json({ error: 'You cannot deactivate your own Admin account.' });
    return;
  }

  let passwordHash = existing.password_hash;
  if (typeof req.body?.password === 'string' && req.body.password.length > 0) {
    if (req.body.password.length < 6) {
      res.status(400).json({ error: 'New password must be at least 6 characters.' });
      return;
    }
    passwordHash = bcrypt.hashSync(req.body.password, 10);
  }

  db.prepare('UPDATE users SET full_name = ?, role = ?, is_active = ?, password_hash = ? WHERE id = ?').run(
    fullName,
    role,
    isActive,
    passwordHash,
    id
  );

  res.json({ ok: true });
});
