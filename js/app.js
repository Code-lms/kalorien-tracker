import { supabase } from './supabase.js';
import { APP_VERSION } from './config.js';
import {
  loadBls, blsFood, customToFood, searchFoods, scale, entryToFood, NUTRIENTS,
} from './foods.js';

// ---------------------------------------------------------------
// Grundlagen
// ---------------------------------------------------------------
const MEALS = [
  { id: 'fruehstueck', label: 'Frühstück', short: 'Früh', color: 'var(--m-fruehstueck)' },
  { id: 'mittag', label: 'Mittagessen', short: 'Mittag', color: 'var(--m-mittag)' },
  { id: 'abend', label: 'Abendessen', short: 'Abend', color: 'var(--m-abend)' },
  { id: 'snack', label: 'Snacks', short: 'Snack', color: 'var(--m-snack)' },
];
const MEAL = Object.fromEntries(MEALS.map((m) => [m.id, m]));

const S = {
  user: null,
  profiles: [],
  viewing: null,
  date: iso(new Date()),
  entries: [],
  foods: [],
  tab: 'diary',
  foodQuery: '',
};

const $ = (sel) => document.querySelector(sel);
const root = $('#root');
const sheet = $('#sheet');
const backdrop = $('#sheet-backdrop');

const ICON = {
  left: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 5l-7 7 7 7"/></svg>',
  right: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  diary: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="4.5"/></svg>',
  foods: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><path d="M12 7c-1.5-2-5-2.2-6.3.6C4.4 10.5 6 17 9 19c1.2.8 2.2.2 3 .2s1.8.6 3-.2c3-2 4.6-8.5 3.3-11.4C17 4.8 13.5 5 12 7z"/><path d="M12 7c0-2 1-3.5 2.5-4"/></svg>',
  profile: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8"><circle cx="12" cy="8.5" r="3.8"/><path d="M4.5 20c1.3-3.6 4.2-5.3 7.5-5.3s6.2 1.7 7.5 5.3" stroke-linecap="round"/></svg>',
};

function esc(s) {
  return String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
function fmt(n, digits = 0) {
  if (n == null || Number.isNaN(n)) return '–';
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits }).format(n);
}
// Für Eingabefelder: ohne Tausenderpunkt, sonst wird 1.234 als 1,234 gelesen
function fmtIn(n, digits = 1) {
  if (n == null || Number.isNaN(n)) return '';
  return new Intl.NumberFormat('de-DE', { maximumFractionDigits: digits, useGrouping: false }).format(n);
}
function parseNum(v) {
  if (v == null) return null;
  const s = String(v).trim().replace(',', '.');
  if (s === '') return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}
