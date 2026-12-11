'use strict';
const crypto = require('crypto');
const CATALOG = require('./_catalog.json');
const env = (k, d = '') => process.env[k] || d;
const enc = encodeURIComponent;

function httpErr(status, message) { const e = new Error(message); e.status = status; return e; }
function send(res, code, obj) {
  res.statusCode = code;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store');
  res.end(JSON.stringify(obj));
}
function fail(res, e) {
  if (e && e.status && e.status < 500) return send(res, e.status, { error: e.message });
  console.error(e);
  return send(res, 500, { error: 'Something went wrong on our side. Please try again or call us.' });
}
async function readRaw(req) {
  const chunks = [];
  for await (const c of req) chunks.push(Buffer.from(c));
  return Buffer.concat(chunks).toString('utf8');
}
async function readJson(req) {
  if (req.body && typeof req.body === 'object') return req.body;
  const raw = await readRaw(req);
  if (raw.length > 20000) throw httpErr(413, 'Request too large');
  try { return JSON.parse(raw || '{}'); } catch (e) { throw httpErr(400, 'Invalid request'); }
}
const clean = (s, max) => String(s == null ? '' : s).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '\u20B5' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const ascii = s => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\u2018\u2019]/g, "'").replace(/[^\x20-\x7E\n]/g, '');
const short = a => (a.length > 40 ? a.slice(0, 37) + '...' : a);

function normPhone(p) {
  const d = String(p || '').replace(/\D/g, '');
  if (d.startsWith('233') && d.length === 12) return d;
  if (d.length === 10 && d[0] === '0') return '233' + d.slice(1);
  if (d.length === 9) return '233' + d;
  return null;
}
const localPhone = p => { p = String(p || ''); return p.startsWith('233') ? '0' + p.slice(3) : p; };
function siteUrl(req) {
  const s = env('SITE_URL').replace(/\/$/, '');
  if (s) return s;
  return req && req.headers && req.headers.host ? 'https://' + req.headers.host : '';
}
function newRef() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let r = 'MQ-';
  for (let i = 0; i < 6; i++) r += A[crypto.randomInt(A.length)];
  return r;
}
function safeEq(a, b) {
  const x = Buffer.from(String(a)), y = Buffer.from(String(b));
  return x.length === y.length && crypto.timingSafeEqual(x, y);
}

// ---------- database (Supabase REST, server key only) ----------
async function db(method, path, body, prefer) {
  const base = env('SUPABASE_URL').replace(/\/$/, ''), key = env('SUPABASE_SERVICE_ROLE_KEY');
  if (!base || !key) throw httpErr(500, 'Database is not configured');
  const r = await fetch(base + '/rest/v1/' + path, {
    method,
    headers: { apikey: key, Authorization: 'Bearer ' + key, 'Content-Type': 'application/json', Prefer: prefer || 'return=representation' },
    body: body ? JSON.stringify(body) : undefined
  });
  const t = await r.text();
  if (!r.ok) { const e = httpErr(502, 'Database error: ' + t.slice(0, 200)); e.dbConflict = /23505/.test(t); throw e; }
  return t ? JSON.parse(t) : null;
}
async function getOrder(ref) {
  const rows = await db('GET', 'orders?ref=eq.' + enc(ref) + '&select=*');
  return rows && rows[0] ? rows[0] : null;
}

