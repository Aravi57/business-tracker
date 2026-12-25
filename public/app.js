import { store } from './store.js';
import * as C from './calc.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const METHODS = ['UPI', 'Cash', 'Bank transfer', 'Card', 'Cheque', 'Other'];
const STARTERS = { income: ['Sales', 'Services', 'Other income'], expense: ['Purchases', 'Transport', 'Labour', 'Rent', 'Salaries', 'Utilities', 'Marketing', 'Software and phone', 'Bank charges', 'Taxes and fees', 'Other expenses'], office: ['Rent', 'Electricity', 'Phone and internet', 'Tea and snacks', 'Stationery', 'Stock purchase', 'Other office'] };
const TABS = [['overview', 'Overview'], ['bills', 'Bills'], ['stock', 'Stock'], ['labour', 'Labour List'], ['entries', 'Entries'], ['report', 'Report']];
const ICONS = {
  overview: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  bills: '<path d="M5 3v18l3-2 2 2 2-2 2 2 2-2 3 2V3zM9 8h6M9 12h6"/>',
  labour: '<path d="M9 11a4 4 0 100-8 4 4 0 000 8zM2 21c0-4 3-7 7-7s7 3 7 7M16 3.5a4 4 0 010 7M18 14.5c2.500 1 4 3.500 4 6.500"/>',
  entries: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  report: '<path d="M6 3h9l4 4v14H6zM9 12h7M9 16h7"/>',
  stock: '<path d="M12 3l8 4.500v9L12 21l-8-4.500v-9zM4 7.500l8 4.500 8-4.500M12 12v9"/>',
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M15 5a2 2 0 100 4 2 2 0 000-4zM9 15a2 2 0 100 4 2 2 0 000-4z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>', prev: '<path d="M15 5l-7 7 7 7"/>', next: '<path d="M9 5l7 7-7 7"/>', close: '<path d="M6 6l12 12M18 6L6 18"/>',
};
const icon = (n) => `<svg class="ic" viewBox="0 0 24 24" aria-hidden="true">${ICONS[n]}</svg>`;

