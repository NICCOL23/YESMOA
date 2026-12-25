import { readFile } from 'node:fs/promises';
import * as cheerio from 'cheerio';

const files = ['cpu-prices-reference.json', 'ram-prices-reference.json', 'storage-prices-reference.json'];
const base = process.env.SUPABASE_URL;
const secret = process.env.SUPABASE_SERVICE_ROLE_KEY;
if (!base || !secret) throw new Error('SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY are required');

function key(value) {
  return value.normalize('NFKC').toLowerCase().replace(/[\u200b-\u200d\ufeff]/g, '').replace(/[^a-z0-9가-힣]+/g, '');
}
function sourceName(row) {
  let name = row.name;
  if (row.category === 'CPU') name = name.replace(/^(Intel|AMD)\s+/i, '');
  if (['RAM', 'HDD'].includes(row.category)) name = name.replace(/^(데스크탑|노트북|서버)\s+/, '');
  return key(name);
}
async function json(path) {
  const r = await fetch(base + '/rest/v1/rpc/' + path, {
    method: 'POST',
    headers: { apikey: secret, Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
    body: JSON.stringify(path === 'yesmoa_prices_get' ? { p_kind: 'normal' } : { p_changes: globalThis.pendingChanges }),
    signal: AbortSignal.timeout(30000)
  });
  if (!r.ok) throw new Error(path + ' failed: HTTP ' + r.status + ' ' + (await r.text()).slice(0, 500));
  return r.json();
}
async function readPage(url) {
  const r = await fetch(url, { headers: { 'User-Agent': 'YESMOA price sync (+https://yesmoa.kr/)' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error('Source HTTP ' + r.status + ': ' + url);
  const html = await r.text();
  const $ = cheerio.load(html);
  const rows = [];
  $('tr').each((_, tr) => {
    const cells = $(tr).children('td');
    if (cells.length < 3) return;
    const name = $(cells[1]).text().replace(/\s+/g, ' ').trim();
    const priceText = $(cells[2]).text().replace(/\s+/g, ' ').trim();
    if (!/^[\d,]+\s*원$/.test(priceText)) return;
    const price = Number(priceText.replace(/[^\d]/g, ''));
    if (name && Number.isSafeInteger(price)) rows.push({ name, price });
  });
  if (!rows.length) throw new Error('No price rows in ' + url);
  return rows;
}
const refs = (await Promise.all(files.map(async file => JSON.parse(await readFile(file, 'utf8')).rows))).flat();
const urls = [...new Set(refs.map(row => row.source))];
if (urls.length < 60 || refs.length < 700) throw new Error('Reference catalog is unexpectedly small');
const pages = new Map();
for (let i = 0; i < urls.length; i += 3) {
  const batch = urls.slice(i, i + 3);
  const result = await Promise.all(batch.map(readPage));
  batch.forEach((url, j) => pages.set(url, result[j]));
}
const current = await json('yesmoa_prices_get');
if (!Array.isArray(current) || current.length < 700) throw new Error('YESMOA catalog is unexpectedly small');
const byName = new Map();
for (const row of current) {
  const id = row.category + '|' + row.name;
  if (byName.has(id)) throw new Error('Duplicate YESMOA product: ' + id);
  byName.set(id, row);
}
const changes = [];
let matched = 0;
for (const ref of refs) {
  const candidates = pages.get(ref.source).filter(row => key(row.name) === sourceName(ref));
  if (candidates.length !== 1) continue;
  const own = byName.get(ref.category + '|' + ref.name);
  if (!own || own.kind !== 'normal' || own.unit !== ref.unit || !Number.isSafeInteger(own.version)) continue;
  const price = candidates[0].price;
  if (price === 0 && ref.price !== 0) continue;
  matched++;
  if (own.price === price) continue;
  if (own.price != null && Math.abs(price - own.price) > 50000 && Math.abs(price - own.price) > Math.max(own.price, 1) * 0.5) {
    throw new Error('Unusually large change for ' + own.id + ': ' + own.price + ' -> ' + price);
  }
  changes.push({ id: own.id, version: own.version, price });
}
if (matched < Math.ceil(refs.length * 0.95)) throw new Error('Only ' + matched + '/' + refs.length + ' products matched; no prices changed');
if (new Set(changes.map(row => row.id)).size !== changes.length) throw new Error('Duplicate update IDs');
console.log('Matched ' + matched + '/' + refs.length + ', changes ' + changes.length);
if (changes.length) {
  globalThis.pendingChanges = changes;
  const result = await json('yesmoa_prices_auto_sync');
  console.log('Updated ' + JSON.stringify(result));
}