// ---------- Paystack ----------
async function paystack(path, opts) {
  const key = env('PAYSTACK_SECRET_KEY');
  if (!key) throw httpErr(500, 'Payments are not configured');
  const r = await fetch('https://api.paystack.co' + path, Object.assign({}, opts, { headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' } }));
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.status) throw httpErr(502, 'Payment provider error: ' + (j.message || r.status));
  return j.data;
}
async function paystackVerify(ref) {
  try { return await paystack('/transaction/verify/' + enc(ref)); } catch (e) { return null; }
}

// ---------- messages ----------
async function sendSms(to, message) {
  const key = env('SMS_API_KEY');
  if (!key || !to) return { ok: false, detail: 'SMS not configured' };
  try {
    if (env('SMS_PROVIDER', 'arkesel') === 'arkesel') {
      const r = await fetch('https://sms.arkesel.com/api/v2/sms/send', {
        method: 'POST', headers: { 'api-key': key, 'Content-Type': 'application/json' },
        body: JSON.stringify({ sender: env('SMS_SENDER_ID', 'Moschinos'), message, recipients: [to] })
      });
      return { ok: r.ok, detail: (await r.text()).slice(0, 200) };
    }
    return { ok: false, detail: 'Unknown SMS provider' };
  } catch (e) { return { ok: false, detail: String(e.message || e) }; }
}
async function sendEmail(to, subject, html) {
  const key = env('RESEND_API_KEY');
  if (!key || !to) return { ok: false, detail: 'Email not configured' };
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', headers: { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: env('EMAIL_FROM'), to: [to], subject, html })
    });
    return { ok: r.ok, detail: (await r.text()).slice(0, 200) };
  } catch (e) { return { ok: false, detail: String(e.message || e) }; }
}
async function logMsg(ref, channel, kind, to, r) {
  try { await db('POST', 'order_messages', { order_ref: ref, channel, kind, recipient: String(to || ''), ok: !!r.ok, detail: String(r.detail || '').slice(0, 300) }, 'return=minimal'); }
  catch (e) { console.error('message log failed', e.message); }
}
function build(kind, o, site) {
  const shop = env('SHOP_NAME', "Moschino's"), phone = env('SHOP_PHONE');
  const t = 'GHS ' + Number(o.total).toFixed(2), link = site + '/order.html?ref=' + o.ref;
  const M = {
    paid: { sms: `${shop}: Payment received. Order ${o.ref} is confirmed (${t}). We will deliver to ${short(o.address)}. Track: ${link}`, subject: `Payment received - order ${o.ref}`, head: 'Payment received', body: 'Thank you! Your order is confirmed and we are getting it ready. A courier will deliver it to you.' },
    cod_received: { sms: `${shop}: Order ${o.ref} received (${t}, pay on delivery). We will call you to confirm. ${link}`, subject: `Order ${o.ref} received`, head: 'Order received', body: 'Thank you! We will call you to confirm your order, then hand it to our courier. You pay on delivery.' },
    cod_confirmed: { sms: `${shop}: Order ${o.ref} is confirmed. Please pay ${t} on delivery. ${link}`, subject: `Order ${o.ref} confirmed`, head: 'Order confirmed', body: 'Your order is confirmed and we are getting it ready. You pay on delivery.' },
    out_for_delivery: { sms: `${shop}: Order ${o.ref} is on the way. Rider: ${o.rider_name}, ${localPhone(o.rider_phone)}. Please have your ID ready (18+ only).`, subject: `Order ${o.ref} is on the way`, head: 'Your order is on the way', body: 'Our rider is bringing your order. Please have a valid ID ready, alcohol can only be handed to adults aged 18 and over.' },
    delivered: { sms: `${shop}: Order ${o.ref} delivered. Thank you! Tell us how it went: ${site}/#reviews`, subject: `Order ${o.ref} delivered`, head: 'Delivered', body: 'Your order has been delivered. Thank you for shopping with us. Please drink responsibly.' },
    cancelled: { sms: `${shop}: Order ${o.ref} was cancelled. If you paid online, the refund goes back to your original payment method (5-10 working days). Questions: ${phone}`, subject: `Order ${o.ref} cancelled`, head: 'Order cancelled', body: 'Your order was cancelled. If you paid online, the refund goes back to your original payment method within 5 to 10 working days.' }
  };
  return M[kind];
}
function emailHtml(m, o, site) {
  const rows = (o.items || []).map(i => `<tr><td style="padding:6px 0">${esc(i.qty)} &times; ${esc(i.name)}</td><td style="padding:6px 0;text-align:right">${money(i.qty * i.price)}</td></tr>`).join('');
  const rider = o.status === 'out_for_delivery' && o.rider_name ? `<p><b>Your rider:</b> ${esc(o.rider_name)} &middot; <a href="tel:${esc(o.rider_phone)}">${esc(localPhone(o.rider_phone))}</a></p>` : '';
  return `<div style="font-family:Arial,sans-serif;max-width:560px;margin:auto;color:#161616"><h2 style="margin:0 0 8px">${esc(m.head)}</h2><p>${esc(m.body)}</p><p><b>Order ${esc(o.ref)}</b></p>${rider}<table style="width:100%;border-collapse:collapse;border-top:1px solid #ddd;border-bottom:1px solid #ddd">${rows}<tr><td style="padding:6px 0;color:#666">Delivery</td><td style="text-align:right;color:#666">${money(o.delivery_fee || 0)}</td></tr><tr><td style="padding:6px 0"><b>Total</b></td><td style="text-align:right"><b>${money(o.total)}</b></td></tr></table><p>Delivery address: ${esc(o.address)}</p><p><a href="${esc(site)}/order.html?ref=${esc(o.ref)}" style="background:#161616;color:#fff;padding:12px 18px;text-decoration:none;border-radius:8px;display:inline-block">View order status</a></p><p style="color:#666;font-size:12px">Questions? Call or WhatsApp ${esc(env('SHOP_PHONE'))}. You must be 18 or older to buy alcohol. Please drink responsibly.</p></div>`;
}
async function notify(o, kind, site) {
  try {
    const m = build(kind, o, site), to = normPhone(o.phone);
    await logMsg(o.ref, 'sms', kind, to, await sendSms(to, ascii(m.sms)));
    if (o.email) await logMsg(o.ref, 'email', kind, o.email, await sendEmail(o.email, m.subject, emailHtml(m, o, site)));
  } catch (e) { console.error('notify failed', e.message); }
}
async function notifyOwner(o, site) {
  try {
    const how = o.payment_status === 'paid' ? 'PAID online' : 'PAY ON DELIVERY';
    const sms = ascii(`New order ${o.ref}: ${(o.items || []).reduce((s, i) => s + i.qty, 0)} items, GHS ${Number(o.total).toFixed(2)}, ${how}. ${o.name} ${localPhone(o.phone)}`);
    const op = normPhone(env('OWNER_PHONE'));
    if (op) await logMsg(o.ref, 'sms', 'owner_new', op, await sendSms(op, sms));
    const oe = env('OWNER_EMAIL');
    if (oe) await logMsg(o.ref, 'email', 'owner_new', oe, await sendEmail(oe, `New order ${o.ref} (${how})`, emailHtml({ head: 'New order ' + o.ref, body: `${how}. Customer: ${o.name}, ${localPhone(o.phone)}. Manage it at ${site}/admin.html` }, o, site)));
  } catch (e) { console.error('owner notify failed', e.message); }
}

