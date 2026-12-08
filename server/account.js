import { randomBytes } from 'node:crypto';
import { readProfile, withUser } from './db.js';
import { hashPassword, verifyPassword } from './password.js';
import { normalizeEmail, validateAuth, validateProfile } from '../src/validation.js';

export async function mountAccountRoutes(
  app,
  { pool, authLimiter, establishSession, requireUser, production },
) {
  const dummyHash = await hashPassword(randomBytes(32).toString('hex'));
  app.get('/api/auth/session', async (req, res) => {
    const user = req.session.userId ? await readProfile(pool, req.session.userId) : null;
    res.json({ user: user || null });
  });
  app.post('/api/auth/login', authLimiter, async (req, res) => {
    const errors = validateAuth(req.body || {}, 'login');
    if (Object.keys(errors).length)
      return res.status(422).json({ message: 'Проверьте заполненные поля.', errors });
    const { rows } = await pool.query('SELECT id, password_hash FROM users WHERE email = $1', [
      normalizeEmail(req.body.email),
    ]);
    const valid = await verifyPassword(req.body.password, rows[0]?.password_hash || dummyHash);
    if (!rows[0] || !valid)
      return res
        .status(401)
        .json({ message: 'Неверная почта или пароль. Проверьте данные и попробуйте ещё раз.' });
    await establishSession(req, rows[0].id);
    res.json({ user: await readProfile(pool, rows[0].id) });
  });
  app.post('/api/auth/logout', async (req, res) => {
    await new Promise((resolve, reject) =>
      req.session.destroy((error) => (error ? reject(error) : resolve())),
    );
    res.clearCookie('semester.sid', {
      httpOnly: true,
      sameSite: 'lax',
      secure: production,
      path: '/',
    });
    res.json({ ok: true });
  });
  app.get('/api/profile', requireUser, async (req, res) => {
    const user = await readProfile(pool, req.session.userId);
    if (!user) return res.status(401).json({ message: 'Войдите в аккаунт заново.' });
    res.json({ user });
  });
  app.patch('/api/profile', requireUser, async (req, res) => {
    const errors = validateProfile(req.body || {});
    if (Object.keys(errors).length)
      return res.status(422).json({ message: 'Проверьте заполненные поля.', errors });
    await withUser(pool, req.session.userId, (client) =>
      client.query('UPDATE profiles SET name = $1, timezone = $2 WHERE id = $3', [
        req.body.name.trim(),
        req.body.timezone,
        req.session.userId,
      ]),
    );
    res.json({ user: await readProfile(pool, req.session.userId) });
  });
}