// ---------- formatting ----------
const inr = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', minimumFractionDigits: 2 });
const inr0 = new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 });
const money = (p) => (p % 100 ? inr : inr0).format(p / 100).replace('-', '−');
const short = (p) => {
  const r = p / 100, f = (n, u) => `₹${+n.toFixed(1)}${u}`;
  return r >= 1e7 ? f(r / 1e7, 'Cr') : r >= 1e5 ? f(r / 1e5, 'L') : r >= 1e3 ? f(r / 1e3, 'K') : `₹${r}`;
};
const at = (iso) => { const [y, m, d = 1] = iso.split('-').map(Number); return new Date(y, m - 1, d); };
const monthName = (ym, o = { month: 'long', year: 'numeric' }) => at(ym).toLocaleDateString('en-IN', o);
const dayShort = (iso) => at(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
const dayName = (iso) => at(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------- state ----------
const today = () => C.isoDay(new Date());
const route = () => { const [t, id = ''] = location.hash.slice(1).split('/'); if (t === 'categories' || t === 'settings') return { tab: 'settings', bill: '' }; return TABS.some(([x]) => x === t) ? { tab: t, bill: t === 'bills' ? id : '' } : { tab: 'overview', bill: '' }; };
const fresh = () => ({ ...route(), entries: null, cats: [], bills: [], labourers: [], payments: [], advances: [], products: [], moves: [], billQ: '', error: '', period: { mode: 'month', month: today().slice(0, 7) }, filter: { q: '', kind: '', from: '', unpaid: false } });
const S = fresh();
const catName = (id) => S.cats.find((c) => c.id === id)?.name ?? 'No category';
const catLabel = (id) => catName(id) + (S.cats.find((c) => c.id === id)?.kind === 'office' ? ' (office)' : ''); // the same name can be in two groups
const billOf = (id) => S.bills.find((b) => b.id === id);
const billNo = (id) => billOf(id)?.bill_no ?? '';
const rateOf = (id) => Number(S.cats.find((c) => c.id === id)?.gst_rate ?? 0);
const isLabour = (e) => e.kind === 'expense' && (!!e.labourer_id || catName(e.category_id).toLowerCase() === 'labour');
const labourers = () => S.labourers.filter((l) => l.active).sort((a, b) => a.name.localeCompare(b.name));
const catsOf = (kind) => S.cats.filter((c) => c.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
const sortEntries = () => S.entries.sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || String(b.created_at).localeCompare(String(a.created_at)));
// Works out how much of each entry has been paid, and forgets payments whose entry is gone.
function linkPayments() {
  const byId = new Map((S.entries ?? []).map((e) => [e.id, e])); for (const e of byId.values()) e.settled = 0;
  S.payments = S.payments.filter((p) => byId.has(p.entry_id)); for (const p of S.payments) byId.get(p.entry_id).settled += C.paise(p.amount);
}
const owed = (e) => { const d = C.due(e), word = e.kind === 'income' ? 'to receive' : 'to pay'; return e.paid ? '' : `<small class="tag">${e.settled ? `${money(d)} ${word}` : word.replace('t', 'T')}</small>`; };
const inView = () => S.entries.filter((e) => C.inPeriod(e, S.period));
const periodLabel = () => S.period.mode === 'month' ? monthName(S.period.month) : `April ${C.fyOf(S.period.month)} to March ${C.fyOf(S.period.month) + 1}`;

function explain(err) {
  const m = String(err?.message || err);
  if (err?.code === 'invalid') return 'Those details could not be saved. Check them and try again.';
  if (err?.code === 'too_much') return 'That is more than the balance left. Reload the page to see the latest.';
  if (err?.code === 'stock') return 'There is not enough stock for that.';
  if (err?.code === 'server') return 'The server had a problem. Wait a moment, then try again.';
  if (/fetch|network/i.test(m)) return 'Could not reach the server. Check your connection and try again.';
  if (err?.code === 'duplicate') return 'You already have a category with that name.';
  if (err?.code === 'not_found') return 'That item no longer exists. Reload the page to see the latest.';
  return `Something went wrong: ${m}`;
}
let toastTimer;
function toast(text) { const t = $('#toast'); t.textContent = text; t.classList.add('on'); clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('on'), 4000); }
async function busy(btn, fn) {
  btn.disabled = true; btn.setAttribute('aria-busy', 'true');
  try { return await fn(); } finally { btn.disabled = false; btn.removeAttribute('aria-busy'); }
}

// ---------- loading ----------
let loadNo = 0;
async function load() {
  const n = ++loadNo;
  S.error = '';
  render();
  try {
    let [entries, cats, bills, people, payments, advances, products, moves] = await Promise.all([store.entries(), store.categories(), store.bills(), store.labourers(), store.payments(), store.advances(), store.products(), store.moves()]);
    if (!cats.length) {
      await store.addCategories(Object.entries(STARTERS).flatMap(([kind, names]) => names.map((name) => ({ kind, name }))));
      cats = await store.categories();
    }
    if (n !== loadNo) return;
    S.entries = entries; S.cats = cats; S.bills = bills; S.labourers = people; S.payments = payments; S.advances = advances; S.products = products; S.moves = moves; sortEntries();
  } catch (err) { if (n !== loadNo) return; S.error = explain(err); }
  render();
}

// ---------- views ----------
const shell = (body) => `<header class="side"><div class="brand"><img src="icon.svg" alt="" width="30" height="30"><span>Business tracker</span></div>
  <div class="make">${[['new-bill', 'New bill'], ['add', 'Office entry']].map(([act, name]) => `<button class="${(act === 'add') === (S.tab === 'entries') ? 'primary' : 'quiet'} fab" data-act="${act}" ${S.entries ? '' : 'disabled'}>${icon('plus')}<span>${name}</span></button>`).join('')}</div>
  <nav aria-label="Main">${TABS.map(([id, name]) => `<a href="#${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${icon(id)}<span>${name}</span></a>`).join('')}</nav><a class="gear" href="#settings" ${S.tab === 'settings' ? 'aria-current="page"' : ''}>${icon('settings')}<span>Settings</span></a></header>
  <main id="main">${body}</main>`;

const periodBar = (yearOnly) => {
  const isMonth = S.period.mode === 'month' && !yearOnly, fy = C.fyOf(S.period.month), unit = isMonth ? 'month' : 'year';
  return `<div class="period">${yearOnly ? '' : `<div class="seg" role="group" aria-label="Period length"><button data-act="mode" data-v="month" aria-pressed="${isMonth}">Month</button><button data-act="mode" data-v="year" aria-pressed="${!isMonth}">Year</button></div>`}
  <div class="step"><button class="icon" data-act="step" data-v="${isMonth ? -1 : -12}" aria-label="Previous ${unit}">${icon('prev')}</button><strong aria-live="polite">${isMonth ? monthName(S.period.month) : C.fyLabel(fy)}</strong><button class="icon" data-act="step" data-v="${isMonth ? 1 : 12}" aria-label="Next ${unit}">${icon('next')}</button></div></div>`;
};
const skeleton = '<div class="skel" aria-label="Loading your entries"><i></i><i></i><i></i></div>';

// Income - expenses - GST = profit, with what is still open under each figure.
function result(t, label, labour) {
  const cell = (op, name, sum, note) => `<div ${op ? `data-op="${op}"` : ''}><dt>${name}</dt><dd>${money(sum)}</dd>${note ? `<dd class="note">${note}</dd>` : ''}</div>`;
  return `<section class="result" aria-label="${label}"><dl>${cell('', 'Income', t.income, t.toCollect ? `${money(t.toCollect)} to receive` : '')}
    ${cell('−', 'Expenses', t.expense, [labour && `Includes ${money(labour)} labour`, t.toPay && `${money(t.toPay)} to pay`].filter(Boolean).join('<br>'))}${t.gstIn ? cell('−', 'GST to pay', t.gstIn, '') : ''}
    <div class="net" data-op="="><dt>${t.profit < 0 ? 'Loss' : 'Profit'}</dt><dd class="big ${t.profit < 0 ? 'loss' : ''}">${money(Math.abs(t.profit))}</dd></div></dl></section>`;
}
function overview() {
  const list = inView(), t = C.totals(list), fy = C.fyOf(S.period.month), open = S.entries.filter((e) => !e.paid), due = C.totals(open), { office } = C.splitOffice(list);
  const none = !S.entries.length;
  return `<div class="head"><h1>Overview</h1>${periodBar()}</div>
  ${none ? `<section class="empty"><h2>Make your first bill</h2><p>Enter an order's income and expenses once. This page will then show your profit, what customers owe you and where the money goes.</p><button class="primary" data-act="new-bill">New bill</button></section>` : `
  ${result(t, `Result for ${esc(periodLabel())}`, C.totals(list.filter(isLabour)).expense)}
  <section><div class="row"><h2>Income and expenses, ${C.fyLabel(fy)}</h2><div class="legend"><span><i class="dot inc"></i>Income</span><span><i class="dot exp"></i>Expenses</span></div></div><div id="chart"></div><p class="hint">Select a month to open it. The full table is in <a href="#report">Report</a>.</p></section>
  <div class="cols"><section><h2>Where money went</h2>${bars(list, 'expense')}</section><section><h2>Where money came from</h2>${bars(list, 'income')}</section></div>
  <section><div class="row"><h2>Office, ${esc(periodLabel())}</h2><button class="quiet" data-act="add">Add office entry</button></div><p class="lede">${office.income || office.expense ? `${money(office.income)} in and ${money(office.expense)} out without a bill. Included in the result above.` : 'Rent, tea, phone and other income or expenses that belong to no bill.'}</p></section>
  ${unsettled(open, 'income', due.toCollect)}${unsettled(open, 'expense', due.toPay)}`}`;
}
// Everything still open on one side, oldest first, across all dates.
function unsettled(open, kind, sum) {
  const inc = kind === 'income', list = open.filter((e) => e.kind === kind).reverse();
  return `<section><h2>${inc ? 'To receive' : 'To pay'}${sum ? `<span class="num">${money(sum)}</span>` : ''}</h2>${list.length ? `<p class="hint">${inc ? 'Money others still owe you' : 'Money you still owe'}, oldest first, across all dates.</p>${rows(list, true)}` : `<p class="hint">${inc ? 'Nobody owes you money.' : 'You owe nothing.'}</p>`}</section>`;
}
function bars(list, kind) {
  const all = C.byCategory(list, kind);
  if (!all.length) return `<p class="hint">No ${kind === 'income' ? 'income' : 'expenses'} in ${esc(periodLabel())}.</p>`;
  return `<ul class="bars">${all.map(({ id, sum }) => `<li><span>${esc(catLabel(id))}</span><b>${money(sum)}</b><svg width="100%" height="6" aria-hidden="true"><rect class="${kind === 'income' ? 'inc' : 'exp'}" width="${Math.max(0.5, (sum / all[0].sum) * 100)}%" height="6" rx="3"/></svg></li>`).join('')}</ul>`;
}

// Column titles for a table of rows. Hidden on a phone, where each row becomes two lines.
const thead = (cls, names, acts) => `<div class="thead ${cls} ${acts ? 'acts' : ''}" aria-hidden="true">${names.map((n) => `<span ${/Amount|Balance|Income|Expenses|GST|Profit/.test(n) ? 'class="r"' : ''}>${n}</span>`).join('')}</div>`;
const DAY_COLS = ['Category', 'Customer or supplier', 'Bill', 'Method', 'Amount', 'Balance'];
function rows(list, settle) {
  const cls = !settle ? 't-day' : S.bill ? 't-bill' : 't-open', acts = settle && list.some((e) => !e.paid), cell = (v) => `<span class="wide-only">${esc(v)}</span>`;
  const head = !settle ? '' : thead(cls, S.bill ? ['Date', 'Category', 'Customer or supplier', 'Method', 'Amount', 'Balance'] : ['Date', 'Category', 'Customer or supplier', 'Bill', 'Amount', 'Balance'], acts);
  return `${head}<ul class="list table ${cls}">${list.map((e) => {
    const inc = e.kind === 'income', cat = catName(e.category_id), gst = Number(e.gst) ? `GST ${money(C.paise(e.gst))}` : '', bill = e.bill_id ? billNo(e.bill_id) : 'Office';
    return `<li><button class="entry" data-act="edit" data-id="${esc(e.id)}">
  <span class="what slim-only"><b>${esc(e.party || cat)}</b><small>${esc([settle ? dayShort(e.occurred_on) : '', S.bill ? '' : e.bill_id ? `Bill ${bill}` : bill, e.party ? cat : '', gst, e.method, e.note].filter(Boolean).join(' · '))}</small></span>
  ${settle ? cell(dayShort(e.occurred_on)) : ''}${cell(cat)}<span class="what wide-only"><span>${esc(e.party)}</span>${gst || e.note ? `<small>${esc([gst, e.note].filter(Boolean).join(' · '))}</small>` : ''}</span>${S.bill ? '' : cell(bill)}${settle && !S.bill ? '' : cell(e.method)}
  <span class="amt"><b><span class="sr">${inc ? 'Income' : 'Expense'} </span>${inc ? '+' : '−'}${money(C.paise(e.amount))}</b><span class="slim-only">${owed(e)}</span></span><span class="wide-only r">${owed(e) || `<small>${inc ? 'Received' : 'Paid'}</small>`}</span></button>
  ${acts ? `<span class="act ${e.paid ? 'wide-only' : ''}">${e.paid ? '' : `<button class="quiet" data-act="settle" data-id="${esc(e.id)}">${inc ? 'Mark received' : 'Mark paid'}</button>`}</span>` : ''}</li>`; }).join('')}</ul>`;
}

function entriesView() {
  const f = S.filter;
  return `<div class="head"><h1>Entries</h1>${periodBar()}</div>
  <div class="filters"><input type="search" id="q" aria-label="Search entries" placeholder="Search name, bill number or note" value="${esc(f.q)}">
  <select id="fk" aria-label="Type"><option value="">Income and expenses</option><option value="income" ${f.kind === 'income' ? 'selected' : ''}>Income only</option><option value="expense" ${f.kind === 'expense' ? 'selected' : ''}>Expenses only</option></select>
  <select id="fw" aria-label="Bills or office">${[['', 'Bills and office'], ['bill', 'Bills only'], ['office', 'Office only']].map(([v, n]) => `<option value="${v}" ${f.from === v ? 'selected' : ''}>${n}</option>`).join('')}</select>
  <label class="check"><input type="checkbox" id="fu" ${f.unpaid ? 'checked' : ''}>Not settled</label>
  <button class="quiet" data-act="csv">Download CSV</button></div><div id="results">${results()}</div>`;
}
function filtered() {
  const { q, kind, from, unpaid } = S.filter, needle = q.trim().toLowerCase();
  return inView().filter((e) => (!kind || e.kind === kind) && (!from || (from === 'bill') === !!e.bill_id) && (!unpaid || !e.paid) && (!needle || `${e.party} ${e.bill_id ? billNo(e.bill_id) : 'office'} ${e.note} ${catName(e.category_id)} ${e.method} ${e.amount}`.toLowerCase().includes(needle)));
}
function results() {
  const list = filtered();
  if (!list.length) return `<section class="empty"><h2>${inView().length ? 'No entries match' : `Nothing in ${esc(periodLabel())}`}</h2><p>${inView().length ? 'Change the search or filters above.' : 'Use the arrows to look at another period, or add an office entry.'}</p></section>`;
  const t = C.totals(list), days = Map.groupBy(list, (e) => e.occurred_on);
  return `<section class="sheet"><p class="lede">${list.length} ${list.length === 1 ? 'entry' : 'entries'}: ${money(t.income)} in, ${money(t.expense)} out.</p>${thead('t-day', DAY_COLS)}${[...days].map(([d, l]) => `<section class="day"><h2>${dayName(d)}</h2>${rows(l)}</section>`).join('')}</section>`;
}

// ---------- bills ----------
const signed = (t) => `${t.profit < 0 ? 'Loss' : 'Profit'} ${money(Math.abs(t.profit))}`;
const NONE = C.totals([]);
function billsView() {
  if (S.bill) return billView();
  return `<div class="head"><h1>Bills</h1></div>${S.bills.length ? `<div class="billsearch"><input type="search" id="bq" aria-label="Search bills" placeholder="Search bill number or customer" value="${esc(S.billQ)}"></div><div id="bill-results">${billResults()}</div>`
    : '<section class="empty"><h2>Make your first bill</h2><p>Give each order a bill number, then add its income and expenses, as many as you need. You will see the income, expenses and profit for that bill.</p><button class="primary" data-act="new-bill">New bill</button></section>'}`;
}
function billResults() {
  const list = C.findBills(S.bills, S.billQ), by = C.byBill(S.entries);
  if (!list.length) return `<section class="empty"><h2>No bill matches</h2><p>Check the number, or search by customer name.</p></section>`;
  const owing = list.reduce((s, b) => s + (by.get(b.id)?.toCollect ?? 0), 0);
  return `<section class="sheet"><p class="lede">${list.length} ${list.length === 1 ? 'bill' : 'bills'}${owing ? `, ${money(owing)} to receive` : ''}.</p>${thead('t-bills', ['Bill', 'Customer', 'Income', 'Expenses', 'GST', 'Profit', 'Balance'])}
  <ul class="list table t-bills">${list.map((b) => {
    const t = by.get(b.id) ?? NONE, tag = t.toCollect ? `<small class="tag">${money(t.toCollect)} to receive</small>` : '', num = (p) => `<span class="wide-only r num-cell ${p ? '' : 'zero'}">${money(p)}</span>`;
    return `<li><a class="entry" href="#bills/${esc(b.id)}"><span class="what"><b><span class="slim-only">Bill ${esc(b.bill_no)}</span><span class="wide-only">${esc(b.bill_no)}</span></b><small class="slim-only">${esc([b.customer, dayShort(b.bill_date)].filter(Boolean).join(' · '))}</small></span>
    <span class="what wide-only"><span>${esc(b.customer || 'No customer name')}</span><small>${dayShort(b.bill_date)}</small></span>${num(t.income)}${num(t.expense)}${num(t.gstIn)}
    <span class="amt"><b class="${t.profit < 0 ? 'loss' : ''}">${signed(t)}</b><small class="slim-only">${money(t.income)} in, ${money(t.expense)} out${t.gstIn ? `, ${money(t.gstIn)} GST` : ''}</small><span class="slim-only">${tag}</span></span>
    <span class="wide-only r">${tag || (t.income ? '<small>Received</small>' : '')}</span></a></li>`; }).join('')}</ul></section>`;
}
function billView() {
  const b = billOf(S.bill);
  if (!b) return '<section class="empty"><h1>This bill is not here</h1><p>It may have been deleted.</p><a href="#bills">See all bills</a></section>';
  const list = S.entries.filter((e) => e.bill_id === b.id), t = C.totals(list);
  const labour = list.filter(isLabour), paidOut = C.totals(labour).expense;
  const part = (kind, title, none) => {
    const mine = kind === 'labour' ? labour : list.filter((e) => e.kind === kind && !isLabour(e)), left = mine.reduce((s, e) => s + C.due(e), 0);
    return `<section><div class="row"><h2>${title}${mine.length ? `<span class="num">${money(mine.reduce((s, e) => s + C.paise(e.amount), 0))}</span>` : ''}</h2><div class="btns">${left && kind !== 'labour' ? `<button class="primary" data-act="add-payment" data-kind="${kind}">Add payment</button>` : ''}<button class="quiet" data-act="${kind === 'labour' ? 'add-labour' : 'bill-entry'}" data-kind="${kind}">Add ${kind}</button></div></div>${mine.length ? rows(mine, true) : `<p class="hint">${none}</p>`}${kind === 'labour' ? '' : history(mine, kind, left)}</section>`;
  };
  return `<div class="head"><div><a class="back" href="#bills">All bills</a><h1>Bill ${esc(b.bill_no)}</h1><p class="sub">${esc([b.customer, dayName(b.bill_date)].filter(Boolean).join(' · '))}</p>${b.note ? `<p class="sub">${esc(b.note)}</p>` : ''}</div><button class="quiet" data-act="edit-bill">Edit bill</button></div>
  ${result(t, 'Result for this bill', paidOut)}
  ${part('income', 'Income', 'No income yet.')}${part('expense', 'Expenses', 'No expenses yet.')}${part('labour', 'Labour', 'No labour on this bill yet.')}${billProducts(b)}`;
}
// The payments behind a bill's income or expenses, by date. Money ticked as settled on an entry has no payment date.
function history(mine, kind, left) {
  const ids = new Set(mine.map((e) => e.id)), pays = S.payments.filter((p) => ids.has(p.entry_id)); if (!pays.length) return '';
  const total = mine.reduce((s, e) => s + C.paise(e.amount), 0), dated = pays.reduce((s, p) => s + C.paise(p.amount), 0), undated = total - left - dated, inc = kind === 'income';
  return `<h3>${inc ? 'Payments received' : 'Payments made'}</h3><p class="hint">${money(total - left)} of ${money(total)} ${inc ? 'received' : 'paid'}${left ? `, ${money(left)} ${inc ? 'to receive' : 'to pay'}` : ''}.</p>
  <ul class="list pays">${[...Map.groupBy(pays, (p) => p.batch)].sort(([, a], [, b]) => a[0].paid_on.localeCompare(b[0].paid_on) || String(a[0].created_at).localeCompare(String(b[0].created_at))).map(([batch, l]) => `<li class="plain"><span>${dayName(l[0].paid_on)}</span><b>${money(l.reduce((s, p) => s + C.paise(p.amount), 0))}</b><button class="quiet" data-act="drop-payment" data-batch="${esc(batch)}" aria-label="Remove payment of ${dayName(l[0].paid_on)}">Remove</button></li>`).join('')}${undated > 0 ? `<li class="plain"><span>Marked as ${inc ? 'received' : 'paid'}, no date</span><b>${money(undated)}</b></li>` : ''}</ul>`;
}
const billDue = (kind) => S.entries.filter((e) => e.bill_id === S.bill && e.kind === kind && !isLabour(e)).reduce((s, e) => s + C.due(e), 0);
function openPayment(kind) {
  const b = billOf(S.bill), left = billDue(kind), inc = kind === 'income';
  dlg.innerHTML = `<form id="payment-form" novalidate data-kind="${kind}"><div class="dhead"><h2 id="entry-title">${inc ? 'Payment received' : 'Payment made'} for bill ${esc(b.bill_no)}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><p class="hint full">${money(left)} ${inc ? 'to receive' : 'to pay'}. Change the amount if this is only part of it.</p>
  <label class="full">Amount in rupees<input class="money" name="amount" inputmode="decimal" autocomplete="off" value="${left / 100}"></label><label class="full">Date<input name="day_paid" type="date" value="${today()}"></label></div>
  <p class="err" role="alert"></p><div class="dfoot"><button class="primary">Save payment</button></div></form>`;
  dlg.showModal(); $('[name=amount]', dlg).select();
}
async function pay(kind, amount, paid_on) {
  const got = await store.addPayment({ bill_id: S.bill, kind, amount, paid_on }), full = new Set(got.settled);
  S.payments.push(...got.payments); for (const e of S.entries) if (full.has(e.id)) e.paid = true;
}
async function savePayment(f) {
  const fail = failer(f), kind = f.dataset.kind, amount = C.parseAmount(f.amount.value), left = billDue(kind);
  if (!amount) return fail('Enter an amount above zero, with up to two decimals.', f.amount);
  if (C.paise(amount) > left) return fail(`Only ${money(left)} is left ${kind === 'income' ? 'to receive' : 'to pay'}.`, f.amount);
  if (!f.day_paid.value) return fail('Choose a date.', f.day_paid);
  saving = true;
  await busy($('.dfoot .primary', f), async () => { try { await pay(kind, amount, f.day_paid.value); dlg.close(); render(); toast('Payment saved'); } catch (x) { fail(explain(x)); } });
  saving = false;
}
// One line of a new bill: a category and an amount.
function lineRow(kind, auto) {
  const what = kind === 'income' ? 'Income' : 'Expense', pre = auto && catsOf(kind).find((c) => c.name.toLowerCase() === auto.toLowerCase());
  return `<div class="line" data-kind="${kind}" ${pre ? 'data-auto="1"' : ''}><select name="cat" aria-label="${what} category"><option value="">Choose category</option>${catsOf(kind).filter((c) => kind === 'income' || c.name.toLowerCase() !== 'labour').map((c) => `<option value="${esc(c.id)}" ${c === pre ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="+">New category…</option></select>
    <input name="amt" inputmode="decimal" autocomplete="off" placeholder="Amount" aria-label="${what} amount in rupees"><button type="button" class="icon" data-act="drop-line" aria-label="Remove this ${what.toLowerCase()} line">${icon('close')}</button></div>`;
}
function openBill(b) {
  const v = b ?? { bill_no: C.nextBillNo(S.bills), bill_date: today(), customer: '', note: '' }, n = b ? S.entries.filter((e) => e.bill_id === b.id).length : 0;
  const part = (kind, title, auto, paid) => `<fieldset class="lines full" data-kind="${kind}"><legend>${title}<b></b></legend>${lineRow(kind, auto)}
    <div class="row"><button type="button" class="quiet" data-act="add-line" data-kind="${kind}">Add ${kind} line</button></div>
    <label class="paybox"><span>${paid}<small></small></span><input name="pay-${kind}" data-follow="1" inputmode="decimal" autocomplete="off" placeholder="0"></label></fieldset>`;
  dlg.innerHTML = `<form id="bill-form" novalidate data-id="${esc(b?.id ?? '')}"><div class="dhead"><h2 id="entry-title">${b ? 'Edit bill' : 'New bill'}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><label>Bill number<input name="bill_no" maxlength="30" autocomplete="off" value="${esc(v.bill_no)}"></label><label>Date<input name="bill_date" type="date" value="${esc(v.bill_date)}"></label>
  <label class="full">Customer (optional)<input name="customer" maxlength="120" autocomplete="off" list="customers" value="${esc(v.customer)}"></label><datalist id="customers">${[...new Set(S.bills.map((x) => x.customer).filter(Boolean))].slice(0, 200).map((c) => `<option value="${esc(c)}">`).join('')}</datalist>
  ${b ? '' : `${part('income', 'Income', 'Sales', 'Amount received')}${part('expense', 'Expenses', '', 'Amount paid')}
  <fieldset class="lines full" data-kind="labour"><legend>Labour<b></b></legend>${labourPick()}${labourers().length ? '<label class="check"><input type="checkbox" name="labourpaid" checked>Labour paid</label>' : ''}</fieldset>
  ${products().length ? '<fieldset class="lines full" data-kind="stock"><legend>Products from stock</legend><p class="hint">Reduces your stock. It does not change the amounts above.</p><div class="row"><button type="button" class="quiet" data-act="add-prod">Add product</button></div></fieldset>' : ''}
  <p class="live full" aria-live="polite"></p>`}
  <label class="full">Note (optional)<input name="note" maxlength="1000" autocomplete="off" value="${esc(v.note)}"></label></div>
  <p class="err" role="alert"></p><div class="dfoot">${b ? `<button type="button" class="quiet danger" data-act="delete-bill" data-n="${n}">Delete</button>` : ''}<button class="primary">${b ? 'Save changes' : 'Save bill'}</button></div></form>`;
  if (!b) billSum();
  dlg.showModal();
  if (!b) $('[name=customer]', dlg).focus();
}
function billSum() {
  const f = $('#bill-form'), sum = (kind) => [...f.querySelectorAll(`.line[data-kind=${kind}] [name=amt]`)].reduce((t, el) => t + C.paise(C.parseAmount(el.value) ?? 0), 0);
  const income = sum('income'), expense = sum('expense'), labour = pickedLabour(f).reduce((t, l) => t + C.paise(l.salary), 0);
  $('.lines[data-kind=labour] legend b', f).textContent = money(labour);
  $('.lines[data-kind=income] legend b', f).textContent = money(income); $('.lines[data-kind=expense] legend b', f).textContent = money(expense);
  // Paid in full unless a smaller amount is typed.
  for (const [kind, total] of [['income', income], ['expense', expense]]) {
    const el = f.elements[`pay-${kind}`]; if (el.dataset.follow) el.value = total ? total / 100 : '';
    const left = total - C.paise(C.parseAmount(el.value) ?? 0);
    $('small', el.parentElement).textContent = !total ? '' : left > 0 ? `${money(left)} ${kind === 'income' ? 'to receive' : 'to pay'}` : left ? 'More than the total' : 'Paid in full';
  }
  const gst = [...f.querySelectorAll('.line[data-kind=income]')].reduce((t, row) => t + C.gstOn(C.paise(C.parseAmount($('[name=amt]', row).value) ?? 0), rateOf($('[name=cat]', row).value)), 0);
  $('.live', f).textContent = `${gst ? `GST to pay ${money(gst)}. ` : ''}${signed({ profit: income - expense - labour - gst })}`;
}
// The drop-down of labourers with checkboxes. `done` holds those already on the bill that day.
function labourPick(done = new Set()) {
  if (!labourers().length) return '<p class="hint">Add your labourers in Labour List first. You can add labour to this bill after saving it.</p>';
  return `<details class="pick"><summary><span class="picked">Choose labourers</span></summary><div class="opts">${labourers().map((l) => `<label class="check"><input type="checkbox" name="lab" value="${esc(l.id)}" ${done.has(l.id) ? 'checked disabled' : ''}><span>${esc(l.name)}${done.has(l.id) ? ' (already added)' : ''}</span><b>${money(C.paise(l.salary))}</b></label>`).join('')}</div></details>`;
}
const pickedLabour = (f) => [...f.querySelectorAll('[name=lab]:checked:not(:disabled)')].map((x) => S.labourers.find((l) => l.id === x.value));
function pickLabel(f) { const names = pickedLabour(f).map((l) => l.name), el = $('.picked', f); if (el) el.textContent = names.length ? names.join(', ') : 'Choose labourers'; }
// Salaries may have changed on another device since this page loaded. Returns what changed, after updating the form.
async function salaryChanges(f) {
  const old = pickedLabour(f); if (!old.length) return '';
  S.labourers = await store.labourers();
  const now = (l) => labourers().find((x) => x.id === l.id), changed = old.filter((l) => now(l)?.salary !== l.salary);
  if (!changed.length) return '';
  if (f.id === 'labour-form') labourDay(); else $('.pick', f).outerHTML = labourPick();
  for (const x of f.querySelectorAll('[name=lab]:not(:disabled)')) x.checked = old.some((l) => l.id === x.value);
  if (f.id === 'labour-form') labourSum(); else { billSum(); pickLabel(f); }
  return `${changed.map((l) => (now(l) ? `${l.name}'s salary is now ${money(C.paise(now(l).salary))}.` : `${l.name} was removed from Labour List.`)).join(' ')} Check the total, then save again.`;
}
function openLabour() {
  const b = billOf(S.bill);
  dlg.innerHTML = `<form id="labour-form" novalidate><div class="dhead"><h2 id="entry-title">Add labour to bill ${esc(b.bill_no)}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><label class="full">Date worked<input name="day" type="date" value="${esc(b.bill_date)}"></label><fieldset class="lines full"><legend>Labour<b></b></legend><div id="pick"></div></fieldset>
  <label class="check full"><input type="checkbox" name="labourpaid" checked>Labour paid</label></div><p class="err" role="alert"></p><div class="dfoot"><button class="primary">Add labour</button></div></form>`;
  labourDay(); dlg.showModal();
}
function labourDay() {
  const f = $('#labour-form');
  $('#pick').innerHTML = labourPick(new Set(S.entries.filter((e) => e.bill_id === S.bill && e.occurred_on === f.day.value && e.labourer_id).map((e) => e.labourer_id)));
  $('.pick', f)?.setAttribute('open', ''); labourSum();
}
function labourSum() { const f = $('#labour-form'); $('legend b', f).textContent = money(pickedLabour(f).reduce((t, l) => t + C.paise(l.salary), 0)); pickLabel(f); }
async function saveLabour(f) {
  const fail = failer(f), who = pickedLabour(f);
  if (!f.day.value) return fail('Choose a date.', f.day);
  if (!who.length) return fail(labourers().length ? 'Tick at least one labourer.' : 'Add your labourers in Labour List first.');
  saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try {
      const news = await salaryChanges(f); if (news) return fail(news);
      const cat = await labourCat();
      S.entries.push(...await store.addToBill(S.bill, who.map((l) => ({ kind: 'expense', amount: Number(l.salary), gst: 0, occurred_on: f.day.value, category_id: cat, labourer_id: l.id, party: l.name, note: '', method: 'UPI', paid: f.labourpaid.checked }))));
      sortEntries(); dlg.close(); render(); toast('Labour added');
    } catch (x) { fail(explain(x)); }
  });
  saving = false;
}
async function labourCat() {
  const find = () => S.cats.find((c) => c.kind === 'expense' && c.name.toLowerCase() === 'labour')?.id;
  if (!find()) { await store.addCategories([{ kind: 'expense', name: 'Labour' }]); S.cats = await store.categories(); }
  return find() ?? null;
}

