'use strict';
const L = require('./_lib');

// Customer lookup: needs the order number AND the phone number used to order.
module.exports = async (req, res) => {
  try {
    if (req.method !== 'GET') return L.send(res, 405, { error: 'Method not allowed' });
    const u = new URL(req.url, 'http://x');
    const ref = L.clean(u.searchParams.get('ref'), 20).toUpperCase(), phone = L.normPhone(u.searchParams.get('phone'));
    if (!/^MQ-[A-Z0-9]{4,10}$/.test(ref)) throw L.httpErr(400, 'Please check the order number.');
    if (!phone) throw L.httpErr(400, 'Please enter the phone number you ordered with.');
    let o = await L.getOrder(ref);
    if (!o || o.phone !== phone) throw L.httpErr(404, 'We could not find an order with those details.');
    if (u.searchParams.get('verify') === '1' && o.payment_method === 'paystack' && o.payment_status === 'pending') {
      o = (await L.confirmPayment(ref, L.siteUrl(req))).order || o;
    }
    const rider = (o.status === 'out_for_delivery' || o.status === 'delivered') && o.rider_name ? { name: o.rider_name, phone: o.rider_phone } : null;
    L.send(res, 200, {
      ref: o.ref, name: o.name, status: o.status, payment_method: o.payment_method, payment_status: o.payment_status,
      items: o.items, subtotal: o.subtotal, delivery_fee: o.delivery_fee, total: o.total, address: o.address,
      created_at: o.created_at, paid_at: o.paid_at, rider, shop_phone: L.env('SHOP_PHONE')
    });
  } catch (e) { L.fail(res, e); }
};
