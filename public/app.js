import { store } from './store.js';
import * as C from './calc.js';

const $ = (s, el = document) => el.querySelector(s);
const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[ch]);
const METHODS = ['UPI', 'Cash', 'Bank transfer', 'Card', 'Cheque', 'Other'];
const STARTERS = { income: ['Sales', 'Services', 'Other income'], expense: ['Stock and materials', 'Rent', 'Salaries', 'Utilities', 'Transport', 'Marketing', 'Software and phone', 'Bank charges', 'Taxes and fees', 'Other expenses'] };
const TABS = [['overview', 'Overview'], ['entries', 'Entries'], ['report', 'Year report'], ['categories', 'Categories']];
const ICONS = {
  overview: '<path d="M4 20V10M10 20V4M16 20v-7M21 20H3"/>',
  entries: '<path d="M8 6h12M8 12h12M8 18h12M4 6h.01M4 12h.01M4 18h.01"/>',
  report: '<path d="M6 3h9l4 4v14H6zM9 12h7M9 16h7"/>',
  categories: '<path d="M4 4h7l9 9-7 7-9-9zM8 8h.01"/>',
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
const dayName = (iso) => at(iso).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });

// ---------- state ----------
const today = () => C.isoDay(new Date());
const fresh = () => ({ user: false, tab: TABS.some(([t]) => t === location.hash.slice(1)) ? location.hash.slice(1) : 'overview', entries: null, cats: [], error: '', period: { mode: 'month', month: today().slice(0, 7) }, filter: { q: '', kind: '', unpaid: false } });
let S = fresh();
const catName = (id) => S.cats.find((c) => c.id === id)?.name ?? 'No category';
const catsOf = (kind) => S.cats.filter((c) => c.kind === kind).sort((a, b) => a.name.localeCompare(b.name));
const sortEntries = () => S.entries.sort((a, b) => b.occurred_on.localeCompare(a.occurred_on) || String(b.created_at).localeCompare(String(a.created_at)));
const inView = () => S.entries.filter((e) => C.inPeriod(e, S.period));
const periodLabel = () => S.period.mode === 'month' ? monthName(S.period.month) : `April ${C.fyOf(S.period.month)} to March ${C.fyOf(S.period.month) + 1}`;

function explain(err) {
  const m = String(err?.message || err);
  if (err?.code === 'wrong_password') return 'That password is not right. Try again.';
  if (err?.code === 'too_many') return 'Too many wrong attempts. Wait 15 minutes, then try again.';
  if (err?.code === 'signed_out') return 'You were signed out. Sign in again.';
  if (err?.code === 'invalid') return 'Those details could not be saved. Check them and try again.';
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
    let [entries, cats] = await Promise.all([store.entries(), store.categories()]);
    if (!cats.length) {
      await store.addCategories(Object.entries(STARTERS).flatMap(([kind, names]) => names.map((name) => ({ kind, name }))));
      cats = await store.categories();
    }
    if (n !== loadNo) return;
    S.entries = entries; S.cats = cats; sortEntries();
  } catch (err) { if (n !== loadNo) return; S.error = explain(err); }
  render();
}

// ---------- views ----------
const signInView = () => `<main class="signin"><form id="signin" novalidate>
  <img src="icon.svg" alt="" width="52" height="52"><h1>Business tracker</h1><p>Sign in to see your income and expenses.</p>
  <label>Password<input name="password" type="password" autocomplete="current-password" required></label>
  <p class="err" role="alert"></p><button class="primary">Sign in</button></form></main>`;

