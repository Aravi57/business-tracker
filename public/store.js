// All server calls. Every one is a POST to a single endpoint.
import { API_URL } from './config.js';
const API = ['localhost', '127.0.0.1'].includes(location.hostname) ? '/api/rpc' : API_URL;
async function call(op, args) {
  const res = await fetch(API, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ op, args }) });
  const body = await res.json().catch(() => ({}));
  if (res.ok) return body.data;
  throw Object.assign(new Error(body.error?.message ?? `Server error ${res.status}`), { code: body.error?.code ?? 'server' });
}
export const store = {
  entries: () => call('entries'),
  categories: () => call('categories'),
  bills: () => call('bills'),
  addBill: (bill, entries, products) => call('addBill', { bill, entries, products }),
  updateBill: (id, bill) => call('updateBill', { id, bill }),
  deleteBill: (id) => call('deleteBill', { id }),
  addToBill: (id, entries) => call('addToBill', { id, entries }),
  products: () => call('products'),
  moves: () => call('moves'),
  addProduct: (data) => call('addProduct', data),
  updateProduct: (id, data) => call('updateProduct', { id, ...data }),
  addPurchase: (data, products) => call('addPurchase', { data, products }),
  removeProduct: (id) => call('removeProduct', { id }),
  addMove: (data) => call('addMove', data),
  deleteMove: (id) => call('deleteMove', { id }),
  backup: () => call('backup'),
  restore: (file) => call('restore', { file }),
  advances: () => call('advances'),
  addAdvance: (data) => call('addAdvance', data),
  deleteAdvance: (id) => call('deleteAdvance', { id }),
  payments: () => call('payments'),
  addPayment: (data) => call('addPayment', data),
  removePayment: (batch, bill_id) => call('removePayment', { batch, bill_id }),
  labourers: () => call('labourers'),
  addLabourer: (name, salary) => call('addLabourer', { name, salary }),
  updateLabourer: (id, name, salary) => call('updateLabourer', { id, name, salary }),
  removeLabourer: (id) => call('removeLabourer', { id }),
  addEntry: (data) => call('addEntry', { data }),
  updateEntry: (id, data) => call('updateEntry', { id, data }),
  deleteEntry: (id) => call('deleteEntry', { id }),
  addCategories: (list) => call('addCategories', { list }),
  renameCategory: (id, name, gst_rate) => call('renameCategory', { id, name, gst_rate }),
  applyGst: (id) => call('applyGst', { id }),
  deleteCategory: (id) => call('deleteCategory', { id }),
};
