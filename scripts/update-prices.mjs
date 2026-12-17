#!/usr/bin/env node
/**
 * Weekly price refresh → data/prices.json
 *
 * Uses eBay's official Buy APIs (no page scraping):
 *   • Marketplace Insights API  – SOLD listings from the last 90 days (preferred; eBay must
 *     grant your developer app access to it).
 *   • Browse API                – current Buy It Now listings, used only when sold data isn't
 *     available. These are marked basis:"listed" and the app labels them as asking prices.
 *
 * Needs an eBay developer app (free at developer.ebay.com):
 *   EBAY_CLIENT_ID, EBAY_CLIENT_SECRET   (GitHub → Settings → Secrets → Actions)
 * Without them the script exits cleanly and leaves prices.json unchanged.
 *
 * Usage: node scripts/update-prices.mjs [--only t12445,t16237] [--limit 50]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CATALOG = path.join(ROOT, 'data/catalog.json');
const PRICES = path.join(ROOT, 'data/prices.json');
const API = 'https://api.ebay.com';
const args = process.argv.slice(2);
const arg = k => { const i = args.indexOf(k); return i < 0 ? null : args[i + 1]; };
const ONLY = arg('--only')?.split(',');
const LIMIT = +arg('--limit') || Infinity;
const HISTORY_WEEKS = 104;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const today = new Date().toISOString().slice(0, 10);

const { EBAY_CLIENT_ID: ID, EBAY_CLIENT_SECRET: SECRET } = process.env;
if (!ID || !SECRET) {
  console.log('EBAY_CLIENT_ID / EBAY_CLIENT_SECRET not set — skipping price refresh (prices.json unchanged).');
  process.exit(0);
}

async function token(scope) {
  const r = await fetch(`${API}/identity/v1/oauth2/token`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded', authorization: 'Basic ' + Buffer.from(`${ID}:${SECRET}`).toString('base64') },
    body: new URLSearchParams({ grant_type: 'client_credentials', scope }),
  });
  if (!r.ok) return null;
  return (await r.json()).access_token;
}
async function call(url, tok, tries = 3) {
  for (let i = 1; ; i++) {
    const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { authorization: `Bearer ${tok}`, 'X-EBAY-C-MARKETPLACE-ID': 'EBAY_US', accept: 'application/json' } });
    if (r.ok) return r.json();
    if (r.status === 403 || r.status === 401) return { denied: true, status: r.status };
    if (i >= tries) { console.warn(`  ! ${r.status} ${url}`); return null; }
    await sleep(r.status === 429 ? 30000 : 2000 * i);
  }
}

/* ---------- matching ---------- */
const STOP = new Set(['the', 'a', 'of', 'and', 'on', 'in', 'to', 'from', 'with', 'ver', 'version', 'edition', 'set', 'sh', 'figuarts', 's', 'h']);
const words = s => String(s).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').split(' ').filter(w => w && !STOP.has(w));
// Things that aren't a complete official figure, or aren't official at all
const JUNK = /\b(lot|bundle|custom|ko|k\.o\.?|fake|bootleg|replica|knock ?off|unofficial|demoniacal|dasin|great ?toys|gt model|kong ?studio|kid ?nation|3d ?print|recast|repaint|parts? only|head only|heads only|hands? only|box only|empty box|no figure|stand only|effects? only|accessor(y|ies) only|figuarts ?zero|figuarts ?mini|ichiban|banpresto|grandista|solid edge|dxf|funko|lego|keychain|poster|manual only|read description)\b/i;
const EXCL = /\b(sdcc|nycc|comic ?con|event exclusive|exclusive color|event color|tamashii nations? ?20\d\d|tnt|premium color|limited color)\b/i;

