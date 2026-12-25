# Business tracker

Private income and expense tracker for one owner. Plain HTML, CSS and JavaScript, a small server endpoint, and a Neon Postgres database.

```
npm install
neon env pull --file .env -s postgres   # database address, from the linked Neon project
npm run setup        # creates the tables and asks for a site password
npm run dev          # http://localhost:8795, real data
npm run dev:sample   # http://localhost:8796, sample data, any password
npm test             # sums, plus the server against an in-memory Postgres
```

- `public/` is the site: `calc.js` has the sums, `store.js` the server calls, `app.js` the screens.
- `server/app.js` handles sign-in and data; `api/rpc.js` exposes it on Vercel. Tables are in `db/schema.sql`.
- To host on Vercel, add `DATABASE_URL`, `APP_PASSWORD_HASH` and `SESSION_SECRET` from `.env` as environment variables there.
- To change the password, run `npm run setup` again and update the host. Every device is signed out.
- Profit counts every entry by date, settled or not. The financial year runs April to March.
