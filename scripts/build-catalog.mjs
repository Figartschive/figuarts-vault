#!/usr/bin/env node
/**
 * Builds data/catalog.json: every official S.H.Figuarts Dragon Ball release,
 * from Bandai Spirits' own Tamashii Web database (tamashiiweb.com).
 *
 * Sources
 *   1. /api/site-item/search_item.php  – current product DB (newest + upcoming items)
 *   2. /sitemap.xml                    – every legacy product page back to 2009
 *   3. /item/<id>/?wovn=en             – each product page, with Tamashii's official English text
 *
 * Only pages whose brand is S.H.Figuarts and whose series is a Dragon Ball title are kept,
 * so Figuarts ZERO / mini, third-party and knock-off products are never included.
 *
 * Incremental: data/tamashii-scan.json remembers which ids were already checked, so the
 * weekly job only downloads new pages plus recent / upcoming Dragon Ball pages.
 *
 * Usage: node scripts/build-catalog.mjs [--full] [--concurrency 4]
 */
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const BASE = 'https://tamashiiweb.com';
const CATALOG = path.join(ROOT, 'data/catalog.json');
const SCAN = path.join(ROOT, 'data/tamashii-scan.json');
const CACHE_DIR = process.env.TAMASHII_CACHE || '';            // optional local html cache (dev only)
const args = process.argv.slice(2);
const FULL = args.includes('--full');
const CONC = +(args[args.indexOf('--concurrency') + 1] || 4) || 4;
const UA = 'Mozilla/5.0 (compatible; FiguartsVaultCatalog/1.0; personal collection tracker)';
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url, { json = false, tries = 4 } = {}) {
  for (let i = 1; ; i++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000), headers: { 'user-agent': UA, 'accept-language': 'en-US,en;q=0.8,ja;q=0.6' } });
      if (r.status === 404) return null;
      if (!r.ok) throw new Error(`HTTP ${r.status}`);
      return json ? await r.json() : await r.text();
    } catch (e) {
      if (i >= tries) { console.warn(`  ! ${url}: ${e.message}`); return undefined; }
      await sleep(1500 * i);
    }
  }
}
async function readJSON(f, fb) { try { return JSON.parse(await fs.readFile(f, 'utf8')); } catch { return fb; } }

/* ---------- html helpers ---------- */
const decode = s => String(s ?? '')
  .replace(/<!--[\s\S]*?-->/g, '')
  .replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')
  .replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>')
  .replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&hellip;/g, '…').replace(/&yen;/g, '¥')
  .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
  .replace(/[ \t]+/g, ' ').replace(/ *\n */g, '\n').trim();
const wovnSrc = s => (String(s).match(/<!--wovn-src:([\s\S]*?)-->/) || [])[1]?.replace(/\s+/g, ' ').trim() || decode(s).replace(/\s+/g, ' ').trim();
const between = (h, a, b) => { const i = h.indexOf(a); if (i < 0) return ''; const j = h.indexOf(b, i + a.length); return h.slice(i + a.length, j < 0 ? undefined : j); };

const TYPE = {
  '一般店頭販売商品': 'General Retail',
  '魂ウェブ商店販売商品': 'Tamashii Web Shop (P-Bandai)',
  '魂ストア限定商品': 'Tamashii Store Exclusive',
  'TAMASHII NATION開催記念商品': 'Tamashii Nations Event Exclusive',
  '魂ストアイベント開催記念商品': 'Tamashii Store Event Exclusive',
  'その他イベント限定商品': 'Event Exclusive',
  'その他限定商品': 'Limited Edition',
};
const SERIES = {
  'dragonball': 'Dragon Ball', 'dragonball_series': 'Dragon Ball', 'dragonball-z': 'Dragon Ball Z', 'dragonball_gt': 'Dragon Ball GT',
  'dragonball_super': 'Dragon Ball Super', 'dragonball_super_sh': 'Dragon Ball Super: Super Hero',
  'dragonball_super_bro': 'Dragon Ball Super: Broly', 'dragonball_daima': 'Dragon Ball DAIMA',
  'dragonball_super_beerus': 'Dragon Ball Super', 'dragonball_kai': 'Dragon Ball Z Kai',
};

