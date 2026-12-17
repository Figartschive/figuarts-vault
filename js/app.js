/* Figuarts Vault — Dragon Ball S.H.Figuarts catalog + collection tracker.
 * Catalog comes from data/catalog.json (built by scripts/build-catalog.mjs from
 * the official Tamashii Nations database). Prices come from data/prices.json
 * (built weekly by scripts/update-prices.mjs from eBay sold listings).
 * The user's collection lives in localStorage and only stores ids + personal
 * details, so catalog updates never overwrite it. */
'use strict';

const STORE_KEY = 'figuarts-vault-v2';
const LEGACY_KEY = 'figuarts-vault-v1';
const PAGE = 48;

const S = {
  catalog: [], byId: new Map(), prices: {}, meta: {}, pricesMeta: {},
  store: null,
  ui: { q: '', series: '', type: '', year: '', status: '', sort: 'newest', shown: PAGE,
        cq: '', csort: 'added', wsort: 'newest' },
};

const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n, d = 0) => n == null || n === '' || isNaN(n) ? '—' : Number(n).toLocaleString('en-US', { style: 'currency', currency: 'USD', maximumFractionDigits: d, minimumFractionDigits: d });
const usd2 = n => usd(n, 2);
const today = () => new Date().toISOString().slice(0, 10);
const fmtDate = d => {
  if (!d) return 'TBA';
  const [y, m, day] = String(d).split('-');
  if (!m) return y;
  const mo = new Date(+y, +m - 1, 1).toLocaleString('en-US', { month: 'short' });
  return day ? `${mo} ${+day}, ${y}` : `${mo} ${y}`;
};

/* ---------- icons ---------- */
const ICON = {
  home: '<path d="m3 10.5 9-7 9 7V20a1 1 0 0 1-1 1h-5v-7H9v7H4a1 1 0 0 1-1-1z"/>',
  catalog: '<circle cx="10.5" cy="10.5" r="6.5"/><path d="m15.5 15.5 5 5"/>',
  collection: '<rect x="3" y="3" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="3" width="7.5" height="7.5" rx="2"/><rect x="3" y="13.5" width="7.5" height="7.5" rx="2"/><rect x="13.5" y="13.5" width="7.5" height="7.5" rx="2"/>',
  wishlist: '<path d="M12 20.5s-8-4.7-8-10.6A4.4 4.4 0 0 1 12 7a4.4 4.4 0 0 1 8 2.9c0 5.9-8 10.6-8 10.6z"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12.5 4.5 4.5L19 7.5"/>',
  back: '<path d="m15 5-7 7 7 7"/>',
  ext: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
};
const icon = (k, extra = '') => `<svg viewBox="0 0 24 24" ${extra}>${ICON[k] || ''}</svg>`;

/* ---------- storage ---------- */
function blankStore() { return { version: 2, items: {}, custom: [], settings: { jpyRate: 110, rateV2: true, showPrice: 'value' } }; }
function loadStore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE_KEY));
    if (s && s.version === 2) { s.items ||= {}; s.custom ||= []; if (!s.settings?.rateV2) s.settings = { ...s.settings, jpyRate: 110, rateV2: true }; s.settings = { ...blankStore().settings, ...s.settings }; return s; }
  } catch {}
  return blankStore();
}
function save() { localStorage.setItem(STORE_KEY, JSON.stringify(S.store)); }
const entry = id => S.store.items[id] || null;
function upsert(id, patch) {
  const cur = S.store.items[id] || { owned: false, wishlist: false, qty: 1, paid: null, addedAt: null };
  const next = { ...cur, ...patch };
  if (!next.owned && !next.wishlist && !next.paid && !next.notes && next.valueOverride == null && !next.ebayCheck) delete S.store.items[id];
  else S.store.items[id] = next;
  save();
}

/* Old v1 app stored the whole catalog array in localStorage. Carry over any
 * owned / wishlisted figures into the new id-based store. */
function migrateLegacy() {
  const raw = localStorage.getItem(LEGACY_KEY);
  if (!raw || S.store.migratedV1) return;
  let old; try { old = JSON.parse(raw); } catch { return; }
  if (!Array.isArray(old)) return;
  let moved = 0;
  for (const x of old) {
    if (!x || (!x.owned && !x.wishlist)) continue;
    const match = matchLegacy(x);
    let id = match?.id;
    if (!id) {
      id = 'custom-' + (x.id || slug(x.name));
      if (!S.store.custom.some(c => c.id === id)) S.store.custom.push({
        id, custom: true, fromV1: true, name: x.name, character: x.character || '', series: x.series || '',
        year: x.year || null, releaseDate: x.releaseDate || (x.year ? String(x.year) : null),
        releaseType: x.releaseType || 'General Retail', msrpUsd: x.msrp ?? null,
        images: [x.image, ...(x.images || [])].filter(Boolean), url: x.official || '',
      });
    }
    upsert(id, {
      owned: !!x.owned, wishlist: !!x.wishlist && !x.owned, qty: Math.max(1, +x.quantity || 1),
      paid: x.paid ?? null, condition: x.condition || '', box: x.box || '', complete: !!x.complete,
      notes: x.notes || '', valueOverride: x.market ?? null, addedAt: today(),
    });
    moved++;
  }
  S.store.migratedV1 = true; save();
  if (moved) setTimeout(() => toast(`Moved ${moved} figure${moved > 1 ? 's' : ''} from your previous vault`), 600);
}
function matchLegacy(x) {
  const tid = String(x.official || '').match(/item\/(\d+)/)?.[1];
  if (tid) { const m = S.catalog.find(c => String(c.tamashiiId) === tid); if (m) return m; }
  const n = norm(x.name);
  return S.catalog.find(c => !c.custom && norm(c.name) === n) || null;
}
/* A figure migrated from v1 as a custom entry is moved onto the real catalog
 * record as soon as the catalog contains a match. */
function relinkCustom() {
  let moved = 0;
  for (const c of [...S.store.custom]) {
    if (!c.fromV1) continue;
    const m = matchLegacy({ name: c.name, official: c.url }) || S.catalog.find(x => !x.custom && x.character && c.character && norm(x.character) === norm(c.character) && norm(x.name).includes(norm(c.name.replace(/-.*$/, ''))) && /event|exclusive/i.test(x.releaseType + x.name) === /event|exclusive/i.test(c.releaseType + c.name) && String(x.year) === String(c.year));
    if (!m || m.custom) continue;
    if (S.store.items[c.id] && !S.store.items[m.id]) S.store.items[m.id] = S.store.items[c.id];
    delete S.store.items[c.id];
    S.store.custom = S.store.custom.filter(z => z.id !== c.id);
    moved++;
  }
  if (moved) { save(); rebuildCatalog(); }
}
const norm = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '');
const slug = s => String(s || '').toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || String(Date.now());