function iso(d) {
  const z = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}`;
}
function addDays(str, n) {
  const d = new Date(str + 'T12:00:00');
  d.setDate(d.getDate() + n);
  return iso(d);
}
function dateLabel(str) {
  const today = iso(new Date());
  const d = new Date(str + 'T12:00:00');
  const long = d.toLocaleDateString('de-DE', { weekday: 'long', day: 'numeric', month: 'long' });
  if (str === today) return { title: 'Heute', sub: long };
  if (str === addDays(today, -1)) return { title: 'Gestern', sub: long };
  if (str === addDays(today, 1)) return { title: 'Morgen', sub: long };
  return { title: d.toLocaleDateString('de-DE', { weekday: 'short', day: 'numeric', month: 'short' }), sub: long };
}
function profileOf(id) {
  return S.profiles.find((p) => p.id === id) || null;
}
function me() {
  return profileOf(S.user.id);
}

let toastTimer;
function toast(msg) {
  const t = $('#toast');
  t.textContent = msg;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { t.hidden = true; }, 2600);
}
function fail(err) {
  console.error(err);
  const offline = !navigator.onLine || /fetch|network/i.test(err?.message || '');
  toast(offline ? 'Keine Verbindung. Nichts gespeichert.' : 'Fehler: ' + (err?.message || 'unbekannt'));
}
function must({ data, error }) {
  if (error) throw error;
  return data;
}

// ---------------------------------------------------------------
// Daten laden
// ---------------------------------------------------------------
async function loadProfiles() {
  S.profiles = must(await supabase.from('profiles').select('*').order('display_name'));
}
async function loadFoods() {
  S.foods = must(await supabase.from('foods').select('*').order('name')).map(customToFood);
}
async function loadEntries() {
  S.entries = must(await supabase.from('entries').select('*')
    .eq('user_id', S.viewing).eq('eaten_on', S.date).order('created_at'));
}
async function loadRecent() {
  const rows = must(await supabase.from('entries').select('*')
    .eq('user_id', S.user.id).order('created_at', { ascending: false }).limit(150));
  const seen = new Set();
  const out = [];
  for (const e of rows) {
    if (seen.has(e.food_ref)) continue;
    seen.add(e.food_ref);
    const food = foodByRef(e.food_ref) || entryToFood(e);
    out.push({ food, grams: Number(e.grams) });
    if (out.length >= 15) break;
  }
  return out;
}
function foodByRef(ref) {
  if (ref.startsWith('bls:')) return blsFood(ref);
  return S.foods.find((f) => f.ref === ref) || null;
}

// ---------------------------------------------------------------
// Start
// ---------------------------------------------------------------
async function boot() {
  if ('serviceWorker' in navigator) {
    navigator.serviceWorker.register('sw.js').catch(() => {});
  }
  loadBls().catch(fail);

  const { data: { session } } = await supabase.auth.getSession();
  if (session) await start(session.user);
  else renderLogin();

  supabase.auth.onAuthStateChange((event) => {
    if (event === 'SIGNED_OUT') { S.user = null; closeSheet(); renderLogin(); }
  });

  document.addEventListener('visibilitychange', async () => {
    if (document.visibilityState !== 'visible' || !S.user || !sheet.hidden) return;
    try {
      await Promise.all([loadProfiles(), loadFoods(), loadEntries()]);
      render();
    } catch { /* still offline – keep current view */ }
  });
}

async function start(user) {
  S.user = user;
  S.viewing = user.id;
  try {
    await Promise.all([loadProfiles(), loadFoods(), loadEntries()]);
  } catch (err) { fail(err); }
  render();
}

// ---------------------------------------------------------------
// Login
// ---------------------------------------------------------------
function renderLogin() {
  root.className = '';
  root.innerHTML = `
    <main class="login">
      <img class="login-mark" src="icons/icon-180.png" alt="">
      <div>
        <h1>FAT BELLY</h1>
        <p>Melde dich mit dem Account an, den ihr in Supabase angelegt habt.</p>
      </div>
      <form class="form" id="login-form">
        <label class="field"><span>E-Mail</span>
          <input class="input" type="email" name="email" autocomplete="username" required></label>
        <label class="field"><span>Passwort</span>
          <input class="input" type="password" name="password" autocomplete="current-password" required></label>
        <p class="error" id="login-error" hidden></p>
        <button class="btn btn-primary" type="submit">Anmelden</button>
      </form>
    </main>`;
  $('#login-form').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(ev.target);
    const btn = ev.target.querySelector('button');
    const errEl = $('#login-error');
    btn.disabled = true;
    errEl.hidden = true;
    const { data, error } = await supabase.auth.signInWithPassword({
      email: String(f.get('email')).trim(), password: String(f.get('password')),
    });
    btn.disabled = false;
    if (error) {
      errEl.textContent = /invalid/i.test(error.message)
        ? 'E-Mail oder Passwort stimmt nicht.'
        : 'Anmelden fehlgeschlagen: ' + error.message;
      errEl.hidden = false;
      return;
    }
    await start(data.user);
  });
}

// ---------------------------------------------------------------
// App-Rahmen
// ---------------------------------------------------------------
function render() {
  root.className = 'app';
  let page = '';
  if (S.tab === 'diary') page = renderDiary();
  if (S.tab === 'foods') page = renderFoods();
  if (S.tab === 'profile') page = renderProfile();
  const tab = (id, label) => `<button data-act="tab" data-tab="${id}" ${S.tab === id ? 'aria-current="page"' : ''}>${ICON[id]}<span>${label}</span></button>`;
  root.innerHTML = page + `<nav class="tabbar">${tab('diary', 'Tagebuch')}${tab('foods', 'Lebensmittel')}${tab('profile', 'Profil')}</nav>`;
  if (S.tab === 'foods') bindFoodSearch();
}

root.addEventListener('click', async (ev) => {
  const el = ev.target.closest('[data-act]');
  if (!el || !root.contains(el)) return;
  const act = el.dataset.act;
  try {
    if (act === 'tab') { S.tab = el.dataset.tab; render(); window.scrollTo(0, 0); }
    if (act === 'person') { S.viewing = el.dataset.id; await loadEntries(); render(); }
    if (act === 'day') {
      const n = Number(el.dataset.n);
      S.date = n === 0 ? iso(new Date()) : addDays(S.date, n);
      await loadEntries(); render();
    }
    if (act === 'add') openAdd(el.dataset.meal);
    if (act === 'edit-entry') openEditEntry(S.entries.find((e) => e.id === el.dataset.id));
    if (act === 'new-food') openFoodForm(null);
    if (act === 'edit-food') openFoodForm(S.foods.find((f) => f.id === el.dataset.id));
    if (act === 'logout') await supabase.auth.signOut();
  } catch (err) { fail(err); }
});

// ---------------------------------------------------------------
// Tagebuch
// ---------------------------------------------------------------
function totalsOf(entries) {
  const t = {}; const missing = {};
  for (const n of NUTRIENTS) { t[n] = 0; missing[n] = false; }
  for (const e of entries) {
    for (const n of NUTRIENTS) {
      if (e[n] == null) missing[n] = true;
      else t[n] += Number(e[n]);
    }
  }
  return { t, missing };
}

function renderDiary() {
  const prof = profileOf(S.viewing) || { display_name: '', kcal_goal: 2000, protein_goal: 0, carbs_goal: 0, fat_goal: 0 };
  const isMe = S.viewing === S.user.id;
  const { t, missing } = totalsOf(S.entries);
  const goal = prof.kcal_goal;
  const kcal = t.kcal;
  const rest = goal - kcal;
  const dl = dateLabel(S.date);

  const people = S.profiles.length > 1 ? `
    <div class="people" role="group" aria-label="Tagebuch von">
      ${S.profiles.map((p) => `<button data-act="person" data-id="${p.id}" aria-pressed="${p.id === S.viewing}">${esc(p.id === S.user.id ? p.display_name + ' (du)' : p.display_name)}</button>`).join('')}
    </div>` : '';

  const scaleMax = Math.max(goal, kcal, 1);
  const mealKcal = Object.fromEntries(MEALS.map((m) => [m.id, S.entries.filter((e) => e.meal === m.id).reduce((s, e) => s + Number(e.kcal), 0)]));
  const segs = MEALS.filter((m) => mealKcal[m.id] > 0)
    .map((m) => `<i style="width:${(mealKcal[m.id] / scaleMax) * 100}%;background:${m.color}"></i>`).join('');
  const goalMark = kcal > goal ? `<span class="goal-mark" style="left:${(goal / scaleMax) * 100}%"></span>` : '';

  const macro = (name, key, goalKey, color) => {
    const v = t[key]; const g = prof[goalKey];
    const pct = g ? Math.min(100, (v / g) * 100) : 0;
    return `<div class="macro"><div class="name">${name}</div>
      <div class="val">${missing[key] && v > 0 ? '<small>mind. </small>' : ''}${fmt(v)}<small> / ${fmt(g)} g</small></div>
      <div class="bar"><i style="width:${pct}%;background:${color}"></i></div></div>`;
  };
  const extra = (name, key, unit, d = 0) =>
    `<div><span>${name}</span><b>${missing[key] && t[key] > 0 ? 'mind. ' : ''}${missing[key] && t[key] === 0 ? '–' : fmt(t[key], d) + ' ' + unit}</b></div>`;

  const meals = MEALS.map((m) => {
    const list = S.entries.filter((e) => e.meal === m.id);
    const rows = list.map((e) => {
      const inner = `<span class="main"><span class="title">${esc(e.food_name)}</span><span class="sub">${fmt(Number(e.grams))} g</span></span><span class="side">${fmt(Number(e.kcal))} kcal</span>`;
      return isMe
        ? `<button class="row" data-act="edit-entry" data-id="${e.id}">${inner}</button>`
        : `<div class="row">${inner}</div>`;
    }).join('');
    const add = isMe ? `<button class="row row-add" data-act="add" data-meal="${m.id}">${ICON.plus}<span class="main">Hinzufügen</span></button>` : '';
    const empty = !isMe && !list.length ? '<div class="empty">Nichts eingetragen.</div>' : '';
    return `<section class="meal">
      <div class="meal-head"><h2><span class="dot" style="background:${m.color}"></span>${m.label}</h2>
        <span class="kcal">${mealKcal[m.id] ? fmt(mealKcal[m.id]) + ' kcal' : ''}</span></div>
      <div class="list">${rows}${add}${empty}</div></section>`;
  }).join('');

  return `
    <header class="topbar">
      ${people}
      <div class="datebar">
        <button class="date-btn" data-act="day" data-n="0" aria-label="Zu heute springen">
          <h1>${dl.title}</h1><div class="date-sub">${dl.sub}</div>
        </button>
        <div class="datebar-nav">
          <button class="icon-btn" data-act="day" data-n="-1" aria-label="Vorheriger Tag">${ICON.left}</button>
          <button class="icon-btn" data-act="day" data-n="1" aria-label="Nächster Tag">${ICON.right}</button>
        </div>
      </div>
      ${!isMe ? `<p class="viewing-note">Du siehst das Tagebuch von ${esc(prof.display_name)}. Eintragen kann nur ${esc(prof.display_name)} selbst.</p>` : ''}
    </header>
    <main class="page">
      <section class="summary" aria-label="Tagesübersicht">
        <div class="remaining ${rest < 0 ? 'over' : ''}">
          <span class="big">${fmt(Math.abs(rest))}</span>
          <span class="label">${rest < 0 ? 'kcal über dem Ziel' : 'kcal übrig'}</span>
        </div>
        <p class="eaten-line">${fmt(kcal)} von ${fmt(goal)} kcal gegessen</p>
        <div class="plate" role="img" aria-label="${fmt(kcal)} von ${fmt(goal)} kcal">${segs}${goalMark}</div>
        <div class="plate-legend">${MEALS.map((m) => `<span><span class="dot" style="background:${m.color}"></span>${m.short} ${fmt(mealKcal[m.id])}</span>`).join('')}</div>
        <div class="macros">
          ${macro('Protein', 'protein', 'protein_goal', 'var(--protein)')}
          ${macro('Kohlenhydrate', 'carbs', 'carbs_goal', 'var(--carbs)')}
          ${macro('Fett', 'fat', 'fat_goal', 'var(--fat)')}
        </div>
        <div class="extras">
          ${extra('Zucker', 'sugar', 'g')}
          ${extra('Ballaststoffe', 'fiber', 'g')}
          ${extra('Ges. Fett', 'sat_fat', 'g')}
          ${extra('Salz', 'salt', 'g', 1)}
        </div>
      </section>
      ${meals}
    </main>`;
}

// ---------------------------------------------------------------
// Bottom Sheet
// ---------------------------------------------------------------
// iOS: Seite hinter dem Sheet festhalten, sonst springt sie beim Öffnen der Tastatur
let lockedY = 0;
function lockScroll() {
  lockedY = window.scrollY;
  Object.assign(document.body.style, { position: 'fixed', top: `-${lockedY}px`, left: '0', right: '0' });
}
function unlockScroll() {
  Object.assign(document.body.style, { position: '', top: '', left: '', right: '' });
  window.scrollTo(0, lockedY);
}
// Sichtbaren Bereich (ohne Tastatur) als CSS-Variablen bereitstellen
function syncViewport() {
  const vv = window.visualViewport;
  if (!vv) return;
  const r = document.documentElement.style;
  r.setProperty('--vvh', vv.height + 'px');
  r.setProperty('--vvtop', vv.offsetTop + 'px');
}
if (window.visualViewport) {
  window.visualViewport.addEventListener('resize', syncViewport);
  window.visualViewport.addEventListener('scroll', syncViewport);
  syncViewport();
}
function focusNoScroll(el, select = false) {
  if (!el) return;
  el.focus({ preventScroll: true });
  if (select) el.select();
}

function openSheet(html) {
  if (sheet.hidden) lockScroll();
  sheet.innerHTML = html;
  sheet.hidden = false;
  backdrop.hidden = false;
  syncViewport();
}
function closeSheet() {
  const wasOpen = !sheet.hidden;
  sheet.hidden = true;
  backdrop.hidden = true;
  sheet.innerHTML = '';
  sheet.onclick = null;
  sheet.oninput = null;
  sheet.onsubmit = null;
  if (document.activeElement) document.activeElement.blur();
  if (wasOpen) unlockScroll();
}
backdrop.addEventListener('click', closeSheet);

function foodRow(f, extraAttrs = '', sub = '') {
  const tag = f.source === 'bls' ? 'BLS' : f.source === 'openfoodfacts' ? 'Produkt' : f.source === 'entry' ? 'Zuletzt' : 'Eigenes';
  return `<button class="row" ${extraAttrs}>
    <span class="main"><span class="title">${esc(f.name)}</span>
      <span class="sub">${sub || (f.brand ? esc(f.brand) + ' · ' : '') + '<span class="source-tag">' + tag + '</span>'}</span></span>
    <span class="side">${fmt(f.kcal)} kcal</span></button>`;
}

// ---------------------------------------------------------------
// Eintragen: Suche → Menge
// ---------------------------------------------------------------
function openAdd(meal) {
  const st = { meal, query: '', recent: null, results: [] };

  const renderResults = () => {
    const box = sheet.querySelector('#results');
    if (!box) return;
    if (!st.query.trim()) {
      if (st.recent == null) { box.innerHTML = '<div class="empty">Lade zuletzt Gegessenes …</div>'; return; }
      const recent = st.recent.length
        ? `<div class="section-label">Zuletzt gegessen</div><div class="list">${st.recent.map((r, i) => foodRow(r.food, `data-pick="recent" data-i="${i}"`, `${fmt(r.grams)} g zuletzt`)).join('')}</div>`
        : '';
      box.innerHTML = recent + `
        <div class="section-label">Nicht gefunden?</div>
        <div class="list"><button class="row row-add" data-pick="new">${ICON.plus}<span class="main">Eigenes Lebensmittel anlegen</span></button></div>
        <p class="per100" style="margin:14px 4px">Suche in 7.140 Lebensmitteln aus dem Bundeslebensmittelschlüssel und in euren eigenen.</p>`;
      return;
    }
    st.results = searchFoods(st.query, S.foods);
    box.innerHTML = st.results.length
      ? `<div class="list">${st.results.map((f, i) => foodRow(f, `data-pick="result" data-i="${i}"`)).join('')}</div>
         <div class="list" style="margin-top:14px"><button class="row row-add" data-pick="new">${ICON.plus}<span class="main">Eigenes Lebensmittel anlegen</span></button></div>`
      : `<div class="empty">Kein Treffer für „${esc(st.query)}“. Versuch ein allgemeineres Wort oder leg es selbst an.</div>
         <div class="list"><button class="row row-add" data-pick="new">${ICON.plus}<span class="main">„${esc(st.query)}“ anlegen</span></button></div>`;
  };

  const showSearch = () => {
    openSheet(`
      <div class="sheet-head">
        <button class="btn-plain" data-x="close">Abbrechen</button>
        <h2>${MEAL[meal].label}</h2>
        <span style="min-width:84px"></span>
      </div>
      <div class="sheet-search"><input class="search" id="q" type="search" placeholder="Lebensmittel suchen" autocomplete="off" autocorrect="off" enterkeyhint="search" value="${esc(st.query)}"></div>
      <div class="sheet-body" id="results"></div>`);
    renderResults();
    const q = sheet.querySelector('#q');
    focusNoScroll(q);
    sheet.oninput = (ev) => { if (ev.target.id === 'q') { st.query = ev.target.value; renderResults(); } };
    sheet.onclick = (ev) => {
      if (ev.target.closest('[data-x="close"]')) return closeSheet();
      const pick = ev.target.closest('[data-pick]');
      if (!pick) return;
      if (pick.dataset.pick === 'new') {
        return openFoodForm(null, { name: st.query, onSaved: (food) => showAmount(food, food.portion_g || 100, showSearch) });
      }
      if (pick.dataset.pick === 'recent') {
        const r = st.recent[Number(pick.dataset.i)];
        return showAmount(r.food, r.grams, showSearch);
      }
      const f = st.results[Number(pick.dataset.i)];
      showAmount(f, f.portion_g || 100, showSearch);
    };
  };

  const showAmount = (food, grams, back) => {
    amountSheet({
      food, grams, meal: st.meal, back, actionLabel: 'Eintragen',
      onSave: async (g, m) => {
        const vals = scale(food, g);
        must(await supabase.from('entries').insert({
          user_id: S.user.id, eaten_on: S.date, meal: m,
          food_ref: food.ref, food_name: food.name, grams: g, ...vals,
        }));
        closeSheet();
        S.viewing = S.user.id;
        await loadEntries(); render();
        toast('Eingetragen');
      },
    });
  };

  showSearch();
  loadRecent().then((r) => { st.recent = r; renderResults(); }).catch(() => { st.recent = []; renderResults(); });
}

// Mengen-Ansicht, genutzt für Neu-Eintragen und Bearbeiten
function amountSheet({ food, grams, meal, back, actionLabel, onSave, onDelete }) {
  let m = meal;
  const chips = [50, 100, 150, 200, 250];
  const portion = food.portion_g && !chips.includes(food.portion_g) ? food.portion_g : null;

  openSheet(`
    <div class="sheet-head">
      <button class="btn-plain" data-x="back">${back ? 'Zurück' : 'Abbrechen'}</button>
      <h2>${esc(food.name)}</h2>
      <span style="min-width:84px"></span>
    </div>
    <div class="sheet-body">
      <p class="per100">Pro 100 g: ${fmt(food.kcal)} kcal · ${fmt(food.protein, 1)} g Protein · ${fmt(food.carbs, 1)} g Kohlenhydrate · ${fmt(food.fat, 1)} g Fett</p>
      <label class="amount"><input id="grams" type="text" inputmode="decimal" value="${fmtIn(grams, 1)}" aria-label="Menge in Gramm"><span>g</span></label>
      <div class="chips">
        ${portion ? `<button class="chip" data-g="${portion}">1 Portion (${fmt(portion)} g)</button>` : ''}
        ${chips.map((c) => `<button class="chip" data-g="${c}">${c} g</button>`).join('')}
      </div>
      <div class="meal-pick" role="group" aria-label="Mahlzeit">
        ${MEALS.map((x) => `<button data-meal="${x.id}" aria-pressed="${x.id === m}"><span class="dot" style="background:${x.color}"></span>${x.short}</button>`).join('')}
      </div>
      <div class="preview" id="preview"></div>
      <button class="btn btn-primary" style="width:100%" data-x="save">${actionLabel}</button>
      ${onDelete ? '<button class="btn btn-danger" style="width:100%;margin-top:8px" data-x="delete">Eintrag löschen</button>' : ''}
    </div>`);

  const input = sheet.querySelector('#grams');
  const preview = () => {
    const g = parseNum(input.value) || 0;
    const v = scale(food, g);
    sheet.querySelector('#preview').innerHTML = `
      <div class="kcal-line">${fmt(v.kcal)} <small>kcal</small></div>
      <div class="macro-line"><span><b>${fmt(v.protein, 1)}</b> g P</span><span><b>${fmt(v.carbs, 1)}</b> g K</span><span><b>${fmt(v.fat, 1)}</b> g F</span></div>`;
  };
  preview();
  focusNoScroll(input, true);

  let confirmDelete = false;
  sheet.oninput = (ev) => { if (ev.target === input) preview(); };
  sheet.onclick = async (ev) => {
    const x = ev.target.closest('[data-x]')?.dataset.x;
    const chip = ev.target.closest('[data-g]');
    const mealBtn = ev.target.closest('[data-meal]');
    if (chip) { input.value = fmtIn(Number(chip.dataset.g), 1); preview(); return; }
    if (mealBtn) {
      m = mealBtn.dataset.meal;
      sheet.querySelectorAll('[data-meal]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.meal === m)));
      return;
    }
    if (x === 'back') return back ? back() : closeSheet();
    if (x === 'save') {
      const g = parseNum(input.value);
      if (!g || g <= 0) { toast('Bitte eine Menge in Gramm eingeben.'); input.focus(); return; }
      const btn = ev.target.closest('button');
      btn.disabled = true;
      try { await onSave(g, m); } catch (err) { btn.disabled = false; fail(err); }
    }
    if (x === 'delete') {
      const btn = ev.target.closest('button');
      if (!confirmDelete) { confirmDelete = true; btn.textContent = 'Wirklich löschen?'; return; }
      btn.disabled = true;
      try { await onDelete(); } catch (err) { btn.disabled = false; fail(err); }
    }
  };
}

function openEditEntry(e) {
  if (!e) return;
  const food = entryToFood(e);
  amountSheet({
    food, grams: Number(e.grams), meal: e.meal, back: null, actionLabel: 'Speichern',
    onSave: async (g, m) => {
      must(await supabase.from('entries').update({ grams: g, meal: m, ...scale(food, g) }).eq('id', e.id));
      closeSheet(); await loadEntries(); render(); toast('Gespeichert');
    },
    onDelete: async () => {
      must(await supabase.from('entries').delete().eq('id', e.id));
      closeSheet(); await loadEntries(); render(); toast('Gelöscht');
    },
  });
}

// ---------------------------------------------------------------
// Eigene Lebensmittel
// ---------------------------------------------------------------
function renderFoods() {
  return `
    <header class="topbar"><h1 class="page-title" style="margin:0">Lebensmittel</h1></header>
    <main class="page">
      <p class="form-note" style="margin:4px 4px 12px">Hier stehen eure eigenen Lebensmittel, z. B. euer Flat White. Die 7.140 Lebensmittel aus dem Bundeslebensmittelschlüssel findet ihr direkt beim Eintragen.</p>
      <input class="search" id="food-q" type="search" placeholder="Eigene durchsuchen" value="${esc(S.foodQuery)}" autocomplete="off">
      <div class="list" style="margin-top:12px"><button class="row row-add" data-act="new-food">${ICON.plus}<span class="main">Neues Lebensmittel</span></button></div>
      <div id="food-list" style="margin-top:12px"></div>
    </main>`;
}
function bindFoodSearch() {
  const q = $('#food-q');
  const draw = () => {
    const term = S.foodQuery.trim();
    const list = term ? searchFoods(term, S.foods, 500).filter((f) => f.source !== 'bls') : S.foods;
    $('#food-list').innerHTML = list.length
      ? `<div class="list">${list.map((f) => foodRow(f, `data-act="edit-food" data-id="${f.id}"`, `${f.brand ? esc(f.brand) + ' · ' : ''}pro 100 g${f.portion_g ? ' · Portion ' + fmt(f.portion_g) + ' g' : ''}`)).join('')}</div>`
      : `<div class="empty">${term ? 'Kein eigenes Lebensmittel gefunden.' : 'Noch keine eigenen Lebensmittel. Leg Dinge an, die im BLS fehlen, etwa euren Lieblingskaffee.'}</div>`;
  };
  q.addEventListener('input', () => { S.foodQuery = q.value; draw(); });
  draw();
}

function openFoodForm(food, { name = '', onSaved = null } = {}) {
  const v = (k) => (food ? fmtIn(food[k], k === 'salt' ? 2 : 1) : '');
  const num = (k, label, req = false) =>
    `<label class="field"><span>${label}${req ? ' *' : ''}</span><input class="input" name="${k}" inputmode="decimal" autocomplete="off" value="${v(k)}"></label>`;
  openSheet(`
    <form id="food-form" style="display:contents" novalidate autocomplete="off">
    <div class="sheet-head">
      <button class="btn-plain" type="button" data-x="close">Abbrechen</button>
      <h2>${food ? 'Lebensmittel bearbeiten' : 'Neues Lebensmittel'}</h2>
      <button class="btn-plain" type="submit" style="font-weight:600">Sichern</button>
    </div>
    <div class="sheet-body form">
      <label class="field"><span>Name *</span><input class="input" name="name" autocomplete="off" autocorrect="off" value="${esc(food ? food.name : name)}" placeholder="z. B. Flat White mit Hafermilch"></label>
      <label class="field"><span>Marke</span><input class="input" name="brand" autocomplete="off" autocorrect="off" value="${esc(food?.brand || '')}"></label>
      <p class="form-note">Alle Werte pro 100 g, bei Getränken pro 100 ml. Pflicht sind nur die Felder mit *. Leere Felder zählen in der Statistik als unbekannt, nicht als 0.</p>
      ${num('kcal', 'Kalorien (kcal)', true)}
      <p class="error" id="food-error" hidden></p>
      <div class="grid-2">${num('protein', 'Protein (g)')}${num('carbs', 'Kohlenhydrate (g)')}</div>
      <div class="grid-2">${num('fat', 'Fett (g)')}${num('sugar', 'davon Zucker (g)')}</div>
      <div class="grid-2">${num('sat_fat', 'ges. Fettsäuren (g)')}${num('fiber', 'Ballaststoffe (g)')}</div>
      <div class="grid-2">${num('salt', 'Salz (g)')}${num('portion_g', 'Portion (g)')}</div>
      ${food ? '<button class="btn btn-danger" type="button" data-x="delete">Lebensmittel löschen</button><p class="form-note">Bereits eingetragene Mahlzeiten behalten ihre Werte.</p>' : ''}
    </div>
    </form>`);

  const form = sheet.querySelector('#food-form');
  if (!food) focusNoScroll(form.querySelector('[name="name"]'));
  let confirmDelete = false;

  sheet.onclick = async (ev) => {
    const x = ev.target.closest('[data-x]')?.dataset.x;
    if (x === 'close') return closeSheet();
    if (x === 'delete') {
      const btn = ev.target.closest('button');
      if (!confirmDelete) { confirmDelete = true; btn.textContent = 'Wirklich löschen?'; return; }
      try {
        must(await supabase.from('foods').delete().eq('id', food.id));
        await loadFoods(); closeSheet(); render(); toast('Gelöscht');
      } catch (err) { fail(err); }
    }
  };
  form.oninput = () => { sheet.querySelector('#food-error').hidden = true; };
  form.onsubmit = async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const errEl = sheet.querySelector('#food-error');
    const row = { name: String(f.get('name')).trim(), brand: String(f.get('brand')).trim() || null };
    for (const k of ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'sat_fat', 'fiber', 'salt', 'portion_g']) row[k] = parseNum(f.get(k));
    const neg = Object.entries(row).find(([k, x]) => k !== 'name' && k !== 'brand' && x != null && x < 0);
    const badText = ['kcal', 'protein', 'carbs', 'fat', 'sugar', 'sat_fat', 'fiber', 'salt', 'portion_g']
      .find((k) => String(f.get(k) || '').trim() !== '' && row[k] == null);
    let msg = '';
    if (!row.name) msg = 'Bitte einen Namen eintragen.';
    else if (badText || neg) msg = 'Bitte nur Zahlen eintragen, z. B. 4,5.';
    else if (row.kcal == null) msg = 'Bitte die Kalorien pro 100 g eintragen.';
    else if (false) msg = 'Bitte nur Zahlen eintragen, z. B. 4,5.';
    else if ((row.protein || 0) + (row.carbs || 0) + (row.fat || 0) > 100) msg = 'Protein, Kohlenhydrate und Fett ergeben zusammen mehr als 100 g. Sind das wirklich Werte pro 100 g?';
    if (msg) { errEl.textContent = msg; errEl.hidden = false; errEl.scrollIntoView({ block: 'center' }); return; }
    try {
      let saved;
      if (food) saved = must(await supabase.from('foods').update(row).eq('id', food.id).select().single());
      else saved = must(await supabase.from('foods').insert(row).select().single());
      await loadFoods();
      const newFood = customToFood(saved);
      if (onSaved) { onSaved(newFood); return; }
      closeSheet(); render(); toast('Gespeichert');
    } catch (err) {
      errEl.textContent = 'Speichern fehlgeschlagen: ' + (err.message || err);
      errEl.hidden = false;
    }
  };
}

// ---------------------------------------------------------------
// Profil
// ---------------------------------------------------------------
function renderProfile() {
  const p = me() || {};
  const macroKcal = (p.protein_goal || 0) * 4 + (p.carbs_goal || 0) * 4 + (p.fat_goal || 0) * 9;
  setTimeout(bindProfile, 0);
  return `
    <header class="topbar"><h1 class="page-title" style="margin:0">Profil</h1></header>
    <main class="page">
      <form id="profile-form" class="form">
        <div class="card form">
          <label class="field"><span>Name</span><input class="input" name="display_name" required value="${esc(p.display_name)}"></label>
        </div>
        <div class="card form">
          <h2 style="margin:0">Tagesziele</h2>
          <label class="field"><span>Kalorien (kcal)</span><input class="input" name="kcal_goal" inputmode="numeric" value="${p.kcal_goal ?? ''}"></label>
          <div class="grid-2">
            <label class="field"><span>Protein (g)</span><input class="input" name="protein_goal" inputmode="numeric" value="${p.protein_goal ?? ''}"></label>
            <label class="field"><span>Kohlenhydrate (g)</span><input class="input" name="carbs_goal" inputmode="numeric" value="${p.carbs_goal ?? ''}"></label>
          </div>
          <label class="field"><span>Fett (g)</span><input class="input" name="fat_goal" inputmode="numeric" value="${p.fat_goal ?? ''}"></label>
          <p class="form-note" id="macro-check">Deine Makroziele ergeben ${fmt(macroKcal)} kcal.</p>
        </div>
        <button class="btn btn-primary" type="submit">Ziele speichern</button>
      </form>
      <div class="card" style="margin-top:16px">
        <h2>Konto</h2>
        <p class="form-note" style="margin-bottom:12px">Angemeldet als ${esc(S.user.email)}</p>
        <button class="btn" style="width:100%" data-act="logout">Abmelden</button>
      </div>
      <p class="fineprint">Nährwerte: Max Rubner-Institut (2025): Bundeslebensmittelschlüssel (BLS), Version 4.0 – Deutsche Nährstoffdatenbank. Lizenz <a href="https://creativecommons.org/licenses/by/4.0/deed.de">CC BY 4.0</a>. Für diese App auf ausgewählte Nährwerte reduziert und gerundet.<br>FAT BELLY ${APP_VERSION}</p>
    </main>`;
}
function bindProfile() {
  const form = $('#profile-form');
  if (!form) return;
  form.addEventListener('input', () => {
    const f = new FormData(form);
    const k = (parseNum(f.get('protein_goal')) || 0) * 4 + (parseNum(f.get('carbs_goal')) || 0) * 4 + (parseNum(f.get('fat_goal')) || 0) * 9;
    $('#macro-check').textContent = `Deine Makroziele ergeben ${fmt(k)} kcal.`;
  });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = new FormData(form);
    const row = { display_name: String(f.get('display_name')).trim(), updated_at: new Date().toISOString() };
    for (const k of ['kcal_goal', 'protein_goal', 'carbs_goal', 'fat_goal']) {
      const n = parseNum(f.get(k));
      if (n == null || n < 0) { toast('Bitte alle Ziele als Zahl eintragen.'); return; }
      row[k] = Math.round(n);
    }
    if (row.kcal_goal < 500 || row.kcal_goal > 10000) { toast('Das Kalorienziel muss zwischen 500 und 10.000 liegen.'); return; }
    try {
      must(await supabase.from('profiles').update(row).eq('id', S.user.id));
      await loadProfiles(); render(); toast('Ziele gespeichert');
    } catch (err) { fail(err); }
  });
}

boot().catch((err) => {
  console.error(err);
  root.innerHTML = '<p class="boot-text" style="padding:24px">FAT BELLY konnte nicht starten. Prüfe die Internetverbindung und lade neu.</p>';
});
