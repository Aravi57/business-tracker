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
  assert.equal((await raw('POST', SITE, 'x'.repeat(8000001))).status, 413);
  assert.equal((await raw('POST', SITE, JSON.stringify({ op: 'entries', args: 'x'.repeat(100001) }))).status, 413);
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
test('labourers, their payments, and removing them', async () => {
  const mani = (await mine('addLabourer', { name: 'Mani', salary: 800 })).data, spare = (await mine('addLabourer', { name: 'Spare', salary: 500 })).data;
  assert.deepEqual([mani.salary, mani.active], ['800.00', true]);
  assert.equal((await mine('addLabourer', { name: 'mani', salary: 900 })).status, 409);
  for (const bad of [{ name: 'X', salary: 0 }, { name: ' ', salary: 5 }, { name: 'X' }]) assert.equal((await mine('addLabourer', bad)).status, 400);
  const pay = { ...base, kind: 'expense', amount: 800, gst: 0, party: 'Mani', labourer_id: mani.id };
  const { bill, entries } = (await mine('addBill', { bill: { bill_no: 'L1', bill_date: '2026-12-25', customer: '', note: '' }, entries: [pay] })).data;
  assert.equal(entries[0].labourer_id, mani.id);
  assert.equal((await mine('addToBill', { id: bill.id, entries: [{ ...pay, occurred_on: '2026-12-26' }] })).data[0].bill_id, bill.id);
  assert.equal((await mine('addToBill', { id: bill.id, entries: [{ ...pay, kind: 'income' }] })).status, 400);
  assert.equal((await mine('updateLabourer', { id: mani.id, name: 'Mani K', salary: 900 })).data.salary, '900.00');
  assert.ok((await mine('entries')).data.every((e) => e.amount === '800.00')); // old payments keep their amount
  assert.equal((await mine('removeLabourer', { id: mani.id })).data.deleted, false); assert.equal((await mine('removeLabourer', { id: spare.id })).data.deleted, true);
  assert.deepEqual((await mine('labourers')).data.map((l) => [l.name, l.active]), [['Mani K', false]]);
  assert.equal((await mine('addLabourer', { name: 'Mani K', salary: 900 })).status, 200); // the name is free again
  await mine('deleteBill', { id: bill.id }); assert.equal((await mine('entries')).data.length, 0);
});
test('part payments: at the start, later, too much, and removed', async () => {
  const x = (kind, amount, o) => ({ ...base, kind, amount, gst: 0, ...o }), head = { bill_no: 'P1', bill_date: '2026-12-25', customer: 'Ravi', note: '' };
  assert.equal((await mine('addBill', { bill: head, entries: [x('income', 10, { pay: 11 })] })).status, 400);
  const lab = (await mine('addLabourer', { name: 'Part', salary: 100 })).data;
  const { bill, entries, payments } = (await mine('addBill', { bill: head, entries: [x('income', 6000, { pay: 6000 }), x('income', 4000.5, { pay: 0 }), x('expense', 500, { pay: 200 }), x('expense', 100, { labourer_id: lab.id, paid: false })] })).data;
  assert.deepEqual(payments.map((p) => [p.amount, p.paid_on]).sort(), [['200.00', '2026-12-25'], ['6000.00', '2026-12-25']]);
  assert.deepEqual(entries.map((e) => [e.amount, e.paid]).sort(), [['100.00', false], ['4000.50', false], ['500.00', false], ['6000.00', true]]);
  const pay = (kind, amount, o) => mine('addPayment', { bill_id: bill.id, kind, amount, paid_on: '2026-12-28', ...o });
  assert.deepEqual([(await pay('income', 4000.51)).error.code, (await pay('expense', 301)).error.code], ['too_much', 'too_much']); // labour is not part of it
  for (const bad of [0, -5, 'x']) assert.ok((await pay('income', bad)).status >= 400);
  assert.equal((await mine('payments')).data.length, 2);
  assert.deepEqual((await pay('income', 1000)).data.settled, []);
  const last = (await pay('income', 3000.5)).data; assert.equal(last.settled.length, 1);
  assert.equal((await pay('expense', 300, { entry_id: entries.find((e) => e.amount === '500.00').id })).data.settled.length, 1);
  assert.equal((await pay('income', 1)).status, 409);
  await mine('removePayment', { batch: last.payments[0].batch, bill_id: bill.id });
  assert.equal((await mine('entries')).data.find((e) => e.amount === '4000.50').paid, false);
  assert.equal((await pay('income', 3000.5)).status, 200);
  await mine('addEntry', { data: x('income', 50, { bill_id: bill.id, paid: false }) }); await mine('addEntry', { data: x('income', 70, { bill_id: bill.id, paid: false }) });
  const both = (await pay('income', 100)).data; assert.equal(both.payments.length, 2); assert.equal(new Set(both.payments.map((p) => p.batch)).size, 1); assert.equal(both.settled.length, 1);
  await mine('deleteBill', { id: bill.id }); assert.equal((await mine('payments')).data.length, 0); await mine('removeLabourer', { id: lab.id });
});
test('GST rates on income categories, and adding GST to saved income', async () => {
  const [a, b] = (await mine('addCategories', { list: [{ kind: 'income', name: 'Taxed', gst_rate: 18 }, { kind: 'income', name: 'Plain' }] })).data;
  assert.deepEqual([a.gst_rate, b.gst_rate], ['18.00', '0.00']);
  assert.equal((await mine('addCategories', { list: [{ kind: 'expense', name: 'Bad', gst_rate: 5 }] })).status, 400);
  for (const gst_rate of [-1, 100, 'x']) assert.equal((await mine('renameCategory', { id: b.id, name: 'Plain', gst_rate })).status, 400);
  assert.equal((await mine('renameCategory', { id: a.id, name: 'Taxed 2' })).data.gst_rate, '18.00'); // a page from before GST keeps the rate
  const add = async (o) => (await mine('addEntry', { data: { ...base, gst: 0, ...o } })).data.id;
  const ids = [await add({ category_id: a.id, amount: 10000 }), await add({ category_id: a.id, amount: 333.33 }), await add({ category_id: a.id, amount: 100, gst: 5 }), await add({ category_id: b.id, amount: 100 })];
  assert.deepEqual((await mine('applyGst', { id: a.id })).data.map((e) => e.gst).sort(), ['1800.00', '60.00']);
  assert.equal((await mine('applyGst', { id: a.id })).data.length, 0); assert.equal((await mine('applyGst', { id: b.id })).data.length, 0);
  await mine('renameCategory', { id: a.id, name: 'Taxed 2', gst_rate: 5 });
  const now = (await mine('entries')).data; assert.deepEqual(ids.map((id) => now.find((e) => e.id === id).gst), ['1800.00', '60.00', '5.00', '0.00']); // a new rate leaves saved entries alone
  for (const id of ids) await mine('deleteEntry', { id });
});
test('advances to labourers: lent, returned, and never more than owed', async () => {
  const who = (await mine('addLabourer', { name: 'Loan', salary: 500 })).data, adv = (kind, amount, o) => mine('addAdvance', { labourer_id: who.id, kind, amount, on_date: '2026-12-25', note: '', ...o });
  assert.equal((await adv('returned', 1)).status, 409);
  const g = (await adv('given', 1000, { note: 'Festival' })).data; assert.deepEqual([g.amount, g.on_date, g.note], ['1000.00', '2026-12-25', 'Festival']);
  for (const bad of [['given', 0], ['given', -5], ['lost', 5]]) assert.equal((await adv(...bad)).status, 400);
  assert.equal((await adv('given', 5, { labourer_id: g.id })).status, 400); assert.equal((await adv('given', 5, { on_date: null })).status, 400);
  assert.equal((await adv('returned', 1000.01)).status, 409); const back = (await adv('returned', 400)).data;
  assert.equal((await mine('deleteAdvance', { id: g.id })).status, 409); // 400 of it is already returned
  assert.equal((await mine('removeLabourer', { id: who.id })).data.deleted, false); // kept, because of the advance
  assert.equal((await mine('deleteAdvance', { id: back.id })).status, 200); assert.equal((await mine('deleteAdvance', { id: g.id })).status, 200);
  assert.equal((await mine('advances')).data.length, 0); assert.equal((await mine('entries')).data.length, 0); // never an expense
  assert.equal((await mine('removeLabourer', { id: who.id })).data.deleted, true);
});
test('stock goes down on a bill, never below zero, and comes back', async () => {
  const day = '2026-12-25', { product, moves } = (await mine('addProduct', { name: 'Cement', unit: 'bag', qty: 10, on_date: day })).data; assert.equal(moves[0].qty, '10.000');
  assert.equal((await mine('addProduct', { name: 'cement', unit: '', qty: 0, on_date: day })).status, 409);
  const left = async () => (await mine('moves')).data.filter((m) => m.product_id === product.id).reduce((s, m) => s + Number(m.qty), 0);
  const bill = (bill_no, qty) => mine('addBill', { bill: { bill_no, bill_date: day, customer: '', note: '' }, entries: [{ ...base, amount: 50, gst: 0, pay: 50 }], products: qty.map((q) => ({ product_id: product.id, qty: q })) });
  const b = (await bill('S1', [2.5, 4])).data; assert.equal(b.moves.length, 2); assert.equal(await left(), 3.5);
  const over = await bill('S2', [2, 2]); assert.deepEqual([over.status, over.error.code], [409, 'stock']);
  assert.ok(!(await mine('bills')).data.some((x) => x.bill_no === 'S2')); // the whole bill is refused
  for (const q of [0, -1, 'x']) assert.equal((await bill('S3', [q])).status, 400);
  assert.equal((await mine('addMove', { product_id: product.id, bill_id: b.bill.id, qty: 1, on_date: day })).status, 400);
  assert.equal((await mine('addMove', { product_id: product.id, qty: -3.501, on_date: day })).error.code, 'stock');
  assert.equal((await mine('deleteMove', { id: moves[0].id })).error.code, 'stock'); // already used
  assert.equal((await mine('removeProduct', { id: product.id })).data.deleted, false);
  await mine('deleteBill', { id: b.bill.id }); assert.equal(await left(), 10);
  await mine('deleteMove', { id: moves[0].id }); assert.equal((await mine('removeProduct', { id: product.id })).data.deleted, true);
});
test('a backup restores everything exactly, and a bad file changes nothing', async () => {
  const day = '2026-12-25', cat = (await mine('addCategories', { list: [{ kind: 'income', name: 'Backup', gst_rate: 18 }] })).data[0], who = (await mine('addLabourer', { name: 'Backup', salary: 700.5 })).data;
  const { product } = (await mine('addProduct', { name: 'Sand', unit: 'kg', qty: 9.125, on_date: day })).data;
  await mine('addAdvance', { labourer_id: who.id, kind: 'given', amount: 99.99, on_date: day, note: "O'Neil \"x\"" });
  await mine('addBill', { bill: { bill_no: 'B1', bill_date: day, customer: 'அன்பு', note: '' }, entries: [{ ...base, amount: 1234.56, gst: 10.01, category_id: cat.id, pay: 34.56 }, { ...base, kind: 'expense', gst: 0, amount: 700.5, labourer_id: who.id }], products: [{ product_id: product.id, qty: 1.125 }] });
  const all = async () => { const f = (await mine('backup')).data; delete f.made_at; for (const k of Object.keys(f)) if (Array.isArray(f[k])) f[k].sort((a, b) => (a.id < b.id ? -1 : 1)); return f; };
  const file = JSON.parse(JSON.stringify((await mine('backup')).data)), before = await all(); assert.ok(['categories', 'labourers', 'products', 'bills', 'entries', 'payments', 'advances', 'stock_moves'].every((t) => before[t].length));
  const broken = structuredClone(file); broken.entries[0].amount = -1;
  for (const bad of [null, {}, { ...file, app: 'x' }, { ...file, version: 2 }, { ...file, bills: null }, broken, { ...file, categories: [] }]) assert.equal((await mine('restore', { file: bad })).status, 400);
  assert.deepEqual(await all(), before);
  await mine('deleteBill', { id: file.bills.find((b) => b.bill_no === 'B1').id }); await mine('addProduct', { name: 'Extra', unit: '', qty: 1, on_date: day });
  assert.equal((await mine('restore', { file })).data.bills, file.bills.length); assert.deepEqual(await all(), before);
});
test('office categories fit income, expenses and products, the others only their own kind', async () => {
  const [off, inc] = (await mine('addCategories', { list: [{ kind: 'office', name: 'Tea' }, { kind: 'income', name: 'Tea' }] })).data;
  assert.equal((await mine('addCategories', { list: [{ kind: 'office', name: 'x', gst_rate: 5 }] })).status, 400); assert.equal((await mine('addCategories', { list: [{ kind: 'other', name: 'x' }] })).status, 400);
  const add = (kind, category_id) => mine('addEntry', { data: { ...base, kind, category_id } }), a = await add('expense', off.id), b = await add('income', off.id);
  assert.deepEqual([a.status, b.status, (await add('expense', inc.id)).status], [200, 200, 400]);
  assert.equal((await mine('updateEntry', { id: a.data.id, data: { category_id: inc.id } })).status, 400); assert.equal((await mine('updateEntry', { id: a.data.id, data: { paid: true } })).status, 200);
  const { product } = (await mine('addProduct', { name: 'Cups', unit: '', category_id: off.id, qty: 0, on_date: '2026-12-25' })).data; assert.equal(product.category_id, off.id);
  await mine('deleteCategory', { id: off.id });
  assert.equal((await mine('products')).data.find((p) => p.id === product.id).category_id, null); assert.ok((await mine('entries')).data.filter((e) => [a.data.id, b.data.id].includes(e.id)).every((e) => e.category_id === null));
  for (const x of [a, b]) await mine('deleteEntry', { id: x.data.id }); await mine('removeProduct', { id: product.id }); await mine('deleteCategory', { id: inc.id });
});
test('a stock purchase saves the expense and the stock together', async () => {
  const cat = (await mine('addCategories', { list: [{ kind: 'office', name: 'Stock' }] })).data[0], data = { ...base, kind: 'expense', gst: 0, category_id: cat.id }, buy = (products, d) => mine('addPurchase', { data: { ...data, ...d }, products });
  const count = async () => [(await mine('entries')).data.length, (await mine('products')).data.length, (await mine('moves')).data.length], start = await count();
  const got = (await buy([{ name: 'Glue', unit: 'l', qty: 2.5 }])).data, glue = got.products[0]; assert.deepEqual([glue.name, glue.category_id, got.moves[0].qty, got.moves[0].entry_id, got.moves[0].on_date, got.entry.amount], ['Glue', cat.id, '2.500', got.entry.id, '2026-12-25', '1234.50']);
  const more = (await buy([{ product_id: glue.id, qty: 1 }, { name: 'Tape', qty: 3 }])).data; assert.deepEqual([more.products.length, more.moves.length], [1, 2]);
  const now = await count();
  for (const [p, d] of [[[], {}], [[{ product_id: glue.id, qty: 0 }], {}], [[{ product_id: cat.id, qty: 1 }], {}], [[{ product_id: glue.id, qty: 1 }], { kind: 'income' }], [[{ product_id: glue.id, qty: 1 }], { amount: 0 }], [[{ name: '', qty: 1 }], {}]]) assert.equal((await buy(p, d)).status, 400);
  assert.equal((await buy([{ name: 'glue', qty: 1 }])).error.code, 'duplicate'); assert.deepEqual(await count(), now); // nothing half saved
  const used = (await mine('addMove', { product_id: glue.id, qty: -3, on_date: '2026-12-25' })).data;
  assert.equal((await mine('deleteEntry', { id: got.entry.id })).error.code, 'stock'); assert.deepEqual((await count())[0], now[0]);
  await mine('deleteMove', { id: used.id }); assert.equal((await mine('deleteEntry', { id: got.entry.id })).status, 200); await mine('deleteEntry', { id: more.entry.id });
  assert.equal((await mine('moves')).data.length, start[2]); for (const p of [glue.id, more.products[0].id]) assert.equal((await mine('removeProduct', { id: p })).data.deleted, true);
  assert.deepEqual(await count(), start);
});
test('an older database moves to office categories and an older backup still restores', async () => {
  const old = new PGlite(); await old.exec(schema);
  const [{ conname }] = (await old.query("select conname from pg_constraint where conrelid = 'bt_entries'::regclass and confrelid = 'bt_categories'::regclass")).rows;
  await old.exec(`alter table bt_entries drop constraint ${conname}; alter table bt_entries add foreign key (category_id, kind) references bt_categories (id, kind) on delete set null (category_id); insert into bt_categories (kind, name) values ('expense', 'Rent'); insert into bt_entries (kind, amount, occurred_on, category_id) select 'expense', 5, '2026-01-01', id from bt_categories`);
  await old.exec(schema); await old.exec(schema);
  await old.exec("insert into bt_categories (kind, name) values ('office', 'Rent'); insert into bt_entries (kind, amount, occurred_on, category_id) select 'income', 5, '2026-01-01', id from bt_categories where kind = 'office'; delete from bt_categories");
  assert.equal((await old.query('select count(*)::int as n from bt_entries where category_id is null')).rows[0].n, 2); await old.close();
  const before = (await mine('backup')).data, file = structuredClone(before); for (const p of file.products) delete p.category_id; for (const m of file.stock_moves) delete m.entry_id;
  assert.equal((await mine('restore', { file })).status, 200); assert.equal((await mine('restore', { file: before })).status, 200);
});