// ---------- stock ----------
const products = () => S.products.filter((p) => p.active).sort((a, b) => a.name.localeCompare(b.name));
const productOf = (id) => S.products.find((p) => p.id === id);
const stockLeft = (id) => C.stockTotals(S.moves).get(id)?.left ?? 0;
const qtyText = (m, p) => `${(m / 1000).toLocaleString('en-IN', { maximumFractionDigits: 3 })}${p?.unit ? ` ${p.unit}` : ''}`;
const byNewest = (a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at).localeCompare(String(a.created_at));
function stockView() {
  const by = C.stockTotals(S.moves), list = products(), log = [...S.moves].sort(byNewest);
  return `<div class="head"><h1>Stock</h1>${list.length ? '<button class="primary" data-act="add-product">Add product</button>' : ''}</div>
  ${!list.length ? '<section class="empty"><h2>Add your first product</h2><p>Enter the products you keep and how many you have. When you choose one in a bill, its stock goes down by itself.</p><button class="primary" data-act="add-product">Add product</button></section>' : `
  <section class="sheet"><p class="hint gap">This counts quantity only. When you buy stock, add an office entry and tick Stock purchase. That saves the cost and adds the quantity.</p><div class="scroll flat" tabindex="0" role="region" aria-label="Stock table"><table class="labour"><thead><tr><th scope="col">Product</th><th scope="col" class="extra">Added</th><th scope="col" class="extra">Used</th><th scope="col">In stock</th><th scope="col"><span class="sr">Change</span></th></tr></thead><tbody>
  ${byCat(list).map((g) => `${g.none && g.list.length === list.length ? '' : `<tr class="group"><th scope="rowgroup" colspan="5">${esc(g.name)}</th></tr>`}${g.list.map((p) => { const t = by.get(p.id) ?? { added: 0, used: 0, left: 0 }; return `<tr><th scope="row"><button class="link" data-act="edit-product" data-id="${esc(p.id)}" aria-label="Edit ${esc(p.name)}">${esc(p.name)}</button></th><td class="extra">${esc(qtyText(t.added, p))}</td><td class="extra">${esc(qtyText(t.used, p))}</td><td>${t.left ? `<b>${esc(qtyText(t.left, p))}</b>` : '<span class="tag">Out of stock</span>'}</td><td><button class="quiet" data-act="change-stock" data-id="${esc(p.id)}" aria-label="Update stock of ${esc(p.name)}">Update</button></td></tr>`; }).join('')}`).join('')}</tbody></table></div></section>`}
  ${log.length ? `<section class="sheet"><details class="log" ${S.logOpen ? 'open' : ''}><summary>All stock changes (${log.length})</summary>${moveList(log)}</details></section>` : ''}`;
}
// Stock changes, each with a Remove button that undoes it.
const moveList = (list) => `<ul class="list pays">${list.map((m) => { const p = productOf(m.product_id), q = C.milli(m.qty), name = esc(p?.name ?? 'Product'); return `<li class="plain"><span class="what"><b>${name}</b><small>${esc(dayShort(m.on_date))}${m.bill_id && !S.bill ? ` · <a href="#bills/${esc(m.bill_id)}">Bill ${esc(billNo(m.bill_id))}</a>` : ''}${m.entry_id ? ' · Office purchase' : ''}${m.note ? ` · ${esc(m.note)}` : ''}</small></span><b>${q > 0 ? '+' : '−'}${esc(qtyText(Math.abs(q), p))}</b><button class="quiet" data-act="drop-move" data-id="${esc(m.id)}" aria-label="Remove ${name}, ${dayShort(m.on_date)}">Remove</button></li>`; }).join('')}</ul>`;
function billProducts(b) {
  const mine = S.moves.filter((m) => m.bill_id === b.id).sort(byNewest); if (!mine.length && !products().length) return '';
  return `<section><div class="row"><h2>Products from stock</h2>${products().length ? '<button class="quiet" data-act="bill-product">Add product</button>' : ''}</div>${mine.length ? moveList(mine) : '<p class="hint">No products on this bill yet.</p>'}</section>`;
}
// Products under their category, by name, with those that have none last.
const byCat = (list) => [...Map.groupBy(list, (p) => p.category_id ?? '')].map(([id, l]) => ({ name: catName(id), none: !id, list: l })).sort((a, b) => a.none - b.none || a.name.localeCompare(b.name));
const productOptions = (chosen) => `<option value="">Choose product</option>${byCat(products()).map((g) => `<optgroup label="${esc(g.name)}">${g.list.map((p) => `<option value="${esc(p.id)}" ${p.id === chosen ? 'selected' : ''}>${esc(p.name)} (${esc(qtyText(stockLeft(p.id), p))} left)</option>`).join('')}</optgroup>`).join('')}`;
const officeOptions = (chosen) => `<option value="">No category</option>${catsOf('office').map((c) => `<option value="${esc(c.id)}" ${c.id === chosen ? 'selected' : ''}>${esc(c.name)}</option>`).join('')}<option value="+">New category…</option>`;
// The id from a category box, which is a text box once "New category" is chosen. Makes the category if it is new.
async function officeId(el) {
  if (el.tagName !== 'INPUT') return el.value || null;
  const name = el.value.trim(), find = () => S.cats.find((c) => c.kind === 'office' && c.name.toLowerCase() === name.toLowerCase())?.id;
  if (!find()) { await store.addCategories([{ kind: 'office', name }]); S.cats = await store.categories(); }
  return find() ?? null;
}
// One product bought with an office entry: one you already keep, or a new one.
const buyRow = () => { const none = !products().length; return `<div class="pline"><select name="prod" aria-label="Product">${productOptions()}<option value="+" ${none ? 'selected' : ''}>New product…</option></select><input name="qty" inputmode="decimal" autocomplete="off" placeholder="Quantity" aria-label="Quantity bought"><button type="button" class="icon" data-act="drop-prod" aria-label="Remove this product">${icon('close')}</button><input name="newname" maxlength="80" autocomplete="off" placeholder="Product name" aria-label="New product name" ${none ? '' : 'hidden'}><input name="newunit" maxlength="20" autocomplete="off" placeholder="Unit: kg, bag" aria-label="Unit of the new product" ${none ? '' : 'hidden'}></div>`; };
function pickedBuys(f, fail) {
  const out = [], names = new Set(products().map((p) => p.name.toLowerCase()));
  for (const row of f.querySelectorAll('.pline')) {
    const sel = $('[name=prod]', row), box = $('[name=qty]', row), qty = C.parseQty(box.value), nm = $('[name=newname]', row), name = nm.value.trim();
    if (!sel.value) { fail('Choose the product you bought.', sel); return null; }
    if (sel.value === '+' && !name) { fail('Type the name of the new product.', nm); return null; }
    if (sel.value === '+' && names.has(name.toLowerCase())) { fail(`${name} is already in your stock. Choose it from the list.`, nm); return null; }
    if (!qty) { fail('Enter the quantity you bought, with up to three decimals.', box); return null; }
    if (sel.value === '+') { names.add(name.toLowerCase()); out.push({ name, unit: $('[name=newunit]', row).value.trim(), qty }); } else out.push({ product_id: sel.value, qty });
  }
  if (!out.length) { fail('Add the product you bought, or untick Stock purchase.'); return null; }
  return out;
}
const prodRow = () => `<div class="pline"><select name="prod" aria-label="Product">${productOptions()}</select><input name="qty" inputmode="decimal" autocomplete="off" placeholder="Quantity" aria-label="Quantity"><button type="button" class="icon" data-act="drop-prod" aria-label="Remove this product">${icon('close')}</button></div>`;
// The products chosen in a form, or null after showing what is wrong.
function pickedProducts(f, fail) {
  const out = [], sum = new Map();
  for (const row of f.querySelectorAll('.pline')) {
    const sel = $('[name=prod]', row), box = $('[name=qty]', row), qty = C.parseQty(box.value), p = productOf(sel.value);
    if (!sel.value && !box.value.trim()) continue;
    if (!p) { fail('Choose a product for this quantity.', sel); return null; }
    if (!qty) { fail('Enter a quantity above zero, with up to three decimals.', box); return null; }
    const total = (sum.get(p.id) ?? 0) + C.milli(qty), left = stockLeft(p.id); sum.set(p.id, total);
    if (total > left) { fail(left ? `Only ${qtyText(left, p)} of ${p.name} left in stock.` : `${p.name} is out of stock.`, box); return null; }
    out.push({ product_id: p.id, qty });
  }
  return out;
}
// Another device used the stock first: show what is left now.
async function refreshStock(f) {
  [S.products, S.moves] = await Promise.all([store.products(), store.moves()]);
  for (const s of f.querySelectorAll('[name=prod]')) s.innerHTML = productOptions(s.value);
  return 'The stock changed on another device. Check what is left, then save again.';
}
const formHead = (title) => `<div class="dhead"><h2 id="entry-title">${title}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>`;
function openProduct(p) {
  dlg.innerHTML = `<form id="product-form" novalidate data-id="${esc(p?.id ?? '')}">${formHead(p ? 'Edit product' : 'Add product')}<div class="fields"><label class="full">Product name<input name="name" maxlength="80" autocomplete="off" value="${esc(p?.name)}"></label><label class="full">Category<select name="category_id">${officeOptions(p?.category_id)}</select></label>
  <label ${p ? 'class="full"' : ''}>Unit (optional)<input name="unit" maxlength="20" autocomplete="off" placeholder="kg, bag, piece" value="${esc(p?.unit)}"></label>${p ? '' : '<label>Quantity you have now<input name="qty" inputmode="decimal" autocomplete="off" placeholder="0"></label>'}</div>
  <p class="err" role="alert"></p><div class="dfoot">${p ? `<button type="button" class="quiet danger" data-act="drop-product" data-id="${esc(p.id)}">Remove</button>` : ''}<button class="primary">${p ? 'Save changes' : 'Add product'}</button></div></form>`;
  dlg.showModal(); $('[name=name]', dlg).focus();
}
async function saveProduct(f) {
  const fail = failer(f), id = f.dataset.id, name = f.elements.name.value.trim(), unit = f.unit.value.trim(), typed = f.qty?.value.trim(), qty = typed && Number(typed) !== 0 ? C.parseQty(typed) : 0;
  if (!name) return fail('Type the product name.', f.elements.name);
  if (products().some((p) => p.id !== id && p.name.toLowerCase() === name.toLowerCase())) return fail(`${name} is already in your stock.`, f.elements.name);
  if (qty === null) return fail('Enter a plain quantity, with up to three decimals.', f.qty);
  if (f.category_id.tagName === 'INPUT' && !f.category_id.value.trim()) return fail('Type a name for the new category.', f.category_id);
  await submit(f, async () => {
    const category_id = await officeId(f.category_id);
    if (id) { const saved = await store.updateProduct(id, { name, unit, category_id }); S.products = S.products.map((p) => (p.id === id ? saved : p)); }
    else { const got = await store.addProduct({ name, unit, category_id, qty, on_date: today() }); S.products.push(got.product); S.moves.push(...got.moves); }
    return id ? 'Changes saved' : `${name} added`;
  }, (x) => (x?.code === 'duplicate' ? `${name} is already in your stock.` : explain(x)));
}
function openStock(p) {
  dlg.innerHTML = `<form id="stock-form" novalidate data-id="${esc(p.id)}">${formHead(`Update stock of ${esc(p.name)}`)}<div class="fields"><fieldset class="seg wide"><legend class="sr">Type</legend><label><input type="radio" name="way" value="1" checked><span>Add stock</span></label><label><input type="radio" name="way" value="-1"><span>Take out</span></label></fieldset>
  <p class="hint full">${esc(qtyText(stockLeft(p.id), p))} in stock now. Take out is for damaged, lost or office use. Bills reduce stock by themselves.</p>
  <label>Quantity${p.unit ? ` in ${esc(p.unit)}` : ''}<input name="qty" inputmode="decimal" autocomplete="off" placeholder="0"></label><label>Date<input name="on_date" type="date" value="${today()}"></label>
  <label class="full">Note (optional)<input name="note" maxlength="200" autocomplete="off"></label></div><p class="err" role="alert"></p><div class="dfoot"><button class="primary">Save</button></div></form>`;
  dlg.showModal(); $('[name=qty]', dlg).focus();
}
async function saveStock(f) {
  const fail = failer(f), p = productOf(f.dataset.id), qty = C.parseQty(f.qty.value), way = Number(f.way.value);
  if (!qty) return fail('Enter a quantity above zero, with up to three decimals.', f.qty);
  if (way < 0 && C.milli(qty) > stockLeft(p.id)) return fail(`Only ${qtyText(stockLeft(p.id), p)} left in stock.`, f.qty);
  if (!f.on_date.value) return fail('Choose a date.', f.on_date);
  await submit(f, async () => { S.moves.push(await store.addMove({ product_id: p.id, qty: way * qty, on_date: f.on_date.value, note: f.note.value.trim() })); return 'Stock updated'; });
}
function openBillProduct() {
  const b = billOf(S.bill);
  dlg.innerHTML = `<form id="use-form" novalidate>${formHead(`Add product to bill ${esc(b.bill_no)}`)}<div class="fields"><fieldset class="lines full"><legend class="sr">Products</legend>${prodRow()}<div class="row"><button type="button" class="quiet" data-act="add-prod">Add another</button></div></fieldset></div><p class="err" role="alert"></p><div class="dfoot"><button class="primary">Save</button></div></form>`;
  dlg.showModal(); $('[name=prod]', dlg).focus();
}
async function saveBillProduct(f) {
  const fail = failer(f), list = pickedProducts(f, fail); if (!list) return;
  if (!list.length) return fail('Choose a product.', $('[name=prod]', f));
  await submit(f, async () => {
    // One at a time: a saved line leaves the form, so trying again never takes it twice.
    for (const [row, u] of [...f.querySelectorAll('.pline')].filter((r) => $('[name=prod]', r).value).map((r, i) => [r, list[i]])) { S.moves.push(await store.addMove({ product_id: u.product_id, bill_id: S.bill, qty: -u.qty, on_date: billOf(S.bill).bill_date })); row.remove(); }
    return 'Stock updated';
  }, async (x) => { const text = x?.code === 'stock' ? await refreshStock(f) : explain(x); render(); return text; });
}
// Saves a form in the dialog: closes it on success, shows the reason on failure.
async function submit(f, work, why = explain) {
  const fail = failer(f); saving = true;
  await busy($('.dfoot .primary', f), async () => { try { const text = await work(); dlg.close(); render(); toast(text); } catch (x) { let text; try { text = await why(x); } catch { text = explain(x); } fail(text); } });
  saving = false;
}

