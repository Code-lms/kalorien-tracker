// Lebensmittel: BLS (lokal als JSON) und eigene Lebensmittel (Supabase).
// Alle Nährwerte sind pro 100 g.

export const NUTRIENTS = ['kcal', 'protein', 'carbs', 'fat', 'sat_fat', 'fiber', 'sugar', 'salt'];

let blsFoods = null;
let blsByCode = new Map();

export function norm(text) {
  return String(text)
    .toLowerCase()
    .replace(/ß/g, 'ss')
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '');
}

export async function loadBls(url = 'data/bls.json') {
  if (blsFoods) return blsFoods;
  const res = await fetch(url);
  if (!res.ok) throw new Error('BLS-Daten konnten nicht geladen werden');
  const data = await res.json();
  const idx = Object.fromEntries(data.fields.map((f, i) => [f, i]));
  blsFoods = data.items.map((it) => {
    const food = { ref: 'bls:' + it[idx.code], name: it[idx.name], brand: null, source: 'bls', portion_g: null };
    for (const n of NUTRIENTS) food[n] = it[idx[n]];
    food._n = norm(food.name);
    return food;
  });
  blsByCode = new Map(blsFoods.map((f) => [f.ref, f]));
  return blsFoods;
}

export function blsFood(ref) {
  return blsByCode.get(ref) || null;
}

export function customToFood(row) {
  const food = {
    ref: 'food:' + row.id,
    id: row.id,
    name: row.name,
    brand: row.brand,
    barcode: row.barcode,
    portion_g: row.portion_g != null ? Number(row.portion_g) : null,
    source: row.source === 'openfoodfacts' ? 'openfoodfacts' : 'custom',
  };
  for (const n of NUTRIENTS) food[n] = row[n] != null ? Number(row[n]) : null;
  food._n = norm(food.name + ' ' + (food.brand || ''));
  return food;
}

// Alltagswörter, die im BLS anders heißen
const SYNONYMS = {
  nudel: 'teigwaren', nudeln: 'teigwaren', pasta: 'teigwaren', spaghetti: 'teigwaren',
  huhn: 'hahnchen', huhnchen: 'hahnchen', chicken: 'hahnchen',
  hafermilch: 'haferdrink', sojamilch: 'sojadrink', mandelmilch: 'mandeldrink', reismilch: 'reisdrink',
  ei: 'eier', kartoffeln: 'kartoffel', tomaten: 'tomate', karotte: 'mohre', karotten: 'mohre', mohren: 'mohre',
  semmel: 'brotchen', semmeln: 'brotchen', topfen: 'quark', schlagsahne: 'sahne', obers: 'sahne',
};
const compact = (s) => s.replace(/[\s\-]+/g, '');

function alternatives(token) {
  const alts = [token];
  if (SYNONYMS[token]) alts.push(SYNONYMS[token]);
  if (token.length > 5 && /(en|n|e|s)$/.test(token)) alts.push(token.replace(/(en|n|e|s)$/, ''));
  return alts;
}

function matchScore(food, alt) {
  const n = food._n;
  const c = food._c;
  const ac = compact(alt);
  if (c === ac) return 0;                                             // exakt
  const re = escapeRe(alt);
  if (new RegExp('^' + re + '([^a-z0-9]|$)').test(n)) return 1;       // ganzes Wort am Anfang
  if (new RegExp('(^|[^a-z0-9])' + re + '([^a-z0-9]|$)').test(n)) return 2; // ganzes Wort
  if (c.startsWith(ac)) return 3;                                     // Namensanfang
  if (new RegExp('(^|[^a-z0-9])' + re).test(n)) return 4;             // Wortanfang
  if (n.includes(alt) || c.includes(ac)) return 5;                    // irgendwo
  return null;
}

// Suche: alle Suchwörter müssen vorkommen (auch ohne Leerzeichen, z. B.
// "haferflocken" findet "Hafer Flocken"). Sortierung nach Trefferqualität des
// ersten Worts, dann kürzere Namen zuerst; eigene Lebensmittel werden bevorzugt.
export function searchFoods(query, customFoods, limit = 40) {
  const tokens = norm(query).split(/\s+/).filter(Boolean);
  if (!tokens.length) return [];
  const alts = tokens.map(alternatives);
  const pool = customFoods.concat(blsFoods || []);
  const hits = [];
  for (const f of pool) {
    if (!f._c) f._c = compact(f._n);
    let first = null;
    let ok = true;
    for (let i = 0; i < alts.length; i++) {
      let best = null;
      for (const a of alts[i]) {
        const sc = matchScore(f, a);
        if (sc != null && (best == null || sc < best)) best = sc;
      }
      if (best == null) { ok = false; break; }
      if (i === 0) first = best;
    }
    if (!ok) continue;
    let score = first * 1000 + f._n.length;
    if (f.source !== 'bls') score -= 1500;
    hits.push([score, f]);
  }
  hits.sort((a, b) => a[0] - b[0]);
  return hits.slice(0, limit).map((h) => h[1]);
}

function escapeRe(s) {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

// Nährwerte für eine Menge berechnen. Fehlende Werte bleiben null.
export function scale(food, grams) {
  const out = {};
  for (const n of NUTRIENTS) {
    const v = food[n];
    if (v == null) { out[n] = null; continue; }
    const digits = n === 'salt' ? 100 : 10;
    out[n] = Math.round((v * grams / 100) * digits) / digits;
  }
  return out;
}

// Pro-100-g-Werte aus einem gespeicherten Eintrag zurückrechnen.
export function entryToFood(e) {
  const food = { ref: e.food_ref, name: e.food_name, brand: null, source: 'entry', portion_g: Number(e.grams) };
  for (const n of NUTRIENTS) food[n] = e[n] != null ? Number(e[n]) * 100 / Number(e.grams) : null;
  return food;
}