const shell = (body) => `<header class="side"><div class="brand"><img src="icon.svg" alt="" width="30" height="30"><span>Business tracker</span></div>
  <nav aria-label="Main">${TABS.map(([id, name]) => `<a href="#${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${icon(id)}<span>${name}</span></a>`).join('')}</nav>
  <div class="who"><button data-act="signout">Sign out</button></div></header>
  <main id="main">${body}</main><button class="primary fab" data-act="add" ${S.entries ? '' : 'disabled'}>${icon('plus')}<span>Add entry</span></button>`;

const periodBar = (yearOnly) => {
  const isMonth = S.period.mode === 'month' && !yearOnly, fy = C.fyOf(S.period.month), unit = isMonth ? 'month' : 'year';
  return `<div class="period">${yearOnly ? '' : `<div class="seg" role="group" aria-label="Period length"><button data-act="mode" data-v="month" aria-pressed="${isMonth}">Month</button><button data-act="mode" data-v="year" aria-pressed="${!isMonth}">Year</button></div>`}
  <div class="step"><button class="icon" data-act="step" data-v="${isMonth ? -1 : -12}" aria-label="Previous ${unit}">${icon('prev')}</button><strong aria-live="polite">${isMonth ? monthName(S.period.month) : C.fyLabel(fy)}</strong><button class="icon" data-act="step" data-v="${isMonth ? 1 : 12}" aria-label="Next ${unit}">${icon('next')}</button></div></div>`;
};
const skeleton = '<div class="skel" aria-label="Loading your entries"><i></i><i></i><i></i></div>';

function overview() {
  const list = inView(), t = C.totals(list), fy = C.fyOf(S.period.month), open = S.entries.filter((e) => !e.paid), due = C.totals(open);
  const none = !S.entries.length;
  return `<div class="head"><h1>Overview</h1>${periodBar()}</div>
  ${none ? `<section class="empty"><h2>Add your first entry</h2><p>Record a sale or a bill and this page will show your profit, what customers owe you and where the money goes.</p><button class="primary" data-act="add">Add entry</button></section>` : `
  <section class="result" aria-label="Result for ${esc(periodLabel())}">
    <div><h2>${t.profit < 0 ? 'Loss' : 'Profit'}</h2><p class="big">${money(Math.abs(t.profit))}</p></div>
    <dl><div><dt><i class="dot inc"></i>Income</dt><dd>${money(t.income)}</dd></div><div><dt><i class="dot exp"></i>Expenses</dt><dd>${money(t.expense)}</dd></div></dl>
    <p class="hint">Includes entries that are not settled yet.${t.gstIn || t.gstOut ? ` GST in these amounts: ${money(t.gstIn)} on income, ${money(t.gstOut)} on expenses.` : ''}</p>
  </section>
  <section><div class="row"><h2>Income and expenses, ${C.fyLabel(fy)}</h2><div class="legend"><span><i class="dot inc"></i>Income</span><span><i class="dot exp"></i>Expenses</span></div></div><div id="chart"></div><p class="hint">Select a month to open it. The full table is in <a href="#report">Year report</a>.</p></section>
  <div class="cols"><section><h2>Where money went</h2>${bars(list, 'expense')}</section><section><h2>Where money came from</h2>${bars(list, 'income')}</section></div>
  <section><h2>Not settled yet</h2>${open.length ? `<p class="lede">${money(due.toCollect)} to collect and ${money(due.toPay)} to pay, across all dates.</p>${rows([...open].reverse(), true)}` : '<p class="hint">Everything is settled. Entries you save as unpaid will wait here.</p>'}</section>`}`;
}
function bars(list, kind) {
  const all = C.byCategory(list, kind);
  if (!all.length) return `<p class="hint">No ${kind === 'income' ? 'income' : 'expenses'} in ${esc(periodLabel())}.</p>`;
  return `<ul class="bars">${all.map(({ id, sum }) => `<li><span>${esc(catName(id))}</span><b>${money(sum)}</b><svg width="100%" height="10" aria-hidden="true"><rect class="${kind === 'income' ? 'inc' : 'exp'}" width="${Math.max(0.5, (sum / all[0].sum) * 100)}%" height="10" rx="4"/></svg></li>`).join('')}</ul>`;
}

const rows = (list, settle) => `<ul class="list">${list.map((e) => `<li><button class="entry" data-act="edit" data-id="${esc(e.id)}">
  <span class="what"><b>${esc(e.party || catName(e.category_id))}</b><small>${esc([settle ? dayName(e.occurred_on) : '', e.party ? catName(e.category_id) : '', e.method, e.note].filter(Boolean).join(' · '))}</small></span>
  <span class="amt"><b><span class="sr">${e.kind === 'income' ? 'Income' : 'Expense'} </span>${e.kind === 'income' ? '+' : '−'}${money(C.paise(e.amount))}</b>${e.paid ? '' : `<small class="tag">${e.kind === 'income' ? 'To collect' : 'To pay'}</small>`}</span></button>
  ${settle ? `<button class="quiet" data-act="settle" data-id="${esc(e.id)}">${e.kind === 'income' ? 'Mark received' : 'Mark paid'}</button>` : ''}</li>`).join('')}</ul>`;

function entriesView() {
  const f = S.filter;
  return `<div class="head"><h1>Entries</h1>${periodBar()}</div>
  <div class="filters"><input type="search" id="q" aria-label="Search entries" placeholder="Search name, note or category" value="${esc(f.q)}">
  <select id="fk" aria-label="Type"><option value="">Income and expenses</option><option value="income" ${f.kind === 'income' ? 'selected' : ''}>Income only</option><option value="expense" ${f.kind === 'expense' ? 'selected' : ''}>Expenses only</option></select>
  <label class="check"><input type="checkbox" id="fu" ${f.unpaid ? 'checked' : ''}>Not settled</label>
  <button class="quiet" data-act="csv">Download CSV</button></div><div id="results">${results()}</div>`;
}
function filtered() {
  const { q, kind, unpaid } = S.filter, needle = q.trim().toLowerCase();
  return inView().filter((e) => (!kind || e.kind === kind) && (!unpaid || !e.paid) && (!needle || `${e.party} ${e.note} ${catName(e.category_id)} ${e.method} ${e.amount}`.toLowerCase().includes(needle)));
}
function results() {
  const list = filtered();
  if (!list.length) return `<section class="empty"><h2>${inView().length ? 'No entries match' : `Nothing in ${esc(periodLabel())}`}</h2><p>${inView().length ? 'Change the search or filters above.' : 'Use the arrows to look at another period, or add an entry.'}</p></section>`;
  const t = C.totals(list), days = Map.groupBy(list, (e) => e.occurred_on);
  return `<p class="lede">${list.length} ${list.length === 1 ? 'entry' : 'entries'}: ${money(t.income)} in, ${money(t.expense)} out.</p>` + [...days].map(([d, l]) => `<section class="day"><h2>${dayName(d)}</h2>${rows(l)}</section>`).join('');
}

function report() {
  const fy = C.fyOf(S.period.month), months = C.fyMonths(fy), list = S.entries.filter((e) => C.fyOf(e.occurred_on.slice(0, 7)) === fy), by = C.byMonth(S.entries, fy), t = C.totals(list);
  const num = (p) => `<td>${p ? money(p) : '<span class="zero">0</span>'}</td>`;
  const line = (name, vals, total, cls = '') => `<tr class="${cls}"><th scope="row">${name}</th>${vals.map(num).join('')}${num(total)}</tr>`;
  const block = (kind, title) => `<tr class="group"><th scope="rowgroup" colspan="14">${title}</th></tr>` + C.byCategory(list, kind).map(({ id, sum }) => {
    const mine = list.filter((e) => e.kind === kind && (e.category_id || '') === id);
    return line(esc(catName(id)), months.map((m) => C.totals(mine.filter((e) => e.occurred_on.startsWith(m)))[kind]), sum);
  }).join('') + line(`Total ${title.toLowerCase()}`, by.map((m) => m[kind]), t[kind], 'sum');
  return `<div class="head"><h1>Year report</h1>${periodBar(true)}</div>
  ${list.length ? `<div class="row"><p class="lede">Profit and loss for ${C.fyLabel(fy)}, by month.</p><button class="quiet" data-act="csv-year">Download CSV</button></div>
  <div class="scroll" tabindex="0" role="region" aria-label="Profit and loss table"><table><thead><tr><th scope="col">Category</th>${months.map((m) => `<th scope="col">${monthName(m, { month: 'short', year: '2-digit' })}</th>`).join('')}<th scope="col">Total</th></tr></thead><tbody>
  ${block('income', 'Income')}${block('expense', 'Expenses')}${line('Profit', by.map((m) => m.profit), t.profit, 'sum final')}</tbody></table></div>
  <section><h2>GST</h2><dl class="gst"><div><dt>Collected on income</dt><dd>${money(t.gstIn)}</dd></div><div><dt>Paid on expenses</dt><dd>${money(t.gstOut)}</dd></div><div><dt>Difference</dt><dd>${money(t.gstIn - t.gstOut)}</dd></div></dl><p class="hint">Adds up the GST you typed on each entry. Check with your accountant before filing.</p></section>`
  : `<section class="empty"><h2>Nothing in ${C.fyLabel(fy)}</h2><p>Entries dated April ${fy} to March ${fy + 1} will appear here.</p></section>`}`;
}

const categories = () => `<div class="head"><h1>Categories</h1></div><div class="cols">${[['income', 'Income'], ['expense', 'Expenses']].map(([kind, title]) => `<section><h2>${title}</h2>
  <ul class="cats">${catsOf(kind).map((c) => { const n = S.entries.filter((e) => e.category_id === c.id).length; return `<li><form data-form="rename" data-id="${esc(c.id)}"><input name="name" maxlength="60" aria-label="Category name" value="${esc(c.name)}"><button class="quiet save">Save</button></form><small>${n} ${n === 1 ? 'entry' : 'entries'}</small><button class="quiet" data-act="delcat" data-id="${esc(c.id)}" data-n="${n}" aria-label="Delete ${esc(c.name)}">Delete</button></li>`; }).join('')}</ul>
  <form data-form="newcat" data-kind="${kind}" class="newcat"><input name="name" maxlength="60" aria-label="New ${kind} category" placeholder="New category" required><button class="quiet">Add</button></form></section>`).join('')}</div>`;

function render() {
  const root = $('#root');
  if (!S.user) { root.className = ''; root.innerHTML = signInView(); return; }
  root.className = 'app';
  const view = { overview, entries: entriesView, report, categories }[S.tab];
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
  const show = (g) => { const d = data[g.dataset.i]; tip.innerHTML = `<b>${monthName(d.ym)}</b><span><i class="dot inc"></i>Income ${money(d.income)}</span><span><i class="dot exp"></i>Expenses ${money(d.expense)}</span><span>${d.profit < 0 ? 'Loss' : 'Profit'} ${money(Math.abs(d.profit))}</span>`; tip.hidden = false; tip.style.left = `${Math.max(0, Math.min(W - tip.offsetWidth, L + band * (Number(g.dataset.i) + 0.5) - tip.offsetWidth / 2))}px`; };
  for (const g of box.querySelectorAll('.m')) { g.onpointerenter = g.onfocus = () => show(g); g.onpointerleave = g.onblur = () => { tip.hidden = true; }; }
}
let lastW = innerWidth;
addEventListener('resize', () => { if (innerWidth !== lastW) { lastW = innerWidth; drawChart(); } });

// ---------- entry form ----------
const dlg = $('#entry');
let editing = null, saving = false;
function openEntry(e) {
  editing = e?.id ?? null;
  const v = e ?? { kind: 'income', amount: '', gst: 0, occurred_on: today(), category_id: null, party: '', note: '', method: 'UPI', paid: true };
  dlg.innerHTML = `<form id="entry-form" novalidate><div class="dhead"><h2 id="entry-title">${e ? 'Edit entry' : 'Add entry'}</h2><button type="button" class="icon" data-act="close" aria-label="Close">${icon('close')}</button></div>
  <div class="fields"><fieldset class="seg wide"><legend class="sr">Type</legend>${[['income', 'Income'], ['expense', 'Expense']].map(([k, n]) => `<label><input type="radio" name="kind" value="${k}" ${v.kind === k ? 'checked' : ''}><span>${n}</span></label>`).join('')}</fieldset>
  <label class="full">Amount in rupees<input class="money" name="amount" inputmode="decimal" autocomplete="off" placeholder="0" value="${esc(v.amount)}"></label>
  <label>Date<input name="occurred_on" type="date" required value="${esc(v.occurred_on)}"></label>
  <label>Category<select name="category_id"></select></label>
  <label class="full"><span id="party-label"></span><input name="party" maxlength="120" list="parties" autocomplete="off" value="${esc(v.party)}"></label><datalist id="parties"></datalist>
  <label>Payment method<select name="method">${METHODS.map((m) => `<option ${m === v.method ? 'selected' : ''}>${m}</option>`).join('')}</select></label>
  <label>GST included (optional)<input name="gst" inputmode="decimal" autocomplete="off" placeholder="0" value="${Number(v.gst) ? esc(v.gst) : ''}"></label>
  <label class="full">Note (optional)<input name="note" maxlength="1000" autocomplete="off" value="${esc(v.note)}"></label>
  <label class="check full"><input type="checkbox" name="paid" ${v.paid ? 'checked' : ''}><span id="paid-label"></span></label></div>
  <p class="err" role="alert"></p><div class="dfoot">${e ? '<button type="button" class="quiet danger" data-act="delete">Delete</button>' : ''}<button class="primary">${e ? 'Save changes' : 'Add entry'}</button></div></form>`;
  syncKind(v.category_id);
  dlg.showModal();
  if (!e) $('[name=amount]', dlg).focus();
}
function syncKind(selected) {
  const f = $('#entry-form'), inc = f.kind.value === 'income';
  f.category_id.innerHTML = '<option value="">No category</option>' + catsOf(f.kind.value).map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? 'selected' : ''}>${esc(c.name)}</option>`).join('');
  $('#party-label').textContent = inc ? 'Customer (optional)' : 'Supplier (optional)';
  $('#paid-label').textContent = inc ? 'Money received' : 'Bill paid';
  $('#parties').innerHTML = [...new Set(S.entries.filter((e) => e.kind === f.kind.value && e.party).map((e) => e.party))].slice(0, 200).map((p) => `<option value="${esc(p)}">`).join('');
}
async function saveEntry(f) {
  const err = $('.err', f), fail = (msg, field) => { err.textContent = msg; if (field) { field.setAttribute('aria-invalid', 'true'); field.focus(); } };
  f.querySelectorAll('[aria-invalid]').forEach((x) => x.removeAttribute('aria-invalid')); err.textContent = '';
  const amount = C.parseAmount(f.amount.value), gst = f.gst.value.trim() ? C.parseAmount(f.gst.value) : 0;
  if (!amount) return fail('Enter an amount above zero, with up to two decimals.', f.amount);
  if (gst === null || gst >= amount) return fail('GST must be a number smaller than the amount.', f.gst);
  if (!f.occurred_on.value) return fail('Choose a date.', f.occurred_on);
  const data = { kind: f.kind.value, amount, gst, occurred_on: f.occurred_on.value, category_id: f.category_id.value || null, party: f.party.value.trim(), note: f.note.value.trim(), method: f.method.value, paid: f.paid.checked };
  saving = true;
  await busy($('.dfoot .primary', f), async () => {
    try {
      const saved = editing ? await store.updateEntry(editing, data) : await store.addEntry(data);
      S.entries = S.entries.filter((e) => e.id !== saved.id).concat(saved); sortEntries();
      const was = editing; dlg.close(); render();
      toast(`${was ? 'Changes saved' : `${data.kind === 'income' ? 'Income' : 'Expense'} added`}${C.inPeriod(saved, S.period) ? '' : ` in ${monthName(saved.occurred_on.slice(0, 7))}`}`);
    } catch (x) { fail(explain(x)); }
  });
  saving = false;
}
dlg.addEventListener('cancel', (ev) => { if (saving) ev.preventDefault(); });

