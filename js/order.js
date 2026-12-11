(function () {
  var $ = function (i) { return document.getElementById(i); };
  var box = $('box'), q = new URLSearchParams(location.search);
  var ref = (q.get('ref') || q.get('reference') || q.get('trxref') || '').toUpperCase();
  var phone = '', tries = 0, timer = null;
  var STEPS = ['Order confirmed', 'Being prepared', 'Out for delivery', 'Delivered'];
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '\u20B5' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function local(p) { p = String(p || ''); return p.indexOf('233') === 0 ? '0' + p.slice(3) : p; }
  try { var last = JSON.parse(localStorage.getItem('mq2_last') || '{}'); if (last.ref === ref) phone = last.phone || ''; } catch (e) {}

  function lookupForm(msg) {
    box.innerHTML = '<div class="big wait">🔎</div><h1 class="sf">Find your order</h1><p class="sub">Enter your order number and the phone number you ordered with.</p>' +
      '<div class="lk"><div><label>Order number</label><input id="lr" value="' + esc(ref) + '" placeholder="MQ-ABC123"></div><div><label>Phone number</label><input id="lp" inputmode="tel" autocomplete="tel" placeholder="024 000 0000"></div><button class="btn" id="lg">Find my order</button><p class="err" id="le">' + esc(msg || '') + '</p></div>';
    $('lg').onclick = function () { ref = $('lr').value.trim().toUpperCase(); phone = $('lp').value.trim(); if (!ref || !phone) { $('le').textContent = 'Please fill in both fields.'; return; } tries = 0; load(true); };
  }
  function stepIndex(o) { return { new: 0, confirmed: 1, preparing: 2, out_for_delivery: 3, delivered: 4 }[o.status]; }
  function render(o) {
    var paid = o.payment_status === 'paid', cod = o.payment_method === 'cod';
    if (o.status === 'cancelled') {
      box.innerHTML = '<div class="big bad">✕</div><h1 class="sf">Order cancelled</h1><p class="sub">Order ' + esc(o.ref) + ' was cancelled. If you paid online, the refund goes back to your original payment method within 5 to 10 working days.</p>' + contact(o);
      return;
    }
    if (!paid && !cod) { waiting(o); return; }
    var head = paid ? 'Payment received' : 'Order received';
    var sub = paid ? 'Thank you, ' + esc(o.name.split(' ')[0]) + '! Your order is confirmed. A courier will deliver it to you.' : 'Thank you, ' + esc(o.name.split(' ')[0]) + '! We will call you to confirm, then hand your order to a courier. You pay on delivery.';
    var cur = stepIndex(o), tl = STEPS.map(function (s, i) {
      var reached = cur >= i + 1, isNow = cur === i + 1 && cur < 4, cls = isNow ? 'now' : reached ? 'done' : '';
      return '<li class="' + cls + '"><span class="d">' + (cls === 'done' ? '\u2713' : '') + '</span><span>' + s + '</span></li>';
    }).join('');
    if (cod && o.status === 'new') tl = '<li class="now"><span class="d"></span><span>Waiting for our call to confirm</span></li>' + tl;
    var rider = o.rider && o.status === 'out_for_delivery' ? '<div class="rider"><b>Your rider:</b> ' + esc(o.rider.name) + '<br>Call <a href="tel:+' + esc(o.rider.phone) + '">' + esc(local(o.rider.phone)) + '</a>. Please have a valid ID ready. Alcohol can only be handed to adults aged 18 and over.</div>' : '';
    var lines = (o.items || []).map(function (i) { return '<div class="l"><span>' + esc(i.qty) + ' × ' + esc(i.name) + '</span><span>' + money(i.qty * i.price) + '</span></div>'; }).join('') +
      '<div class="l"><span>Delivery</span><span>' + money(o.delivery_fee || 0) + '</span></div><div class="l t"><span>' + (cod ? 'Total to pay on delivery' : 'Total paid') + '</span><span>' + money(o.total) + '</span></div>';
    box.innerHTML = '<div class="big">✓</div><h1 class="sf">' + (o.status === 'delivered' ? 'Delivered' : head) + '</h1><p class="sub">' + (o.status === 'delivered' ? 'Your order has been delivered. Enjoy, and please drink responsibly.' : sub) + '</p>' +
      '<div class="refbox"><span class="cap">Order number</span><br><b>' + esc(o.ref) + '</b></div>' + rider + '<ul class="tl">' + tl + '</ul>' +
      '<div class="lines">' + lines + '</div><p style="margin:16px 0 0;color:#4a5568"><b>Delivery address:</b> ' + esc(o.address) + '</p>' +
      (o.status === 'delivered' ? '<div class="acts"><a class="btn" href="index.html#reviews">Leave a review</a></div>' : '') + contact(o);
  }
  function contact(o) {
    var p = o.shop_phone || '';
    return '<div class="acts"><a class="btn alt" href="index.html">Continue shopping</a>' + (p ? '<a class="btn alt" href="tel:' + esc(p.replace(/\s/g, '')) + '">Call ' + esc(p) + '</a>' : '') + '</div>';
  }
  function waiting(o) {
    if (tries > 30) {
      box.innerHTML = '<div class="big wait">⏳</div><h1 class="sf">Still waiting for your payment</h1><p class="sub">We have not received confirmation yet. If money left your account, please do not pay again. Call us with order number <b>' + esc(o.ref) + '</b> and we will sort it out.</p>' + contact(o) + '<div class="acts"><button class="btn" id="rt">Check again</button></div>';
      $('rt').onclick = function () { tries = 0; load(false); };
      return;
    }
    box.innerHTML = '<div class="big wait">⏳</div><h1 class="sf">Confirming your payment…</h1><p class="sub">This usually takes a few seconds. Please keep this page open.</p><div class="refbox"><span class="cap">Order number</span><br><b>' + esc(o.ref) + '</b></div>';
  }
  function load(first) {
    clearTimeout(timer);
    if (!ref) return lookupForm();
    if (!phone) return lookupForm();
    fetch('/api/order-status?verify=1&ref=' + encodeURIComponent(ref) + '&phone=' + encodeURIComponent(phone), { cache: 'no-store' })
      .then(function (r) { return r.json().then(function (j) { return { ok: r.ok, j: j }; }); })
      .then(function (x) {
        if (!x.ok) { if (first || tries === 0) return lookupForm(x.j && x.j.error); throw new Error(); }
        try { localStorage.setItem('mq2_last', JSON.stringify({ ref: x.j.ref, phone: phone })); } catch (e) {}
        if (x.j.payment_status === 'paid' || x.j.payment_method === 'cod') { try { localStorage.removeItem('mq2_cart'); } catch (e) {} }
        render(x.j);
        tries++;
        var pending = x.j.payment_method === 'paystack' && x.j.payment_status === 'pending';
        var active = x.j.status !== 'delivered' && x.j.status !== 'cancelled';
        if ((pending && tries <= 30) || (!pending && active)) timer = setTimeout(function () { load(false); }, pending ? 4000 : 20000);
      })
      .catch(function () { timer = setTimeout(function () { load(false); }, 8000); });
  }
  load(true);
})();
