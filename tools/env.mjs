import { existsSync, readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
// .env must win here: this PC has a Windows-wide DATABASE_URL that belongs to another database.
if (existsSync('.env')) Object.assign(process.env, parseEnv(readFileSync('.env', 'utf8')));
if (!/@[^/?]+\.neon\.tech[/:?]/.test(process.env.DATABASE_URL ?? '')) delete process.env.DATABASE_URL;
