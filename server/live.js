import pg from 'pg';
import { createApp } from './app.js';
export function connect(raw) {
  if (!raw) throw new Error('DATABASE_URL is not set to a Neon address. Run: neon env pull --file .env -s postgres');
  const url = new URL(raw);
  if (url.hostname.endsWith('.neon.tech')) url.searchParams.set('sslmode', 'verify-full');
  const pool = new pg.Pool({ connectionString: url.href, max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 15000 });
  pool.on('error', (e) => console.error('Idle connection dropped:', e.message));
  return pool;
}
let app;
export const handle = (request, origins = ['https://aravi57.github.io']) => {
  if (!app) { const pool = connect(process.env.DATABASE_URL); app = createApp({ query: (s, p) => pool.query(s, p), origins }); }
  return app(request);
};
