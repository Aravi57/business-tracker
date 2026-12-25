// Pure calculations. Money is summed in whole paise so totals never drift.
export const paise = (v) => Math.round(Number(v) * 100);
export const pad = (n) => String(n).padStart(2, '0');
export const isoDay = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;

// A financial year runs April to March and is named by its starting year.
export const fyOf = (ym) => { const [y, m] = ym.split('-').map(Number); return m >= 4 ? y : y - 1; };
export const fyMonths = (fy) => Array.from({ length: 12 }, (_, i) => {
  const m = ((i + 3) % 12) + 1;
  return `${m >= 4 ? fy : fy + 1}-${pad(m)}`;
});
export const fyLabel = (fy) => `${fy}–${pad((fy + 1) % 100)}`;
export const shiftMonth = (ym, by) => {
  const [y, m] = ym.split('-').map(Number);
  const n = y * 12 + (m - 1) + by;
  return `${Math.floor(n / 12)}-${pad((n % 12) + 1)}`;
};
export const inPeriod = (e, p) => {
  const ym = e.occurred_on.slice(0, 7);
  return p.mode === 'month' ? ym === p.month : fyOf(ym) === fyOf(p.month);
};

// What is still owed on an entry. `settled` is the sum of its payments, in paise.
export const due = (e) => (e.paid ? 0 : Math.max(0, paise(e.amount) - (e.settled || 0)));

// Spreads one payment over amounts, first to last.
export const spread = (amounts, pay) => amounts.map((a) => { const x = Math.min(a, pay); pay -= x; return x; });

// GST in paise on an amount in paise. Always at least a paisa under the amount.
export const gstOn = (amount, rate) => Math.max(0, Math.min(Math.round((amount * Math.round(Number(rate || 0) * 100)) / 10000), amount - 1));

export function totals(entries) {
  const t = { income: 0, expense: 0, gstIn: 0, gstOut: 0, toCollect: 0, toPay: 0 };
  for (const e of entries) {
    const a = paise(e.amount), g = paise(e.gst || 0);
    t[e.kind] += a;
    if (e.kind === 'income') { t.gstIn += g; t.toCollect += due(e); }
    else { t.gstOut += g; t.toPay += due(e); }
  }
  t.profit = t.income - t.expense - t.gstIn; // GST on income goes to the government
  return t;
}

// Largest first. Entries without a category are grouped under ''.
export function byCategory(entries, kind) {
  const m = new Map();
  for (const e of entries) if (e.kind === kind) m.set(e.category_id || '', (m.get(e.category_id || '') || 0) + paise(e.amount));
  return [...m].map(([id, sum]) => ({ id, sum })).sort((a, b) => b.sum - a.sum);
}

export const byMonth = (entries, fy) => fyMonths(fy).map((ym) => ({ ym, ...totals(entries.filter((e) => e.occurred_on.startsWith(ym))) }));

export function niceMax(v) {
  if (v <= 0) return 100000;
  const p = 10 ** Math.floor(Math.log10(v));
  return [1, 2, 4, 5, 8, 10].map((n) => n * p).find((n) => n >= v);
}

// Accepts "1,25,000.50" and "₹ 500". Returns null when it is not a plain amount.
export function parseAmount(s) {
  const t = String(s).replace(/[₹,\s]/g, '');
  if (!/^(\d+(\.\d{0,2})?|\.\d{1,2})$/.test(t)) return null;
  const n = Number(t);
  return n < 1e12 ? n : null;
}

