'use strict';
const L = require('./_lib');

module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return L.send(res, 405, { error: 'Method not allowed' });
    const b = await L.readJson(req);
    if (b.hp) return L.send(res, 200, { ref: 'MQ-000000' }); // spam trap: pretend success
    const site = L.siteUrl(req);
    const name = L.clean(b.name, 80), address = L.clean(b.address, 300), notes = L.clean(b.notes, 300), email = L.clean(b.email, 120).toLowerCase();
    const phone = L.normPhone(b.phone);
    if (name.length < 2) throw L.httpErr(400, 'Please enter your name.');
    if (!phone) throw L.httpErr(400, 'Please enter a valid Ghana phone number, for example 024 000 0000.');
    if (address.length < 5) throw L.httpErr(400, 'Please enter your delivery address.');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw L.httpErr(400, 'Please enter a valid email address or leave it blank.');
    if (b.age !== true) throw L.httpErr(400, 'You must be 18 or older to order.');
    if (!Array.isArray(b.items) || !b.items.length || b.items.length > 30) throw L.httpErr(400, 'Your cart is empty.');
    const pay = b.pay === 'pod' ? 'cod' : 'paystack';

    const lines = new Map();
    for (const it of b.items) {
      const n = L.clean(it && it.name, 80), q = parseInt(it && it.qty, 10);
      if (!Object.prototype.hasOwnProperty.call(L.CATALOG, n)) throw L.httpErr(400, 'One of the items is no longer available: ' + n);
      if (!(q >= 1 && q <= 24)) throw L.httpErr(400, 'Invalid quantity.');
      lines.set(n, Math.min(24, (lines.get(n) || 0) + q));
    }
    const items = [...lines].map(([n, q]) => ({ name: n, qty: q, price: L.CATALOG[n] }));
    const subtotal = items.reduce((s, i) => s + i.qty * i.price, 0);
    const fee = Number(L.env('DELIVERY_FEE', '0')) || 0, total = subtotal + fee;

    // Paystack always needs an email. Without a real one, use the shop's own inbox (plus-addressing).
    const base = L.env('FALLBACK_EMAIL');
    const payEmail = email || (base && base.includes('@') ? base.replace('@', '+' + phone + '@') : '');
    if (pay === 'paystack' && !payEmail) throw L.httpErr(400, 'Please enter an email address to pay online.');

    const since = new Date(Date.now() - 3600e3).toISOString();
    const recent = await L.db('GET', 'orders?phone=eq.' + L.enc(phone) + '&created_at=gte.' + L.enc(since) + '&select=ref');
    if (recent && recent.length >= 5) throw L.httpErr(429, 'Too many orders from this number. Please call us.');

    let order = null;
    for (let i = 0; i < 3 && !order; i++) {
      try {
        const rows = await L.db('POST', 'orders', {
          ref: L.newRef(), name, phone, email: email || null, address, notes: notes || null, items,
          subtotal, delivery_fee: fee, total, payment_method: pay, payment_status: pay === 'cod' ? 'cod' : 'pending', status: 'new', age_confirmed: true
        });
        order = rows[0];
      } catch (e) { if (!e.dbConflict) throw e; }
    }
    if (!order) throw L.httpErr(500, 'Could not create the order');

    if (pay === 'cod') {
      await L.notify(order, 'cod_received', site);
      await L.notifyOwner(order, site);
      return L.send(res, 200, { ref: order.ref, payment: 'cod' });
    }
    try {
      const init = await L.paystack('/transaction/initialize', {
        method: 'POST',
        body: JSON.stringify({ email: payEmail, amount: Math.round(total * 100), currency: 'GHS', reference: order.ref, callback_url: site + '/order.html', metadata: { ref: order.ref, name, phone } })
      });
      return L.send(res, 200, { ref: order.ref, payment: 'paystack', authorization_url: init.authorization_url });
    } catch (e) {
      await L.db('PATCH', 'orders?ref=eq.' + L.enc(order.ref), { payment_status: 'failed' }).catch(() => {});
      throw e;
    }
  } catch (e) { L.fail(res, e); }
};