// Parenthetical notes like "(2012 Release)" or "(SDCC 2019)" aren't reliably in listing titles
const baseName = x => x.ebayName || x.name.replace(/\s*\([^)]*\)/g, '').trim();
function queryFor(x) {
  // e.g. "S.H.Figuarts Son Goku A Saiyan Raised on Earth"
  return 'S.H.Figuarts ' + baseName(x).replace(/[-–—〈〉()"]/g, ' ').replace(/\s+/g, ' ').trim();
}
function matches(x, title) {
  const t = String(title).toLowerCase();
  if (!/figuarts|s\.?\s?h\.?\s?f\b|shf\b/.test(t)) return false;
  if (JUNK.test(t)) return false;
  const isExcl = /event|exclusive|store|limited|nations/i.test(x.releaseType || '') || EXCL.test(x.name) || /sdcc|event|exclusive/i.test(x.name);
  if (!isExcl && EXCL.test(t)) return false;
  const want = [...new Set(words(baseName(x)))];
  if (!want.length) return false;
  const tw = new Set(words(t));
  const hit = want.filter(w => tw.has(w) || (w.length > 4 && t.includes(w))).length;
  return hit / want.length >= (want.length <= 3 ? 1 : 0.7);
}
function stats(prices) {
  const s = [...prices].sort((a, b) => a - b);
  if (!s.length) return null;
  const q = p => { const i = (s.length - 1) * p, lo = Math.floor(i); return s[lo] + (s[Math.ceil(i)] - s[lo]) * (i - lo); };
  // Drop outliers (IQR fence) once there are enough sales
  let k = s;
  if (s.length >= 5) { const iqr = q(0.75) - q(0.25); k = s.filter(v => v >= q(0.25) - 1.5 * iqr && v <= q(0.75) + 1.5 * iqr); }
  const med = k.length % 2 ? k[(k.length - 1) / 2] : (k[k.length / 2 - 1] + k[k.length / 2]) / 2;
  const r2 = v => Math.round(v * 100) / 100;
  return { median: r2(med), mean: r2(k.reduce((a, b) => a + b, 0) / k.length), low: r2(k[0]), high: r2(k[k.length - 1]), count: k.length };
}

/* ---------- main ---------- */
(async () => {
  const cat = JSON.parse(await fs.readFile(CATALOG, 'utf8'));
  let prev = { items: {} };
  try { prev = JSON.parse(await fs.readFile(PRICES, 'utf8')); } catch {}
  const insightsTok = await token('https://api.ebay.com/oauth/api_scope/buy.marketplace.insights');
  const browseTok = await token('https://api.ebay.com/oauth/api_scope');
  if (!browseTok && !insightsTok) { console.error('Could not get an eBay access token — check EBAY_CLIENT_ID / EBAY_CLIENT_SECRET.'); process.exit(1); }
  let useSold = !!insightsTok;
  console.log(useSold ? 'Using eBay Marketplace Insights (sold listings).' : 'Marketplace Insights not granted — using Browse API (current listings).');

  const items = cat.items.filter(x => (!ONLY || ONLY.includes(x.id)) && !(x.upcoming && !x.reissues)).slice(0, LIMIT);
  const out = { ...prev.items };
  let n = 0, priced = 0;
  for (const x of items) {
    n++;
    const q = queryFor(x);
    let rows = [], basis = 'sold';
    if (useSold) {
      const d = await call(`${API}/buy/marketplace_insights/v1_beta/item_sales/search?q=${encodeURIComponent(q)}&limit=200`, insightsTok);
      if (d?.denied) { useSold = false; console.log('Marketplace Insights access denied — switching to Browse API.'); }
      else rows = (d?.itemSales || []).filter(s => s.lastSoldPrice?.currency === 'USD')
        .map(s => ({ title: s.title, price: +s.lastSoldPrice.value, date: (s.lastSoldDate || '').slice(0, 10), url: s.itemWebUrl, cond: s.condition }));
    }
    if (!useSold) {
      basis = 'listed';
      const d = await call(`${API}/buy/browse/v1/item_summary/search?q=${encodeURIComponent(q)}&limit=100&filter=${encodeURIComponent('buyingOptions:{FIXED_PRICE},priceCurrency:USD,itemLocationCountry:US')}`, browseTok);
      rows = (d?.itemSummaries || []).filter(s => s.price?.currency === 'USD')
        .map(s => ({ title: s.title, price: +s.price.value + (+s.shippingOptions?.[0]?.shippingCost?.value || 0), date: today, url: s.itemWebUrl, cond: s.condition }));
    }
    const good = rows.filter(r => r.price > 5 && matches(x, r.title));
    const st = stats(good.map(r => r.price));
    const old = prev.items[x.id] || {};
    const history = (old.history || []).filter(h => h.date !== today);
    if (st) {
      history.push({ date: today, median: st.median, count: st.count });
      out[x.id] = {
        ...st, basis, updated: today, query: q,
        recent: good.sort((a, b) => String(b.date).localeCompare(String(a.date))).slice(0, 8).map(({ title, price, date, url }) => ({ title, price, date, url })),
        history: history.slice(-HISTORY_WEEKS),
      };
      priced++;
    } else if (old.median != null) {
      out[x.id] = { ...old, query: q, stale: true }; // keep last known value, flag as stale
    }
    if (n % 50 === 0) console.log(`  ${n}/${items.length} · ${priced} priced`);
    await sleep(250);
  }
  await fs.writeFile(PRICES, JSON.stringify({
    updated: today, currency: 'USD',
    source: useSold ? 'eBay sold listings, last 90 days (Marketplace Insights API)' : 'eBay current Buy It Now listings (Browse API)',
    items: out,
  }));
  console.log(`Priced ${priced} of ${items.length} figures → data/prices.json`);
})();
