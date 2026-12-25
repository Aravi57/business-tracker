// The whole server: one endpoint, one owner. `query(sql, params)` is any Postgres client.
import { createHmac, timingSafeEqual } from 'node:crypto';
import { checkPassword } from './password.js';

const DAYS = 30, MAX_FAILURES = 10;
const ENTRY = 'id, kind, amount::text, gst::text, occurred_on::text, category_id, party, note, method, paid, created_at';
const FIELDS = ['kind', 'amount', 'gst', 'occurred_on', 'category_id', 'party', 'note', 'method', 'paid'];

class Fail extends Error { constructor(status, code, message, cookie) { super(message); Object.assign(this, { status, code, cookie }); } }
const one = (rows) => { if (!rows.length) throw new Fail(404, 'not_found', 'Not found'); return rows[0]; };
const pick = (data) => FIELDS.filter((f) => data && Object.hasOwn(data, f));

export function createApp({ query, passwordHash, sessionSecret }) {
  if (!passwordHash || !sessionSecret) throw new Error('APP_PASSWORD_HASH and SESSION_SECRET must be set. Run: npm run setup');
  const rows = async (sql, params) => (await query(sql, params)).rows;
  // The hash is part of the key, so changing the password signs out every device.
  const sign = (exp) => createHmac('sha256', sessionSecret + passwordHash).update(String(exp)).digest('hex');
  const newToken = () => { const exp = Date.now() + DAYS * 864e5; return `${exp}.${sign(exp)}`; };
  const valid = (token) => {
    const [exp, mac = ''] = (token ?? '').split('.'), good = sign(exp);
    return mac.length === good.length && timingSafeEqual(Buffer.from(mac), Buffer.from(good)) && Number(exp) > Date.now();
  };

  async function signIn(password, ip) {
    // Count the attempt before checking it, so parallel guesses cannot slip past the limit.
    const [{ failures }] = await rows(`insert into bt_login_attempts as a (ip, failures) values ($1, 1)
      on conflict (ip) do update set
        failures = case when a.window_start < now() - interval '15 minutes' then 1 else a.failures + 1 end,
        window_start = case when a.window_start < now() - interval '15 minutes' then now() else a.window_start end
      returning failures`, [ip]);
    if (failures > MAX_FAILURES) throw new Fail(429, 'too_many', 'Too many attempts');
    if (typeof password !== 'string' || password.length > 200 || !(await checkPassword(password, passwordHash))) throw new Fail(401, 'wrong_password', 'Wrong password');
    await rows('delete from bt_login_attempts where ip = $1', [ip]);
  }

  const ops = {
    entries: () => rows(`select ${ENTRY} from bt_entries order by occurred_on desc, created_at desc, id`),
    categories: () => rows('select id, kind, name from bt_categories order by name'),
    addEntry: async ({ data }) => {
      const f = pick(data);
      return one(await rows(`insert into bt_entries (${f}) values (${f.map((_, i) => `$${i + 1}`)}) returning ${ENTRY}`, f.map((k) => data[k])));
    },
    updateEntry: async ({ id, data }) => {
      const f = pick(data);
      if (!f.length) throw new Fail(400, 'invalid', 'Nothing to change');
      return one(await rows(`update bt_entries set ${f.map((k, i) => `${k} = $${i + 2}`)} where id = $1 returning ${ENTRY}`, [id, ...f.map((k) => data[k])]));
    },
    deleteEntry: async ({ id }) => one(await rows('delete from bt_entries where id = $1 returning id', [id])),
    addCategories: ({ list }) => rows(`insert into bt_categories (kind, name) select kind, name from jsonb_to_recordset($1::jsonb) as x(kind text, name text)
      on conflict (kind, name) do nothing returning id, kind, name`, [JSON.stringify(list)]),
    renameCategory: async ({ id, name }) => one(await rows('update bt_categories set name = $2 where id = $1 returning id, kind, name', [id, name])),
    deleteCategory: async ({ id }) => one(await rows('delete from bt_categories where id = $1 returning id', [id])),
  };

  return async function handle(request) {
    const url = new URL(request.url), secure = ['localhost', '127.0.0.1'].includes(url.hostname) ? '' : '; Secure';
    const cookie = (v, age) => `bt_session=${v}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${age}${secure}`;
    const reply = (status, body, set) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store', ...(set && { 'set-cookie': set }) } });
    try {
      // Browsers always send Origin on a POST, so other sites cannot call this with your cookie.
      let from; try { from = new URL(request.headers.get('origin')).host; } catch {}
      if (from !== (request.headers.get('host') ?? url.host)) throw new Fail(403, 'forbidden', 'Not allowed');
      let body; try { body = await request.json(); } catch {}
      if (!body || typeof body !== 'object') throw new Fail(400, 'invalid', 'Bad request');
      const { op, args } = body;

      if (op === 'signIn') { await signIn(args?.password, request.headers.get('x-real-ip') ?? 'local'); return reply(200, { data: true }, cookie(newToken(), DAYS * 86400)); }
      if (op === 'signOut') return reply(200, { data: true }, cookie('', 0));
      const signedIn = valid(request.headers.get('cookie')?.match(/(?:^|;\s*)bt_session=([^;]*)/)?.[1]);
      if (op === 'session') return reply(200, { data: signedIn }, signedIn ? cookie(newToken(), DAYS * 86400) : undefined);
      if (!signedIn) throw new Fail(401, 'signed_out', 'Signed out');
      if (!Object.hasOwn(ops, op)) throw new Fail(400, 'invalid', 'Unknown operation');
      return reply(200, { data: await ops[op](args ?? {}) });
    } catch (e) {
      if (e instanceof Fail) return reply(e.status, { error: { code: e.code, message: e.message } });
      if (e.code === '23505') return reply(409, { error: { code: 'duplicate', message: 'Already exists' } });
      if (/^(22|23)/.test(e.code ?? '')) return reply(400, { error: { code: 'invalid', message: 'Those details are not valid' } });
      console.error(e);
      return reply(500, { error: { code: 'server', message: 'Server error' } });
    }
  };
}
