'use strict';
// Invoice storage in a JSON file, with atomic writes and serialized saves.
// Use ':memory:' as the path to keep everything in memory (tests, demos).
// For production volumes, swap this module for a database with the same methods.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

class InvoiceStore {
  constructor(file) {
    this.file = file;
    this.data = { nextNumber: 1, invoices: [] };
    this.queue = Promise.resolve();
    if (file !== ':memory:' && fs.existsSync(file)) {
      this.data = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  }

  _save() {
    if (this.file === ':memory:') return Promise.resolve();
    const snapshot = JSON.stringify(this.data, null, 2);
    // Chain writes so two requests never write the file at the same time.
    this.queue = this.queue.then(async () => {
      await fs.promises.mkdir(path.dirname(this.file), { recursive: true });
      const tmp = this.file + '.' + process.pid + '.tmp';
      await fs.promises.writeFile(tmp, snapshot);
      await fs.promises.rename(tmp, this.file);
    });
    return this.queue;
  }

  async create(invoice) {
    const number = 'INV-' + String(this.data.nextNumber++).padStart(6, '0');
    const record = Object.assign({ id: crypto.randomUUID(), number, createdAt: new Date().toISOString() }, invoice);
    this.data.invoices.push(record);
    await this._save();
    return record;
  }

  get(id) {
    return this.data.invoices.find(i => i.id === id || i.number === id) || null;
  }

  list({ limit = 20, offset = 0, q } = {}) {
    let items = this.data.invoices.slice().reverse();
    if (q) {
      const needle = String(q).toLowerCase();
      items = items.filter(i => [i.number, i.seller && i.seller.name, i.buyer && i.buyer.name].some(v => v && String(v).toLowerCase().includes(needle)));
    }
    return { total: items.length, limit, offset, items: items.slice(offset, offset + limit) };
  }

  async remove(id) {
    const before = this.data.invoices.length;
    this.data.invoices = this.data.invoices.filter(i => i.id !== id && i.number !== id);
    if (this.data.invoices.length === before) return false;
    await this._save();
    return true;
  }

  flush() { return this.queue; }
}

module.exports = { InvoiceStore };
