// Creates the tables in the linked Neon database. Safe to run again.
import './env.mjs';
import { readFileSync } from 'node:fs';
import { connect } from '../server/live.js';
try {
  const pool = connect(process.env.DATABASE_URL);
  await pool.query(readFileSync('db/schema.sql', 'utf8'));
  await pool.end();
  console.log('Connected to Neon. Tables are ready.');
} catch (e) { console.error(e.message); process.exitCode = 1; }
