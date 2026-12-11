'use strict';
const crypto = require('crypto');
const L = require('./_lib');

const ACTIONS = {
  confirm: { from: ['new'], to: 'confirmed', msg: 'cod_confirmed' },
  preparing: { from: ['new', 'confirmed'], to: 'preparing', msg: null },
  out_for_delivery: { from: ['new', 'confirmed', 'preparing'], to: 'out_for_delivery', msg: 'out_for_delivery' },
  delivered: { from: ['out_for_delivery'], to: 'delivered', msg: 'delivered' },
  cancel: { from: ['new', 'confirmed', 'preparing', 'out_for_delivery'], to: 'cancelled', msg: 'cancelled' }
};
const sha = s => crypto.createHash('sha256').update(String(s)).digest();
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function authed(req) {
  const pw = L.env('ADMIN_PASSWORD');
  if (pw.length < 12) throw L.httpErr(500, 'ADMIN_PASSWORD must be set (at least 12 characters)');
  const given = String(req.headers.authorization || '').replace(/^Bearer /, '');
  if (!crypto.timingSafeEqual(sha(given), sha(pw))) { await sleep(500); throw L.httpErr(401, 'Wrong password'); }
}

module.exports = async (req, res) => {
  try {
    await authed(req);
    const site = L.siteUrl(req);
    if (req.method === 'GET') {
      const u = new URL(req.url, 'http://x');
      if (u.searchParams.get('check') === '1') {
        const has = k => !!L.env(k);
        return L.send(res, 200, { checks: { Database: has('SUPABASE_URL') && has('SUPABASE_SERVICE_ROLE_KEY'), 'Paystack key': has('PAYSTACK_SECRET_KEY'), 'SMS key': has('SMS_API_KEY'), 'Email key': has('RESEND_API_KEY') && has('EMAIL_FROM'), 'Site address': has('SITE_URL'), 'Shop phone': has('SHOP_PHONE'), 'Owner alerts': has('OWNER_PHONE') || has('OWNER_EMAIL') } });
      }
      const rows = await L.db('GET', 'orders?select=*&order=created_at.desc&limit=200');
      return L.send(res, 200, { orders: rows || [] });
    }
    if (req.method !== 'POST') throw L.httpErr(405, 'Method not allowed');
    const b = await L.readJson(req);
    const ref = L.clean(b.ref, 20).toUpperCase(), a = ACTIONS[b.action];
    if (!a) throw L.httpErr(400, 'Unknown action');
    const o = await L.getOrder(ref);
    if (!o) throw L.httpErr(404, 'Order not found');
    if (!a.from.includes(o.status)) throw L.httpErr(409, 'This order is already ' + o.status.replace(/_/g, ' '));
    if (o.payment_method === 'paystack' && o.payment_status !== 'paid' && b.action !== 'cancel') throw L.httpErr(409, 'Payment has not been confirmed yet');
    const now = new Date().toISOString(), patch = { status: a.to, status_updated_at: now };
    if (b.action === 'out_for_delivery') {
      const rn = L.clean(b.rider_name, 60), rp = L.normPhone(b.rider_phone);
      if (rn.length < 2 || !rp) throw L.httpErr(400, "Please enter the rider's name and a valid phone number.");
      patch.rider_name = rn; patch.rider_phone = rp;
    }
    if (b.action === 'delivered' && o.payment_method === 'cod') { patch.payment_status = 'paid'; patch.paid_at = now; }
    const upd = await L.db('PATCH', 'orders?ref=eq.' + L.enc(ref) + '&status=eq.' + L.enc(o.status), patch);
    if (!upd || !upd.length) throw L.httpErr(409, 'This order was just changed by someone else. Refresh and try again.');
    if (a.msg) await L.notify(upd[0], a.msg, site);
    L.send(res, 200, { order: upd[0] });
  } catch (e) { L.fail(res, e); }
};