// ---------- settings ----------
const THEMES = [['', 'Device'], ['light', 'Light'], ['dark', 'Dark']];
const settings = () => `<div class="head"><h1>Settings</h1></div>
  <section><h2>Theme</h2><fieldset class="choice"><legend class="sr">Theme</legend><div class="seg wide">${THEMES.map(([v, n]) => `<label><input type="radio" name="theme" value="${v}" ${window.applyTheme() === v ? 'checked' : ''}><span>${n}</span></label>`).join('')}</div></fieldset><p class="hint">Device follows your phone or PC setting. Your choice is saved on this device only.</p></section>
  <section><h2>Backup and restore</h2><p class="hint">A backup is one file with all your bills, entries, payments, labour, advances, stock and categories. Keep it somewhere safe, such as Google Drive.</p>
  <div class="btns"><button class="primary" data-act="backup">Download backup</button><label class="quiet file">Restore from a file<input type="file" id="restore-file" accept=".json,application/json" aria-label="Restore from a backup file"></label></div></section>
  ${categories()}`;
const PARTS = [['bills', 'bill'], ['entries', 'entry', 'entries'], ['payments', 'payment'], ['labourers', 'labourer'], ['advances', 'advance record'], ['products', 'product'], ['stock_moves', 'stock change'], ['categories', 'category', 'categories']];
const countOf = (d) => PARTS.map(([k, one, many = `${one}s`]) => `${d[k].length} ${d[k].length === 1 ? one : many}`).join(', ');
let restoring = null;
async function saveBackup(name) { download(`${name}-${today()}.json`, JSON.stringify(await store.backup()), 'application/json'); }
async function readBackup(input) {
  const file = input.files[0]; input.value = ''; if (!file) return;
  let d = null; try { d = JSON.parse(await file.text()); } catch { /* not JSON */ }
  if (d?.app !== 'business-tracker' || d.version !== 1 || !PARTS.every(([k]) => Array.isArray(d[k]))) return toast('That file is not a Business tracker backup.');
  if (file.size > 7.5e6) return toast('That backup is too large to restore here.');
  restoring = d;
  dlg.innerHTML = `<form id="restore-form" novalidate>${formHead('Restore this backup?')}<div class="fields"><p class="full"><b>Backup from ${esc(new Date(d.made_at).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }))}</b><br>${esc(countOf(d))}</p>
  <p class="full"><b>In the tracker now</b><br>${esc(countOf({ bills: S.bills, entries: S.entries, payments: S.payments, labourers: S.labourers, advances: S.advances, products: S.products, stock_moves: S.moves, categories: S.cats }))}</p>
  <p class="full">Everything in the tracker now will be replaced by the backup, on all your devices. A copy of what you have now is downloaded first, so you can go back.</p></div><p class="err" role="alert"></p><div class="dfoot"><button type="button" class="quiet" data-act="close">Cancel</button><button class="primary">Replace everything</button></div></form>`;
  dlg.showModal();
}
async function restore(f) {
  const fail = failer(f); saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try { await saveBackup('before-restore'); await store.restore(restoring); restoring = null; dlg.close(); await load(); toast('Backup restored'); }
    catch (x) { fail(x?.code === 'invalid' ? 'This backup is damaged, so nothing was changed.' : `${explain(x)} Reload the page to see whether the restore finished.`); }
  });
  saving = false;
}

