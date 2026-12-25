// The whole server: one endpoint. There is no sign-in, so anyone who can open the page can read and
// change entries. `query(sql, params)` is any Postgres client.
import { randomUUID } from 'node:crypto';
const MAX_BODY = 100_000, MAX_RESTORE = 8_000_000;
const TABLES = ['categories', 'labourers', 'products', 'bills', 'entries', 'payments', 'advances', 'stock_moves'];
const ENTRY = 'id, kind, amount::text, gst::text, occurred_on::text, category_id, bill_id, labourer_id, party, note, method, paid, created_at';
const FIELDS = ['kind', 'amount', 'gst', 'occurred_on', 'category_id', 'bill_id', 'labourer_id', 'party', 'note', 'method', 'paid'];
const BILL = 'id, bill_no, bill_date::text, customer, note, created_at';
const CATEGORY = 'id, kind, name, gst_rate::text';
const ADVANCE = 'id, labourer_id, kind, amount::text, on_date::text, note, created_at';
const USED = 'exists (select 1 from bt_entries e where e.labourer_id = l.id) or exists (select 1 from bt_advances a where a.labourer_id = l.id)';
const LEFT = `(select coalesce(sum(case kind when 'given' then amount else -amount end), 0) from bt_advances where labourer_id = `;
const PRODUCT = 'id, name, unit, active, category_id';
const MOVE = 'id, product_id, bill_id, entry_id, qty::text, on_date::text, note, created_at';
const PAYMENT = 'id, batch, entry_id, amount::text, paid_on::text, created_at';
const LABOURER = 'id, name, salary::text, active';
const ROW = 'kind text, amount numeric, gst numeric, occurred_on date, category_id uuid, labourer_id uuid, party text, note text, method text, paid boolean';
const COLS = 'kind, amount, gst, occurred_on, category_id, labourer_id, party, note, method, paid';

class Fail extends Error { constructor(status, code, message) { super(message); Object.assign(this, { status, code }); } }
const one = (rows) => { if (!rows.length) throw new Fail(404, 'not_found', 'Not found'); return rows[0]; };
const pick = (data) => FIELDS.filter((f) => data && Object.hasOwn(data, f));