// ---------- events ----------
function download(name, text) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
const armed = (b, text) => { if (b.dataset.armed) return true; const old = b.textContent; b.dataset.armed = '1'; b.textContent = text; setTimeout(() => { if (b.isConnected && !b.disabled) { delete b.dataset.armed; b.textContent = old; } }, 4000); return false; };

const acts = {
  add: () => openEntry(),
  edit: (b) => openEntry(S.entries.find((e) => e.id === b.dataset.id)),
  close: () => { if (!saving) dlg.close(); },
  reload: load,
  mode: (b) => { S.period.mode = b.dataset.v; redraw(`[data-act=mode][data-v=${b.dataset.v}]`); },
  step: (b) => { const back = b.dataset.v < 0; S.period.month = C.shiftMonth(S.period.month, Number(b.dataset.v)); redraw(`.step button:${back ? 'first' : 'last'}-child`); },
  pick: (b) => { S.period = { mode: 'month', month: b.dataset.v }; redraw(`.m[data-v="${b.dataset.v}"]`); },
  csv: () => download(`entries-${S.period.mode === 'month' ? S.period.month : C.fyLabel(C.fyOf(S.period.month))}.csv`, C.toCsv(filtered(), catName)),
  'csv-year': () => { const fy = C.fyOf(S.period.month); download(`entries-${C.fyLabel(fy)}.csv`, C.toCsv(S.entries.filter((e) => C.fyOf(e.occurred_on.slice(0, 7)) === fy), catName)); },
  settle: (b) => busy(b, async () => { const saved = await store.updateEntry(b.dataset.id, { paid: true }); S.entries = S.entries.map((e) => (e.id === saved.id ? saved : e)); render(); toast('Marked as settled'); }),
  delete: async (b) => {
    if (!armed(b, 'Delete for good?')) return;
    saving = true;
    try { await busy(b, () => store.deleteEntry(editing)); S.entries = S.entries.filter((e) => e.id !== editing); dlg.close(); render(); toast('Entry deleted'); }
    catch (x) { $('.err', dlg).textContent = explain(x); } finally { saving = false; }
  },
  delcat: async (b) => {
    const n = Number(b.dataset.n);
    if (!armed(b, n ? `Delete? ${n} will have no category` : 'Delete for good?')) return;
    await busy(b, () => store.deleteCategory(b.dataset.id));
    S.cats = S.cats.filter((c) => c.id !== b.dataset.id); S.entries.forEach((e) => { if (e.category_id === b.dataset.id) e.category_id = null; });
    render(); toast('Category deleted');
  },
  signout: (b) => busy(b, store.signOut),
};
async function run(b) { try { await acts[b.dataset.act](b); } catch (x) { toast(explain(x)); } }
document.addEventListener('click', (ev) => { const b = ev.target.closest('[data-act]'); if (b) run(b); });
document.addEventListener('keydown', (ev) => { const g = ev.target.closest?.('g[data-act]'); if (g && (ev.key === 'Enter' || ev.key === ' ')) { ev.preventDefault(); run(g); } });
document.addEventListener('input', (ev) => { if (ev.target.id === 'q') { S.filter.q = ev.target.value; $('#results').innerHTML = results(); } });
document.addEventListener('change', (ev) => {
  const t = ev.target;
  if (t.name === 'kind') syncKind();
  if (t.id === 'fk') S.filter.kind = t.value; else if (t.id === 'fu') S.filter.unpaid = t.checked; else return;
  $('#results').innerHTML = results();
});
document.addEventListener('submit', async (ev) => {
  ev.preventDefault();
  const f = ev.target;
  if (f.id === 'entry-form') { if (!saving) saveEntry(f); return; }
  if (f.id === 'signin') {
    const err = $('.err', f); err.textContent = '';
    if (!f.password.value) { err.textContent = 'Enter your password.'; return; }
    busy($('button', f), async () => { try { await store.signIn(f.password.value); } catch (x) { err.textContent = explain(x); } });
    return;
  }
  const name = f.elements.name.value.trim(), kind = f.dataset.kind ?? S.cats.find((c) => c.id === f.dataset.id)?.kind;
  if (!name) return toast('Type a category name first.');
  if (S.cats.some((c) => c.kind === kind && c.id !== f.dataset.id && c.name.toLowerCase() === name.toLowerCase())) return toast('You already have a category with that name.');
  try {
    await busy($('button', f), async () => {
      if (f.dataset.form === 'newcat') { await store.addCategories([{ kind, name }]); S.cats = await store.categories(); redraw(`[data-kind=${kind}] input`); toast('Category added'); }
      else { const saved = await store.renameCategory(f.dataset.id, name); S.cats = S.cats.map((c) => (c.id === saved.id ? saved : c)); render(); toast('Category renamed'); }
    });
  } catch (x) { toast(explain(x)); }
});
addEventListener('hashchange', () => { const t = location.hash.slice(1); if (S.user && TABS.some(([id]) => id === t)) { S.tab = t; render(); scrollTo(0, 0); } });

function onAuth(user) {
  if (user && S.user) return;
  loadNo++; if (dlg.open) dlg.close();
  S = fresh(); S.user = user;
  if (user) load(); else render();
}
async function start() {
  try { await store.start(onAuth); }
  catch (x) { $('#root').innerHTML = `<main class="signin"><section class="empty"><h1>The app did not open</h1><p role="alert">${esc(explain(x))}</p><button class="primary" data-act="start">Try again</button></section></main>`; }
}
acts.start = (b) => busy(b, start);
start();