function parseItem(id, h) {
  const brandHref = (h.match(/productMain__brand"><a href="\/item_brand\/([^/"?]+)/) || [])[1] || '';
  const infoBlock = between(h, 'class="productInfoList"', '</dl>');
  // Series: the info table on newer pages, the "character" breadcrumb trail on older ones
  const crumbs = [...h.matchAll(/<ol itemscope[^>]*BreadcrumbList[^>]*>([\s\S]*?)<\/ol>/g)].map(m => m[1]).join(' ');
  const charHref = [...(infoBlock + ' ' + crumbs).matchAll(/href="\/item_character\/([^/"?]+)/g)].map(m => m[1]);
  const nameRaw = between(h, 'productMain__name">', '</span>');
  const nameJa = wovnSrc(nameRaw);
  let name = decode(nameRaw).replace(/^S\.?H\.?\s?Figuarts\s+/i, '');
  const tags = [...name.matchAll(/[\[【]([^\]】]*)[\]】]/g)].map(m => m[1]);
  const RESALE_TAG = /shipment|lottery|best selection|re-?release|reissue|re-?sale|additional|再販|抽選|出荷|再受注|追加/i;
  const resaleTag = tags.some(t => RESALE_TAG.test(t));
  name = name.replace(/[\[【]([^\]】]*)[\]】]/g, (m, t) => RESALE_TAG.test(t) ? '' : t + ' ').replace(/\s+/g, ' ').trim();
  const brandAlt = (h.match(/productMain__brand">[\s\S]*?alt="([^"]*)"/) || [])[1] || '';
  const caption = (h.match(/data-caption="([^"]*)"/) || [])[1] || '';
  const isSHF = brandHref === 'shfiguarts' || (!brandHref && /^S\.H\.Figuarts$/i.test(brandAlt));
  const dbCodes = charHref.filter(c => /dragon_?ball/i.test(c));
  const seriesCode = dbCodes.find(c => c !== 'dragonball_series') || dbCodes[0];
  const isDB = !!seriesCode || /ドラゴンボール|DRAGON BALL/i.test(caption);
  const info = infoBlock;
  const dd = label => { const m = info.match(new RegExp(`<dt>(?:<!--wovn-src:\\s*)?\\s*${label}[\\s\\S]*?</dt>\\s*<dd[^>]*>([\\s\\S]*?)</dd>`)); return m ? m[1] : ''; };
  const priceHtml = dd('(?:メーカー希望小売価格|販売価格|価格)');
  const priceTxt = decode(priceHtml);
  const priceJpy = +(priceTxt.match(/¥\s*([\d,]+)/) || [])[1]?.replace(/,/g, '') || null;
  const relHtml = dd('(?:発売|発送|お届け)[日月]?');
  const times = [...relHtml.matchAll(/datetime="([\d-]+)"/g)].map(m => m[1]);
  const initialJa = wovnSrc((relHtml.match(/<span>([\s\S]*?)<\/span>/) || [])[1] || '');
  const initial = jaDate(initialJa.replace(/^.*?：/, ''));
  const catJa = wovnSrc(between(h, 'productMain__category', '</p>').replace(/^[^>]*>/, ''));
  const resale = /productMain__resaleIcon[\s\S]{0,200}再販/.test(h);
  const lead = decode(between(h, 'class="detailSec__lead">', '</h2>'));
  const txt = [...h.matchAll(/class="detailSec__txt">([\s\S]*?)<\/p>/g)].map(m => decode(m[1])).filter(Boolean).join('\n\n');
  const spec = label => { const m = h.match(new RegExp(`<dt><!--wovn-src:${label}-->[^<]*</dt>\\s*<dd>([\\s\\S]*?)</dd>`)); return m ? decode(m[1]) : ''; };
  const mainImgs = between(h, 'productMainImg__items', '</ul>');
  const images = [...new Set([...mainImgs.matchAll(/data-fancybox="images" href="([^"]+)"/g)].map(m => m[1]))]
    .filter(u => /\.(jpe?g|png|webp)$/i.test(u)).map(u => u.startsWith('http') ? u : BASE + u);
  return {
    isSHF, isDB, keep: isSHF && isDB,
    item: {
      id: 't' + id, tamashiiId: +id, name, nameJa,
      series: seriesCode && seriesCode !== 'dragonball_series' && SERIES[seriesCode] ? SERIES[seriesCode] : null, // filled in later if generic
      releaseDate: initial || times[0] || null,
      reissues: initial && times[0] && times[0] !== initial ? [times[0]] : [],
      releaseType: TYPE[catJa] || (catJa ? 'Limited Edition' : 'General Retail'),
      priceJpy, priceNote: /税抜|tax excl|excl/i.test(priceTxt) ? '(excl. tax)' : /税込|incl/i.test(priceTxt) ? '(incl. tax)' : '',
      resale: resale || resaleTag,
      description: [lead, txt].filter(Boolean).join('\n\n').slice(0, 1500),
      contents: spec('セット内容'), size: spec('商品サイズ'),
      images,
      url: `${BASE}/item/${id}/?wovn=en`,
    },
  };
}
function jaDate(s) {
  const m = String(s).match(/(\d{4})年(?:(\d{1,2})月)?(?:(\d{1,2})日)?/);
  if (!m) return null;
  return [m[1], m[2]?.padStart(2, '0'), m[3]?.padStart(2, '0')].filter(Boolean).join('-');
}
function guessSeries(x) {
  const s = `${x.name} ${x.nameJa}`;
  if (/DAIMA|ダイマ/i.test(s)) return 'Dragon Ball DAIMA';
  if (/super hero|スーパーヒーロー|gamma|ガンマ|orange piccolo|オレンジピッコロ|cell max|セルマックス|hedo|ヘド/i.test(s)) return 'Dragon Ball Super: Super Hero';
  if (/beerus|ビルス|whis|ウイス|black|ブラック|zamasu|ザマス|jiren|ジレン|\bhit\b|ヒット|toppo|トッポ|dyspo|ディスポ|kale|ケール|caulifla|カリフラ|kefla|ケフラ|cabba|キャベ|golden|ゴールデン|god|ゴッド|ssgss|blue|ブルー|ultra instinct|身勝手|ultra ego|我儘|granolah|グラノラ|moro|モロ|champa|シャンパ|vados|ヴァドス|goku black|super saiyan rosé|超(?!サイヤ人[234]?$)|resurrection|復活|tournament of power|力の大会/i.test(s)) return 'Dragon Ball Super';
  if (/\bgt\b|super saiyan 4|超サイヤ人4|baby|ベビー|omega shenron|一星龍|super 17|超17号|pan.*gt|goku jr|悟空ジュニア/i.test(s)) return 'Dragon Ball GT';
  if (/kid|少年期|幼年期|adventure|大冒険|red ribbon|レッドリボン|tao pai pai|桃白白|great demon king|ピッコロ大魔王|king piccolo|arale|アラレ|bulma's (motor|bike)|ブルマのバイク|kintoun|筋斗雲|tournament|天下一|shenron|神龍|oolong|ウーロン|puar|プーアル|launch|ランチ|yamcha -|master roshi|亀仙人|chi-?chi|チチ/i.test(s)) return 'Dragon Ball';
  return 'Dragon Ball Z';
}

/* ---------- character tagging (for browse-by-character) ---------- */
const CHARACTERS = [
  ['Goku Black', /goku black|ゴクウブラック/i], ['Gogeta', /gogeta|ゴジータ/i], ['Vegito', /vegito|vegetto|ベジット/i],
  ['Gotenks', /gotenks|ゴテンクス/i], ['Son Goten', /goten|悟天/i], ['Son Gohan', /gohan|悟飯|saiyaman|サイヤマン/i],
  ['Son Goku', /goku|悟空/i], ['Vegeta', /vegeta|ベジータ/i], ['Trunks', /trunks|トランクス/i], ['Bardock', /bardock|バーダック/i],
  ['Broly', /broly|ブロリー/i], ['Gine', /gine|ギネ/i], ['Raditz', /raditz|ラディッツ/i], ['Nappa', /nappa|ナッパ/i],
  ['Piccolo', /piccolo|ピッコロ/i], ['Krillin', /krillin|kuririn|クリリン/i], ['Tien Shinhan', /tien|tenshinhan|天津飯/i],
  ['Yamcha', /yamcha|ヤムチャ/i], ['Chiaotzu', /chiaotzu|chaozu|餃子|チャオズ/i], ['Master Roshi', /roshi|亀仙人/i],
  ['Bulma', /bulma|ブルマ/i], ['Chi-Chi', /chi-?chi|チチ/i], ['Videl', /videl|ビーデル/i], ['Panzy', /panzy|パンジ/i], ['Pan', /\bpan\b|^パン$|パン(?=[-〈(（])/i],
  ['Mr. Satan', /satan|サタン/i], ['Majin Buu', /\bbuu\b|ブウ/i], ['Dabura', /dabura|ダーブラ/i], ['Babidi', /babidi|バビディ/i],
  ['Frieza', /frieza|freeza|フリーザ/i], ['Cooler', /cooler|クウラ/i], ['King Cold', /king cold|コルド/i],
  ['Cell', /\bcell\b|セル(?!フ)/i], ['Android 16', /android ?16|人造人間16号/i], ['Android 17', /android ?17|人造人間17号/i],
  ['Android 18', /android ?18|人造人間18号/i], ['Android 19', /android ?19|人造人間19号/i], ['Android 21', /android ?(no\.? ?)?21|21号/i], ['Android 20 (Dr. Gero)', /android ?20|gero|ゲロ/i],
  ['Gamma 1 & 2', /gamma|ガンマ/i], ['Dr. Hedo', /hedo|ヘド/i], ['Ginyu Force', /ginyu|guldo|jeice|recoome|burter|ギニュー|グルド|ジース|リクーム|バータ/i],
  ['Zarbon', /zarbon|ザーボン/i], ['Dodoria', /dodoria|ドドリア/i], ['Beerus', /beerus|ビルス/i], ['Whis', /whis|ウイス/i],
  ['Jiren', /jiren|ジレン/i], ['Hit', /\bhit\b|ヒット/i], ['Zamasu', /zamasu|ザマス/i], ['Kale', /kale|ケール/i], ['Caulifla', /caulifla|カリフラ/i],
  ['Kefla', /kefla|ケフラ/i], ['Toppo', /toppo|トッポ/i], ['Dyspo', /dyspo|ディスポ/i], ['Cabba', /cabba|キャベ/i], ['Janemba', /janemba|ジャネンバ/i],
  ['Turles', /turles|ターレス/i], ['Baby', /\bbaby\b|ベビー/i], ['Omega Shenron', /omega shenron|一星龍/i], ['Shenron', /shenron|神龍/i],
  ['Glorio', /glorio|グロリオ/i], ['Supreme Kai', /kai\b|界王神/i], ['Gomah', /gomah|ゴマー/i], ['Majin Kuu', /kuu|クウ/i],
  ['Hercule', /hercule/i], ['Nail', /\bnail\b|ネイル/i], ['Guru (Grand Elder)', /elder|最長老/i], ['Android 13', /android ?13|13号/i],
  ['Pikkon', /pikkon|パイクーハン/i], ['Goku Jr.', /goku jr|悟空ジュニア/i], ['Arale', /arale|アラレ/i], ['Ox-King', /ox.?king|牛魔王/i],
  ['Puar', /puar|プーアル/i], ['Oolong', /oolong|ウーロン/i], ['Launch', /launch|ランチ/i], ['Tao Pai Pai', /tao ?pai|桃白白/i],
  ['Mr. Popo', /popo|ポポ/i], ['Kami', /\bkami\b|神様/i], ['Garlic Jr.', /garlic|ガーリック/i], ['Hirudegarn', /hirudegarn|ヒルデガーン/i],
  ['Uub', /\buub\b|ウーブ/i], ['Granolah', /granolah|グラノラ/i], ['Moro', /\bmoro\b|モロ/i], ['Champa', /champa|シャンパ/i],
  ['Cumber', /cumber|カンバー/i], ['Fu', /\bfu\b|フー/i], ['Masked Saiyan', /masked saiyan|仮面のサイヤ人/i], ['Fortuneteller Baba', /baba|占いババ/i], ['Yajirobe', /yajirobe|ヤジロベー/i], ['Korin', /korin|カリン/i],
];
function character(x) {
  const main = s => String(s || '').split(/\s+-|-(?=\S)|<|〈|＜|\(|（|～/)[0];
  for (const s of [`${main(x.name)} ${main(x.nameJa)}`, `${x.name} ${x.nameJa}`])
    for (const [n, re] of CHARACTERS) if (re.test(s)) return n;
  return x.name.replace(/\s*-.*$/, '').replace(/^(SUPER SAIYAN( GOD)?( SUPER SAIYAN)?( \d)?|ULTRA INSTINCT|PERFECT|FULL POWER)\s+/i, '')
    .toLowerCase().replace(/\b\w/g, c => c.toUpperCase());
}
// Tamashii's English names are often ALL CAPS; make them readable.
const KEEP_CAPS = new Set(['GT', 'DAIMA', 'SDCC', 'NYCC', 'TV', 'EX', 'SP', 'II', 'III', 'IV', 'SSGSS', 'DBZ', 'UI', 'TNS', 'DX', 'SH', 'NO', 'OVA', 'WF', 'USA', 'CC']);
function titleCase(s) {
  s = s.replace(/[A-Za-z][A-Za-z'’]*/g, w => {
    if (KEEP_CAPS.has(w.toUpperCase())) return w.toUpperCase();
    if (w !== w.toUpperCase() || w.length === 1) return w;
    return w[0] + w.slice(1).toLowerCase();
  });
  return s.replace(/(?<=[A-Za-z0-9,] )(Of|The|And|In|On|From|To|With|For|An?|Ver)\b(?![ ]*[-)>〉])/g, w => w === 'Ver' ? w : w.toLowerCase())
    .replace(/\s+/g, ' ').trim();
}

/* ---------- main ---------- */
async function apiIds() {
  const ids = new Set();
  for (let p = 1; p < 50; p++) {
    const d = await get(`${BASE}/api/site-item/search_item.php?brandCode[]=shfiguarts&characterCode[]=dragonball_series&per_page=40&current_page=${p}&area=japan&sort=2`, { json: true });
    if (!d?.data) break;
    d.data.forEach(x => ids.add(String(x.tamashiiWebId)));
    if (p >= (d.pagination?.lastPage || 0)) break;
    await sleep(400);
  }
  return ids;
}
async function sitemapIds() {
  const x = await get(`${BASE}/sitemap.xml`);
  return new Set([...(x || '').matchAll(/\/item\/(\d+)\/?</g)].map(m => m[1]));
}
async function fetchCached(id, en) {
  const f = CACHE_DIR && path.join(CACHE_DIR, id + (en ? '' : '.ja') + '.html');
  if (f) { try { return await fs.readFile(f, 'utf8'); } catch {} }
  const h = await get(`${BASE}/item/${id}/${en ? '?wovn=en' : ''}`);
  await sleep(200); // be polite to tamashiiweb.com
  if (h && f) { await fs.mkdir(CACHE_DIR, { recursive: true }); await fs.writeFile(f, h); }
  return h;
}
// The Japanese page is ~5x faster (the English one goes through a translation proxy), so use it
// to decide whether a page is a Dragon Ball S.H.Figuarts product, then fetch English only for those.
async function page(id) {
  if (CACHE_DIR) { try { return await fs.readFile(path.join(CACHE_DIR, id + '.html'), 'utf8'); } catch {} }
  const ja = await fetchCached(id, false);
  if (!ja) return ja;
  const r = parseItem(id, ja);
  if (!r.keep) return ja;
  return (await fetchCached(id, true)) || ja;
}

if (args[0] === '--parse') { // debug: node scripts/build-catalog.mjs --parse page.html
  const r = parseItem(path.basename(args[1]).replace(/\D/g, '') || '0', await fs.readFile(args[1], 'utf8'));
  r.item.name = titleCase(r.item.name); r.item.character = character(r.item);
  console.log(JSON.stringify(r, null, 1)); process.exit(0);
}

// Confirmed US launch prices (data/us-prices.json) override the yen-converted estimate
async function applyUsPrices(items) {
  const d = await readJSON(path.join(ROOT, 'data/us-prices.json'), {});
  const us = d.prices || {}, launch = d.launchJpy || {};
  for (const x of items) {
    if (x.tamashiiId && us[x.tamashiiId] != null) x.msrpUsd = us[x.tamashiiId];
    if (x.tamashiiId && launch[x.tamashiiId] != null) x.launchJpy = launch[x.tamashiiId];
  }
}

// Re-apply data/legacy.json to the existing catalog without crawling (after editing legacy.json)
if (args.includes('--legacy-only')) {
  const cat = await readJSON(CATALOG, { items: [] });
  const legacy = (await readJSON(path.join(ROOT, 'data/legacy.json'), { items: [] })).items || [];
  const today = new Date().toISOString().slice(0, 10);
  const items = [...cat.items.filter(x => !x.legacy), ...legacy.map(l => {
    const x = { images: [], ...l, legacy: true };
    x.character ||= character(x); x.series ||= guessSeries(x);
    x.year = x.releaseDate ? +x.releaseDate.slice(0, 4) : null;
    x.upcoming = !!x.releaseDate && x.releaseDate > today.slice(0, x.releaseDate.length);
    return x;
  })].sort((a, b) => String(b.releaseDate || '9999').localeCompare(String(a.releaseDate || '9999')) || (b.tamashiiId || 0) - (a.tamashiiId || 0));
  await applyUsPrices(items);
  await fs.writeFile(CATALOG, JSON.stringify({ ...cat, count: items.length, items }, null, 1));
  console.log(`Applied ${legacy.length} legacy entries → ${items.length} figures`);
  process.exit(0);
}

(async () => {
  const old = await readJSON(CATALOG, { items: [] });
  const scan = await readJSON(SCAN, { checked: {} }); // id -> 1 (Dragon Ball SHF) | 0 (other)
  const oldById = new Map((old.items || []).filter(x => x.tamashiiId && !x.legacy).map(x => [String(x.tamashiiId), x]));
  console.log('Fetching product lists…');
  const [api, sm] = await Promise.all([apiIds(), sitemapIds()]);
  console.log(`  API: ${api.size} Dragon Ball S.H.Figuarts ids · sitemap: ${sm.size} product pages`);
  const recent = new Date(Date.now() - 120 * 864e5).toISOString().slice(0, 10);
  const todo = new Set();
  for (const id of api) todo.add(id);                                               // always refresh live DB
  for (const id of sm) if (FULL || !(id in scan.checked)) todo.add(id);             // new pages
  for (const x of old.items || []) if (x.tamashiiId && (FULL || !x.releaseDate || x.releaseDate >= recent)) todo.add(String(x.tamashiiId)); // upcoming/recent
  const ids = [...todo].sort((a, b) => b - a);
  console.log(`Checking ${ids.length} product pages (concurrency ${CONC})…`);
  const found = new Map([...oldById].filter(([id]) => !todo.has(id)));
  let done = 0, kept = 0;
  const queue = [...ids];
  await Promise.all(Array.from({ length: CONC }, async () => {
    while (queue.length) {
      const id = queue.shift();
      const h = await page(id);
      done++;
      if (h === undefined) { if (oldById.has(id)) found.set(id, oldById.get(id)); continue; } // network failure: keep old
      if (h === null) { scan.checked[id] = 0; continue; }
      const r = parseItem(id, h);
      scan.checked[id] = r.keep ? 1 : 0;
      if (r.keep || (api.has(id) && r.isSHF)) { found.set(id, r.item); kept++; }
      if (done % 250 === 0) { console.log(`  ${done}/${ids.length} · ${kept} Dragon Ball found`); await fs.writeFile(SCAN, JSON.stringify(scan)); }
    }
  }));

  // merge re-release pages into the original release
  const OVR = await readJSON(path.join(ROOT, 'data/name-overrides.json'), {});
  const items = [...found.values()].map(x => ({ ...x, name: OVR[x.tamashiiId] || titleCase(x.name || x.nameJa) }));
  const byJa = new Map();
  items.sort((a, b) => String(a.releaseDate || '9999').localeCompare(String(b.releaseDate || '9999')) || a.tamashiiId - b.tamashiiId);
  const out = [];
  for (const x of items) {
    const key = (x.nameJa || x.name).replace(/[\[【][^\]】]*[\]】]/g, '').replace(/^S\.H\.Figuarts/i, '').replace(/\s+/g, '');
    const orig = byJa.get(key);
    if (orig && x.resale) {
      orig.reissues = [...new Set([...(orig.reissues || []), ...(x.reissues?.length ? x.reissues : [x.releaseDate]), ...(x.releaseDate !== orig.releaseDate ? [] : [])])].filter(Boolean).sort();
      orig.reissueIds = [...new Set([...(orig.reissueIds || []), x.tamashiiId])];
      if (!orig.images?.length) orig.images = x.images;
      if (!orig.description) orig.description = x.description;
      continue;
    }
    byJa.set(key, x);
    out.push(x);
  }
  // Official releases with no Tamashii page any more (see data/legacy.json)
  const legacy = (await readJSON(path.join(ROOT, 'data/legacy.json'), { items: [] })).items || [];
  for (const l of legacy) out.push({ images: [], ...l, legacy: true });
  const today = new Date().toISOString().slice(0, 10);
  for (const x of out) {
    x.character ||= character(x);
    x.series ||= guessSeries(x);
    x.year = x.releaseDate ? +x.releaseDate.slice(0, 4) : null;
    x.upcoming = !!x.releaseDate && x.releaseDate > today.slice(0, x.releaseDate.length);
    if (x.reissues && !x.reissues.length) delete x.reissues;
    delete x.resale;
  }
  // Same name, different release (e.g. Tamashii Web Shop vs event) → say which one
  const seen = new Map(); for (const x of out) seen.set(x.name, (seen.get(x.name) || 0) + 1);
  for (const x of out) if (seen.get(x.name) > 1 && x.releaseType !== 'General Retail') x.name += ` (${x.releaseType.replace(/ \(P-Bandai\)/, '')})`;
  out.sort((a, b) => String(b.releaseDate || '9999').localeCompare(String(a.releaseDate || '9999')) || b.tamashiiId - a.tamashiiId);
  await applyUsPrices(out);
  await fs.mkdir(path.dirname(CATALOG), { recursive: true });
  await fs.writeFile(CATALOG, JSON.stringify({
    updated: today, source: 'Bandai Spirits Tamashii Web (tamashiiweb.com) — official S.H.Figuarts Dragon Ball releases',
    count: out.length, items: out,
  }, null, 1));
  await fs.writeFile(SCAN, JSON.stringify(scan));
  console.log(`Wrote ${out.length} figures to data/catalog.json (${out.filter(x => x.upcoming).length} upcoming).`);
})();
