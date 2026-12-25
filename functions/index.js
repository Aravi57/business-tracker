// Entry point for the Neon Function. Neon supplies DATABASE_URL.
import { handle } from '../server/live.js';
export default { fetch: (request) => handle(request) };
