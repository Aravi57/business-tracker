// Sample data for `npm run dev:sample`. Never served by the real site.
const sleep = () => new Promise((r) => setTimeout(r, 120));
let n = 0; const id = () => `m${++n}`;
const cats = [['income','Sales'],['income','Services'],['expense','Rent'],['expense','Salaries'],['expense','Stock and materials'],['expense','Transport'],['expense','Software and phone']].map(([kind,name]) => ({ id: id(), kind, name }));
const c = (name) => cats.find((x) => x.name === name).id;
let entries = [];
const add = (occurred_on, kind, amount, cat, party, paid = true, gst = 0, note = '', method = 'UPI') => entries.push({ id: id(), occurred_on, kind, amount, category_id: c(cat), party, paid, gst, note, method, created_at: occurred_on });
const now = new Date();
for (let i = 0; i < 9; i++) {
  const d = new Date(now.getFullYear(), now.getMonth() - i, 1), ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`;
  add(`${ym}-02`, 'expense', 18000, 'Rent', 'Lakshmi Complex', true, 0, '', 'Bank transfer');
  add(`${ym}-05`, 'expense', 42000, 'Salaries', '', true, 0, 'Two staff', 'Bank transfer');
  add(`${ym}-07`, 'expense', 31250.5 + i * 4100, 'Stock and materials', 'Sri Murugan Traders', i > 0, 4767, 'Invoice 118');
  add(`${ym}-09`, 'income', 96000 + ((i * 37) % 5) * 11000, 'Sales', 'Counter sales', true, 14644);
  add(`${ym}-12`, 'income', 38500 - i * 1500, 'Services', 'Venkateshwara Engineering and Fabrication Works Private Limited', i !== 0, 5872, 'Annual service visit', 'Bank transfer');
  add(`${ym}-14`, 'expense', 2350.75, 'Transport', 'Auto', true, 0, '', 'Cash');
  add(`${ym}-15`, 'expense', 1499, 'Software and phone', '<b>Airtel</b>', true, 228);
}
let cb;
export const store = {
  start: async (fn) => { cb = fn; fn(!!sessionStorage.mockIn); },
  signIn: async (p) => { await sleep(); if (p === 'wrong') throw Object.assign(new Error('Wrong password'), { code: 'wrong_password' }); sessionStorage.mockIn = 1; cb(true); },
  signOut: async () => { delete sessionStorage.mockIn; cb(false); },
  entries: async () => { await sleep(); return sessionStorage.mockEmpty ? [] : structuredClone(entries); },
  categories: async () => { await sleep(); return structuredClone(cats); },
  addEntry: async (e) => { await sleep(); if (window.failSave) throw new Error('Failed to fetch'); const r = { id: id(), created_at: new Date().toISOString(), ...e }; entries.push(r); return structuredClone(r); },
  updateEntry: async (i, e) => { await sleep(); return structuredClone(Object.assign(entries.find((x) => x.id === i), e)); },
  deleteEntry: async (i) => { await sleep(); entries = entries.filter((x) => x.id !== i); return { id: i }; },
  addCategories: async (l) => { await sleep(); const r = l.filter((x) => !cats.some((y) => y.kind === x.kind && y.name === x.name)).map((x) => ({ id: id(), ...x })); cats.push(...r); return structuredClone(r); },
  renameCategory: async (i, name) => { await sleep(); return structuredClone(Object.assign(cats.find((x) => x.id === i), { name })); },
  deleteCategory: async (i) => { await sleep(); cats.splice(cats.findIndex((x) => x.id === i), 1); return { id: i }; },
};
