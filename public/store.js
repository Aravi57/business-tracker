// All server calls. Every one is a POST to a single endpoint on this same site.
let tell = () => {};
async function call(op, args) {
  const res = await fetch('/api/rpc', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, args }) });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body.data;
  if (body.error?.code === 'signed_out') tell(false);
  throw Object.assign(new Error(body.error?.message ?? `Server error ${res.status}`), { code: body.error?.code ?? 'server' });
}
export const store = {
  start: async (fn) => { tell = fn; fn(await call('session')); },
  signIn: async (password) => { await call('signIn', { password }); tell(true); },
  signOut: async () => { await call('signOut'); tell(false); },
  entries: () => call('entries'),
  categories: () => call('categories'),
  addEntry: (data) => call('addEntry', { data }),
  updateEntry: (id, data) => call('updateEntry', { id, data }),
  deleteEntry: (id) => call('deleteEntry', { id }),
  addCategories: (list) => call('addCategories', { list }),
  renameCategory: (id, name) => call('renameCategory', { id, name }),
  deleteCategory: (id) => call('deleteCategory', { id }),
};