/* ---------- data ---------- */
async function loadData() {
  const get = async (u, fb) => { try { const r = await fetch(u, { cache: 'no-cache' }); if (!r.ok) throw 0; return await r.json(); } catch { return fb; } };
  const [cat, pr] = await Promise.all([get('data/catalog.json', { items: [] }), get('data/prices.json', { items: {} })]);
  S.meta = cat; S.pricesMeta = pr; S.prices = pr.items || {};
  rebuildCatalog(cat.items || []);
}
function rebuildCatalog(items) {
  const base = items || S.catalog.filter(x => !x.custom);
  S.catalog = [...base, ...S.store.custom.map(c => ({ ...c, custom: true }))];
  for (const x of S.catalog) {
    x._search = [x.name, x.nameJa, x.character, x.series, x.releaseType, x.year, ...(x.aliases || [])].join(' ').toLowerCase();
    x.year ||= x.releaseDate ? +String(x.releaseDate).slice(0, 4) : null;
  }
  S.byId = new Map(S.catalog.map(x => [x.id, x]));
}
const reissueSoon = x => (x.reissues || []).find(d => d > today().slice(0, d.length)) || null;
const isUpcoming = x => x.upcoming || (x.releaseDate && x.releaseDate.length >= 7 && x.releaseDate > today().slice(0, x.releaseDate.length));
function msrpUsd(x) {
  if (x.msrpUsd != null) return +x.msrpUsd;
  if (x.priceJpy != null) return Math.max(1, Math.round(x.priceJpy / (S.store.settings.jpyRate || 110))) - 0.01; // US pricing style: $39.99
  return null;
}
/* Estimated current value: user override > your own eBay check (price reader) > weekly eBay data > null */
function marketValue(x) {
  const e = entry(x.id);
  if (e && e.valueOverride != null && e.valueOverride !== '') return { v: +e.valueOverride, src: 'manual' };
  const p = S.prices[x.id];
  if (e?.ebayCheck?.median != null && !(p?.median != null && (p.updated || '') > (e.ebayCheck.date || ''))) return { v: +e.ebayCheck.median, src: 'check', c: e.ebayCheck };
  if (p && p.median != null) return { v: p.median, src: 'ebay', p };
  return { v: null, src: null };
}
function trend(p) {
  const h = p?.history || [];
  if (h.length < 2) return null;
  const last = h[h.length - 1].median, ref = h[Math.max(0, h.length - 5)].median; // ~4 weeks back
  if (!ref || last == null || h.length - 1 === Math.max(0, h.length - 5)) return null;
  return (last - ref) / ref;
}
function releaseClass(t = '') {
  t = t.toLowerCase();
  if (/premium|p-bandai|exclusive web|tamashii web|web shop|web/.test(t)) return 'web';
  if (/event|sdcc|comic|convention|nations|store|limited/.test(t)) return 'event';
  if (/general|retail|standard/.test(t)) return 'retail';
  return 'premium';
}

/* ---------- collection math ---------- */
function collectionStats() {
  let msrpKnown = 0, value = 0, paid = 0, msrp = 0, count = 0, unique = 0, unpriced = 0, paidKnown = 0, valueOfPaid = 0;
  for (const [id, e] of Object.entries(S.store.items)) {
    if (!e.owned) continue;
    const x = S.byId.get(id); if (!x) continue;
    const q = Math.max(1, +e.qty || 1);
    unique++; count += q;
    const mv = marketValue(x).v;
    if (mv != null) value += mv * q; else unpriced++;
    if (e.paid != null && e.paid !== '') { paid += +e.paid * q; paidKnown++; if (mv != null) valueOfPaid += mv * q; }
    const m = msrpUsd(x); if (m != null) { msrp += m * q; msrpKnown++; }
  }
  return { msrpKnown, value, paid, msrp, count, unique, unpriced, gain: valueOfPaid - paid, paidKnown };
}
const owned = () => S.catalog.filter(x => entry(x.id)?.owned);
const wished = () => S.catalog.filter(x => entry(x.id)?.wishlist && !entry(x.id)?.owned);

/* ---------- actions ---------- */
function toggleOwned(id, ev) {
  ev?.stopPropagation(); ev?.preventDefault();
  const e = entry(id);
  if (e?.owned) {
    if (!confirm('Remove this figure from your collection? Your price paid and notes for it will be cleared.')) return;
    upsert(id, { owned: false, qty: 1, paid: null, condition: '', box: '', notes: '', complete: false });
    toast('Removed from collection');
  } else {
    upsert(id, { owned: true, wishlist: false, qty: 1, addedAt: today() });
    toast('Added to collection ✓');
  }
  refresh();
}
function toggleWish(id, ev) {
  ev?.stopPropagation(); ev?.preventDefault();
  const e = entry(id);
  if (e?.owned) { toast('Already in your collection'); return; }
  upsert(id, { wishlist: !e?.wishlist });
  toast(e?.wishlist ? 'Removed from wishlist' : 'Added to wishlist ♥');
  refresh();
}
function refresh() {
  // Re-render in place without losing scroll on grids
  const y = scrollY; route(true); scrollTo(0, y);
}
let toastT;
function toast(msg) { const t = $('#toast'); t.textContent = msg; t.classList.add('show'); clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 1800); }

/* ---------- components ---------- */
function img(x, cls = '') {
  const u = (x.images || [])[0];
  return u ? `<img class="${cls}" src="${esc(u)}" alt="${esc(x.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" onerror="this.outerHTML=noImg()">` : noImg();
}
function noImg() { return '<div class="noimg"><div><b>★</b>Photo coming soon</div></div>'; }
window.noImg = noImg;

function badge(x) {
  const b = [];
  if (isUpcoming(x)) b.push(['upcoming', 'Upcoming']);
  else if (reissueSoon(x)) b.push(['upcoming', 'Re-release']);
  if (x.custom) b.push(['custom', 'Custom entry']);
  const rc = releaseClass(x.releaseType);
  if (x.releaseType && rc !== 'retail') b.push([rc, shortType(x.releaseType)]);
  return b.slice(0, 2).map(([c, t], i) => `<span class="badge ${c} ${i ? 'badge2' : ''}">${esc(t)}</span>`).join('');
}
function shortType(t) {
  if (/web shop|premium bandai|p-bandai/i.test(t)) return 'P-Bandai';
  if (/nations/i.test(t)) return 'Tamashii Nations';
  if (/store/i.test(t)) return 'Tamashii Store';
  if (/event/i.test(t)) return 'Event Excl.';
  return t.replace(/Limited Edition/i, 'Limited');
}
function card(x) {
  const e = entry(x.id) || {};
  const mv = marketValue(x);
  const tr = trend(mv.p);
  return `<a class="card" href="#/figure/${encodeURIComponent(x.id)}">
    <div class="thumb">${img(x)}${badge(x)}
      <div class="quick">
        <button class="have ${e.owned ? 'on' : ''}" aria-label="${e.owned ? 'In collection' : 'Add to collection'}" onclick="toggleOwned('${esc(x.id)}',event)">${icon(e.owned ? 'check' : 'plus')}</button>
        ${e.owned ? '' : `<button class="want ${e.wishlist ? 'on' : ''}" aria-label="Wishlist" onclick="toggleWish('${esc(x.id)}',event)">${icon('wishlist')}</button>`}
      </div>
      ${e.owned && (+e.qty || 1) > 1 ? `<span class="owned-flag">×${+e.qty}</span>` : ''}
    </div>
    <div class="info">
      <div class="meta">${esc(x.character || x.series || 'Dragon Ball')} · ${x.releaseDate ? esc(String(x.releaseDate).slice(0, 4)) : 'TBA'}</div>
      <div class="name">${esc(x.name)}</div>
      <div class="price">${mv.v != null ? `<b>${usd(mv.v)}</b>${tr != null ? `<small class="${tr >= 0 ? 'up' : 'down'}">${tr >= 0 ? '▲' : '▼'}${Math.abs(tr * 100).toFixed(0)}%</small>` : '<small>value</small>'}` : `<small>MSRP</small><b>${usd(msrpUsd(x))}</b>`}</div>
    </div></a>`;
}
function shelf(title, items, link) {
  if (!items.length) return '';
  return `<div class="section-head"><h2>${title}</h2>${link ? `<a href="${link}">See all</a>` : ''}</div><div class="shelf">${items.map(card).join('')}</div>`;
}
function tabs(active) {
  $('#nav').innerHTML = [['home', 'Home'], ['catalog', 'Catalog'], ['collection', 'Collection'], ['wishlist', 'Wishlist']]
    .map(([k, n]) => `<a href="#/${k}" class="${active === k ? 'active' : ''}">${icon(k)}${n}</a>`).join('');
}