// ---------- labour list ----------
// ---------- advances ----------
const nameOf = (id) => S.labourers.find((l) => l.id === id)?.name ?? 'Name not given';
const advanceLeft = (id) => C.advanceTotals(S.advances).find((a) => a.id === id)?.left ?? 0;
function advancesPart() {
  const all = C.advanceTotals(S.advances), sum = (k) => all.reduce((s, a) => s + a[k], 0), num = (v) => `<td>${v ? money(v) : '<span class="zero">0</span>'}</td>`;
  const log = [...S.advances].sort((a, b) => b.on_date.localeCompare(a.on_date) || String(b.created_at).localeCompare(String(a.created_at)));
  return `<section class="sheet"><div class="row gap"><h2>Advances</h2>${labourers().length || all.length ? '<button class="quiet" data-act="add-advance">Record advance</button>' : ''}</div>${!all.length ? `<p class="hint gap">${labourers().length ? 'Record money you lend to a labourer here. It is not counted as an expense.' : 'Add a labourer above first. Then you can record money you lend them.'}</p>` : `
  <div class="scroll flat" tabindex="0" role="region" aria-label="Advances table"><table class="labour"><thead><tr><th scope="col">Labourer</th><th scope="col">Lent</th><th scope="col">Returned</th><th scope="col">Still owes</th></tr></thead><tbody>
  ${all.map((a) => `<tr><th scope="row">${esc(nameOf(a.id))}</th>${num(a.given)}${num(a.returned)}<td>${a.left ? `<span class="tag">${money(a.left)}</span>` : '<span class="zero">0</span>'}</td></tr>`).join('')}
  <tr class="sum final"><th scope="row">Total</th>${num(sum('given'))}${num(sum('returned'))}${num(sum('left'))}</tr></tbody></table></div>
  <details class="log" ${S.advOpen ? 'open' : ''}><summary>All records (${log.length})</summary><ul class="list pays">${log.map((a) => `<li class="plain"><span class="what"><b>${esc(nameOf(a.labourer_id))}</b><small>${esc([dayShort(a.on_date), a.kind === 'given' ? 'Lent' : 'Returned', a.note].filter(Boolean).join(' · '))}</small></span><b>${money(C.paise(a.amount))}</b><button class="quiet" data-act="drop-advance" data-id="${esc(a.id)}" aria-label="Remove ${esc(nameOf(a.labourer_id))}, ${dayShort(a.on_date)}">Remove</button></li>`).join('')}</ul></details>`}</section>`;
}
function openAdvance() {
  const who = S.labourers.filter((l) => l.active || advanceLeft(l.id) > 0).sort((a, b) => a.name.localeCompare(b.name));
  dlg.innerHTML = `<form id="advance-form" novalidate><div class="dhead"><h2 id="entry-title">Record advance</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><fieldset class="seg wide"><legend class="sr">Type</legend><label><input type="radio" name="adv_kind" value="given" checked><span>Money lent</span></label><label><input type="radio" name="adv_kind" value="returned"><span>Money returned</span></label></fieldset>
  <label class="full">Labourer<select name="who"><option value="">Choose labourer</option>${who.map((l) => `<option value="${esc(l.id)}">${esc(l.name)}</option>`).join('')}</select></label>
  <p class="hint full" id="adv-tip" aria-live="polite"></p>
  <label>Amount in rupees<input name="amount" inputmode="decimal" autocomplete="off" placeholder="0"></label><label>Date<input name="on_date" type="date" value="${today()}"></label>
  <label class="full">Note (optional)<input name="note" maxlength="200" autocomplete="off"></label></div><p class="err" role="alert"></p><div class="dfoot"><button class="primary">Save</button></div></form>`;
  syncAdvance(); dlg.showModal(); $('[name=who]', dlg).focus();
}
function syncAdvance() {
  const f = $('#advance-form'), back = f.adv_kind.value === 'returned', left = f.who.value ? advanceLeft(f.who.value) : null;
  $('#adv-tip').textContent = [left === null ? '' : `${nameOf(f.who.value)} ${left ? `still owes ${money(left)}` : 'owes nothing now'}.`, back ? 'Use this when they give money back, or when you cut it from their salary.' : ''].filter(Boolean).join(' ');
}
async function saveAdvance(f) {
  const fail = failer(f), id = f.who.value, kind = f.adv_kind.value, amount = C.parseAmount(f.amount.value), left = id ? advanceLeft(id) : 0;
  if (!id) return fail('Choose a labourer.', f.who);
  if (!amount) return fail('Enter an amount above zero, with up to two decimals.', f.amount);
  if (kind === 'returned' && C.paise(amount) > left) return fail(left ? `${nameOf(id)} only owes ${money(left)}.` : `${nameOf(id)} has no advance to return.`, f.amount);
  if (!f.on_date.value) return fail('Choose a date.', f.on_date);
  saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try { S.advances.push(await store.addAdvance({ labourer_id: id, kind, amount, on_date: f.on_date.value, note: f.note.value.trim() })); dlg.close(); render(); toast(kind === 'given' ? 'Advance saved' : 'Return saved'); }
    catch (x) { fail(explain(x)); }
  });
  saving = false;
}
// What each labourer earned, was paid and is still owed in the period. Everyone on the list has a row.
function labourTable(r) {
  const idle = labourers().filter((l) => !r.people.some((p) => p.key === l.id)).map((l) => ({ key: l.id, party: l.name, sum: 0, unpaid: 0, days: 0, bills: [] }));
  const all = [...r.people, ...idle], owing = all.reduce((s, p) => s + p.unpaid, 0), num = (v) => `<td>${v ? money(v) : '<span class="zero">0</span>'}</td>`;
  if (!all.length) return '';
  const count = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
  return `<section class="sheet"><h2 class="gap">Paid to each labourer, ${esc(periodLabel())}</h2><div class="scroll flat" tabindex="0" role="region" aria-label="Labour paid table"><table class="labour"><thead><tr><th scope="col">Labourer</th><th scope="col" class="extra">Days worked</th><th scope="col" class="extra">Bills</th><th scope="col">Total</th><th scope="col">Paid</th><th scope="col">To pay</th></tr></thead><tbody>
  ${all.map((p) => `<tr><th scope="row">${esc(S.labourers.find((l) => l.id === p.key)?.name ?? (p.party || 'Name not given'))}<small>${count(p.days, 'day')}, ${count(p.bills.length, 'bill')}</small></th><td class="extra">${p.days}</td><td class="extra">${p.bills.length}</td>${num(p.sum)}${num(p.sum - p.unpaid)}<td>${p.unpaid ? `<span class="tag">${money(p.unpaid)}</span>` : '<span class="zero">0</span>'}</td></tr>`).join('')}
  <tr class="sum final"><th scope="row">Total</th><td class="extra"></td><td class="extra"></td>${num(r.total)}${num(r.total - owing)}${num(owing)}</tr></tbody></table></div></section>`;
}
function labourView() {
  const r = C.labourReport(inView().filter(isLabour)), who = (p) => esc(S.labourers.find((l) => l.id === p.key)?.name ?? (p.party || 'Name not given'));
  const due = (p) => (p.unpaid ? `<small class="tag">${p.unpaid === p.sum ? 'To pay' : `${money(p.unpaid)} to pay`}</small>` : '');
  const line = (p, sub) => `<li class="plain"><span class="what"><b>${who(p)}</b><small>${sub}</small></span><span class="amt"><b>${money(p.sum)}</b>${due(p)}</span></li>`;
  return `<div class="head"><h1>Labour List</h1></div>
  <section><h2>Labourers and fixed salary</h2><p class="hint">The fixed salary is added each time someone is ticked on a bill. Changing it does not change bills you already saved.</p>
  <ul class="cats people">${labourers().map((l) => `<li><form data-form="labourer" data-id="${esc(l.id)}"><input name="name" maxlength="80" aria-label="Labourer name" value="${esc(l.name)}"><input name="salary" inputmode="decimal" aria-label="Fixed salary of ${esc(l.name)} in rupees" value="${esc(String(l.salary).replace(/\.00$/, ''))}"><button class="quiet save">Save</button></form><button class="quiet" data-act="drop-labourer" data-id="${esc(l.id)}" aria-label="Remove ${esc(l.name)}">Remove</button></li>`).join('')}</ul>
  <form data-form="labourer" class="newcat newlab"><input name="name" maxlength="80" autocomplete="off" aria-label="New labourer name" placeholder="Labourer name"><input name="salary" inputmode="decimal" autocomplete="off" aria-label="Fixed salary in rupees" placeholder="Fixed salary"><button class="primary">Add</button></form></section>
  ${advancesPart()}
  <div class="head"><h2>Labour paid</h2>${periodBar()}</div>${labourTable(r)}${r.days.length ? `
  <section class="sheet"><h2 class="gap">Day by day</h2>${r.days.map((d) => `<section class="day"><div class="row"><h2>${dayName(d.day)}</h2><b class="num">${money(d.total)}</b></div><ul class="list">${d.people.map((p) => line(p, p.bills.length ? `Bill ${p.bills.map((id) => `<a href="#bills/${esc(id)}">${esc(billNo(id))}</a>`).join(', ')}` : 'No bill')).join('')}</ul></section>`).join('')}</section>`
    : `<section><p class="hint">No labour in ${esc(periodLabel())}. Tick labourers on a bill and they will appear here, day by day.</p></section>`}`;
}
async function saveLabourer(f) {
  const id = f.dataset.id, name = f.elements.name.value.trim(), salary = C.parseAmount(f.elements.salary.value);
  if (!name) { toast('Type the labourer\'s name.'); return f.elements.name.focus(); }
  if (!salary) { toast('Enter a fixed salary above zero.'); return f.elements.salary.focus(); }
  if (labourers().some((l) => l.id !== id && l.name.toLowerCase() === name.toLowerCase())) return toast(`${name} is already in the list.`);
  try {
    await busy($('button', f), async () => {
      const saved = id ? await store.updateLabourer(id, name, salary) : await store.addLabourer(name, salary);
      S.labourers = S.labourers.filter((l) => l.id !== saved.id).concat(saved);
      redraw(id ? '' : '.newlab input'); toast(id ? 'Changes saved' : `${name} added`);
    });
  } catch (x) { toast(x?.code === 'duplicate' ? `${name} is already in the list.` : explain(x)); }
}

