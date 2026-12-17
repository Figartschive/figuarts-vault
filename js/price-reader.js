/* Figuarts Vault eBay price reader.
 * Runs as a bookmark on an eBay search-results page the user has open in their own
 * browser. Reads the prices of the listings shown, filters out junk, lets the user
 * untick anything wrong, then sends the middle (median) price back to the app.
 * The app turns this function into the bookmark's code (see bookmarkletCode in app.js),
 * so it must stay self-contained and must not use line comments inside its body. */
function fvPriceReader(APP) {
  var old = document.getElementById('fv-reader'); if (old) old.remove();
  var host = location.hostname;
  if (!/(^|\.)ebay\.[a-z.]+$/.test(host)) {
    alert('Figuarts Vault price reader: open a figure in the app, tap "eBay sold", then tap this bookmark on the eBay page.');
    return;
  }
  var params = new URLSearchParams(location.search);
  var query = (params.get('_nkw') || '').trim();
  var sold = params.get('LH_Sold') === '1';
  var JUNK = /\b(lot|bundle|custom|ko|k\.o\.?|fake|bootleg|replica|knock ?off|unofficial|demoniacal|dasin|great ?toys|gt model|kong ?studio|kid ?nation|3d ?print|recast|repaint|parts? only|head only|heads only|hands? only|box only|empty box|no figure|stand only|effects? only|accessor(y|ies) only|figuarts ?zero|figuarts ?mini|ichiban|banpresto|grandista|solid edge|dxf|funko|lego|keychain|poster|manual only|read description)\b/i;
  var EXCL = /\b(sdcc|nycc|comic ?con|event exclusive|exclusive color|event color|tamashii nations? ?20\d\d|tnt|premium color|limited color)\b/i;
  var STOP = { the: 1, a: 1, of: 1, and: 1, on: 1, 'in': 1, to: 1, from: 1, 'with': 1, ver: 1, version: 1, edition: 1, set: 1, sh: 1, figuarts: 1, s: 1, h: 1 };
  var words = function (s) { return String(s).toLowerCase().replace(/[\u2019']/g, '').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(function (w) { return w && !STOP[w]; }); };
  var want = words(query).filter(function (w, i, a) { return a.indexOf(w) === i; });
  var wantExcl = EXCL.test(query);
  var MONTHS = { Jan: 1, Feb: 2, Mar: 3, Apr: 4, May: 5, Jun: 6, Jul: 7, Aug: 8, Sep: 9, Oct: 10, Nov: 11, Dec: 12 };

  var lis = document.querySelectorAll('ul.srp-results > li');
  if (!lis.length) lis = document.querySelectorAll('li.s-item, li.s-card, div.s-card');
  var rows = [], seen = {};
  for (var i = 0; i < lis.length; i++) {
    var li = lis[i], text = li.innerText || li.textContent || '';
    if (/srp-river-answer/.test(li.className) && /fewer words|related/i.test(text)) break;
    var tEl = li.querySelector('.s-item__title, .s-card__title, [role="heading"]');
    var title = (tEl ? tEl.innerText || tEl.textContent : '').replace(/^\s*New Listing\s*/i, '').replace(/Opens in a new window or tab/ig, '').replace(/\s+/g, ' ').trim();
    if (!title || /^shop on ebay$/i.test(title)) continue;
    var pEl = li.querySelector('.s-item__price, .s-card__price');
    var pText = (pEl ? pEl.innerText || pEl.textContent : (text.match(/(?:US )?\$\s?[\d,]+(?:\.\d{2})?(?:\s+to\s+\$\s?[\d,]+(?:\.\d{2})?)?/) || [''])[0]).trim();
    if (!/^(US )?\$/.test(pText) || / to /i.test(pText)) continue;
    var price = parseFloat(pText.replace(/[^\d.]/g, ''));
    if (!(price > 0)) continue;
    var a = li.querySelector('a[href*="/itm/"]');
    var url = a ? a.href.split('?')[0] : '';
    var key = url || title + price; if (seen[key]) continue; seen[key] = 1;
    var dm = text.match(/Sold\s+([A-Z][a-z]{2})\s+(\d{1,2}),\s+(\d{4})/);
    var date = dm ? dm[3] + '-' + ('0' + MONTHS[dm[1]]).slice(-2) + '-' + ('0' + dm[2]).slice(-2) : '';
    var t = title.toLowerCase(), why = '';
    if (!/figuarts|s\.?\s?h\.?\s?f\b|shf\b/.test(t)) why = 'not S.H.Figuarts';
    else if (JUNK.test(t)) why = 'lot, part or knock-off';
    else if (!wantExcl && EXCL.test(t)) why = 'exclusive version';
    else if (want.length) {
      var tw = {}; words(t).forEach(function (w) { tw[w] = 1; });
      var hit = want.filter(function (w) { return tw[w] || (w.length > 4 && t.indexOf(w) >= 0); }).length;
      if (hit / want.length < (want.length <= 3 ? 1 : 0.7)) why = 'different figure';
    }
    rows.push({ title: title, price: price, url: url, date: date, why: why, on: !why });
  }

  var box = document.createElement('div');
  box.id = 'fv-reader';
  box.setAttribute('style', 'position:fixed;inset:0;z-index:2147483647;background:rgba(0,0,0,.55);display:flex;align-items:flex-end;justify-content:center;font:15px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif');
  var panel = document.createElement('div');
  panel.setAttribute('style', 'background:#14161c;color:#f2f3f5;width:100%;max-width:560px;max-height:88vh;overflow:auto;border-radius:18px 18px 0 0;padding:18px 16px 22px;box-shadow:0 -8px 40px rgba(0,0,0,.5)');
  box.appendChild(panel);
  box.addEventListener('click', function (e) { if (e.target === box) box.remove(); });
  document.body.appendChild(box);

  var esc = function (s) { return String(s).replace(/[&<>"]/g, function (c) { return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]; }); };
  var money = function (n) { return '$' + n.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ','); };
  var btn = 'display:block;width:100%;border:0;border-radius:12px;padding:13px;font-weight:600;font-size:15px;font-family:inherit;margin-top:8px;cursor:pointer;';

  function stats() {
    var s = rows.filter(function (r) { return r.on; }).map(function (r) { return r.price; }).sort(function (a, b) { return a - b; });
    if (!s.length) return null;
    var q = function (p) { var x = (s.length - 1) * p, lo = Math.floor(x); return s[lo] + (s[Math.ceil(x)] - s[lo]) * (x - lo); };
    var k = s;
    if (s.length >= 5) { var iqr = q(0.75) - q(0.25); k = s.filter(function (v) { return v >= q(0.25) - 1.5 * iqr && v <= q(0.75) + 1.5 * iqr; }); }
    var med = k.length % 2 ? k[(k.length - 1) / 2] : (k[k.length / 2 - 1] + k[k.length / 2]) / 2;
    return { median: Math.round(med * 100) / 100, low: k[0], high: k[k.length - 1], count: k.length, dropped: s.length - k.length };
  }
  function payload(st) {
    var dates = rows.filter(function (r) { return r.on && r.date; }).map(function (r) { return r.date; }).sort();
    return { q: query, m: st.median, lo: st.low, hi: st.high, n: st.count, b: sold ? 'sold' : 'listed', d: dates.length ? dates[dates.length - 1] : '', d0: dates.length ? dates[0] : '' };
  }
  function render() {
    var st = stats();
    var used = rows.filter(function (r) { return r.on; }).length;
    var h = '<div style="display:flex;justify-content:space-between;align-items:center;gap:10px"><b style="font-size:17px">Figuarts Vault price reader</b><button id="fv-x" style="background:none;border:0;color:#9aa0aa;font-size:26px;line-height:1;cursor:pointer" aria-label="Close">\u00d7</button></div>';
    h += '<div style="color:#9aa0aa;font-size:13px;margin:2px 0 12px">' + esc(query || 'This page') + '</div>';
    if (!sold) h += '<div style="background:#3a2a10;color:#ffcf7a;border-radius:10px;padding:9px 11px;font-size:13px;margin-bottom:10px">This page shows current listings, so these are asking prices, not sales. For real sale prices, open the figure\u2019s <b>eBay sold</b> link from the app.</div>';
    if (!rows.length) {
      h += '<p>No listings with a US dollar price were found on this page. Make sure the search results have finished loading, then tap the bookmark again.</p>';
    } else if (!st) {
      h += '<p>None of the ' + rows.length + ' listings on this page look like this figure. Tick any that are right, below.</p>';
    } else {
      h += '<div style="font-size:13px;color:#9aa0aa">Middle ' + (sold ? 'sold' : 'asking') + ' price</div><div style="font-size:34px;font-weight:800;letter-spacing:-.02em">' + money(st.median) + '</div>';
      h += '<div style="font-size:13px;color:#c4c8cf">From ' + st.count + ' ' + (sold ? 'sale' : 'listing') + (st.count === 1 ? '' : 's') + ' \u00b7 range ' + money(st.low) + '\u2013' + money(st.high) + (st.dropped ? ' \u00b7 ' + st.dropped + ' extreme price' + (st.dropped === 1 ? '' : 's') + ' ignored' : '') + '</div>';
      h += '<button id="fv-send" style="' + btn + 'background:#ff7a1a;color:#111">Save to Figuarts Vault</button>';
      h += '<button id="fv-copy" style="' + btn + 'background:#262a33;color:#f2f3f5">Copy for the home-screen app</button>';
      h += '<div style="font-size:12px;color:#8a909a;margin-top:6px">Use <b>Copy</b> if you opened Figuarts Vault from your home screen, then tap <b>Paste price</b> on the figure\u2019s page.</div>';
    }
    if (rows.length) {
      h += '<div style="margin-top:14px;font-size:13px;color:#9aa0aa">' + used + ' of ' + rows.length + ' listings used. Untick anything that isn\u2019t this figure.</div><div style="margin-top:6px">';
      rows.forEach(function (r, i) {
        h += '<label style="display:flex;gap:10px;align-items:flex-start;padding:8px 0;border-top:1px solid #262a33;font-size:13px;' + (r.on ? '' : 'opacity:.55') + '"><input type="checkbox" data-i="' + i + '" ' + (r.on ? 'checked' : '') + ' style="margin-top:3px;width:18px;height:18px;flex:none"><span style="flex:1">' + esc(r.title) + (r.why && !r.on ? '<br><span style="color:#e0a050">Skipped: ' + r.why + '</span>' : '') + '</span><span style="text-align:right;white-space:nowrap"><b>' + money(r.price) + '</b>' + (r.date ? '<br><span style="color:#8a909a">' + r.date + '</span>' : '') + '</span></label>';
      });
      h += '</div>';
    }
    panel.innerHTML = h;
    panel.querySelector('#fv-x').onclick = function () { box.remove(); };
    [].forEach.call(panel.querySelectorAll('input[data-i]'), function (c) { c.onchange = function () { rows[+c.getAttribute('data-i')].on = c.checked; render(); }; });
    var send = panel.querySelector('#fv-send');
    if (send) send.onclick = function () {
      var p = payload(stats()), qs = Object.keys(p).map(function (k) { return k + '=' + encodeURIComponent(p[k]); }).join('&');
      location.href = APP + '#/apply?' + qs;
    };
    var copy = panel.querySelector('#fv-copy');
    if (copy) copy.onclick = function () {
      var code = 'FVPRICE:' + JSON.stringify(payload(stats()));
      var done = function () { copy.textContent = 'Copied \u2713 Now tap Paste price in the app'; };
      if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(code).then(done, fallback); else fallback();
      function fallback() { var ta = document.createElement('textarea'); ta.value = code; document.body.appendChild(ta); ta.select(); document.execCommand('copy'); ta.remove(); done(); }
    };
  }
  render();
}
