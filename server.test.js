import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { PGlite } from '@electric-sql/pglite';
import { createApp } from './server/app.js';

const pg = new PGlite(), SITE = 'https://site.test';
const schema = readFileSync('db/schema.sql', 'utf8');
await pg.exec(schema); await pg.exec(schema); // running setup twice is safe
const app = createApp({ query: (q, p) => pg.query(q, p), origins: [SITE] });
const raw = (method, origin, body) => app(new Request('https://server.test/', { method, headers: origin ? { origin } : {}, body }));
const mine = async (op, args, origin = SITE) => { const r = await raw('POST', origin, JSON.stringify({ op, args })); return { status: r.status, cors: r.headers.get('access-control-allow-origin'), ...(await r.json()) }; };
const base = { kind: 'income', amount: 1234.5, gst: 10, occurred_on: '2026-12-25', category_id: null, party: "O'Neil", note: '', method: 'UPI', paid: false };

test('browsers on other sites are refused', async () => {
  assert.equal((await mine('entries')).cors, SITE);
  for (const o of ['https://evil.test', 'null', `${SITE}.evil.test`, '']) { const r = await mine('entries', {}, o); assert.equal(r.status, 403); assert.equal(r.cors, null); }
  assert.equal((await raw('OPTIONS', SITE)).status, 204); assert.equal((await raw('OPTIONS', 'https://evil.test')).status, 403);
});
test('malformed and oversized requests are refused', async () => {
  for (const b of ['', 'null', '[]', '{"op":"toString"}', '{"op":"addEntry"}']) assert.equal((await raw('POST', SITE, b)).status, 400, b);
  assert.equal((await raw('POST', SITE, 'x'.repeat(100001))).status, 413);
  assert.equal((await raw('GET', SITE)).status, 403);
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
test('a bill saves with all its entries, or not at all', async () => {
  const x = (kind, amount, o) => ({ ...base, kind, amount, gst: 0, ...o }), head = { bill_no: 'INV-1', bill_date: '2026-12-25', customer: 'Ravi', note: '' };
  const { data } = await mine('addBill', { bill: head, entries: [x('income', 50000), x('expense', 30000), x('expense', 2500.5)] });
  assert.equal(data.entries.length, 3); assert.ok(data.entries.every((e) => e.bill_id === data.bill.id)); assert.deepEqual([data.bill.bill_date, data.entries[2].amount], ['2026-12-25', '2500.50']);
  assert.equal((await mine('addBill', { bill: { ...head, bill_no: 'inv-1' }, entries: [] })).status, 409);
  const before = (await mine('entries')).data.length;
  assert.equal((await mine('addBill', { bill: { ...head, bill_no: 'INV-2' }, entries: [x('income', 5), x('expense', 0)] })).status, 400);
  assert.equal((await mine('bills')).data.length, 1); assert.equal((await mine('entries')).data.length, before);
  assert.equal((await mine('addBill', { bill: { ...head, bill_no: ' ' } })).status, 400); assert.equal((await mine('addBill', {})).status, 400);
  assert.equal((await mine('updateBill', { id: data.bill.id, bill: { ...head, bill_no: 'INV-9' } })).data.bill_no, 'INV-9');
  const loose = (await mine('addEntry', { data: base })).data; assert.equal(loose.bill_id, null);
  assert.equal((await mine('updateEntry', { id: loose.id, data: { bill_id: data.bill.id } })).data.bill_id, data.bill.id);
  const other = (await mine('addEntry', { data: base })).data;
  await mine('deleteBill', { id: data.bill.id });
  assert.deepEqual((await mine('entries')).data.map((e) => e.id), [other.id]);
  await mine('deleteEntry', { id: other.id });
});
