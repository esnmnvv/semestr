import { hashPassword } from './password.js';
import { readProfile } from './db.js';
import { DEFAULT_TIMEZONE, normalizeEmail, validateAuth } from '../src/validation.js';

// ФР 01 — регистрация: аккаунт и профиль создаются в одной транзакции.
export function mountRegistration(app, { pool, authLimiter, establishSession }) {
  app.post('/api/auth/register', authLimiter, async (req, res) => {
    const errors = validateAuth(req.body || {}, 'register');
    if (Object.keys(errors).length)
      return res.status(422).json({ message: 'Проверьте заполненные поля.', errors });
    const { name, password } = req.body;
    const email = normalizeEmail(req.body.email);
    const hash = await hashPassword(password);
    const client = await pool.connect();
    let id;
    try {
      await client.query('BEGIN');
      const { rows } = await client.query(
        'INSERT INTO users (email, password_hash) VALUES ($1, $2) RETURNING id',
        [email, hash],
      );
      id = rows[0].id;
      await client.query("SELECT set_config('app.user_id', $1, true)", [id]);
      await client.query('INSERT INTO profiles (id, name, timezone) VALUES ($1, $2, $3)', [
        id,
        name.trim(),
        DEFAULT_TIMEZONE,
      ]);
      await client.query('COMMIT');
    } catch (error) {
      await client.query('ROLLBACK');
      if (error.code === '23505')
        return res.status(409).json({
          message: 'Аккаунт с такой почтой уже существует. Войдите в него.',
          errors: { email: 'Эта почта уже зарегистрирована.' },
        });
      throw error;
    } finally {
      client.release();
    }
    await establishSession(req, id);
    res.status(201).json({ user: await readProfile(pool, id) });
  });
}
