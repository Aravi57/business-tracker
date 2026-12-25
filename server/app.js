// The whole server: one endpoint. There is no sign-in, so anyone who can open the page can read and
// change entries. `query(sql, params)` is any Postgres client.
const MAX_BODY = 100_000;
const ENTRY = 'id, kind, amount::text, gst::text, occurred_on::text, category_id, bill_id, labourer_id, party, note, method, paid, created_at';
const FIELDS = ['kind', 'amount', 'gst', 'occurred_on', 'category_id', 'bill_id', 'labourer_id', 'party', 'note', 'method', 'paid'];
const BILL = 'id, bill_no, bill_date::text, customer, note, created_at';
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
    categories: () => rows('select id, kind, name from bt_categories order by name'),
    bills: () => rows(`select ${BILL} from bt_bills order by bill_date desc, created_at desc, id`),
    // One statement, so a bill is never saved with only some of its entries.
    addBill: async ({ bill, entries }) => one(await rows(`with b as (
        insert into bt_bills (bill_no, bill_date, customer, note) values ($1, $2, $3, $4) returning ${BILL}
      ), e as (
        insert into bt_entries (bill_id, ${COLS})
        select b.id, x.* from b, jsonb_to_recordset($5::jsonb) as x(${ROW})
        returning ${ENTRY}
      ) select (select row_to_json(b) from b) as bill, (select coalesce(json_agg(e), '[]') from e) as entries`,
      [bill?.bill_no, bill?.bill_date, bill?.customer, bill?.note, JSON.stringify(entries ?? [])])),
    updateBill: async ({ id, bill }) => one(await rows(`update bt_bills set bill_no = $2, bill_date = $3, customer = $4, note = $5 where id = $1 returning ${BILL}`, [id, bill?.bill_no, bill?.bill_date, bill?.customer, bill?.note])),
    addToBill: ({ id, entries }) => rows(`insert into bt_entries (bill_id, ${COLS}) select $1::uuid, x.* from jsonb_to_recordset($2::jsonb) as x(${ROW}) returning ${ENTRY}`, [id, JSON.stringify(entries ?? [])]),
    labourers: () => rows(`select ${LABOURER} from bt_labourers order by lower(name), id`),
    addLabourer: async ({ name, salary }) => one(await rows(`insert into bt_labourers (name, salary) values ($1, $2) returning ${LABOURER}`, [name, salary])),
    updateLabourer: async ({ id, name, salary }) => one(await rows(`update bt_labourers set name = $2, salary = $3 where id = $1 returning ${LABOURER}`, [id, name, salary])),
    // Past payments still need the name, so only someone without any is really deleted.
    removeLabourer: async ({ id }) => one(await rows(`with gone as (delete from bt_labourers l where id = $1 and not exists (select 1 from bt_entries e where e.labourer_id = l.id) returning id),
        hidden as (update bt_labourers l set active = false where id = $1 and exists (select 1 from bt_entries e where e.labourer_id = l.id) returning id)
      select id, true as deleted from gone union all select id, false from hidden`, [id])),
    // Its entries go with it.
    deleteBill: async ({ id }) => one(await rows('delete from bt_bills where id = $1 returning id', [id])),
    addEntry: async ({ data }) => {
      const f = pick(data);
      if (!f.length) throw new Fail(400, 'invalid', 'Nothing to add');
      return one(await rows(`insert into bt_entries (${f}) values (${f.map((_, i) => `$${i + 1}`)}) returning ${ENTRY}`, f.map((k) => data[k])));
    },
    updateEntry: async ({ id, data }) => {
      const f = pick(data);
      if (!f.length) throw new Fail(400, 'invalid', 'Nothing to change');
      return one(await rows(`update bt_entries set ${f.map((k, i) => `${k} = $${i + 2}`)} where id = $1 returning ${ENTRY}`, [id, ...f.map((k) => data[k])]));
    },
    deleteEntry: async ({ id }) => one(await rows('delete from bt_entries where id = $1 returning id', [id])),
    addCategories: ({ list }) => rows(`insert into bt_categories (kind, name) select kind, name from jsonb_to_recordset($1::jsonb) as x(kind text, name text)
      on conflict (kind, name) do nothing returning id, kind, name`, [JSON.stringify(list ?? [])]),
    renameCategory: async ({ id, name }) => one(await rows('update bt_categories set name = $2 where id = $1 returning id, kind, name', [id, name])),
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
      if (text.length > MAX_BODY) throw new Fail(413, 'invalid', 'Too large');
      let body; try { body = JSON.parse(text); } catch {}
      if (!body || typeof body !== 'object' || !Object.hasOwn(ops, body.op)) throw new Fail(400, 'invalid', 'Bad request');
      return reply(200, { data: await ops[body.op](body.args ?? {}) });
    } catch (e) {
      if (e instanceof Fail) return reply(e.status, { error: { code: e.code, message: e.message } });
      if (e.code === '23505') return reply(409, { error: { code: 'duplicate', message: 'Already exists' } });
      if (/^(22|23)/.test(e.code ?? '')) return reply(400, { error: { code: 'invalid', message: 'Those details are not valid' } });
      console.error(e);
      return reply(500, { error: { code: 'server', message: 'Server error' } });
    }
  };
}
