// Sample data for `npm run dev:sample`. Never served by the real site.
const sleep = () => new Promise((r) => setTimeout(r, 120));
let n = 0; const id = () => `m${++n}`;
const cats = [['income','Sales'],['income','Services'],['expense','Rent'],['expense','Salaries'],['expense','Purchases'],['expense','Transport'],['expense','Labour'],['expense','Software and phone']].map(([kind,name]) => ({ id: id(), kind, name, gst_rate: '0.00' }));
const c = (name) => cats.find((x) => x.name === name).id;
let entries = [];
const add = (occurred_on, kind, amount, cat, party, paid = true, gst = 0, note = '', method = 'UPI') => entries.push({ id: id(), occurred_on, kind, amount, category_id: c(cat), party, paid, gst, note, method, created_at: occurred_on });
const now = new Date();
for (let i = 0; i < 9; i++) {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  add(`${ym}-02`, 'expense', 18000, 'Rent', 'Lakshmi Complex', true, 0, '', 'Bank transfer');
  add(`${ym}-05`, 'expense', 42000, 'Salaries', '', true, 0, 'Two staff', 'Bank transfer');
  add(`${ym}-07`, 'expense', 31250.5 + i * 4100, 'Purchases', 'Sri Murugan Traders', i > 0, 4767, 'Invoice 118');
  add(`${ym}-09`, 'income', 96000 + ((i * 37) % 5) * 11000, 'Sales', 'Counter sales', true, 14644);
  add(`${ym}-12`, 'income', 38500 - i * 1500, 'Services', 'Venkateshwara Engineering and Fabrication Works Private Limited', i !== 0, 5872, 'Annual service visit', 'Bank transfer');
  add(`${ym}-14`, 'expense', 2350.75, 'Transport', 'Auto', true, 0, '', 'Cash');
  add(`${ym}-15`, 'expense', 1499, 'Software and phone', '<b>Airtel</b>', true, 228);
}
const bills = [];
const bill = (bill_no, customer, day, sale, costs, paid = true) => { const b = { id: id(), bill_no, customer, bill_date: day, note: '', created_at: `${day}T0${bills.length}` }; bills.push(b); add(day, 'income', sale, 'Sales', customer, paid); entries.at(-1).bill_id = b.id; for (const [c2, a] of costs) { add(day, 'expense', a, c2, ''); entries.at(-1).bill_id = b.id; } };
const ym0 = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
bill('101', 'Kumar Stores', `${ym0}-03`, 50000, [['Purchases', 30000], ['Transport', 2500.5], ['Labour', 4000]]);
bill('102', 'Anbu Hardware', `${ym0}-10`, 18000, [['Purchases', 19500]], false);
const people = [['Mani', 800], ['Ravi', 700.5], ['Selvi Annamalai Perumal', 650]].map(([name, salary]) => ({ id: id(), name, salary: salary.toFixed(2), active: true }));
let payments = [], advances = [];
const mark = (e, amount, paid_on, batch) => { const p = { id: id(), batch, entry_id: e.id, amount: String(amount), paid_on, created_at: new Date().toISOString() }; payments.push(p); return p; };
const rest = (e) => Math.round(e.amount * 100) - payments.filter((p) => p.entry_id === e.id).reduce((s, p) => s + Math.round(p.amount * 100), 0);
export const store = {
  advances: async () => { await sleep(); return structuredClone(advances); },
  addAdvance: async (d) => { await sleep(); if (window.failSave) throw new Error('Failed to fetch'); const r = { id: id(), created_at: new Date().toISOString(), ...d }; advances.push(r); return structuredClone(r); },
  deleteAdvance: async (i) => { await sleep(); advances = advances.filter((a) => a.id !== i); return { id: i }; },
  payments: async () => { await sleep(); return structuredClone(payments); },
  addPayment: async (d) => { await sleep(); if (window.failSave) throw new Error('Failed to fetch');
    const open = entries.filter((e) => e.bill_id === d.bill_id && e.kind === d.kind && !e.paid && !e.labourer_id && (!d.entry_id || e.id === d.entry_id)); let left = Math.round(d.amount * 100);
    if (left > open.reduce((s, e) => s + rest(e), 0)) throw Object.assign(new Error('x'), { code: 'too_much' });
    const out = { payments: [], settled: [] }, batch = id(); for (const e of open) { const r = rest(e), x = Math.min(r, left); if (!x) continue; left -= x; out.payments.push(mark(e, x / 100, d.paid_on, batch)); if (x === r) { e.paid = true; out.settled.push(e.id); } } return structuredClone(out); },
  removePayment: async (batch) => { await sleep(); const g = payments.filter((p) => p.batch === batch); payments = payments.filter((p) => p.batch !== batch); for (const p of g) entries.find((e) => e.id === p.entry_id).paid = false; return g.map((p) => ({ id: p.id, entry_id: p.entry_id })); },
  labourers: async () => { await sleep(); return structuredClone(people); },
  addLabourer: async (name, salary) => { await sleep(); const r = { id: id(), name, salary: salary.toFixed(2), active: true }; people.push(r); return structuredClone(r); },
  updateLabourer: async (i, name, salary) => { await sleep(); return structuredClone(Object.assign(people.find((x) => x.id === i), { name, salary: salary.toFixed(2) })); },
  removeLabourer: async (i) => { await sleep(); const used = entries.some((e) => e.labourer_id === i) || advances.some((a) => a.labourer_id === i); if (used) people.find((x) => x.id === i).active = false; else people.splice(people.findIndex((x) => x.id === i), 1); return { id: i, deleted: !used }; },
  addToBill: async (i, list) => { await sleep(); const es = list.map((e) => ({ id: id(), created_at: new Date().toISOString(), bill_id: i, ...e })); entries.push(...es); return structuredClone(es); },
  bills: async () => { await sleep(); return sessionStorage.mockEmpty ? [] : structuredClone(bills); },
  addBill: async (b, list) => { await sleep(); if (window.failSave) throw new Error('Failed to fetch'); const r = { id: id(), created_at: new Date().toISOString(), ...b }; bills.push(r); const bt = { income: id(), expense: id() }, ps = []; const es = list.map(({ pay, ...e }) => { const x = { id: id(), created_at: r.created_at, bill_id: r.id, ...e, ...(pay != null && { paid: pay >= e.amount }) }; if (pay) ps.push(mark(x, pay, b.bill_date, bt[e.kind])); return x; }); entries.push(...es); return structuredClone({ bill: r, entries: es, payments: ps }); },
  updateBill: async (i, b) => { await sleep(); return structuredClone(Object.assign(bills.find((x) => x.id === i), b)); },
  deleteBill: async (i) => { await sleep(); bills.splice(bills.findIndex((x) => x.id === i), 1); entries = entries.filter((e) => e.bill_id !== i); return { id: i }; },
  entries: async () => { await sleep(); return sessionStorage.mockEmpty ? [] : structuredClone(entries); },
  categories: async () => { await sleep(); return structuredClone(cats); },
  addEntry: async (e) => { await sleep(); if (window.failSave) throw new Error('Failed to fetch'); const r = { id: id(), created_at: new Date().toISOString(), ...e }; entries.push(r); return structuredClone(r); },
  updateEntry: async (i, e) => { await sleep(); return structuredClone(Object.assign(entries.find((x) => x.id === i), e)); },
  deleteEntry: async (i) => { await sleep(); entries = entries.filter((x) => x.id !== i); return { id: i }; },
  addCategories: async (l) => { await sleep(); const r = l.filter((x) => !cats.some((y) => y.kind === x.kind && y.name === x.name)).map((x) => ({ id: id(), ...x, gst_rate: Number(x.gst_rate || 0).toFixed(2) })); cats.push(...r); return structuredClone(r); },
  renameCategory: async (i, name, r) => { await sleep(); return structuredClone(Object.assign(cats.find((x) => x.id === i), { name }, r != null && { gst_rate: Number(r).toFixed(2) })); },
  applyGst: async (i) => { await sleep(); const r = Number(cats.find((x) => x.id === i).gst_rate); return entries.filter((e) => e.category_id === i && e.kind === 'income' && !Number(e.gst)).map((e) => { e.gst = (Math.round(e.amount * r) / 100).toFixed(2); return { id: e.id, gst: e.gst }; }); },
  deleteCategory: async (i) => { await sleep(); cats.splice(cats.findIndex((x) => x.id === i), 1); return { id: i }; },
};