// ---------- payment confirmation (used by webhook and by the order page) ----------
async function confirmPayment(ref, site) {
  const o = await getOrder(ref);
  if (!o) throw httpErr(404, 'Order not found');
  if (o.payment_status === 'paid' || o.payment_method !== 'paystack') return { order: o, changed: false };
  const v = await paystackVerify(ref);
  if (!v || v.status !== 'success') return { order: o, changed: false, gateway: v ? v.status : 'unknown' };
  if (v.currency !== 'GHS' || Number(v.amount) !== Math.round(Number(o.total) * 100)) {
    await db('PATCH', 'orders?ref=eq.' + enc(ref), { payment_status: 'mismatch' });
    throw httpErr(409, 'Payment amount does not match the order');
  }
  const now = new Date().toISOString();
  const upd = await db('PATCH', 'orders?ref=eq.' + enc(ref) + '&payment_status=neq.paid',
    { payment_status: 'paid', status: o.status === 'new' ? 'confirmed' : o.status, paid_at: now, status_updated_at: now, paystack_transaction_id: String(v.id) });
  if (upd && upd.length) { await notify(upd[0], 'paid', site); await notifyOwner(upd[0], site); return { order: upd[0], changed: true }; }
  return { order: await getOrder(ref), changed: false };
}

module.exports = { CATALOG, env, enc, httpErr, send, fail, readRaw, readJson, clean, esc, money, ascii, normPhone, localPhone, siteUrl, newRef, safeEq, db, getOrder, paystack, paystackVerify, sendSms, sendEmail, notify, notifyOwner, confirmPayment };