async function saveBill(f) {
  const fail = failer(f), id = f.dataset.id;
  const bill = { bill_no: f.bill_no.value.trim(), bill_date: f.bill_date.value, customer: f.customer.value.trim(), note: f.note.value.trim() };
  if (!bill.bill_no) return fail('Enter a bill number.', f.bill_no);
  if (S.bills.some((b) => b.id !== id && b.bill_no.toLowerCase() === bill.bill_no.toLowerCase())) return fail(`Bill ${bill.bill_no} already exists. Use another number.`, f.bill_no);
  if (!bill.bill_date) return fail('Choose a date.', f.bill_date);
  const lines = [];
  for (const row of f.querySelectorAll('.line')) {
    const cat = $('[name=cat]', row), amt = $('[name=amt]', row), named = cat.tagName === 'INPUT', value = cat.value.trim(), blank = !amt.value.trim();
    if (blank && (!value || row.dataset.auto)) continue; // an untouched line
    const amount = C.parseAmount(amt.value);
    if (!amount) return fail(blank ? 'Enter an amount for this line, or remove it.' : 'Enter an amount above zero, with up to two decimals.', amt);
    if (!value) return fail(named ? 'Type a name for the new category.' : 'Choose a category for this amount.', cat);
    if (named && value.toLowerCase() === 'labour') return fail('Use the Labour part below for labour.', cat);
    lines.push({ kind: row.dataset.kind, amount, id: named ? '' : value, name: named ? value : '' });
  }
  if (!id) for (const kind of ['income', 'expense']) {
    const el = f.elements[`pay-${kind}`], mine = lines.filter((l) => l.kind === kind), total = mine.reduce((s, l) => s + C.paise(l.amount), 0), got = el.value.trim() ? C.parseAmount(el.value) : 0;
    if (got === null) return fail('Enter a plain amount, with up to two decimals.', el);
    if (C.paise(got) > total) return fail(`This is more than the ${kind === 'income' ? 'income' : 'expenses'} on the bill (${money(total)}).`, el);
    C.spread(mine.map((l) => C.paise(l.amount)), C.paise(got)).forEach((p, i) => { mine[i].pay = p / 100; });
  }
  if (!id) for (const l of pickedLabour(f)) lines.push({ kind: 'expense', amount: Number(l.salary), id: '', name: 'Labour', who: l });
  const use = id ? [] : pickedProducts(f, fail); if (!use) return;
  saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try {
      if (id) { const saved = await store.updateBill(id, bill); S.bills = S.bills.map((b) => (b.id === id ? saved : b)); dlg.close(); render(); toast('Changes saved'); return; }
      const news = await salaryChanges(f); if (news) return fail(news);
      // The GST % may have changed on another device since this page loaded.
      const rates = lines.filter((l) => l.kind === 'income').map((l) => rateOf(l.id)); S.cats = await store.categories();
      if (lines.filter((l) => l.kind === 'income').some((l, i) => rateOf(l.id) !== rates[i])) { billSum(); return fail('The GST % has changed. Check the GST and profit, then save again.'); }
      const cat = (l) => S.cats.find((c) => (l.id ? c.id === l.id : c.kind === l.kind && c.name.toLowerCase() === l.name.toLowerCase()));
      const missing = lines.filter((l) => l.name && !cat(l) && lines.find((x) => x.kind === l.kind && x.name.toLowerCase() === l.name.toLowerCase()) === l);
      if (missing.length) { await store.addCategories(missing.map((l) => ({ kind: l.kind, name: l.name }))); S.cats = await store.categories(); }
      const saved = await store.addBill(bill, lines.map((l) => ({ kind: l.kind, amount: l.amount, gst: l.kind === 'income' ? C.gstOn(C.paise(l.amount), cat(l)?.gst_rate) / 100 : 0, occurred_on: bill.bill_date, category_id: cat(l)?.id ?? null, labourer_id: l.who?.id ?? null, party: l.who?.name ?? (l.kind === 'income' ? bill.customer : ''), note: '', method: 'UPI', ...(l.who ? { paid: f.labourpaid.checked } : { pay: l.pay, paid: l.pay >= l.amount }) })), use);
      S.bills.push(saved.bill); S.entries.push(...saved.entries); S.payments.push(...saved.payments); S.moves.push(...saved.moves); sortEntries(); S.billQ = '';
      dlg.close(); location.hash = `bills/${saved.bill.id}`; toast(`Bill ${saved.bill.bill_no} saved`);
    } catch (x) { fail(x?.code === 'duplicate' ? `Bill ${bill.bill_no} already exists. Use another number.` : x?.code === 'stock' ? await refreshStock(f).catch(() => explain(x)) : explain(x)); }
  });
  saving = false;
}

// GST on income for each bill, newest first.
function gstBills(list) {
  const by = [...Map.groupBy(list.filter((e) => e.kind === 'income' && Number(e.gst)), (e) => e.bill_id ?? '')].map(([id, l]) => ({ b: billOf(id), t: C.totals(l) }));
  if (!by.length) return '<p class="hint">No GST on income yet. Set a GST % on your income categories in <a href="#settings">Settings</a>.</p>';
  by.sort((x, y) => (y.b?.bill_date ?? '').localeCompare(x.b?.bill_date ?? ''));
  return `<h3>GST for each bill</h3><ul class="list">${by.map(({ b, t }) => { const inner = `<span class="what"><b>${b ? `Bill ${esc(b.bill_no)}` : 'Office'}</b><small>${b ? esc([b.customer, dayName(b.bill_date)].filter(Boolean).join(' · ')) : ''}</small></span><span class="amt"><b>${money(t.gstIn)}</b><small>on ${money(t.income)}</small></span>`; return `<li>${b ? `<a class="entry" href="#bills/${esc(b.id)}">${inner}</a>` : `<span class="entry">${inner}</span>`}</li>`; }).join('')}</ul>`;
}
// The year's result for bills and for the office, side by side.
function officeSplit(list) {
  const s = C.splitOffice(list), row = (name, t, cls = '') => `<tr class="${cls}"><th scope="row">${name}</th>${[t.income, t.expense, t.gstIn, t.profit].map((v) => `<td>${v ? money(v) : '<span class="zero">0</span>'}</td>`).join('')}</tr>`;
  return `<section class="sheet"><h2 class="gap">Bills and office</h2><div class="scroll flat" tabindex="0" role="region" aria-label="Bills and office table"><table class="labour"><thead><tr><th scope="col">From</th><th scope="col">Income</th><th scope="col">Expenses</th><th scope="col">GST</th><th scope="col">Profit</th></tr></thead><tbody>${row('Bills', s.bills)}${row('Office', s.office)}${row('Total', C.totals(list), 'sum final')}</tbody></table></div></section>`;
}
function report() {
  const fy = C.fyOf(S.period.month), months = C.fyMonths(fy), list = S.entries.filter((e) => C.fyOf(e.occurred_on.slice(0, 7)) === fy), by = C.byMonth(S.entries, fy), t = C.totals(list);
  const num = (p) => `<td>${p ? money(p) : '<span class="zero">0</span>'}</td>`;
  const line = (name, vals, total, cls = '') => `<tr class="${cls}"><th scope="row">${name}</th>${vals.map(num).join('')}${num(total)}</tr>`;
  const block = (kind, title) => `<tr class="group"><th scope="rowgroup" colspan="14">${title}</th></tr>` + C.byCategory(list, kind).map(({ id, sum }) => {
    const mine = list.filter((e) => e.kind === kind && (e.category_id || '') === id);
    return line(esc(catLabel(id)), months.map((m) => C.totals(mine.filter((e) => e.occurred_on.startsWith(m)))[kind]), sum);
  }).join('') + line(`Total ${title.toLowerCase()}`, by.map((m) => m[kind]), t[kind], 'sum');
  return `<div class="head"><h1>Report</h1>${periodBar(true)}</div>
  ${list.length ? `<section><div class="row"><h2>Profit and loss by month, ${C.fyLabel(fy)}</h2><button class="quiet" data-act="csv-year">Download CSV</button></div>
  <div class="scroll" tabindex="0" role="region" aria-label="Profit and loss table"><table><thead><tr><th scope="col">Category</th>${months.map((m) => `<th scope="col">${monthName(m, { month: 'short', year: '2-digit' })}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>
  ${block('income', 'Income')}${block('expense', 'Expenses')}${t.gstIn ? line('GST on income', by.map((m) => m.gstIn), t.gstIn, 'sum') : ''}${line('Profit', by.map((m) => m.profit), t.profit, 'sum final')}</tbody></table></div></section>
  ${officeSplit(list)}
  <section><h2>GST</h2><dl class="gst"><div><dt>To pay on income</dt><dd>${money(t.gstIn)}</dd></div><div><dt>Paid on expenses</dt><dd>${money(t.gstOut)}</dd></div><div><dt>Difference</dt><dd>${money(t.gstIn - t.gstOut)}</dd></div></dl><p class="hint">The GST on income is taken off your profit. Check with your accountant before filing.</p>${gstBills(list)}</section>`
  : `<section class="empty"><h2>Nothing in ${C.fyLabel(fy)}</h2><p>Entries dated April ${fy} to March ${fy + 1} will appear here.</p></section>`}`;
}

const rateBox = (v, label) => `<span class="rate"><input name="rate" inputmode="decimal" autocomplete="off" placeholder="0" aria-label="${label}" value="${v}"><i>% GST</i></span>`;
const noGst = (c) => (Number(c.gst_rate) ? S.entries.filter((e) => e.kind === 'income' && e.category_id === c.id && !Number(e.gst)).length : 0);
const categories = () => `<div class="head"><h2>Categories</h2></div><div class="cols">${[['income', 'Income'], ['expense', 'Expenses'], ['office', 'Office']].map(([kind, title]) => `<section><h2>${title}</h2>${kind === 'income' ? '<p class="hint">Set the GST % you pay the government on each kind of income. New bills use it. Saved bills keep their GST.</p>' : kind === 'office' ? '<p class="hint">For office entries and for the products in Stock.</p>' : ''}
  <ul class="cats ${kind === 'income' ? 'rates' : ''}">${catsOf(kind).map((c) => { const n = S.entries.filter((e) => e.category_id === c.id).length, k = products().filter((p) => p.category_id === c.id).length; return `<li><form data-form="rename" data-id="${esc(c.id)}"><input name="name" maxlength="60" aria-label="Category name" value="${esc(c.name)}">${kind === 'income' ? rateBox(Number(c.gst_rate) || '', `GST % for ${esc(c.name)}`) : ''}<button class="quiet save">Save</button></form><small>${n} ${n === 1 ? 'entry' : 'entries'}${k ? `, ${k} ${k === 1 ? 'product' : 'products'}` : ''}</small><button class="quiet" data-act="delcat" data-id="${esc(c.id)}" data-n="${n + k}" aria-label="Delete ${esc(c.name)}">Delete</button>${noGst(c) ? `<button class="quiet wide" data-act="apply-gst" data-id="${esc(c.id)}">Add ${Number(c.gst_rate)}% GST to ${noGst(c)} saved ${noGst(c) === 1 ? 'entry' : 'entries'} without GST</button>` : ''}</li>`; }).join('')}</ul>
  <form data-form="newcat" data-kind="${kind}" class="newcat"><input name="name" maxlength="60" aria-label="New ${kind} category" placeholder="New category" required>${kind === 'income' ? rateBox('', 'GST % for the new category') : ''}<button class="quiet">Add</button></form></section>`).join('')}</div>`;

function render() {
  linkPayments();
  const root = $('#root');
  root.className = `app${['overview', 'entries'].includes(S.tab) || (S.tab === 'bills' && !S.bill) ? ' has-fab' : ''}`; // on a phone
  const view = { overview, bills: billsView, labour: labourView, entries: entriesView, stock: stockView, report, settings }[S.tab];
  root.innerHTML = shell(S.error ? `<section class="empty"><h1>Your entries did not load</h1><p role="alert">${esc(S.error)}</p><button class="primary" data-act="reload">Try again</button></section>` : S.entries ? view() : skeleton);
  drawChart();
}
// Redraw after a click without losing keyboard focus.
function redraw(sel) { render(); if (sel) $(sel)?.focus(); }

// ---------- chart ----------
function drawChart() {
  const box = $('#chart'); if (!box) return;
  const data = C.byMonth(S.entries, C.fyOf(S.period.month)), W = box.clientWidth, H = 220, L = 46, B = 24, T = 8;
  const max = C.niceMax(Math.max(...data.flatMap((d) => [d.income, d.expense]))), band = (W - L) / 12, bw = Math.min(20, (band - 6) / 2 - 1), y = (v) => T + (H - T - B) * (1 - v / max);
  const col = (x, v, cls) => { if (!v) return ''; const h = Math.max(1, y(0) - y(v)), r = Math.min(4, h, bw / 2), top = y(0) - h; return `<path class="${cls}" d="M${x} ${y(0)}V${top + r}Q${x} ${top} ${x + r} ${top}H${x + bw - r}Q${x + bw} ${top} ${x + bw} ${top + r}V${y(0)}Z"/>`; };
  box.innerHTML = `<svg width="${W}" height="${H}" role="group" aria-label="Income and expenses by month">
    ${[0, 0.5, 1].map((f) => `<line class="${f ? 'grid' : 'axis'}" x1="${L}" x2="${W}" y1="${y(max * f)}" y2="${y(max * f)}"/><text x="${L - 8}" y="${y(max * f) + 4}" text-anchor="end">${short(max * f)}</text>`).join('')}
    ${data.map((d, i) => { const x = L + band * i, mid = x + band / 2; return `<g class="m" tabindex="0" role="button" data-act="pick" data-v="${d.ym}" data-i="${i}" aria-label="${monthName(d.ym)}: income ${money(d.income)}, expenses ${money(d.expense)}"><rect class="hit ${S.period.mode === 'month' && d.ym === S.period.month ? 'sel' : ''}" x="${x}" y="${T}" width="${band}" height="${H - T}" rx="4"/>${col(mid - bw - 1, d.income, 'inc')}${col(mid + 1, d.expense, 'exp')}<text x="${mid}" y="${H - 7}" text-anchor="middle">${monthName(d.ym, { month: 'short' }).slice(0, band < 34 ? 1 : 3)}</text></g>`; }).join('')}</svg><div class="tip" hidden></div>`;
  const tip = $('.tip', box);
  const show = (g) => { const d = data[g.dataset.i]; tip.innerHTML = `<b>${monthName(d.ym)}</b><span><i class="dot inc"></i>Income ${money(d.income)}</span><span><i class="dot exp"></i>Expenses ${money(d.expense)}</span>${d.gstIn ? `<span>GST ${money(d.gstIn)}</span>` : ''}<span>${d.profit < 0 ? 'Loss' : 'Profit'} ${money(Math.abs(d.profit))}</span>`; tip.hidden = false; tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, L + band * (Number(g.dataset.i) + 0.5) - tip.offsetWidth / 2))}px`; };
  for (const g of box.querySelectorAll('.m')) { g.onpointerenter = g.onfocus = () => show(g); g.onpointerleave = g.onblur = () => { tip.hidden = true; }; }
}
let lastW = innerWidth;
addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; drawChart(); } });

