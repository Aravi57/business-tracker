import { randomBytes, scrypt as cb, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
const scrypt = promisify(cb), OPTS = { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };
export async function hashPassword(password) {
  const salt = randomBytes(16);
  return `${salt.toString('hex')}.${(await scrypt(password, salt, 32, OPTS)).toString('hex')}`;
}
export async function checkPassword(password, stored) {
  const [salt, hash] = stored.split('.').map((h) => Buffer.from(h, 'hex'));
  return timingSafeEqual(await scrypt(password, salt, 32, OPTS), hash);
}