/* ---------- views ---------- */
function viewHome() {
  tabs('home');
  const st = collectionStats();
  const sorted = [...S.catalog].filter(x => !x.custom).sort(byDate(-1));
  const upcoming = sorted.filter(x => isUpcoming(x) || reissueSoon(x)).sort((a, b) => String(reissueSoon(a) || a.releaseDate).localeCompare(String(reissueSoon(b) || b.releaseDate)));
  const latest = sorted.filter(x => !isUpcoming(x) && x.releaseDate).slice(0, 15);
  const mine = owned().sort((a, b) => (marketValue(b).v || 0) - (marketValue(a).v || 0)).slice(0, 15);
  const movers = S.catalog.map(x => ({ x, t: trend(S.prices[x.id]) })).filter(o => o.t != null && S.prices[o.x.id].count >= 3)
    .sort((a, b) => b.t - a.t).slice(0, 15).map(o => o.x);
  const series = countBy(S.catalog, 'series').slice(0, 10);
  const chars = countBy(S.catalog, 'character').slice(0, 16);
  const pct = st.paid ? st.gain / st.paid : null;
  $('#main').innerHTML = `
    <section class="hero">
      <div class="label">My collection value</div>
      <div class="value">${usd(st.value)}</div>
      <div class="sub">${st.count} figure${st.count === 1 ? '' : 's'} · ${st.unique} unique${st.unpriced ? ` · ${st.unpriced} without a price yet` : ''}</div>
      <div class="stats">
        <div class="stat"><span>Paid</span><b>${st.paidKnown ? usd(st.paid) : '—'}</b></div>
        <div class="stat"><span>Gain / loss</span><b class="${st.gain >= 0 ? 'up' : 'down'}">${st.paidKnown ? (st.gain >= 0 ? '+' : '−') + usd(Math.abs(st.gain)) : '—'}</b>${pct != null ? `<small class="${pct >= 0 ? 'up' : 'down'}">${(pct * 100).toFixed(1)}%</small>` : ''}</div>
        <div class="stat"><span>Retail (MSRP)</span><b>${st.msrpKnown ? usd(st.msrp) : '—'}</b></div>
      </div>
    </section>
    <div class="tiles">
      <a class="tile t1" href="#/catalog">${icon('catalog')}<div><b>Catalog</b><br><small>${S.catalog.length} releases</small></div></a>
      <a class="tile t2" href="#/collection">${icon('collection')}<div><b>Collection</b><br><small>${st.unique} owned</small></div></a>
      <a class="tile t3" href="#/wishlist">${icon('wishlist')}<div><b>Wishlist</b><br><small>${wished().length} wanted</small></div></a>
    </div>
    ${S.catalog.length ? '' : `<div class="panel"><b>The catalog file hasn't loaded.</b><p class="muted">Check that data/catalog.json was published with the app.</p></div>`}
    ${shelf('Upcoming releases', upcoming.slice(0, 15), '#/catalog?status=upcoming&sort=oldest')}
    ${shelf('Latest releases', latest, '#/catalog?sort=newest')}
    ${shelf('Most valuable in my vault', mine, '#/collection?sort=value')}
    ${shelf('Rising in value', movers, '#/catalog?sort=value')}
    <div class="section-head"><h2>Browse by series</h2></div>
    <div class="chips">${series.map(([s, n]) => { const o = S.catalog.filter(x => x.series === s && entry(x.id)?.owned).length; return `<a class="chip" href="#/catalog?series=${encodeURIComponent(s)}">${esc(s)}<span class="n">${o ? o + '/' : ''}${n}</span></a>`; }).join('')}</div>
    <div class="section-head"><h2>Browse by character</h2></div>
    <div class="chips" style="flex-wrap:wrap">${chars.map(([s, n]) => `<a class="chip" href="#/catalog?q=${encodeURIComponent(s)}">${esc(s)}<span class="n">${n}</span></a>`).join('')}</div>
    <p class="notice" style="margin-top:24px">Catalog: official Bandai Spirits / Tamashii Nations S.H.Figuarts Dragon Ball releases${S.meta.updated ? `, updated ${fmtDate(S.meta.updated)}` : ''}. Values: ${S.pricesMeta.source ? esc(S.pricesMeta.source) : 'median of recent eBay sold listings'}${S.pricesMeta.updated ? `, updated ${fmtDate(S.pricesMeta.updated)}` : ''}. They are estimates, not appraisals.</p>`;
}
function countBy(arr, k) {
  const m = new Map(); for (const x of arr) if (x[k]) m.set(x[k], (m.get(x[k]) || 0) + 1);
  return [...m].sort((a, b) => b[1] - a[1]);
}
// dir 1 = oldest first, -1 = newest first (undated / TBA counts as newest)
const byDate = dir => (a, b) => (String(a.releaseDate || '9999').localeCompare(String(b.releaseDate || '9999'))) * dir || a.name.localeCompare(b.name);
function sorter(k) {
  return {
    newest: byDate(-1), oldest: byDate(1),
    az: (a, b) => a.name.localeCompare(b.name), za: (a, b) => b.name.localeCompare(a.name),
    value: (a, b) => (marketValue(b).v ?? -1) - (marketValue(a).v ?? -1),
    valuelow: (a, b) => (marketValue(a).v ?? 1e9) - (marketValue(b).v ?? 1e9),
    msrp: (a, b) => (msrpUsd(b) ?? -1) - (msrpUsd(a) ?? -1),
    added: (a, b) => String(entry(b.id)?.addedAt || '').localeCompare(String(entry(a.id)?.addedAt || '')),
    gain: (a, b) => gainOf(b) - gainOf(a),
  }[k] || byDate(-1);
}
function gainOf(x) { const e = entry(x.id), v = marketValue(x).v; return e?.paid != null && v != null ? (v - e.paid) * (+e.qty || 1) : -1e9; }

function catalogList() {
  const u = S.ui, q = u.q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return S.catalog.filter(x =>
    (!u.series || x.series === u.series) &&
    (!u.type || x.releaseType === u.type) &&
    (!u.year || String(x.year) === u.year) &&
    (!u.status || (u.status === 'upcoming' ? isUpcoming(x) || !!reissueSoon(x) : u.status === 'owned' ? entry(x.id)?.owned : u.status === 'missing' ? !entry(x.id)?.owned && !isUpcoming(x) : u.status === 'priced' ? marketValue(x).v != null : true)) &&
    q.every(w => x._search.includes(w))
  ).sort(sorter(u.sort));
}
function viewCatalog(params) {
  tabs('catalog');
  const u = S.ui;
  if (params.has('series') || params.has('q') || params.has('status') || params.has('sort') || params.has('type') || params.has('year')) {
    Object.assign(u, { q: params.get('q') || '', series: params.get('series') || '', type: params.get('type') || '', year: params.get('year') || '', status: params.get('status') || '', sort: params.get('sort') || 'newest' });
  }
  const opts = (vals, cur, all) => `<option value="">${all}</option>` + vals.map(v => `<option ${String(v) === String(cur) ? 'selected' : ''} value="${esc(v)}">${esc(v)}</option>`).join('');
  const seriesL = countBy(S.catalog, 'series').map(s => s[0]);
  const typesL = countBy(S.catalog, 'releaseType').map(s => s[0]);
  const yearsL = [...new Set(S.catalog.map(x => x.year).filter(Boolean))].sort((a, b) => b - a);
  $('#main').innerHTML = `
    <h1 style="margin-bottom:12px">Catalog</h1>
    <div class="searchbar">${icon('catalog')}<input id="q" class="field" type="search" placeholder="Search ${S.catalog.length} figures — e.g. Vegeta, Broly, SDCC" value="${esc(u.q)}" autocomplete="off"></div>
    <div class="chips" id="status">${[['', 'All'], ['owned', 'Owned'], ['missing', 'Not owned'], ['upcoming', 'Upcoming'], ['priced', 'Has value']].map(([k, n]) => `<button class="chip ${u.status === k ? 'on' : ''}" data-k="${k}">${n}</button>`).join('')}</div>
    <div class="toolbar">
      <select id="series" class="field" aria-label="Series">${opts(seriesL, u.series, 'All series')}</select>
      <select id="type" class="field" aria-label="Release type">${opts(typesL, u.type, 'All release types')}</select>
      <select id="year" class="field" aria-label="Year">${opts(yearsL, u.year, 'All years')}</select>
    </div>
    <div class="spread"><div class="resultcount" id="count"></div>
      <select id="sort" class="field" style="width:auto;padding:7px 10px;font-size:13px" aria-label="Sort">
        ${[['newest', 'Newest release'], ['oldest', 'Oldest release'], ['az', 'Name A–Z'], ['za', 'Name Z–A'], ['value', 'Value: high to low'], ['valuelow', 'Value: low to high'], ['msrp', 'MSRP: high to low']].map(([k, n]) => `<option value="${k}" ${u.sort === k ? 'selected' : ''}>${n}</option>`).join('')}
      </select></div>
    <div class="grid" id="grid"></div><div class="sentinel" id="sentinel"></div>
    <p class="notice">Missing a figure? <a href="#/settings">Add a custom entry</a> in Settings.</p>`;
  const draw = (reset = true) => {
    if (reset) u.shown = PAGE;
    const list = catalogList();
    $('#count').textContent = `${list.length} figure${list.length === 1 ? '' : 's'}`;
    $('#grid').innerHTML = list.slice(0, u.shown).map(card).join('') || `<div class="empty" style="grid-column:1/-1"><b>No figures match</b>Try a different search or clear the filters.</div>`;
  };
  let t;
  $('#q').oninput = e => { clearTimeout(t); t = setTimeout(() => { u.q = e.target.value; draw(); }, 120); };
  for (const k of ['series', 'type', 'year', 'sort']) $('#' + k).onchange = e => { u[k] = e.target.value; draw(); };
  $('#status').onclick = e => { const b = e.target.closest('.chip'); if (!b) return; u.status = b.dataset.k; $('#status').querySelectorAll('.chip').forEach(c => c.classList.toggle('on', c === b)); draw(); };
  draw(false);
  infinite(() => { if (u.shown < catalogList().length) { u.shown += PAGE; draw(false); } });
  if (params.get('focus')) setTimeout(() => $('#q').focus(), 50);
}
let io;
function infinite(more) {
  io?.disconnect();
  io = new IntersectionObserver(es => es.some(e => e.isIntersecting) && more(), { rootMargin: '600px' });
  io.observe($('#sentinel'));
}

function viewCollection(params, mode = 'collection') {
  tabs(mode);
  const u = S.ui, isC = mode === 'collection';
  if (params.get('sort')) u[isC ? 'csort' : 'wsort'] = params.get('sort');
  const st = collectionStats();
  const wl = wished(); const wlMsrp = wl.reduce((s, x) => s + (msrpUsd(x) || 0), 0), wlVal = wl.reduce((s, x) => s + (marketValue(x).v || 0), 0);
  $('#main').innerHTML = `
    <h1 style="margin-bottom:12px">${isC ? 'My collection' : 'My wishlist'}</h1>
    ${isC ? `<section class="hero" style="margin-bottom:14px">
      <div class="label">Estimated value</div><div class="value">${usd(st.value)}</div>
      <div class="sub">${st.count} figures · ${st.unique} unique${st.unpriced ? ` · ${st.unpriced} unpriced (not counted)` : ''}</div>
      <div class="stats">
        <div class="stat"><span>Total paid</span><b>${st.paidKnown ? usd(st.paid) : '—'}</b></div>
        <div class="stat"><span>Gain / loss</span><b class="${st.gain >= 0 ? 'up' : 'down'}">${st.paidKnown ? (st.gain >= 0 ? '+' : '−') + usd(Math.abs(st.gain)) : '—'}</b></div>
        <div class="stat"><span>Retail (MSRP)</span><b>${st.msrpKnown ? usd(st.msrp) : '—'}</b></div>
      </div>
      <p class="small" style="margin-top:10px">Gain/loss compares value to price paid, for figures where you entered a price paid.</p>
    </section>` : `<div class="panel"><div class="summary-grid">
      <div class="mini"><span>Figures</span><b>${wl.length}</b></div>
      <div class="mini"><span>Retail total</span><b>${usd(wlMsrp)}</b></div>
      <div class="mini"><span>Market total</span><b>${usd(wlVal)}</b></div></div></div>`}
    <div class="searchbar">${icon('catalog')}<input id="cq" class="field" type="search" placeholder="Search my ${isC ? 'collection' : 'wishlist'}" value="${esc(isC ? u.cq : '')}"></div>
    <div class="spread"><div class="resultcount" id="count"></div>
      <select id="csort" class="field" style="width:auto;padding:7px 10px;font-size:13px" aria-label="Sort">
        ${[...(isC ? [['added', 'Recently added']] : []), ['value', 'Value: high to low'], ['valuelow', 'Value: low to high'], ...(isC ? [['gain', 'Biggest gain']] : []), ['newest', 'Newest release'], ['oldest', 'Oldest release'], ['az', 'Name A–Z']].map(([k, n]) => `<option value="${k}" ${(isC ? u.csort : u.wsort) === k ? 'selected' : ''}>${n}</option>`).join('')}
      </select></div>
    <div class="grid" id="grid"></div>
    ${isC ? `<div class="row" style="margin-top:18px;flex-wrap:wrap"><button class="btn sm" onclick="exportCSV()">Export CSV</button><button class="btn sm" onclick="exportBackup()">Back up collection</button></div>` : ''}`;
  const draw = () => {
    const q = $('#cq').value.trim().toLowerCase();
    const list = (isC ? owned() : wl).filter(x => !q || x._search.includes(q)).sort(sorter(isC ? u.csort : u.wsort));
    $('#count').textContent = `${list.length} figure${list.length === 1 ? '' : 's'}`;
    $('#grid').innerHTML = list.map(card).join('') || `<div class="empty" style="grid-column:1/-1"><b>${isC ? 'Your vault is empty' : 'Nothing on your wishlist yet'}</b>Browse the <a href="#/catalog">catalog</a> and tap <b style="display:inline">${isC ? '+' : '♥'}</b> on any figure.</div>`;
  };
  $('#cq').oninput = e => { if (isC) u.cq = e.target.value; draw(); };
  $('#csort').onchange = e => { u[isC ? 'csort' : 'wsort'] = e.target.value; draw(); };
  draw();
}

function viewFigure(id) {
  tabs('');
  const x = S.byId.get(id);
  if (!x) { $('#main').innerHTML = `<button class="back" onclick="history.back()">${icon('back')} Back</button><div class="empty"><b>Figure not found</b>It may have been removed from the catalog.</div>`; return; }
  const e = entry(id) || {};
  const mv = marketValue(x), p = S.prices[id];
  const pics = x.images || [];
  const tr = trend(p);
  const rc = releaseClass(x.releaseType);
  const m = msrpUsd(x);
  const ebayQ = p?.query || ebayQuery(x);
  const ck = e.ebayCheck, ckHist = e.checkHistory || [];
  const rows = [
    ['Character', x.character], ['Series', x.series],
    ['Release date', (isUpcoming(x) ? 'Scheduled ' : '') + fmtDate(x.releaseDate)],
    ...(x.reissues?.length ? [['Re-releases', x.reissues.map(d => (d > today().slice(0, d.length) ? 'Scheduled ' : '') + fmtDate(d)).join(', ')]] : []),
    ['Release type', x.releaseType],
    ...(x.size ? [['Size', x.size]] : []),
    ['Original price (MSRP)', x.msrpUsd != null ? `${usd2(x.msrpUsd)}<br><span class="small">US launch price</span>` : x.priceJpy ? `≈ ${usd2(m)}<br><span class="small">US estimate from the Japanese price (¥${x.priceJpy.toLocaleString()})</span>` : '—'],
    ...(x.msrpUsdRetail ? [['US retail price', usd2(x.msrpUsdRetail)]] : []),
    ...(x.tamashiiId ? [['Tamashii item no.', '#' + x.tamashiiId]] : []),
    ...(x.jan ? [['JAN / barcode', x.jan]] : []),
  ].filter(r => r[1]);
  $('#main').innerHTML = `
    <button class="back" onclick="goBack()">${icon('back')} Back</button>
    <div class="detail">
      <div class="media">
        <div class="gallery" id="gallery">${pics.length ? pics.map((u, i) => `<img src="${esc(u)}" alt="${esc(x.name)} photo ${i + 1}" ${i ? 'loading="lazy"' : ''} referrerpolicy="no-referrer" onerror="this.outerHTML=noImg()">`).join('') : noImg()}</div>
        ${pics.length > 1 ? `<div class="thumbs" id="thumbs">${pics.map((u, i) => `<img src="${esc(u)}" data-i="${i}" class="${i ? '' : 'on'}" alt="" loading="lazy" referrerpolicy="no-referrer">`).join('')}</div>` : ''}
      </div>
      <div>
        <div class="pills">${isUpcoming(x) ? '<span class="pill upcoming">Upcoming</span>' : ''}${reissueSoon(x) ? `<span class="pill upcoming">Re-release ${fmtDate(reissueSoon(x))}</span>` : ''}${x.releaseType ? `<span class="pill ${rc}">${esc(x.releaseType)}</span>` : ''}${x.custom ? '<span class="pill">Custom entry</span>' : ''}</div>
        <h1 class="title">${esc(x.name)}</h1>
        <div class="subtitle">${esc([x.character, x.series].filter(Boolean).join(' · '))}${x.nameJa ? `<br><span class="small">${esc(x.nameJa)}</span>` : ''}</div>
        <div class="actions">
          <button class="btn ${e.owned ? 'on' : 'primary'}" onclick="toggleOwned('${esc(id)}')">${icon(e.owned ? 'check' : 'plus')} ${e.owned ? 'In collection' : 'Add to collection'}</button>
          <button class="btn want ${e.wishlist ? 'on' : ''}" onclick="toggleWish('${esc(id)}')" ${e.owned ? 'disabled style="opacity:.5"' : ''}>${icon('wishlist', e.wishlist ? 'style="fill:currentColor"' : '')} ${e.wishlist ? 'On wishlist' : 'Wishlist'}</button>
        </div>

        <section class="panel valuebox">
          <div class="spread"><h2 style="margin:0">Estimated value</h2>${tr != null ? `<span class="${tr >= 0 ? 'up' : 'down'}" style="font-weight:700">${tr >= 0 ? '▲' : '▼'} ${Math.abs(tr * 100).toFixed(1)}% / 4 wk</span>` : ''}</div>
          <div class="big">${mv.v != null ? usd2(mv.v) : S.pricesMeta.updated ? 'No sales yet' : 'Value pending'}</div>
          <div class="small">${mv.src === 'manual' ? 'Your own value (set below)' : mv.src === 'check' ? `Middle price of ${ck.count} eBay ${ck.basis === 'listed' ? 'listing' : 'sale'}${ck.count === 1 ? '' : 's'}${ck.basis === 'listed' ? ' (asking prices, not sales)' : ''} you checked ${fmtDate(ck.date)}${ck.d0 && ck.d1 ? ` · sales from ${fmtDate(ck.d0)} to ${fmtDate(ck.d1)}` : ''}` : mv.src === 'ebay' ? `Median of ${p.count} ${p.basis === 'listed' ? 'current eBay Buy It Now listing' : 'eBay sold listing'}${p.count === 1 ? '' : 's'}${p.basis === 'listed' ? ' (asking prices, not sales)' : ' · last 90 days'} · updated ${fmtDate(p.updated || S.pricesMeta.updated)}${p.stale ? ' · no new sales this week' : ''}` : isUpcoming(x) ? 'Not released yet' : S.pricesMeta.updated ? 'No matching eBay sales were found in the last refresh' : 'Tap eBay sold, then use the price reader bookmark to save the middle sold price here. You can also set your own value in My copy.'}</div>
          ${mv.src === 'check' ? `<div class="minis"><div class="mini"><span>Low</span><b>${usd(ck.low)}</b></div><div class="mini"><span>Middle</span><b>${usd(ck.median)}</b></div><div class="mini"><span>High</span><b>${usd(ck.high)}</b></div></div>` : ''}
          ${mv.src === 'check' && ckHist.length > 1 ? `<div class="small" style="margin-top:6px">Your price checks</div><div class="chart" id="chart"></div>` : ''}
          ${p && p.count ? `<div class="minis"><div class="mini"><span>Low</span><b>${usd(p.low)}</b></div><div class="mini"><span>Average</span><b>${usd(p.mean)}</b></div><div class="mini"><span>High</span><b>${usd(p.high)}</b></div></div>` : ''}
          ${p?.history?.length > 1 ? `<div class="small" style="margin-top:6px">Weekly median ${p.basis === 'listed' ? 'listed' : 'sold'} price</div><div class="chart" id="chart"></div>` : ''}
          ${p?.recent?.length ? `<details><summary class="small" style="cursor:pointer;margin-top:8px">${p.basis === 'listed' ? 'Current listings' : 'Recent sold listings'} (${p.recent.length})</summary><ul class="sold">${p.recent.map(r => `<li><a href="${esc(r.url)}" target="_blank" rel="noopener">${esc(r.title)}</a><span><b>${usd2(r.price)}</b><br><span class="small">${esc(r.date ? fmtDate(r.date) : '')}</span></span></li>`).join('')}</ul></details>` : ''}
          <div class="row" style="margin-top:12px;flex-wrap:wrap">
            <a class="btn sm" href="https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayQ)}&LH_Sold=1&LH_Complete=1&_sacat=0" target="_blank" rel="noopener" onclick="rememberCheck('${esc(id)}','${esc(ebayQ)}')">eBay sold ${icon('ext', 'style="width:15px;height:15px"')}</a>
            <a class="btn sm" href="https://www.ebay.com/sch/i.html?_nkw=${encodeURIComponent(ebayQ)}&_sacat=0" target="_blank" rel="noopener">Buy on eBay ${icon('ext', 'style="width:15px;height:15px"')}</a>
            <button class="btn sm" onclick="pastePrice('${esc(id)}')">Paste price</button>
          </div>
          <p class="notice" style="margin-top:8px">${ck ? `Last checked ${fmtDate(ck.date)}. ` : ''}<a href="#/settings" style="color:inherit;text-decoration:underline">How the eBay price reader works</a></p>
        </section>

        ${e.owned ? myCopy(x, e) : ''}

        <section class="panel"><h2>Details</h2>
          ${rows.map(([a, b]) => `<div class="kv"><span>${a}</span><span>${a === 'Original price (MSRP)' ? b : esc(b)}</span></div>`).join('')}
          ${x.legacy ? `<p class="notice" style="margin-top:10px">Bandai's site no longer has a page for this release. Details come from its official JAN barcode and collector records${String(x.releaseDate || '').length <= 4 ? ', and the release year is approximate' : ''}.</p>` : ''}
          ${x.url ? `<a class="btn sm" style="margin-top:12px" href="${esc(x.url)}" target="_blank" rel="noopener">Official product page ${icon('ext', 'style="width:15px;height:15px"')}</a>` : ''}
        </section>
        ${x.description ? `<section class="panel"><h2>About this figure</h2><p class="desc">${esc(x.description)}</p></section>` : ''}
        ${x.contents ? `<section class="panel"><h2>Set contents</h2><p class="desc">${esc(x.contents)}</p></section>` : ''}
      </div>
    </div>`;
  const g = $('#gallery'), th = $('#thumbs');
  if (th) {
    th.onclick = ev => { const i = ev.target.dataset.i; if (i != null) g.scrollTo({ left: i * g.clientWidth, behavior: 'smooth' }); };
    g.onscroll = () => { const i = Math.round(g.scrollLeft / g.clientWidth); th.querySelectorAll('img').forEach((im, j) => im.classList.toggle('on', i === j)); };
  }
  if (mv.src === 'check') { if (ckHist.length > 1) drawChart($('#chart'), ckHist); }
  else if (p?.history?.length > 1) drawChart($('#chart'), p.history);
}

/* ---------- eBay price reader (bookmark) ---------- */
// Remember which figure the user opened eBay for, so the reader's result lands on it.
function rememberCheck(id, q) { try { localStorage.setItem('fv-pending', JSON.stringify({ id, q, t: Date.now() })); } catch (_) {} }
function bookmarkletCode() {
  const app = location.origin + location.pathname.replace(/index\.html$/, '');
  const body = fvPriceReader.toString().split('\n').map(l => l.trim()).filter(l => l && !l.startsWith('//')).join('\n');
  // Only % and line breaks need escaping in a javascript: bookmark; keeping the rest readable keeps it short.
  return 'javascript:' + `(${body})(${JSON.stringify(app)})`.replace(/%/g, '%25').replace(/\n/g, '%0A');
}
function copyBookmark() {
  const code = bookmarkletCode();
  const done = () => toast('Bookmark code copied');
  (navigator.clipboard?.writeText(code) || Promise.reject()).then(done, () => { const t = $('#bmcode'); t.hidden = false; t.select(); document.execCommand('copy'); done(); });
}
function parseCheck(obj) {
  const n = k => (obj[k] === '' || obj[k] == null || isNaN(+obj[k])) ? null : Math.round(+obj[k] * 100) / 100;
  const c = { median: n('m'), low: n('lo'), high: n('hi'), count: Math.max(0, parseInt(obj.n, 10) || 0), basis: obj.b === 'listed' ? 'listed' : 'sold', q: String(obj.q || '').slice(0, 200), d0: /^\d{4}-\d\d-\d\d$/.test(obj.d0) ? obj.d0 : '', d1: /^\d{4}-\d\d-\d\d$/.test(obj.d) ? obj.d : '', date: today() };
  return c.median != null && c.median > 0 && c.median < 1e6 && c.count > 0 ? c : null;
}
function saveCheck(id, c) {
  const e = entry(id) || {};
  const hist = (e.checkHistory || []).filter(h => h.date !== c.date).concat({ date: c.date, median: c.median, count: c.count }).slice(-60);
  upsert(id, { ebayCheck: c, checkHistory: hist });
}
// Figure for a reader result: the one eBay was opened from, else the one whose search matches.
function figureForCheck(q) {
  let pend = null; try { pend = JSON.parse(localStorage.getItem('fv-pending') || 'null'); } catch (_) {}
  if (pend && S.byId.has(pend.id) && (pend.q === q || Date.now() - pend.t < 3 * 3600e3)) return S.byId.get(pend.id);
  const hits = S.catalog.filter(x => norm(ebayQuery(x)) === norm(q) || norm(S.prices[x.id]?.query) === norm(q));
  return hits.length === 1 ? hits[0] : null;
}
function viewApply(params) {
  tabs('');
  const c = parseCheck(Object.fromEntries(params));
  if (!c) { $('#main').innerHTML = `<div class="empty"><b>Nothing to save</b>The price reader didn't send a price. Try it again on the eBay page.</div>`; return; }
  const pick = params.get('id') && S.byId.get(params.get('id'));
  const x = pick || figureForCheck(c.q);
  const what = `${usd2(c.median)} <span class="muted" style="font-size:15px">middle ${c.basis === 'listed' ? 'asking' : 'sold'} price of ${c.count} ${c.basis === 'listed' ? 'listing' : 'sale'}${c.count === 1 ? '' : 's'}</span>`;
  if (!x) {
    const qs = [...params].filter(([k]) => k !== 'id').map(([k, v]) => `${k}=${encodeURIComponent(v)}`).join('&');
    const cands = S.catalog.map(f => ({ f, s: words2(c.q).filter(w => words2(f.name + ' ' + f.character).includes(w)).length })).filter(o => o.s).sort((a, b) => b.s - a.s).slice(0, 12);
    $('#main').innerHTML = `<h1 style="margin-bottom:6px">Which figure is this for?</h1><p class="muted" style="margin-bottom:12px">eBay search: “${esc(c.q)}”</p><div class="big" style="font-size:28px;font-weight:900;margin-bottom:14px">${what}</div>
      ${cands.length ? cands.map(o => `<a class="kv" style="display:flex" href="#/apply?${qs}&id=${encodeURIComponent(o.f.id)}"><span>${esc(o.f.name)}</span><span class="muted">${esc(String(o.f.year || ''))}</span></a>`).join('') : '<div class="empty">No matching figures. Open the figure in the app and use its eBay sold button, then try again.</div>'}`;
    return;
  }
  const e = entry(x.id) || {};
  $('#main').innerHTML = `<button class="back" onclick="location.hash='#/figure/${encodeURIComponent(x.id)}'">${icon('back')} Back</button>
    <section class="panel valuebox"><h2>Save this value?</h2>
      <div class="row" style="gap:12px;align-items:center;margin-bottom:10px">${x.images?.[0] ? `<img src="${esc(x.images[0])}" alt="" style="width:64px;height:64px;object-fit:cover;border-radius:10px" referrerpolicy="no-referrer">` : ''}<b>${esc(x.name)}</b></div>
      <div class="big">${usd2(c.median)}</div>
      <div class="small">Middle ${c.basis === 'listed' ? 'asking' : 'sold'} price of ${c.count} eBay ${c.basis === 'listed' ? 'listing' : 'sale'}${c.count === 1 ? '' : 's'} · range ${usd2(c.low)}–${usd2(c.high)}${c.d0 && c.d1 ? ` · sold ${fmtDate(c.d0)} to ${fmtDate(c.d1)}` : ''}</div>
      ${c.basis === 'listed' ? '<p class="notice" style="margin-top:8px">These are asking prices from current listings, not sales.</p>' : ''}
      ${e.ebayCheck ? `<p class="notice" style="margin-top:8px">Replaces your last check: ${usd2(e.ebayCheck.median)} on ${fmtDate(e.ebayCheck.date)}.</p>` : ''}
      ${e.valueOverride != null && e.valueOverride !== '' ? `<p class="notice" style="margin-top:8px">You've set your own value of ${usd2(e.valueOverride)} for this figure. That still takes priority; clear it in My copy to use this eBay price.</p>` : ''}
      <button class="btn primary full" style="margin-top:14px" onclick="confirmCheck('${esc(x.id)}')">Save value</button>
      <a class="btn full" style="margin-top:8px" href="#/figure/${encodeURIComponent(x.id)}">Cancel</a>
    </section>`;
  S.pendingCheck = { id: x.id, c };
}
const words2 = s => String(s).toLowerCase().replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w.length > 2 && !['figuarts', 'the', 'ver', 'edition', 'color'].includes(w));
function confirmCheck(id) {
  const pc = S.pendingCheck; if (!pc || pc.id !== id) return;
  saveCheck(id, pc.c); S.pendingCheck = null;
  try { localStorage.removeItem('fv-pending'); } catch (_) {}
  toast('Value saved'); location.hash = '#/figure/' + encodeURIComponent(id);
}
async function pastePrice(id) {
  let text = '';
  try { text = await navigator.clipboard.readText(); } catch (_) {}
  if (!/^FVPRICE:/.test(text.trim())) text = prompt('Paste the code the price reader copied (it starts with FVPRICE):') || '';
  const m = text.trim().match(/^FVPRICE:(\{.*\})$/s);
  let obj = null; try { obj = m && JSON.parse(m[1]); } catch (_) {}
  const c = obj && parseCheck(obj);
  if (!c) { if (text) toast('That isn\'t a price reader code'); return; }
  location.hash = '#/apply?' + new URLSearchParams({ ...obj, id }).toString();
}
function myCopy(x, e) {
  const q = Math.max(1, +e.qty || 1), v = marketValue(x).v;
  const g = e.paid != null && e.paid !== '' && v != null ? (v - e.paid) * q : null;
  return `<section class="panel"><div class="spread"><h2 style="margin:0">My copy</h2>${g != null ? `<b class="${g >= 0 ? 'up' : 'down'}">${g >= 0 ? '+' : '−'}${usd2(Math.abs(g))}</b>` : ''}</div>
    <div class="kv" style="border:0;align-items:center"><span>Quantity</span><span class="qty"><button onclick="setQty(-1)" aria-label="Fewer">−</button><b>${q}</b><button onclick="setQty(1)" aria-label="More">+</button></span></div>
    <div class="formgrid">
      <div><label class="lbl" for="paid">Price paid (each, $)</label><input id="paid" class="field" type="number" inputmode="decimal" min="0" step=".01" value="${esc(e.paid ?? '')}" placeholder="0.00"></div>
      <div><label class="lbl" for="vo">My own value ($)</label><input id="vo" class="field" type="number" inputmode="decimal" min="0" step=".01" value="${esc(e.valueOverride ?? '')}" placeholder="Use eBay"></div>
      <div><label class="lbl" for="cond">Figure condition</label><select id="cond" class="field">${['', 'Sealed / new', 'Opened – mint', 'Opened – good', 'Loose', 'Damaged / parts'].map(o => `<option ${e.condition === o ? 'selected' : ''} value="${o}">${o || 'Not set'}</option>`).join('')}</select></div>
      <div><label class="lbl" for="box">Box</label><select id="box" class="field">${['', 'Mint', 'Good', 'Worn', 'No box'].map(o => `<option ${e.box === o ? 'selected' : ''} value="${o}">${o || 'Not set'}</option>`).join('')}</select></div>
      <div><label class="lbl" for="acq">Date acquired</label><input id="acq" class="field" type="date" value="${esc(e.acquired || '')}"></div>
      <div><label class="lbl" for="from">Bought from</label><input id="from" class="field" value="${esc(e.from || '')}" placeholder="e.g. eBay, Crunchyroll"></div>
    </div>
    <label class="check"><input id="complete" type="checkbox" ${e.complete ? 'checked' : ''}> Complete with all accessories</label>
    <label class="lbl" for="notes">Notes</label><textarea id="notes" class="field" rows="3">${esc(e.notes || '')}</textarea>
    <button class="btn primary full" style="margin-top:12px" onclick="saveCopy('${esc(x.id)}')">Save</button></section>`;
}
function setQty(d) {
  const id = decodeURIComponent(location.hash.split('/')[2]); const e = entry(id); if (!e) return;
  upsert(id, { qty: Math.max(1, (+e.qty || 1) + d) }); refresh();
}
function saveCopy(id) {
  const num = s => { const v = $(s).value; return v === '' ? null : Math.max(0, +v); };
  upsert(id, { paid: num('#paid'), valueOverride: num('#vo'), condition: $('#cond').value, box: $('#box').value, acquired: $('#acq').value, from: $('#from').value.trim(), complete: $('#complete').checked, notes: $('#notes').value });
  toast('Saved'); refresh();
}
function ebayQuery(x) {
  // character + subtitle, without the dashes Tamashii uses around subtitles
  return ('SH Figuarts ' + x.name.replace(/\s*\([^)]*\)/g, '').replace(/[-–—]+/g, ' ').replace(/\s+/g, ' ')).trim();
}
function goBack() { if (sessionStorage.getItem('fv-nav')) history.back(); else location.hash = '#/catalog'; }

/* single-series line chart with crosshair tooltip */
function drawChart(el, hist) {
  const W = 600, H = 150, P = { l: 44, r: 10, t: 10, b: 22 };
  const pts = hist.filter(h => h.median != null);
  const ys = pts.map(h => h.median), lo = Math.min(...ys), hi = Math.max(...ys), pad = (hi - lo) * 0.15 || hi * 0.1 || 1;
  const y0 = Math.max(0, lo - pad), y1 = hi + pad;
  const X = i => P.l + (pts.length === 1 ? 0 : i / (pts.length - 1)) * (W - P.l - P.r);
  const Y = v => P.t + (1 - (v - y0) / (y1 - y0)) * (H - P.t - P.b);
  const d = pts.map((h, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(h.median).toFixed(1)}`).join('');
  const ticks = [y0 + (y1 - y0) * 0.1, (y0 + y1) / 2, y1 - (y1 - y0) * 0.1];
  el.innerHTML = `<svg viewBox="0 0 ${W} ${H}" preserveAspectRatio="none" role="img" aria-label="Weekly median sold price">
    ${ticks.map(t => `<line x1="${P.l}" x2="${W - P.r}" y1="${Y(t)}" y2="${Y(t)}" stroke="#2f3340" stroke-width="1" vector-effect="non-scaling-stroke"/><text x="${P.l - 6}" y="${Y(t) + 4}" text-anchor="end" fill="#8b8f9c" font-size="11">${usd(t)}</text>`).join('')}
    <text x="${P.l}" y="${H - 4}" fill="#8b8f9c" font-size="11">${fmtDate(pts[0].date)}</text>
    <text x="${W - P.r}" y="${H - 4}" fill="#8b8f9c" font-size="11" text-anchor="end">${fmtDate(pts[pts.length - 1].date)}</text>
    <path d="${d}" stroke="#fb923c" stroke-width="2" fill="none" vector-effect="non-scaling-stroke" stroke-linejoin="round"/>
    <line id="cx" y1="${P.t}" y2="${H - P.b}" stroke="#b4b7c3" stroke-width="1" vector-effect="non-scaling-stroke" visibility="hidden"/>
    <circle id="cd" r="4" fill="#fb923c" stroke="#181a22" stroke-width="2" visibility="hidden"/>
    <rect x="${P.l}" y="0" width="${W - P.l - P.r}" height="${H}" fill="transparent" id="hit"/></svg><div class="tip" id="tip"></div>`;
  const svg = el.querySelector('svg'), tip = el.querySelector('#tip'), cx = el.querySelector('#cx'), cd = el.querySelector('#cd');
  const move = ev => {
    const r = svg.getBoundingClientRect(), px = ((ev.touches?.[0] || ev).clientX - r.left) / r.width * W;
    const i = Math.max(0, Math.min(pts.length - 1, Math.round((px - P.l) / ((W - P.l - P.r) / Math.max(1, pts.length - 1)))));
    const h = pts[i];
    cx.setAttribute('x1', X(i)); cx.setAttribute('x2', X(i)); cd.setAttribute('cx', X(i)); cd.setAttribute('cy', Y(h.median));
    cx.setAttribute('visibility', 'visible'); cd.setAttribute('visibility', 'visible');
    tip.style.display = 'block'; tip.style.left = (X(i) / W * r.width) + 'px'; tip.style.top = (Y(h.median) / H * r.height) + 'px';
    tip.innerHTML = `<b>${usd2(h.median)}</b> · ${fmtDate(h.date)}${h.count ? ` · ${h.count} sold` : ''}`;
  };
  const hide = () => { tip.style.display = 'none'; cx.setAttribute('visibility', 'hidden'); cd.setAttribute('visibility', 'hidden'); };
  svg.addEventListener('pointermove', move); svg.addEventListener('pointerleave', hide); svg.addEventListener('touchmove', move, { passive: true });
}

