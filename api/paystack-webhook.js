'use strict';
const crypto = require('crypto');
const L = require('./_lib');

// Paystack calls this URL when a payment succeeds. Set it in Paystack: Settings > API Keys & Webhooks.
module.exports = async (req, res) => {
  try {
    if (req.method !== 'POST') return L.send(res, 405, { error: 'Method not allowed' });
    const key = L.env('PAYSTACK_SECRET_KEY');
    if (!key) throw L.httpErr(500, 'Payments are not configured');
    const raw = await L.readRaw(req); // do not touch req.body before this
    const sig = req.headers['x-paystack-signature'];
    const expected = crypto.createHmac('sha512', key).update(raw).digest('hex');
    if (!sig || !L.safeEq(sig, expected)) return L.send(res, 401, { error: 'Invalid signature' });
    let ev; try { ev = JSON.parse(raw); } catch (e) { throw L.httpErr(400, 'Invalid payload'); }
    if (ev.event === 'charge.success' && ev.data && ev.data.reference) {
      try { await L.confirmPayment(String(ev.data.reference), L.siteUrl(req)); }
      catch (e) { if (e.status !== 404) throw e; } // a payment that is not one of our orders
    }
    L.send(res, 200, { ok: true });
  } catch (e) { L.fail(res, e); }
};