// A leading = + - @ would run as a formula in Excel, so text cells get a quote.
const cell = (v) => {
  let s = String(v ?? '');
  if (typeof v !== 'number' && /^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};
export function toCsv(entries, catName, billNo) {
  const rows = [['Date', 'Bill number', 'Type', 'Customer or supplier', 'Category', 'Amount', 'GST', 'Method', 'Settled', 'Note', 'Balance due']];
  for (const e of entries) rows.push([e.occurred_on, billNo(e.bill_id), e.kind === 'income' ? 'Income' : 'Expense', e.party, catName(e.category_id), Number(e.amount), Number(e.gst || 0), e.method, e.paid ? 'Yes' : 'No', e.note, due(e) / 100]);
  return '\ufeff' + rows.map((r) => r.map(cell).join(',')).join('\r\n');
}

// Totals for every bill that has entries, keyed by bill id.
export const byBill = (entries) => new Map([...Map.groupBy(entries.filter((e) => e.bill_id), (e) => e.bill_id)].map(([id, list]) => [id, totals(list)]));

// Bills whose number or customer contains the text, an exact number first, then newest first.
export function findBills(bills, text) {
  const q = text.trim().toLowerCase(), exact = (b) => b.bill_no.toLowerCase() === q;
  return bills.filter((b) => !q || b.bill_no.toLowerCase().includes(q) || b.customer.toLowerCase().includes(q))
    .sort((a, b) => exact(b) - exact(a) || b.bill_date.localeCompare(a.bill_date) || String(b.created_at).localeCompare(String(a.created_at)));
}

// Follows on from the bill made last: 9 gives 10, INV-009 gives INV-010.
export function nextBillNo(bills) {
  const last = bills.reduce((a, b) => (!a || String(b.created_at) > String(a.created_at) ? b : a), null);
  const [, head, digits] = last?.bill_no.match(/^(.*?)(\d{1,15})$/) ?? [, last ? `${last.bill_no}-` : '', '0'];
  const used = new Set(bills.map((b) => b.bill_no.toLowerCase()));
  for (let n = Number(digits) + 1; ; n++) { const no = head + String(n).padStart(digits.length, '0'); if (!used.has(no.toLowerCase())) return no; }
}

// Labour paid per person: totals for the whole list, and day by day with the newest day first.
export function labourReport(entries) {
  const people = (list) => [...Map.groupBy(list, (e) => e.labourer_id || `name:${e.party}`)].map(([key, l]) => ({
    key, party: l[0].party, sum: l.reduce((s, e) => s + paise(e.amount), 0), unpaid: l.reduce((s, e) => s + (e.paid ? 0 : paise(e.amount)), 0),
    days: new Set(l.map((e) => e.occurred_on)).size, bills: [...new Set(l.map((e) => e.bill_id).filter(Boolean))],
  })).sort((a, b) => b.sum - a.sum || a.party.localeCompare(b.party));
  const sum = (list) => list.reduce((s, e) => s + paise(e.amount), 0);
  return { total: sum(entries), people: people(entries), days: [...Map.groupBy(entries, (e) => e.occurred_on)].sort(([a], [b]) => b.localeCompare(a)).map(([day, l]) => ({ day, total: sum(l), people: people(l) })) };
}

// Advances per labourer in paise: lent, returned and still owed, most owed first.
export function advanceTotals(list) {
  return [...Map.groupBy(list, (a) => a.labourer_id)].map(([id, l]) => {
    const sum = (kind) => l.reduce((s, a) => s + (a.kind === kind ? paise(a.amount) : 0), 0), given = sum('given'), returned = sum('returned');
    return { id, given, returned, left: given - returned };
  }).sort((a, b) => b.left - a.left);
}

// Stock is counted in whole thousandths, so 2.5 bags adds up exactly.
export const milli = (v) => Math.round(Number(v) * 1000);
export function parseQty(s) {
  const t = String(s).replace(/[,\s]/g, ''), n = Number(t);
  return /^(\d+(\.\d{0,3})?|\.\d{1,3})$/.test(t) && n > 0 && n < 1e9 ? n : null;
}
// Added, used and left for each product id.
export function stockTotals(moves) {
  const m = new Map();
  for (const x of moves) { const t = m.get(x.product_id) ?? { added: 0, used: 0, left: 0 }, q = milli(x.qty); t[q > 0 ? 'added' : 'used'] += Math.abs(q); t.left += q; m.set(x.product_id, t); }
  return m;
}
// Entries on a bill, and office entries that have none.
export const splitOffice = (entries) => ({ bills: totals(entries.filter((e) => e.bill_id)), office: totals(entries.filter((e) => !e.bill_id)) });