function viewSettings() {
  tabs('');
  const s = S.store.settings;
  $('#main').innerHTML = `
    <h1 style="margin-bottom:14px">Settings</h1>
    <section class="panel"><h2>Catalog & prices</h2>
      <div class="kv"><span>Figures in catalog</span><span>${S.catalog.filter(x => !x.custom).length}</span></div>
      <div class="kv"><span>Catalog updated</span><span>${fmtDate(S.meta.updated)}</span></div>
      <div class="kv"><span>Figures you've price-checked</span><span>${Object.values(S.store.items).filter(e => e.ebayCheck).length}</span></div>
      ${S.pricesMeta.updated ? `<div class="kv"><span>Weekly eBay values</span><span>${Object.values(S.prices).filter(p => p.median != null).length} · ${fmtDate(S.pricesMeta.updated)}</span></div>` : ''}
      <p class="notice" style="margin-top:8px">The catalog refreshes automatically every week. Only official Bandai Spirits / Tamashii Nations S.H.Figuarts releases are included. Third-party, knock-off and "Demoniacal Fit"-style figures are excluded.</p>
    </section>
    <section class="panel" id="reader"><h2>eBay price reader</h2>
      <p class="muted" style="margin-bottom:10px">A bookmark that reads the sold prices on the eBay page you're looking at and saves the middle price as the figure's value. No eBay account or sign-up needed.</p>
      <div class="row" style="flex-wrap:wrap"><button class="btn primary" onclick="copyBookmark()">Copy bookmark code</button><a class="btn" id="bmlink" href="#" onclick="event.preventDefault();toast('Drag this button to your bookmarks bar')">FV Price</a></div>
      <textarea id="bmcode" class="field" rows="3" hidden readonly style="margin-top:8px;font-size:11px"></textarea>
      <details style="margin-top:12px" open><summary style="cursor:pointer;font-weight:700">Set it up once</summary>
        <p class="desc" style="margin-top:8px"><b>iPhone or iPad (Safari)</b></p>
        <ol class="desc steps"><li>Open this page in <b>Safari</b> (not from the home-screen icon) and tap <b>Copy bookmark code</b>.</li><li>Tap the <b>Share</b> button, then <b>Add Bookmark</b>. Name it <b>FV Price</b> and tap <b>Save</b>.</li><li>Open your bookmarks (the book icon), tap <b>Edit</b>, then tap <b>FV Price</b>.</li><li>Clear the address underneath the name, paste the copied code there, then tap <b>Done</b>.</li></ol>
        <p class="desc"><b>Android (Chrome)</b></p>
        <ol class="desc steps"><li>Tap <b>Copy bookmark code</b>.</li><li>Tap <b>⋮</b> then the <b>☆</b> star to bookmark this page, then <b>Edit</b>.</li><li>Change the name to <b>FV Price</b>, replace the URL with the copied code, and go back to save.</li></ol>
        <p class="desc"><b>Computer</b>: drag the <b>FV Price</b> button above onto your bookmarks bar.</p>
      </details>
      <details style="margin-top:8px"><summary style="cursor:pointer;font-weight:700">Use it</summary>
        <ol class="desc steps" style="margin-top:8px"><li>On a figure's page, tap <b>eBay sold</b>.</li><li>When the eBay results have loaded, run <b>FV Price</b>. On a phone, tap the address bar, type <b>FV Price</b> and tap the bookmark that appears.</li><li>Check the list. Untick anything that isn't the right figure.</li><li>Tap <b>Save to Figuarts Vault</b>, then <b>Save value</b>.</li></ol>
        <p class="notice">Use Figuarts Vault from your home-screen icon? Your phone keeps that app's data separate from Safari, so use <b>Copy for the home-screen app</b> on eBay instead, then tap <b>Paste price</b> on the figure's page.</p>
      </details>
    </section>
    <section class="panel"><h2>Currency</h2>
      <label class="lbl" for="rate">Yen per US dollar for estimating US prices. US retail prices usually work out to about ¥110 per $1, higher than the bank exchange rate, so 110 is the default.</label>
      <div class="row"><input id="rate" class="field" type="number" min="50" max="400" step="1" value="${esc(s.jpyRate)}"><button class="btn" onclick="S.store.settings.jpyRate=+$('#rate').value||110;save();toast('Saved')">Save</button></div>
    </section>
    <section class="panel"><h2>Backup</h2>
      <p class="muted" style="margin-bottom:10px">Your collection is saved on this device only. Back it up to move it to another phone or browser.</p>
      <div class="row" style="flex-wrap:wrap"><button class="btn" onclick="exportBackup()">Back up collection</button><button class="btn" onclick="$('#restore-file').click()">Restore from backup</button><button class="btn" onclick="exportCSV()">Export CSV</button></div>
    </section>
    <section class="panel"><h2>Add a custom figure</h2>
      <p class="muted">Only for an official release that's missing from the catalog. It's saved to this device.</p>
      <label class="lbl" for="cn">Name</label><input id="cn" class="field" placeholder="e.g. Son Goku -Ultra Instinct-">
      <div class="formgrid">
        <div><label class="lbl" for="cc">Character</label><input id="cc" class="field"></div>
        <div><label class="lbl" for="cs">Series</label><input id="cs" class="field" list="serieslist"><datalist id="serieslist">${countBy(S.catalog, 'series').map(s => `<option value="${esc(s[0])}">`).join('')}</datalist></div>
        <div><label class="lbl" for="cd2">Release date</label><input id="cd2" class="field" type="date"></div>
        <div><label class="lbl" for="ct">Release type</label><select id="ct" class="field">${['General Retail', 'Tamashii Web Shop / Premium Bandai', 'Event Exclusive', 'Store Exclusive'].map(o => `<option>${o}</option>`).join('')}</select></div>
        <div><label class="lbl" for="cy">Retail price ($)</label><input id="cy" class="field" type="number" min="0" step=".01"></div>
        <div><label class="lbl" for="ci">Photo URL</label><input id="ci" class="field" type="url" placeholder="https://"></div>
      </div>
      <button class="btn primary full" style="margin-top:12px" onclick="addCustom()">Add figure</button>
      ${S.store.custom.length ? `<h2 style="margin-top:18px">Your custom entries</h2>${S.store.custom.map(c => `<div class="kv"><a href="#/figure/${encodeURIComponent(c.id)}">${esc(c.name)}</a><button class="btn sm danger" onclick="delCustom('${esc(c.id)}')">Delete</button></div>`).join('')}` : ''}
    </section>
    <section class="panel"><h2>Reset</h2><button class="btn danger" onclick="if(confirm('Erase your whole collection and wishlist from this device? Back up first if you might want it again.')){S.store=blankStore();S.store.migratedV1=true;save();rebuildCatalog();toast('Collection erased');route()}">Erase collection on this device</button></section>
    <p class="notice">Figuarts Vault is a fan-made tracker and is not affiliated with Bandai Spirits, Tamashii Nations, Toei Animation or eBay. Product names and photos belong to their owners.</p>`;
  const code = bookmarkletCode();
  $('#bmlink').setAttribute('href', code); $('#bmcode').value = code;
}
function addCustom() {
  const name = $('#cn').value.trim(); if (!name) { toast('Enter a name'); return; }
  const d = $('#cd2').value;
  const c = { id: 'custom-' + slug(name) + '-' + Date.now().toString(36), custom: true, name, character: $('#cc').value.trim(), series: $('#cs').value.trim(), releaseDate: d || null, year: d ? +d.slice(0, 4) : null, releaseType: $('#ct').value, msrpUsd: $('#cy').value ? +$('#cy').value : null, images: $('#ci').value ? [$('#ci').value.trim()] : [] };
  S.store.custom.push(c); save(); rebuildCatalog(); toast('Figure added'); location.hash = '#/figure/' + encodeURIComponent(c.id);
}
function delCustom(id) {
  if (!confirm('Delete this custom entry and any collection details for it?')) return;
  S.store.custom = S.store.custom.filter(c => c.id !== id); delete S.store.items[id]; save(); rebuildCatalog(); viewSettings();
}

