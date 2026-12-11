(function () {
  var app = document.getElementById('app'), tok = '', tab = 'active', orders = [], timer = null, checks = null;
  try { tok = sessionStorage.getItem('mq_admin') || ''; } catch (e) {}
  function esc(s) { return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]; }); }
  function money(n) { return '\u20B5' + Number(n).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 }); }
  function local(p) { p = String(p || ''); return p.indexOf('233') === 0 ? '0' + p.slice(3) : p; }
  function api(path, opt) {
    opt = opt || {}; opt.headers = { Authorization: 'Bearer ' + tok, 'Content-Type': 'application/json' };
    return fetch(path, opt).then(function (r) { return r.json().then(function (j) { if (!r.ok) { var e = new Error(j.error || 'Error'); e.status = r.status; throw e; } return j; }); });
  }
  function login(msg) {
    clearTimeout(timer);
    app.innerHTML = '<div class="login"><h1 class="sf">Order manager</h1><p class="sub" style="color:#4a5568">Staff only. Enter the admin password.</p><input id="pw" type="password" autocomplete="current-password" placeholder="Password"><p class="warn" id="lm">' + esc(msg || '') + '</p><button class="btn blk" id="lb" style="margin-top:8px">Sign in</button></div>';
    document.getElementById('lb').onclick = function () { tok = document.getElementById('pw').value; try { sessionStorage.setItem('mq_admin', tok); } catch (e) {} load(true); };
    document.getElementById('pw').onkeydown = function (e) { if (e.key === 'Enter') document.getElementById('lb').click(); };
  }
  function load(first) {
    clearTimeout(timer);
    Promise.all([api('/api/admin-orders'), checks ? Promise.resolve(checks) : api('/api/admin-orders?check=1')]).then(function (r) {
      orders = r[0].orders; checks = r[1]; if (!document.activeElement || document.activeElement.tagName !== 'INPUT') draw(); timer = setTimeout(function () { load(false); }, 30000);
    }).catch(function (e) { if (e.status === 401 || first) login(e.status === 401 ? 'Wrong password.' : e.message); else timer = setTimeout(function () { load(false); }, 30000); });
  }
  function badge(c, t) { return '<span class="badge b-' + esc(c) + '">' + esc(t || c).replace(/_/g, ' ') + '</span>'; }
  function visible(o) {
    if (tab === 'active') return ['new', 'confirmed', 'preparing', 'out_for_delivery'].indexOf(o.status) > -1 && !(o.payment_method === 'paystack' && o.payment_status !== 'paid');
    if (tab === 'unpaid') return o.payment_method === 'paystack' && o.payment_status !== 'paid' && o.status !== 'cancelled';
    if (tab === 'done') return o.status === 'delivered';
    if (tab === 'cancelled') return o.status === 'cancelled';
    return true;
  }
  function card(o) {
    var items = (o.items || []).map(function (i) { return esc(i.qty) + ' × ' + esc(i.name); }).join(', ');
    var paidOk = o.payment_method === 'cod' || o.payment_status === 'paid', btn = '';
    function b(a, t, cls) { return '<button class="btn ' + (cls || '') + '" data-a="' + a + '" data-r="' + esc(o.ref) + '">' + t + '</button>'; }
    if (o.status === 'new' && o.payment_method === 'cod') btn += b('confirm', 'Confirm after calling');
    if (paidOk && (o.status === 'new' || o.status === 'confirmed')) btn += b('preparing', 'Start preparing', 'alt');
    var riderForm = '';
    if (paidOk && ['new', 'confirmed', 'preparing'].indexOf(o.status) > -1) {
      var lr = {}; try { lr = JSON.parse(localStorage.getItem('mq_rider') || '{}'); } catch (e) {}
      riderForm = '<div class="riderf"><div><label>Rider name</label><input id="rn-' + esc(o.ref) + '" value="' + esc(lr.n || '') + '"></div><div><label>Rider phone</label><input id="rp-' + esc(o.ref) + '" inputmode="tel" value="' + esc(lr.p || '') + '"></div></div>';
      btn += b('out_for_delivery', 'Out for delivery (sends SMS)');
    }
    if (o.status === 'out_for_delivery') btn += b('delivered', 'Mark delivered (sends SMS)');
    if (['delivered', 'cancelled'].indexOf(o.status) < 0) btn += b('cancel', 'Cancel order', 'alt');
    var unpaid = o.payment_method === 'paystack' && o.payment_status !== 'paid' ? '<p class="warn">Online payment not confirmed yet. Do not release this order.</p>' : '';
    var rider = o.rider_name ? '<div class="meta">Rider: ' + esc(o.rider_name) + ', ' + esc(local(o.rider_phone)) + '</div>' : '';
    return '<div class="oc2"><div class="row2"><h3>' + esc(o.ref) + ' · ' + money(o.total) + '</h3><div>' + badge(o.status) + ' ' + badge(o.payment_status, o.payment_method === 'cod' && o.payment_status === 'cod' ? 'pay on delivery' : o.payment_status) + '</div></div>' +
      '<div class="meta">' + esc(new Date(o.created_at).toLocaleString()) + '</div><div class="it">' + items + '</div>' +
      '<div class="meta"><b>' + esc(o.name) + '</b> · <a href="tel:+' + esc(o.phone) + '" style="text-decoration:underline">' + esc(local(o.phone)) + '</a> · <a href="https://wa.me/' + esc(o.phone) + '" target="_blank" rel="noopener" style="text-decoration:underline">WhatsApp</a></div>' +
      '<div class="meta">' + esc(o.address) + (o.notes ? '<br><i>Note: ' + esc(o.notes) + '</i>' : '') + '</div>' + rider + unpaid + riderForm +
      '<div class="acts2">' + btn + '</div><p class="warn" id="er-' + esc(o.ref) + '"></p></div>';
  }
  function draw() {
    var counts = { active: 0, unpaid: 0 }; var t = tab;
    ['active', 'unpaid'].forEach(function (k) { tab = k; counts[k] = orders.filter(visible).length; }); tab = t;
    var list = orders.filter(visible);
    var chk = checks ? '<div class="chk">' + Object.keys(checks.checks).map(function (k) { return '<span class="' + (checks.checks[k] ? 'ok' : 'no') + '">' + (checks.checks[k] ? '✓ ' : '✕ ') + esc(k) + '</span>'; }).join('') + '</div>' : '';
    app.innerHTML = '<div class="top"><h1 class="sf">Order manager</h1><div><button class="btn alt" id="rf">Refresh</button> <button class="btn alt" id="lo">Sign out</button></div></div>' + chk +
      '<div class="tabs2">' + [['active', 'To do (' + counts.active + ')'], ['unpaid', 'Awaiting payment (' + counts.unpaid + ')'], ['done', 'Delivered'], ['cancelled', 'Cancelled'], ['all', 'All']].map(function (x) { return '<button class="chip' + (tab === x[0] ? ' on' : '') + '" data-t="' + x[0] + '">' + x[1] + '</button>'; }).join('') + '</div>' +
      (list.length ? list.map(card).join('') : '<div class="emp">No orders here.</div>');
  }
  document.addEventListener('click', function (e) {
    var t = e.target.closest('button'); if (!t) return;
    if (t.dataset.t) { tab = t.dataset.t; draw(); }
    else if (t.id === 'rf') load(false);
    else if (t.id === 'lo') { try { sessionStorage.removeItem('mq_admin'); } catch (x) {} tok = ''; login(); }
    else if (t.dataset.a) {
      var ref = t.dataset.r, body = { ref: ref, action: t.dataset.a }, er = document.getElementById('er-' + ref);
      if (t.dataset.a === 'out_for_delivery') { body.rider_name = document.getElementById('rn-' + ref).value; body.rider_phone = document.getElementById('rp-' + ref).value; try { localStorage.setItem('mq_rider', JSON.stringify({ n: body.rider_name, p: body.rider_phone })); } catch (x) {} }
      t.disabled = true;
      api('/api/admin-orders', { method: 'POST', body: JSON.stringify(body) }).then(function () { load(false); }).catch(function (x) { t.disabled = false; if (er) er.textContent = x.message; });
    }
  });
  if (tok) load(true); else login();
})();