// ---------- entry form ----------
const dlg = $('#entry');
let editing = null, saving = false;
function openEntry(e, preset) {
  editing = e?.id ?? null;
  const office = !e?.bill_id && !preset?.bill_id, v = e ?? { kind: office ? 'expense' : 'income', amount: '', gst: 0, occurred_on: today(), category_id: null, party: '', note: '', method: 'UPI', paid: true, ...preset }, bought = e ? S.moves.filter((m) => m.entry_id === e.id) : [];
  dlg.innerHTML = `<form id="entry-form" novalidate ${office ? 'data-office="1"' : ''}><div class="dhead"><h2 id="entry-title">${e ? 'Edit entry' : office ? 'Office entry' : 'Add entry'}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><fieldset class="seg wide"><legend class="sr">Type</legend>${[['income', 'Income'], ['expense', 'Expense']].map(([k, n]) => `<label><input type="radio" name="kind" value="${k}" ${v.kind === k ? 'checked' : v.labourer_id || v.settled || bought.length ? 'disabled' : ''}><span>${n}</span></label>`).join('')}</fieldset>
  <label class="full">Amount in rupees<input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(v.amount)}"></label>
  <label>Date<input name="occurred_on" type="date" required value="${esc(v.occurred_on)}"></label>
  <label>Category<select name="category_id"></select></label>
  ${office && !e ? '<p class="hint full">For income and expenses that belong to no bill.</p>' : `<label class="full">Bill number (${office ? 'empty for office' : 'optional'})<input name="bill" list="bill-nos" autocomplete="off" value="${esc(billNo(v.bill_id))}"></label><datalist id="bill-nos">${S.bills.map((b) => `<option value="${esc(b.bill_no)}">${esc(b.customer)}</option>`).join('')}</datalist>`}
  <label class="full"><span id="party-label"></span><input name="party" maxlength="120" list="parties" autocomplete="off" value="${esc(v.party)}"></label><datalist id="parties"></datalist>
  <label>Payment method<select name="method">${METHODS.map((m) => `<option ${m === v.method ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <label>GST in rupees (optional)<input name="gst" inputmode="decimal" autocomplete="off" placeholder="0" ${!e || (Number(v.gst) && C.paise(v.gst) === C.gstOn(C.paise(v.amount), rateOf(v.category_id))) ? 'data-auto="1"' : ''} value="${Number(v.gst) ? esc(v.gst) : ''}"></label><p class="full" id="gst-tip"></p>
  ${office && !e ? `<div class="full buy" id="buy"><label class="check"><input type="checkbox" name="stock">Stock purchase: add this to my stock</label><fieldset class="lines" hidden><legend>Products bought</legend>${buyRow()}<div class="row"><button type="button" class="quiet" data-act="add-buy">Add another product</button></div></fieldset></div>` : ''}${bought.length ? `<p class="hint full">Added to stock: ${esc(bought.map((m) => `${productOf(m.product_id)?.name ?? 'Product'}, ${qtyText(C.milli(m.qty), productOf(m.product_id))}`).join('; '))}. Deleting this entry takes it out again.</p>` : ''}
  <label class="full">Note (optional)<input name="note" maxlength="1000" autocomplete="off" value="${esc(v.note)}"></label>
  ${v.settled ? `<p class="hint full">${money(v.settled)} ${v.kind === 'income' ? 'received' : 'paid'} so far. Add or remove payments on the bill's page.</p>` : `<label class="check full"><input type="checkbox" name="paid" ${v.paid ? 'checked' : ''}><span id="paid-label"></span></label>`}</div>
  <p class="err" role="alert"></p><div class="dfoot">${e ? '<button type="button" class="quiet danger" data-act="delete">Delete</button>' : ''}<button class="primary">${e ? 'Save changes' : 'Add entry'}</button></div></form>`;
  syncKind(v.category_id);
  dlg.showModal();
  if (!e) $('[name=amount]', dlg).focus();
}
function syncKind(selected) {
  const f = $('#entry-form'), inc = f.kind.value === 'income';
  const office = !!f.dataset.office, box = f.category_id; selected ??= office ? box.value : undefined;
  if (box.tagName === 'SELECT') { // office entries use office categories; older ones may still have an income or expense category
    const own = catsOf(f.kind.value).map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
    box.innerHTML = office ? officeOptions(selected) + (editing ? `<optgroup label="${inc ? 'Income' : 'Expenses'}">${own}</optgroup>` : '')
      : `<option value="">No category</option>${own}${catsOf('office').filter((c) => c.id === selected).map((c) => `<option value="${esc(c.id)}" selected>${esc(c.name)} (office)</option>`).join('')}`;
  }
  if ($('#buy')) $('#buy').hidden = inc;
  syncGst();
  $('#party-label').textContent = f.dataset.office ? (inc ? 'Received from (optional)' : 'Paid to (optional)') : inc ? 'Customer (optional)' : 'Supplier (optional)';
  if ($('#paid-label')) $('#paid-label').textContent = inc ? 'Money received in full' : 'Paid in full';
  $('#parties').innerHTML = [...new Set(S.entries.filter((e) => e.kind === f.kind.value && e.party).map((e) => e.party))].slice(0, 200).map((p) => `<option value="${esc(p)}">`).join('');
}
// Fills in the GST from the category's rate, unless it was typed by hand. Then it offers the rate instead.
function syncGst() {
  const f = $('#entry-form'), rate = f.kind.value === 'income' ? rateOf(f.category_id.value) : 0, g = C.gstOn(C.paise(C.parseAmount(f.amount.value) ?? 0), rate);
  if (f.gst.dataset.auto) f.gst.value = g ? g / 100 : '';
  $('#gst-tip').innerHTML = g && C.paise(C.parseAmount(f.gst.value) ?? 0) !== g ? `<button type="button" class="quiet" data-act="use-gst">Use ${rate}% GST: ${money(g)}</button>` : '';
}
// Clears old errors and returns a function that shows a new one.
function failer(f) {
  const err = $('.err', f); err.textContent = '';
  f.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid'));
  return (msg, field) => { err.textContent = msg; if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); } };
}
async function saveEntry(f) {
  const fail = failer(f), no = (f.bill?.value ?? '').trim().toLowerCase(), bill = no ? S.bills.find((b) => b.bill_no.toLowerCase() === no) : null;
  const amount = C.parseAmount(f.amount.value), gst = f.gst.value.trim() ? C.parseAmount(f.gst.value) : 0;
  if (!amount) return fail('Enter an amount above zero, with up to two decimals.', f.amount);
  const had = S.entries.find((e) => e.id === editing)?.settled ?? 0;
  if (C.paise(amount) < had) return fail(`${money(had)} is already ${f.kind.value === 'income' ? 'received' : 'paid'}. Remove a payment on the bill's page first.`, f.amount);
  if (gst === null || gst >= amount) return fail('GST must be a number smaller than the amount.', f.gst);
  if (!f.occurred_on.value) return fail('Choose a date.', f.occurred_on);
  if (no && !bill) return fail('No bill has that number. Make the bill first, or leave this empty.', f.bill);
  if (f.category_id.tagName === 'INPUT' && !f.category_id.value.trim()) return fail('Type a name for the new category.', f.category_id);
  const buys = f.stock?.checked && f.kind.value === 'expense' ? pickedBuys(f, fail) : []; if (!buys) return;
  const data = { bill_id: bill?.id ?? null, kind: f.kind.value, amount, gst, occurred_on: f.occurred_on.value, category_id: null, party: f.party.value.trim(), note: f.note.value.trim(), method: f.method.value, paid: f.paid ? f.paid.checked : had >= C.paise(amount) };
  saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try {
      data.category_id = await officeId(f.category_id);
      let saved;
      if (buys.length) { const got = await store.addPurchase(data, buys); saved = got.entry; S.products.push(...got.products); S.moves.push(...got.moves); }
      else saved = editing ? await store.updateEntry(editing, data) : await store.addEntry(data);
      S.entries = S.entries.filter((e) => e.id !== saved.id).concat(saved); sortEntries();
      const was = editing; dlg.close(); render();
      toast(`${was ? 'Changes saved' : `${data.kind === 'income' ? 'Income' : 'Expense'} ${buys.length ? 'and stock ' : ''}added`}${S.bill || C.inPeriod(saved, S.period) ? '' : ` in ${monthName(saved.occurred_on.slice(0, 7))}`}`);
    } catch (x) { fail(x?.code === 'duplicate' && buys.length ? 'One of these products is already in your stock. Reload the page, then choose it from the list.' : explain(x)); }
  });
  saving = false;
}
dlg.addEventListener('cancel', (ev) => { if (saving) ev.preventDefault(); });

