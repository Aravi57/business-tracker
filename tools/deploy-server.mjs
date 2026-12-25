// Publishes the server part to Neon and records its public address for the page.
import { spawnSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
const neon = (args) => {
  const r = spawnSync(`neon ${args}`, { shell: true, encoding: 'utf8' });
  if (r.status !== 0) { console.error(r.stdout, r.stderr); process.exit(1); }
  return r.stdout;
};
neon('functions deploy tracker --src functions/index.js');
const url = neon('functions get tracker -o json').match(/"invocation_url":\s*"(https:\/\/[^"]+)"/)?.[1];
if (!url) { console.error('Deployed, but Neon did not return its address.'); process.exit(1); }
const edit = (file, from, to) => { const s = readFileSync(file, 'utf8'); if (!from.test(s)) throw new Error(`${file} has changed; update it by hand.`); writeFileSync(file, s.replace(from, to)); };
edit('public/config.js', /API_URL = '[^']*'/, `API_URL = '${url}'`);
edit('public/index.html', /connect-src 'self'[^;]*;/, `connect-src 'self' ${new URL(url).origin};`);
console.log(`Server is live at ${url}\nCommit and push so the page uses it.`);
