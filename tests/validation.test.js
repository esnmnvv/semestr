import test from 'node:test';
import assert from 'node:assert/strict';
import { validateAuth, validateProfile, normalizeEmail } from '../src/validation.js';

const account = {
  name: 'Алина',
  email: 'ALINA@example.com ',
  password: 'Good-password-8',
  confirmPassword: 'Good-password-8',
};
test('registration accepts a valid account and normalizes email', () => {
  assert.deepEqual(validateAuth(account, 'register'), {});
  assert.equal(normalizeEmail(account.email), 'alina@example.com');
});
test('registration rejects whitespace names, malformed email and mismatched passwords', () => {
  const result = validateAuth(
    { ...account, name: '  ', email: 'a@', confirmPassword: 'no' },
    'register',
  );
  assert.deepEqual(Object.keys(result).sort(), ['confirmPassword', 'email', 'name']);
});
test('password limits are inclusive; whitespace in passwords is preserved', () => {
  for (const size of [8, 128])
    assert.equal(
      validateAuth({ ...account, password: ' '.repeat(size) }, 'login').password,
      undefined,
    );
  for (const size of [7, 129])
    assert.ok(validateAuth({ ...account, password: 'a'.repeat(size) }, 'login').password);
});
test('server validators reject non-string payloads and invalid zones', () => {
  assert.equal(Object.keys(validateAuth({ email: {}, password: 123 }, 'login')).length, 2);
  assert.deepEqual(Object.keys(validateProfile({ name: [], timezone: 'Planet/Mars' })).sort(), [
    'name',
    'timezone',
  ]);
  assert.deepEqual(validateProfile({ name: '  Алина  ', timezone: 'Asia/Bishkek' }), {});
  assert.ok(validateProfile({ name: 'а'.repeat(101), timezone: 'UTC' }).name);
  assert.ok(validateProfile({ name: 'Алина', timezone: '+06:00' }).timezone);
});

test('stage 40 rejects invalid subject fields and accepts boundary lengths', async () => {
  const { validateSubject } = await import('../src/validation.js');
  assert.deepEqual(
    validateSubject({ name: 'a'.repeat(100), teacher: 'b'.repeat(150), color: '#aBc123' }),
    {},
  );
  assert.deepEqual(
    Object.keys(validateSubject({ name: ' ', teacher: ' ', color: '#xyz' })).sort(),
    ['color', 'name', 'teacher'],
  );
});
test('stage 40 validates real calendar dates, optional time, description and subject IDs', async () => {
  const { validateTask } = await import('../src/validation.js');
  const body = {
    title: 'Работа',
    subject_id: '11111111-1111-4111-8111-111111111111',
    due_date: '2028-02-29',
    description: 'a'.repeat(3000),
  };
  assert.deepEqual(validateTask(body), {});
  for (const due_date of ['2027-02-29', '2026-04-31', '0000-01-01', '2026-13-01', ''])
    assert.ok(validateTask({ ...body, due_date }).due_date);
  assert.ok(validateTask({ ...body, due_time: '23:60' }).due_time);
  assert.ok(validateTask({ ...body, description: 'a'.repeat(3001) }).description);
});