// ---------- events ----------
function download(name, text, type = 'text/csv') { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const armed = (b, text) => { if (b.dataset.armed) return true; const old = b.textContent; b.dataset.armed = '1'; b.textContent = text; setTimeout(() => { if (b.isConnected && !b.disabled) { delete b.dataset.armed; b.textContent = old; } }, 4000); return false; };

const acts = {
  add: () => openEntry(),
  'new-bill': () => openBill(),
  'add-line': (b) => { b.parentElement.insertAdjacentHTML('beforebegin', lineRow(b.dataset.kind)); $('select', b.parentElement.previousElementSibling).focus(); },
  'drop-line': (b) => { const box = b.closest('.lines'); b.closest('.line').remove(); billSum(); $('[data-act=add-line]', box).focus(); },
  'add-labour': openLabour,
  'add-advance': openAdvance,
  'drop-advance': async (b) => {
    const a = S.advances.find((x) => x.id === b.dataset.id);
    if (a.kind === 'given' && C.paise(a.amount) > advanceLeft(a.labourer_id)) return toast('Some of this is already returned. Remove the return first.');
    if (!armed(b, 'Remove?')) return;
    await busy(b, () => store.deleteAdvance(a.id)); S.advances = S.advances.filter((x) => x.id !== a.id); S.advOpen = true; render(); toast('Record removed');
  },
  'add-product': () => openProduct(),
  'edit-product': (b) => openProduct(productOf(b.dataset.id)),
  'change-stock': (b) => openStock(productOf(b.dataset.id)),
  'bill-product': openBillProduct,
  'add-prod': (b) => { b.parentElement.insertAdjacentHTML('beforebegin', prodRow()); $('select', b.parentElement.previousElementSibling).focus(); },
  'drop-prod': (b) => { const box = b.closest('.lines'); b.closest('.pline').remove(); $('[data-act=add-prod],[data-act=add-buy]', box).focus(); },
  'add-buy': (b) => { b.parentElement.insertAdjacentHTML('beforebegin', buyRow()); $('select', b.parentElement.previousElementSibling).focus(); },
  'drop-product': async (b) => {
    const p = productOf(b.dataset.id), left = stockLeft(p.id);
    if (!armed(b, left ? `${qtyText(left, p)} left. Remove?` : 'Remove?')) return;
    saving = true;
    try {
      const { id, deleted } = await busy(b, () => store.removeProduct(p.id));
      S.products = deleted ? S.products.filter((x) => x.id !== id) : S.products.map((x) => (x.id === id ? { ...x, active: false } : x));
      dlg.close(); render(); toast(deleted ? 'Product removed' : 'Product removed. Past records are kept.');
    } catch (x) { $('.err', dlg).textContent = explain(x); } finally { saving = false; }
  },
  'drop-move': async (b) => {
    const m = S.moves.find((x) => x.id === b.dataset.id);
    if (C.milli(m.qty) > stockLeft(m.product_id)) return toast('Some of this stock is already used, so it cannot be removed.');
    if (!armed(b, C.milli(m.qty) < 0 ? 'Put back?' : 'Remove?')) return;
    await busy(b, () => store.deleteMove(m.id)); S.moves = S.moves.filter((x) => x.id !== m.id); if (S.tab === 'stock') S.logOpen = true; render(); toast(C.milli(m.qty) < 0 ? 'Put back in stock' : 'Record removed');
  },
  backup: (b) => busy(b, async () => { await saveBackup('business-tracker-backup'); toast('Backup downloaded'); }),
  'add-payment': (b) => openPayment(b.dataset.kind),
  'drop-payment': async (b) => {
    if (!armed(b, 'Remove?')) return;
    const gone = await busy(b, () => store.removePayment(b.dataset.batch, S.bill)), ids = new Set(gone.map((p) => p.id)), open = new Set(gone.map((p) => p.entry_id));
    S.payments = S.payments.filter((p) => !ids.has(p.id)); for (const e of S.entries) if (open.has(e.id)) e.paid = false;
    render(); toast('Payment removed');
  },
  'drop-labourer': async (b) => {
    const owes = advanceLeft(b.dataset.id);
    if (!armed(b, owes ? `Owes ${money(owes)}. Remove?` : 'Remove?')) return;
    const { id, deleted } = await busy(b, () => store.removeLabourer(b.dataset.id));
    S.labourers = deleted ? S.labourers.filter((l) => l.id !== id) : S.labourers.map((l) => (l.id === id ? { ...l, active: false } : l));
    render(); toast(deleted ? 'Labourer removed' : 'Labourer removed. Past records are kept.');
  },
  'edit-bill': () => openBill(billOf(S.bill)),
  'bill-entry': (b) => { const x = billOf(S.bill); if (x) openEntry(null, { bill_id: x.id, kind: b.dataset.kind, party: b.dataset.kind === 'income' ? x.customer : '' }); },
  'delete-bill': async (b) => {
    const n = Number(b.dataset.n), id = S.bill;
    if (!armed(b, n ? `Delete bill and ${n} ${n === 1 ? 'entry' : 'entries'}?` : 'Delete for good?')) return;
    saving = true;
    try { await busy(b, () => store.deleteBill(id)); S.bills = S.bills.filter((x) => x.id !== id); S.billQ = ''; const mine = new Set(S.entries.filter((e) => e.bill_id === id).map((e) => e.id)); S.entries = S.entries.filter((e) => e.bill_id !== id); const back = S.moves.some((m) => m.bill_id === id); S.moves = S.moves.filter((m) => m.bill_id !== id && !mine.has(m.entry_id)); dlg.close(); location.hash = 'bills'; toast(back ? 'Bill deleted. Its products are back in stock.' : 'Bill deleted'); }
    catch (x) { $('.err', dlg).textContent = explain(x); } finally { saving = false; }
  },
  edit: (b) => openEntry(S.entries.find((e) => e.id === b.dataset.id)),
  close: () => { if (!saving) dlg.close(); },
  reload: load,
  mode: (b) => { S.period.mode = b.dataset.v; redraw(`[data-act=mode][data-v=${b.dataset.v}]`); },
  step: (b) => { const back = b.dataset.v < 0; S.period.month = C.shiftMonth(S.period.month, Number(b.dataset.v)); redraw(`.step button:${back ? 'first' : 'last'}-child`); },
  pick: (b) => { S.period = { mode: 'month', month: b.dataset.v }; redraw(`.m[data-v="${b.dataset.v}"]`); },
  csv: () => download(`entries-${S.period.mode === 'month' ? S.period.month : C.fyLabel(C.fyOf(S.period.month))}.csv`, C.toCsv(filtered(), catName, billNo)),
  'csv-year': () => { const fy = C.fyOf(S.period.month); download(`entries-${C.fyLabel(fy)}.csv`, C.toCsv(S.entries.filter((e) => C.fyOf(e.occurred_on.slice(0, 7)) === fy), catName, billNo)); },
  settle: (b) => busy(b, async () => {
    const e = S.entries.find((x) => x.id === b.dataset.id);
    if (e.bill_id && !isLabour(e) && C.due(e)) { const got = await store.addPayment({ bill_id: e.bill_id, kind: e.kind, entry_id: e.id, amount: C.due(e) / 100, paid_on: today() }); S.payments.push(...got.payments); e.paid = true; render(); toast('Marked as settled'); return; }
    const saved = await store.updateEntry(b.dataset.id, { paid: true }); S.entries = S.entries.map((e) => (e.id === saved.id ? saved : e)); render(); toast('Marked as settled'); }),
  delete: async (b) => {
    const had = S.entries.find((e) => e.id === editing)?.settled, stocked = S.moves.some((m) => m.entry_id === editing);
    if (!armed(b, stocked ? 'Delete and take out of stock?' : had ? `Delete with ${money(had)} of payments?` : 'Delete for good?')) return;
    saving = true;
    try { await busy(b, () => store.deleteEntry(editing)); S.entries = S.entries.filter((e) => e.id !== editing); S.moves = S.moves.filter((m) => m.entry_id !== editing); dlg.close(); render(); toast(stocked ? 'Entry deleted and taken out of stock' : 'Entry deleted'); }
    catch (x) { $('.err', dlg).textContent = x?.code === 'stock' ? 'Some of this stock is already used, so this entry cannot be deleted.' : explain(x); } finally { saving = false; }
  },
  'use-gst': () => { const f = $('#entry-form'); f.gst.dataset.auto = '1'; syncGst(); },
  'apply-gst': async (b) => {
    if (!armed(b, 'This lowers their profit. Tap again to add GST')) return;
    const got = new Map((await busy(b, () => store.applyGst(b.dataset.id))).map((e) => [e.id, e.gst]));
    for (const e of S.entries) if (got.has(e.id)) e.gst = got.get(e.id);
    render(); toast(`GST added to ${got.size} ${got.size === 1 ? 'entry' : 'entries'}`);
  },
  delcat: async (b) => {
    const n = Number(b.dataset.n);
    if (!armed(b, n ? `Delete? ${n} will have no category` : 'Delete for good?')) return;
    await busy(b, () => store.deleteCategory(b.dataset.id));
    S.cats = S.cats.filter((c) => c.id !== b.dataset.id); S.entries.forEach((e) => { if (e.category_id === b.dataset.id) e.category_id = null; }); S.products.forEach((p) => { if (p.category_id === b.dataset.id) p.category_id = null; });
    render(); toast('Category deleted');
  },
};
async function run(b) { try { await acts[b.dataset.act](b); } catch (x) { toast(explain(x)); } }
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); if (b) run(b); });
document.addEventListener('keydown', (ev) => { const g = ev.target.closest?.('g[data-act]'); if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); run(g); } });
document.addEventListener('input', (ev) => { if (ev.target.id === 'q') { S.filter.q = ev.target.value; $('#results').innerHTML = results(); }
  if (ev.target.id === 'bq') { S.billQ = ev.target.value; $('#bill-results').innerHTML = billResults(); }
  if (ev.target.form?.id === 'entry-form' && ['amount', 'gst'].includes(ev.target.name)) { if (ev.target.name === 'gst') delete ev.target.dataset.auto; syncGst(); }
  if (ev.target.name?.startsWith('pay-')) delete ev.target.dataset.follow;
  if (ev.target.form?.id === 'bill-form' && !ev.target.form.dataset.id) billSum(); });
document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'kind') syncKind();
  if (t.name === 'theme') { try { localStorage.setItem('business-tracker-theme', t.value); } catch { toast('This browser does not let the tracker save your theme.'); } window.applyTheme(); }
  if (t.id === 'restore-file') readBackup(t);
  if (t.name === 'lab') { if (t.form.id === 'bill-form') { billSum(); pickLabel(t.form); } else labourSum(); }
  if (t.name === 'day') labourDay();
  if (t.name === 'adv_kind' || t.name === 'who') syncAdvance();
  if (t.name === 'category_id') {
    const f = t.form;
    if (t.value === '+' && t.tagName === 'SELECT') { t.outerHTML = '<input name="category_id" maxlength="60" autocomplete="off" placeholder="New category name">'; f.category_id.focus(); }
    if (f.id === 'entry-form') syncGst();
  }
  if (t.name === 'stock') { const box = t.closest('.buy').querySelector('.lines'); box.hidden = !t.checked; if (t.checked && !$('.pline', box)) $('[data-act=add-buy]', box).click(); }
  if (t.name === 'prod' && t.closest('.buy')) { const row = t.closest('.pline'), fresh = t.value === '+'; for (const n of ['newname', 'newunit']) $(`[name=${n}]`, row).hidden = !fresh; $(fresh ? '[name=newname]' : '[name=qty]', row).focus(); }
  if (t.name === 'cat') {
    delete t.closest('.line').dataset.auto; billSum();
    if (t.value === '+' && t.tagName === 'SELECT') { t.outerHTML = `<input name="cat" maxlength="60" autocomplete="off" placeholder="New category name" aria-label="New category name">`; $('.line input[name=cat]:placeholder-shown', dlg)?.focus(); }
    else if (t.value) t.closest('.line').querySelector('[name=amt]').focus();
  }
  if (t.id === 'fk') S.filter.kind = t.value; else if (t.id === 'fw') S.filter.from = t.value; else if (t.id === 'fu') S.filter.unpaid = t.checked; else return;
  $('#results').innerHTML = results();
});
document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (f.id === 'bill-form') { if (!saving) saveBill(f); return; }
  if (f.id === 'advance-form') { if (!saving) saveAdvance(f); return; }
  const save = { 'product-form': saveProduct, 'stock-form': saveStock, 'use-form': saveBillProduct, 'restore-form': restore }[f.id];
  if (save) { if (!saving) save(f); return; }
  if (f.id === 'payment-form') { if (!saving) savePayment(f); return; }
  if (f.id === 'labour-form') { if (!saving) saveLabour(f); return; }
  if (f.dataset.form === 'labourer') { saveLabourer(f); return; }
  if (f.id === 'entry-form') { if (!saving) saveEntry(f); return; }
  const name = f.elements.name.value.trim(), kind = f.dataset.kind ?? S.cats.find((c) => c.id === f.dataset.id)?.kind;
  if (!name) return toast('Type a category name first.');
  if (S.cats.some((c) => c.kind === kind && c.id !== f.dataset.id && c.name.toLowerCase() === name.toLowerCase())) return toast('You already have a category with that name.');
  const rate = f.elements.rate ? (f.elements.rate.value.trim() ? C.parseAmount(f.elements.rate.value.replace('%', '')) : 0) : undefined;
  if (rate === null || rate >= 100) { toast('Enter a GST % from 0 to 99.99.'); return f.elements.rate.focus(); }
  try {
    await busy($('button', f), async () => {
      if (f.dataset.form === 'newcat') { await store.addCategories([{ kind, name, gst_rate: rate }]); S.cats = await store.categories(); redraw(`[data-kind=${kind}] input`); toast('Category added'); }
      else { const saved = await store.renameCategory(f.dataset.id, name, rate); S.cats = S.cats.map((c) => (c.id === saved.id ? saved : c)); render(); toast('Category saved'); }
    });
  } catch (x) { toast(explain(x)); }
});
addEventListener('hashchange', () => { Object.assign(S, route()); render(); scrollTo(0, 0); });

// GitHub Pages cannot forbid framing, so refuse to run inside another site's page.
if (window.top === window.self) load(); else $('#root').textContent = 'Open this app in its own tab.';
