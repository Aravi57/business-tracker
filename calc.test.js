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
  assert.deepEqual(t, { income: 30, expense: 5050, gstIn: 3, gstOut: 770, toCollect: 20, toPay: 5050, profit: -5023 });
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
  const s = c.toCsv([e({ party: '=1+1', note: 'a "b", c' })], () => 'Sales', () => '101');
  assert.match(s, /,101,Income,'=1\+1,Sales,100,0,UPI,Yes,"a ""b"", c",0$/);
});
const b = (bill_no, o) => ({ id: bill_no, bill_no, customer: '', bill_date: '2026-12-25', created_at: '2026-12-25T10:00:00Z', ...o });
test('each bill gets its own income, expense and profit', () => {
  const m = c.byBill([e({ bill_id: '1', amount: 50000 }), e({ bill_id: '1', kind: 'expense', amount: 30000 }), e({ bill_id: '1', kind: 'expense', amount: 2500.5 }), e({ bill_id: '2', kind: 'expense', amount: 10 }), e({})]);
  assert.equal(m.size, 2); assert.deepEqual([m.get('1').income, m.get('1').expense, m.get('1').profit, m.get('2').profit], [5000000, 3250050, 1749950, -1000]);
});
test('bill search puts the exact number first', () => {
  const list = [b('112', { bill_date: '2026-12-28' }), b('12', { bill_date: '2026-01-01' }), b('A-7', { customer: 'Ravi 12 Stores' }), b('9')];
  assert.deepEqual(c.findBills(list, ' 12 ').map((x) => x.bill_no), ['12', '112', 'A-7']);
  assert.deepEqual(c.findBills(list, 'a-7').map((x) => x.bill_no), ['A-7']); assert.equal(c.findBills(list, '').length, 4); assert.equal(c.findBills(list, 'zz').length, 0);
});
test('next bill number follows the last one', () => {
  assert.equal(c.nextBillNo([]), '1'); assert.equal(c.nextBillNo([b('9')]), '10'); assert.equal(c.nextBillNo([b('INV-009')]), 'INV-010');
  assert.equal(c.nextBillNo([b('5', { created_at: '2026-12-26T10:00:00Z' }), b('6')]), '7'); assert.equal(c.nextBillNo([b('Ravi')]), 'Ravi-1');
});
test('labour report adds up per person and per day', () => {
  const l = (labourer_id, party, amount, occurred_on, o) => e({ kind: 'expense', labourer_id, party, amount, occurred_on, bill_id: 'b1', ...o });
  const r = c.labourReport([l('1', 'Mani', 800, '2026-12-24'), l('1', 'Mani', 800, '2026-12-25'), l('1', 'Mani', 800, '2026-12-25', { bill_id: 'b2', paid: false }), l('2', 'Ravi', 700.5, '2026-12-25'), l(null, '', 100, '2026-12-24')]);
  assert.equal(r.total, 320050); assert.deepEqual(r.days.map((d) => [d.day, d.total]), [['2026-12-25', 230050], ['2026-12-24', 90000]]);
  assert.deepEqual(r.people.map((p) => [p.key, p.sum, p.unpaid, p.days]), [['1', 240000, 80000, 2], ['2', 70050, 0, 1], ['name:', 10000, 0, 1]]);
  assert.deepEqual(r.days[0].people[0].bills, ['b1', 'b2']); assert.equal(c.labourReport([]).total, 0);
});
test('part payments leave a balance and never change profit', () => {
  const t = c.totals([e({ amount: 10000, paid: false, settled: 600000 }), e({ kind: 'expense', amount: 0.3, paid: false, settled: 10 })]);
  assert.deepEqual([t.income, t.toCollect, t.toPay, t.profit], [1000000, 400000, 20, 999970]);
  assert.equal(c.due(e({ paid: true, settled: 5 })), 0); assert.equal(c.due(e({ paid: false, settled: 99999 })), 0);
  assert.deepEqual(c.spread([500, 300, 200], 600), [500, 100, 0]); assert.deepEqual(c.spread([500], 0), [0]);
});
test('GST is a percentage of the income and comes off the profit', () => {
  assert.equal(c.gstOn(1000000, '18.00'), 180000); assert.equal(c.gstOn(33333, 18), 6000); assert.equal(c.gstOn(1, 99), 0); assert.equal(c.gstOn(50, 1), 1); assert.equal(c.gstOn(0, 18), 0); assert.equal(c.gstOn(1000, undefined), 0);
  assert.equal(c.totals([e({ amount: 10000, gst: '1800.00' }), e({ kind: 'expense', amount: 4000, gst: 500 }), e({ kind: 'expense', amount: 800, labourer_id: 'x' })]).profit, 340000);
});
test('advances add up to what each labourer still owes', () => {
  const a = (labourer_id, kind, amount) => ({ labourer_id, kind, amount });
  assert.deepEqual(c.advanceTotals([a('1', 'given', '500.00'), a('2', 'given', 2000), a('1', 'returned', 200.5), a('1', 'given', 100)]), [{ id: '2', given: 200000, returned: 0, left: 200000 }, { id: '1', given: 60000, returned: 20050, left: 39950 }]);
  assert.deepEqual(c.advanceTotals([]), []);
});
test('stock adds up in thousandths', () => {
  const m = (product_id, qty) => ({ product_id, qty });
  const t = c.stockTotals([m('a', '10.000'), m('a', '-0.100'), m('a', '-0.200'), m('b', 1), m('a', '0.3')]);
  assert.deepEqual(t.get('a'), { added: 10300, used: 300, left: 10000 }); assert.equal(t.get('b').left, 1000); assert.equal(c.stockTotals([]).size, 0);
  for (const [s, n] of [['1,250.5', 1250.5], ['.125', 0.125], ['3', 3], ['0', null], ['-1', null], ['1.2345', null], ['', null], ['x', null], ['1e3', null], ['1000000000', null]]) assert.equal(c.parseQty(s), n, s);
});
test('office entries are the ones without a bill', () => {
  const e = (bill_id, kind, amount, gst = 0) => ({ bill_id, kind, amount, gst, paid: true }), list = [e('1', 'income', 100, 18), e('1', 'expense', 40), e(null, 'expense', 25.5), e(null, 'income', 10)];
  const s = c.splitOffice(list); assert.equal(s.bills.profit, 4200); assert.equal(s.office.profit, -1550); assert.equal(s.bills.profit + s.office.profit, c.totals(list).profit);
});