export function createApp({ query, origins }) {
  const rows = async (sql, params) => (await query(sql, params)).rows;
  const ops = {
    entries: () => rows(`select ${ENTRY} from bt_entries order by occurred_on desc, created_at desc, id`),
    categories: () => rows(`select ${CATEGORY} from bt_categories order by name`),
    bills: () => rows(`select ${BILL} from bt_bills order by bill_date desc, created_at desc, id`),
    // One statement, so a bill is never saved with only some of its entries.
    // `pay` on an entry is the part already received or paid.
    addBill: async ({ bill, entries, products }) => {
      if ((products ?? []).some((p) => !(Number(p.qty) > 0))) throw new Fail(400, 'invalid', 'Bad quantity');
      const batch = { income: randomUUID(), expense: randomUUID() };
      const list = (entries ?? []).map((e) => ({ ...e, id: randomUUID(), batch: batch[e.kind], ...(e.pay != null && { paid: Number(e.pay) >= Number(e.amount) }) }));
      if (list.some((e) => Number(e.pay ?? 0) > Number(e.amount))) throw new Fail(400, 'invalid', 'Paid more than the amount');
      return one(await rows(`with b as (
        insert into bt_bills (bill_no, bill_date, customer, note) values ($1, $2, $3, $4) returning ${BILL}
      ), e as (
        insert into bt_entries (bill_id, id, ${COLS})
        select b.id, x.* from b, jsonb_to_recordset($5::jsonb) as x(id uuid, ${ROW})
        returning ${ENTRY}
      ), p as (
        insert into bt_payments (batch, entry_id, amount, paid_on)
        select x.batch, x.id, x.pay, $2::date from jsonb_to_recordset($5::jsonb) as x(id uuid, batch uuid, pay numeric) where x.pay > 0
        returning ${PAYMENT}
      ), m as (
        insert into bt_stock_moves (product_id, bill_id, qty, on_date)
        select x.product_id, b.id, -x.qty, $2::date from b, jsonb_to_recordset($6::jsonb) as x(product_id uuid, qty numeric)
        returning ${MOVE}
      ) select (select coalesce(json_agg(m), '[]') from m) as moves, (select row_to_json(b) from b) as bill, (select coalesce(json_agg(e), '[]') from e) as entries, (select coalesce(json_agg(p), '[]') from p) as payments`,
      [bill?.bill_no, bill?.bill_date, bill?.customer, bill?.note, JSON.stringify(list), JSON.stringify(products ?? [])]));
    },
    products: () => rows(`select ${PRODUCT} from bt_products order by lower(name), id`),
    moves: () => rows(`select ${MOVE} from bt_stock_moves order by on_date desc, created_at desc, id`),
    addProduct: async ({ name, unit, category_id, qty, on_date }) => one(await rows(`with p as (insert into bt_products (name, unit, category_id) values ($1, $2, $5) returning ${PRODUCT}),
        m as (insert into bt_stock_moves (product_id, qty, on_date, note) select id, $3::numeric, $4::date, 'Opening stock' from p where $3::numeric > 0 returning ${MOVE})
      select (select row_to_json(p) from p) as product, (select coalesce(json_agg(m), '[]') from m) as moves`, [name, unit ?? '', qty ?? 0, on_date, category_id ?? null])),
    updateProduct: async ({ id, name, unit, category_id }) => one(await rows(`update bt_products set name = $2, unit = $3, category_id = $4 where id = $1 returning ${PRODUCT}`, [id, name, unit ?? '', category_id ?? null])),
    // Bills still need the name, so only a product without any history is really deleted.
    removeProduct: async ({ id }) => one(await rows(`with gone as (delete from bt_products p where id = $1 and not exists (select 1 from bt_stock_moves m where m.product_id = p.id) returning id),
        hidden as (update bt_products p set active = false where id = $1 and exists (select 1 from bt_stock_moves m where m.product_id = p.id) returning id)
      select id, true as deleted from gone union all select id, false from hidden`, [id])),
    addMove: async ({ product_id, bill_id, qty, on_date, note }) => one(await rows(`insert into bt_stock_moves (product_id, bill_id, qty, on_date, note) values ($1, $2, $3, $4, $5) returning ${MOVE}`, [product_id, bill_id ?? null, qty, on_date, note ?? ''])),
    deleteMove: async ({ id }) => one(await rows('delete from bt_stock_moves where id = $1 returning id', [id])),
    backup: async () => one(await rows(`select jsonb_build_object('app', 'business-tracker', 'version', 1, 'made_at', now(), ${TABLES.map((t) => `'${t}', (select coalesce(jsonb_agg(t), '[]') from bt_${t} t)`).join(', ')}) as file`)).file,
    restore: async ({ file }) => {
      if (file?.app !== 'business-tracker' || file.version !== 1 || !TABLES.every((t) => Array.isArray(file[t]))) throw new Fail(400, 'invalid', 'Not a backup');
      await rows('select bt_restore($1::jsonb)', [JSON.stringify(file)]);
      return Object.fromEntries(TABLES.map((t) => [t, file[t].length]));
    },
    advances: () => rows(`select ${ADVANCE} from bt_advances order by on_date desc, created_at desc, id`),
    // Nobody can return more than they still owe, and an advance that was already returned cannot be removed.
    addAdvance: async ({ labourer_id, kind, amount, on_date, note }) => {
      const [r] = await rows(`insert into bt_advances (labourer_id, kind, amount, on_date, note) select $1::uuid, $2::text, $3::numeric, $4::date, $5::text
        where $2::text <> 'returned' or ${LEFT} $1::uuid) >= $3::numeric returning ${ADVANCE}`, [labourer_id, kind, amount, on_date, note ?? '']);
      if (!r) throw new Fail(409, 'too_much', 'More than the balance');
      return r;
    },
    deleteAdvance: async ({ id }) => {
      const [r] = await rows(`delete from bt_advances a where id = $1 and (kind = 'returned' or ${LEFT} a.labourer_id) >= a.amount) returning id`, [id]);
      if (!r) throw new Fail(409, 'too_much', 'Already returned');
      return r;
    },
    payments: () => rows(`select ${PAYMENT} from bt_payments order by paid_on, created_at, id`),
    // Pays off a bill's open entries of one kind, oldest first, or only `entry_id`. Labour has its own paid tick.
    addPayment: async ({ bill_id, kind, entry_id, amount, paid_on }) => {
      const [r] = await rows(`with due as (
          select e.id, e.occurred_on, e.created_at, e.amount - coalesce((select sum(p.amount) from bt_payments p where p.entry_id = e.id), 0) as rest
          from bt_entries e left join bt_categories c on c.id = e.category_id
          where e.bill_id = $1 and e.kind = $2 and not e.paid and ($3::uuid is null or e.id = $3) and e.labourer_id is null and not (e.kind = 'expense' and lower(coalesce(c.name, '')) = 'labour')
        ), run as (select id, rest, sum(rest) over (order by occurred_on, created_at, id) - rest as before, sum(rest) over () as total from due where rest > 0
        ), part as (select id, rest, least(rest, $4::numeric - before) as amt from run where before < $4::numeric and total >= $4::numeric
        ), p as (insert into bt_payments (batch, entry_id, amount, paid_on) select $6::uuid, id, amt, $5::date from part returning ${PAYMENT}
        ), done as (update bt_entries e set paid = true from part where e.id = part.id and part.amt = part.rest returning e.id)
        select (select coalesce(json_agg(p), '[]') from p) as payments, (select coalesce(json_agg(id), '[]') from done) as settled`, [bill_id, kind, entry_id ?? null, amount, paid_on, randomUUID()]);
      if (!r.payments.length) throw new Fail(409, 'too_much', 'More than the balance');
      return r;
    },
    removePayment: async ({ batch, bill_id }) => {
      const gone = await rows(`with g as (delete from bt_payments p using bt_entries e where p.batch = $1 and e.id = p.entry_id and e.bill_id = $2 returning p.id, p.entry_id),
          u as (update bt_entries set paid = false where id in (select entry_id from g)) select id, entry_id from g`, [batch, bill_id]);
      one(gone); return gone;
    },
    updateBill: async ({ id, bill }) => one(await rows(`update bt_bills set bill_no = $2, bill_date = $3, customer = $4, note = $5 where id = $1 returning ${BILL}`, [id, bill?.bill_no, bill?.bill_date, bill?.customer, bill?.note])),
    addToBill: ({ id, entries }) => rows(`insert into bt_entries (bill_id, ${COLS}) select $1::uuid, x.* from jsonb_to_recordset($2::jsonb) as x(${ROW}) returning ${ENTRY}`, [id, JSON.stringify(entries ?? [])]),
    labourers: () => rows(`select ${LABOURER} from bt_labourers order by lower(name), id`),
    addLabourer: async ({ name, salary }) => one(await rows(`insert into bt_labourers (name, salary) values ($1, $2) returning ${LABOURER}`, [name, salary])),
    updateLabourer: async ({ id, name, salary }) => one(await rows(`update bt_labourers set name = $2, salary = $3 where id = $1 returning ${LABOURER}`, [id, name, salary])),
    // Past payments still need the name, so only someone without any is really deleted.
    removeLabourer: async ({ id }) => one(await rows(`with gone as (delete from bt_labourers l where id = $1 and not (${USED}) returning id),
        hidden as (update bt_labourers l set active = false where id = $1 and (${USED}) returning id)
      select id, true as deleted from gone union all select id, false from hidden`, [id])),
    // Its entries go with it.
    deleteBill: async ({ id }) => one(await rows('delete from bt_bills where id = $1 returning id', [id])),
    addEntry: async ({ data }) => {
      const f = pick(data);
      if (!f.length) throw new Fail(400, 'invalid', 'Nothing to add');
      return one(await rows(`insert into bt_entries (${f}) values (${f.map((_, i) => `$${i + 1}`)}) returning ${ENTRY}`, f.map((k) => data[k])));
    },
    // An expense and the stock it bought, saved together. A product without a product_id is new and takes the entry's category.
    addPurchase: async ({ data, products }) => {
      const f = pick(data), list = (products ?? []).map((p) => ({ id: p.product_id ?? randomUUID(), fresh: !p.product_id, name: p.name, unit: p.unit ?? '', qty: p.qty }));
      if (data?.kind !== 'expense' || !list.length || list.some((p) => !(Number(p.qty) > 0))) throw new Fail(400, 'invalid', 'Not a purchase');
      const n = f.length;
      return one(await rows(`with e as (insert into bt_entries (${f}) values (${f.map((_, i) => `$${i + 1}`)}) returning ${ENTRY}
        ), x as (select * from jsonb_to_recordset($${n + 1}::jsonb) as x(id uuid, fresh boolean, name text, unit text, qty numeric)
        ), p as (insert into bt_products (id, name, unit, category_id) select x.id, x.name, x.unit, e.category_id from x, e where x.fresh returning ${PRODUCT}
        ), m as (insert into bt_stock_moves (product_id, entry_id, qty, on_date) select x.id, e.id, x.qty, e.occurred_on::date from x, e returning ${MOVE}
        ) select (select row_to_json(e) from e) as entry, (select coalesce(json_agg(p), '[]') from p) as products, (select json_agg(m) from m) as moves`, [...f.map((k) => data[k]), JSON.stringify(list)]));
    },
    updateEntry: async ({ id, data }) => {
      const f = pick(data);
      if (!f.length) throw new Fail(400, 'invalid', 'Nothing to change');
      return one(await rows(`update bt_entries set ${f.map((k, i) => `${k} = $${i + 2}`)} where id = $1 returning ${ENTRY}`, [id, ...f.map((k) => data[k])]));
    },
    deleteEntry: async ({ id }) => one(await rows('delete from bt_entries where id = $1 returning id', [id])),
    addCategories: ({ list }) => rows(`insert into bt_categories (kind, name, gst_rate) select kind, name, coalesce(gst_rate, 0) from jsonb_to_recordset($1::jsonb) as x(kind text, name text, gst_rate numeric)
      on conflict (kind, name) do nothing returning ${CATEGORY}`, [JSON.stringify(list ?? [])]),
    renameCategory: async ({ id, name, gst_rate }) => one(await rows(`update bt_categories set name = $2, gst_rate = coalesce($3::numeric, gst_rate) where id = $1 returning ${CATEGORY}`, [id, name, gst_rate ?? null])),
    // Adds GST to saved income that has none. Same sum as gstOn() in public/calc.js.
    applyGst: ({ id }) => rows(`update bt_entries e set gst = least(round(e.amount * c.gst_rate / 100, 2), e.amount - 0.01) from bt_categories c
      where c.id = $1 and e.category_id = c.id and e.kind = 'income' and e.gst = 0 and c.gst_rate > 0 returning e.id, e.gst::text`, [id]),
    deleteCategory: async ({ id }) => one(await rows('delete from bt_categories where id = $1 returning id', [id])),
  };

  return async function handle(request) {
    // Browsers only let the pages listed in `origins` use this server. It is not a lock: other programs can fake it.
    const origin = request.headers.get('origin'), allowed = origins.includes(origin);
    const headers = { 'cache-control': 'no-store', vary: 'Origin', ...(allowed && { 'access-control-allow-origin': origin }) };
    if (request.method === 'OPTIONS') return new Response(null, { status: allowed ? 204 : 403, headers: { ...headers, 'access-control-allow-methods': 'POST', 'access-control-allow-headers': 'content-type', 'access-control-max-age': '7200' } });
    const reply = (status, body) => new Response(JSON.stringify(body), { status, headers: { ...headers, 'content-type': 'application/json' } });
    try {
      if (!allowed || request.method !== 'POST') throw new Fail(403, 'forbidden', 'Not allowed');
      const text = await request.text();
      if (text.length > MAX_RESTORE) throw new Fail(413, 'invalid', 'Too large');
      let body; try { body = JSON.parse(text); } catch {}
      if (!body || typeof body !== 'object' || !Object.hasOwn(ops, body.op)) throw new Fail(400, 'invalid', 'Bad request');
      if (text.length > MAX_BODY && body.op !== 'restore') throw new Fail(413, 'invalid', 'Too large');
      return reply(200, { data: await ops[body.op](body.args ?? {}) });
    } catch (e) {
      if (e instanceof Fail) return reply(e.status, { error: { code: e.code, message: e.message } });
      if (e.code === 'BT001') return reply(409, { error: { code: 'stock', message: 'Not enough stock' } });
      if (e.code === '23505') return reply(409, { error: { code: 'duplicate', message: 'Already exists' } });
      if (/^(22|23)/.test(e.code ?? '')) return reply(400, { error: { code: 'invalid', message: 'Those details are not valid' } });
      console.error(e);
      return reply(500, { error: { code: 'server', message: 'Server error' } });
    }
  };
}
