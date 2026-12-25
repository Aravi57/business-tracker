import pg from 'pg';
import { createApp } from './app.js';
// Refuses anything that is not Neon, so a stray DATABASE_URL can never be used by mistake.
export function connect(raw) {
  if (!raw) throw new Error('DATABASE_URL is not set. Run: neon env pull');
  const url = new URL(raw);
  if (!url.hostname.endsWith('.neon.tech')) throw new Error('DATABASE_URL is not a Neon address.');
  url.searchParams.set('sslmode', 'verify-full');
  const pool = new pg.Pool({ connectionString: url.href, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
  pool.on('error', (e) => console.error('Idle connection dropped:', e.message));
  return pool;
}
let app;
export const handle = (request) => {
  if (!app) { const pool = connect(process.env.DATABASE_URL); app = createApp({ query: (s, p) => pool.query(s, p), passwordHash: process.env.APP_PASSWORD_HASH, sessionSecret: process.env.SESSION_SECRET }); }
  return app(request);
};
