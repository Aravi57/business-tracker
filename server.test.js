import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './server/app.js';
import { hashPassword } from './server/password.js';

const pg = new PGlite(), PW = 'test-only-password';
const schema = readFileSync('db/schema.sql', 'utf8');
await pg.exec(schema); await pg.exec(schema); // running setup twice is safe
const passwordHash = await hashPassword(PW);
const query = (s, p) => pg.query(s, p);
const app = createApp({ query, passwordHash, sessionSecret: 's' });
const send = async (op, args, { cookie = '', ip = '1.1.1.1', origin = 'https://x.test', on = app } = {}) => {
  const r = await on(new Request('https://x.test/api/rpc', { method: 'POST', headers: { origin, cookie, host: 'x.test', 'x-real-ip': ip }, body: JSON.stringify({ op, args }) }));
  return { status: r.status, set: r.headers.get('set-cookie'), ...(await r.json()) };
};
const cookie = (await send('signIn', { password: PW })).set.split(';')[0];
const mine = (op, args) => send(op, args, { cookie });
const base = { kind: 'income', amount: 1234.5, gst: 10, occurred_on: '2026-12-25', category_id: null, party: "O'Neil", note: '', method: 'UPI', paid: false };

test('nothing is readable or writable without a valid session', async () => {
  for (const op of ['entries', 'categories', 'addEntry', 'updateEntry', 'deleteEntry', 'addCategories', 'renameCategory', 'deleteCategory'])
    for (const c of ['', 'bt_session=', 'bt_session=9999999999999.abc', cookie.slice(0, -1) + (cookie.endsWith('0') ? '1' : '0')]) assert.equal((await send(op, { data: base }, { cookie: c })).status, 401, op);
  const later = cookie.replace(/=(\d+)/, (_, n) => `=${Number(n) + 1}`);
  assert.equal((await send('entries', {}, { cookie: later })).status, 401);
});
test('cookie is locked down, and other sites are refused', async () => {
  assert.match((await send('signIn', { password: PW })).set, /HttpOnly; SameSite=Strict; Max-Age=2592000; Secure/);
  assert.equal((await send('entries', {}, { cookie, origin: 'https://evil.test' })).status, 403);
  assert.equal((await send('entries', {}, { cookie, origin: 'null' })).status, 403);
});
test('changing the password ends old sessions', async () => {
  const on = createApp({ query, passwordHash: await hashPassword('another-password'), sessionSecret: 's' });
  assert.equal((await send('entries', {}, { cookie, on })).status, 401);
});
test('guessing is limited per address', async () => {
  const got = await Promise.all(Array.from({ length: 14 }, () => send('signIn', { password: 'no' }, { ip: '9.9.9.9' })));
  assert.equal(got.filter((r) => r.status === 401).length, 10);
  assert.equal((await send('signIn', { password: PW }, { ip: '9.9.9.9' })).status, 429);
  assert.equal((await send('signIn', { password: PW }, { ip: '8.8.8.8' })).status, 200);
  await pg.query("update bt_login_attempts set window_start = now() - interval '16 minutes'");
  assert.equal((await send('signIn', { password: PW }, { ip: '9.9.9.9' })).status, 200);
});
test('entries and categories work end to end', async () => {
  const made = await mine('addCategories', { list: [{ kind: 'income', name: 'Sales' }, { kind: 'expense', name: 'Rent' }] });
  assert.equal(made.data.length, 2);
  assert.equal((await mine('addCategories', { list: [{ kind: 'income', name: 'Sales' }] })).data.length, 0);
  const [sales, rent] = made.data;
  const a = (await mine('addEntry', { data: { ...base, category_id: sales.id, id: 'x', created_at: 'x' } })).data;
  assert.deepEqual([a.amount, a.occurred_on, a.party, a.paid], ['1234.50', '2026-12-25', "O'Neil", false]);
  assert.equal((await mine('addEntry', { data: { ...base, category_id: rent.id } })).status, 400);
  for (const bad of [{ amount: 0 }, { gst: 5000 }, { occurred_on: 'soon' }, { method: 'Barter' }, { kind: 'x' }]) assert.equal((await mine('addEntry', { data: { ...base, ...bad } })).status, 400);
  assert.equal((await mine('updateEntry', { id: a.id, data: { paid: true } })).data.paid, true);
  assert.equal((await mine('renameCategory', { id: sales.id, name: 'Shop' })).data.name, 'Shop');
  await mine('deleteCategory', { id: sales.id });
  const left = (await mine('entries')).data;
  assert.equal(left.length, 1); assert.equal(left[0].category_id, null);
  await mine('deleteEntry', { id: a.id });
  assert.equal((await mine('deleteEntry', { id: a.id })).status, 404);
  assert.equal((await mine('constructor')).status, 400);
});
