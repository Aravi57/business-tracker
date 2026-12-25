import test from 'node:test';
import assert from 'node:assert/strict';
import * as c from './public/calc.js';
const e = (o) => ({ kind: 'income', amount: 100, gst: 0, occurred_on: '2026-12-25', paid: true, category_id: 'a', party: '', note: '', method: 'UPI', ...o });

test('financial year runs April to March', () => {
  assert.equal(c.fyOf('2026-03'), 2025); assert.equal(c.fyOf('2026-04'), 2026);
  const m = c.fyMonths(2026); assert.equal(m[0], '2026-04'); assert.equal(m[9], '2027-01'); assert.equal(m[11], '2027-03');
  assert.equal(c.fyLabel(2026), '2026–27'); assert.equal(c.fyLabel(2099), '2099–00');
});
test('month stepping crosses years', () => {
  assert.equal(c.shiftMonth('2026-12', 1), '2027-01'); assert.equal(c.shiftMonth('2026-01', -1), '2025-12'); assert.equal(c.shiftMonth('2026-05', -12), '2025-05');
});
test('totals are exact and split out unpaid and GST', () => {
  const t = c.totals([e({ amount: 0.1 }), e({ amount: 0.2, paid: false, gst: 0.03 }), e({ kind: 'expense', amount: '50.50', gst: '7.70', paid: false })]);
  assert.deepEqual(t, { income: 30, expense: 5050, gstIn: 3, gstOut: 770, toCollect: 20, toPay: 5050, profit: -5020 });
});
test('categories sort largest first and keep uncategorised', () => {
  assert.deepEqual(c.byCategory([e({}), e({ amount: 300, category_id: null })], 'income'), [{ id: '', sum: 30000 }, { id: 'a', sum: 10000 }]);
});
test('months add up to the year', () => {
  const list = [e({}), e({ occurred_on: '2027-03-31' }), e({ occurred_on: '2027-04-01' })];
  assert.equal(c.byMonth(list, 2026).reduce((s, m) => s + m.income, 0), 20000);
});
test('amount parsing', () => {
  assert.equal(c.parseAmount('₹ 1,25,000.50'), 125000.5); assert.equal(c.parseAmount('.5'), 0.5);
  for (const bad of ['', '-5', '1.234', 'abc', '1e5', '.', '9999999999999']) assert.equal(c.parseAmount(bad), null, bad);
});
test('chart top is at or above the largest value', () => { for (const v of [1, 99, 100, 101, 850, 123456]) assert.ok(c.niceMax(v) >= v); });
test('CSV quotes text and blocks formulas', () => {
  const s = c.toCsv([e({ party: '=1+1', note: 'a "b", c' })], () => 'Sales');
  assert.match(s, /,'=1\+1,Sales,100,0,UPI,Yes,"a ""b"", c"$/);
});
