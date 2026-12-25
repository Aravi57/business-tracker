// Creates the tables and saves your site password to .env. Typing is hidden.
import './env.mjs';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import { Writable } from 'node:stream';
import { hashPassword } from '../server/password.js';
import { connect } from '../server/live.js';

const save = (values) => {
  const keep = (existsSync('.env') ? readFileSync('.env', 'utf8') : '').split(/\r?\n/).filter((l) => l && !Object.keys(values).some((k) => l.startsWith(`${k}=`)));
  writeFileSync('.env', [...keep, ...Object.entries(values).map(([k, v]) => `${k}=${v}`), ''].join('\n'));
};
try {
  const pool = connect(process.env.DATABASE_URL);
  await pool.query(readFileSync('db/schema.sql', 'utf8'));
  await pool.end();
  console.log('Connected to Neon. Tables are ready.');
  if (!process.argv.includes('--tables')) {
    if (!process.stdin.isTTY) throw new Error('Run this in a terminal to choose a password.');
    const rl = createInterface({ input: process.stdin, output: new Writable({ write: (_c, _e, done) => done() }), terminal: true });
    const ask = (q) => new Promise((r) => { process.stdout.write(q); rl.question('', (a) => { process.stdout.write('\n'); r(a); }); });
    try {
      const password = await ask('Choose a password for the site, 12 characters or more (hidden): ');
      if (password.length < 12 || password.length > 200) throw new Error('The password must be 12 to 200 characters. It was not saved.');
      if (password !== await ask('Type it again: ')) throw new Error('The two passwords differ. Nothing was saved.');
      save({ APP_PASSWORD_HASH: await hashPassword(password), SESSION_SECRET: randomBytes(32).toString('hex') });
      console.log('Password saved. Start the site with: npm run dev');
    } finally { rl.close(); }
  }
} catch (e) { console.error(e.message); process.exitCode = 1; }