/* ---------- export / import ---------- */
function download(name, text, type) { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([text], { type })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000); }
function exportBackup() { download(`figuarts-vault-backup-${today()}.json`, JSON.stringify({ app: 'figuarts-vault', ...S.store }, null, 2), 'application/json'); }
function exportCSV() {
  const cols = ['Name', 'Character', 'Series', 'Release date', 'Release type', 'Retail (JPY)', 'Retail (USD est.)', 'Quantity', 'Paid each (USD)', 'Value each (USD)', 'Value source', 'Condition', 'Box', 'Complete', 'Acquired', 'Notes'];
  const q = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const rows = owned().sort(byDate(1)).map(x => { const e = entry(x.id), mv = marketValue(x); return [x.name, x.character, x.series, x.releaseDate, x.releaseType, x.priceJpy, msrpUsd(x), e.qty || 1, e.paid, mv.v, mv.src, e.condition, e.box, e.complete ? 'yes' : '', e.acquired, e.notes].map(q).join(','); });
  download(`figuarts-collection-${today()}.csv`, [cols.map(q).join(','), ...rows].join('\n'), 'text/csv');
}
$('#restore-file').onchange = async ev => {
  try {
    const d = JSON.parse(await ev.target.files[0].text());
    if (Array.isArray(d)) { // v1 backup file
      if (!confirm('Import figures from an older Figuarts Vault backup?')) return;
      localStorage.setItem(LEGACY_KEY, JSON.stringify(d)); S.store.migratedV1 = false; migrateLegacy(); rebuildCatalog(); route(); return;
    }
    if (d.version !== 2 || typeof d.items !== 'object') throw 0;
    if (!confirm('Replace the collection on this device with this backup?')) return;
    delete d.app; S.store = { ...blankStore(), ...d }; save(); rebuildCatalog(); toast('Backup restored'); route();
  } catch { alert("That file isn't a Figuarts Vault backup."); }
  ev.target.value = '';
};

/* ---------- router ---------- */
function route(keepScroll) {
  const [path, qs] = location.hash.replace(/^#\/?/, '').split('?');
  const params = new URLSearchParams(qs || '');
  const [view, arg] = path.split('/');
  io?.disconnect();
  if (view === 'figure' && arg) viewFigure(decodeURIComponent(arg));
  else if (view === 'catalog') viewCatalog(keepScroll ? new URLSearchParams() : params);
  else if (view === 'collection') viewCollection(params, 'collection');
  else if (view === 'wishlist') viewCollection(params, 'wishlist');
  else if (view === 'settings') viewSettings();
  else if (view === 'apply') viewApply(params);
  else viewHome();
  if (!keepScroll) scrollTo(0, 0);
}
addEventListener('hashchange', () => { sessionStorage.setItem('fv-nav', '1'); route(); });

(async function init() {
  S.store = loadStore();
  await loadData();
  migrateLegacy();
  rebuildCatalog();
  relinkCustom();
  route();
  if ('serviceWorker' in navigator && location.protocol === 'https:') navigator.serviceWorker.register('./sw.js');
})();
