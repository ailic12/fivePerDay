'use strict';

const APP_VERSION = '1.0.0';
const STORE_KEY = 'fiveaday.v1';
const MONTHS = ['January','February','March','April','May','June','July','August','September','October','November','December'];
const MONTHS_SHORT = MONTHS.map(m => m.slice(0, 3));

// ---------- Storage ----------
function defaultState() {
  return { entries: {}, settings: { goal: 5, target: 80 } };
}
function loadState() {
  try {
    const raw = localStorage.getItem(STORE_KEY);
    if (!raw) return defaultState();
    const s = JSON.parse(raw);
    return { entries: s.entries || {}, settings: { ...defaultState().settings, ...(s.settings || {}) } };
  } catch {
    return defaultState();
  }
}
let state = loadState();
function save() {
  localStorage.setItem(STORE_KEY, JSON.stringify(state));
}
if (navigator.storage && navigator.storage.persist) navigator.storage.persist().catch(() => {});

// ---------- Date helpers (local time) ----------
const pad = n => String(n).padStart(2, '0');
const isoDate = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const parseIso = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const addDays = (s, n) => { const d = parseIso(s); d.setDate(d.getDate() + n); return isoDate(d); };
const todayIso = () => isoDate(new Date());
const daysInMonth = (y, m) => new Date(y, m + 1, 0).getDate(); // m is 0-based

// ---------- Food name helpers ----------
// Groups spelling variants like "Šljive" / "sljive " / "SLJIVE".
function foodKey(name) {
  return name.trim().toLowerCase()
    .replace(/đ/g, 'd')
    .normalize('NFD').replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ');
}
function cleanName(name) {
  const t = String(name).trim().replace(/\s+/g, ' ');
  return t.charAt(0).toUpperCase() + t.slice(1);
}

// Returns Map key -> { name (most used spelling), count, recent }
function foodIndex(filterFn) {
  const idx = new Map();
  const recentCutoff = addDays(todayIso(), -60);
  for (const [date, items] of Object.entries(state.entries)) {
    if (filterFn && !filterFn(date)) continue;
    for (const raw of items) {
      const key = foodKey(raw);
      if (!key) continue;
      let f = idx.get(key);
      if (!f) { f = { spellings: new Map(), count: 0, recent: 0 }; idx.set(key, f); }
      f.count++;
      if (date >= recentCutoff) f.recent++;
      const sp = cleanName(raw);
      f.spellings.set(sp, (f.spellings.get(sp) || 0) + 1);
    }
  }
  for (const f of idx.values()) {
    f.name = [...f.spellings.entries()].sort((a, b) => b[1] - a[1])[0][0];
  }
  return idx;
}

// ---------- Stats ----------
const itemsFor = date => state.entries[date] || [];
const isMet = date => itemsFor(date).length >= state.settings.goal;

function monthStats(y, m) {
  let met = 0, logged = 0, portions = 0;
  const prefix = `${y}-${pad(m + 1)}-`;
  for (const [date, items] of Object.entries(state.entries)) {
    if (!date.startsWith(prefix) || !items.length) continue;
    logged++;
    portions += items.length;
    if (items.length >= state.settings.goal) met++;
  }
  return { met, logged, portions, rate: logged ? met / logged : null };
}

function streaks() {
  const metDates = Object.keys(state.entries).filter(isMet).sort();
  let best = 0, run = 0, prev = null;
  for (const d of metDates) {
    run = prev && addDays(prev, 1) === d ? run + 1 : 1;
    best = Math.max(best, run);
    prev = d;
  }
  // Current streak: ending today, or yesterday if today isn't met yet.
  let cur = 0;
  let d = isMet(todayIso()) ? todayIso() : addDays(todayIso(), -1);
  while (isMet(d)) { cur++; d = addDays(d, -1); }
  return { current: cur, best };
}

// ---------- UI state ----------
let currentDate = todayIso();
let calYear = new Date().getFullYear(), calMonth = new Date().getMonth();
let statsYear = new Date().getFullYear();
const $ = id => document.getElementById(id);

// ---------- Toast ----------
let toastTimer;
function toast(msg, actionLabel, action) {
  const el = $('toast');
  el.innerHTML = '';
  el.append(document.createTextNode(msg));
  if (actionLabel) {
    const b = document.createElement('button');
    b.textContent = actionLabel;
    b.onclick = () => { action(); el.classList.remove('show'); };
    el.append(b);
  }
  el.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.remove('show'), actionLabel ? 5000 : 2500);
}

// ---------- Today view ----------
function formatDayLabel(iso) {
  const t = todayIso();
  if (iso === t) return 'Today';
  if (iso === addDays(t, -1)) return 'Yesterday';
  if (iso === addDays(t, 1)) return 'Tomorrow';
  return parseIso(iso).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' });
}

function addItem(name) {
  const clean = cleanName(name);
  if (!clean) return;
  const items = state.entries[currentDate] ? [...state.entries[currentDate]] : [];
  const wasMet = items.length >= state.settings.goal;
  items.push(clean);
  state.entries[currentDate] = items;
  save();
  renderAll();
  if (!wasMet && items.length >= state.settings.goal) {
    toast('🎉 Goal reached!');
    if (navigator.vibrate) navigator.vibrate([30, 40, 30]);
  } else if (navigator.vibrate) navigator.vibrate(15);
}

function removeItem(index) {
  const items = [...itemsFor(currentDate)];
  const [removed] = items.splice(index, 1);
  if (items.length) state.entries[currentDate] = items; else delete state.entries[currentDate];
  save();
  renderAll();
  const date = currentDate;
  toast(`Removed ${removed}`, 'Undo', () => {
    const arr = [...(state.entries[date] || [])];
    arr.splice(index, 0, removed);
    state.entries[date] = arr;
    save();
    renderAll();
  });
}

function renderToday() {
  const items = itemsFor(currentDate);
  const goal = state.settings.goal;
  const n = items.length;
  $('dateLabel').textContent = formatDayLabel(currentDate);
  $('datePicker').value = currentDate;
  $('countText').textContent = n;
  $('goalText').textContent = `of ${goal}`;

  const C = 2 * Math.PI * 52;
  const fg = $('ringFg');
  fg.style.strokeDasharray = C;
  fg.style.strokeDashoffset = C * (1 - Math.min(n / goal, 1));
  fg.classList.toggle('done', n >= goal);

  const unique = new Set(items.map(foodKey)).size;
  let msg;
  if (n === 0) msg = currentDate === todayIso() ? "Let's get started! 🍎" : 'Nothing logged for this day.';
  else if (n < goal) msg = `${goal - n} more to go`;
  else if (n === goal) msg = 'Goal met! ✅';
  else msg = `Goal met, +${n - goal} extra 🌟`;
  if (n > 1) msg += ` · ${unique} different`;
  $('statusMsg').textContent = msg;
  $('dayCount').textContent = n ? `(${n})` : '';

  const list = $('itemList');
  list.innerHTML = '';
  if (!n) {
    const li = document.createElement('li');
    li.className = 'empty-msg';
    li.textContent = 'Tap a quick-add chip or type above.';
    list.append(li);
  }
  items.forEach((it, i) => {
    const li = document.createElement('li');
    li.innerHTML = `<span class="n">${i + 1}.</span><span class="name"></span><button aria-label="Remove">✕</button>`;
    li.querySelector('.name').textContent = it;
    li.querySelector('button').onclick = () => removeItem(i);
    list.append(li);
  });

  // Quick-add chips & autocomplete, ranked by recent use then all-time use.
  const idx = [...foodIndex().values()].sort((a, b) => (b.recent - a.recent) || (b.count - a.count));
  const chips = $('quickChips');
  chips.innerHTML = '';
  const defaults = ['Apple', 'Banana', 'Tomato', 'Cucumber', 'Carrot', 'Salad', 'Pepper', 'Orange'];
  const names = idx.length ? idx.slice(0, 14).map(f => f.name) : defaults;
  for (const name of names) {
    const b = document.createElement('button');
    b.className = 'chip';
    b.type = 'button';
    b.textContent = name;
    b.onclick = () => addItem(name);
    chips.append(b);
  }
  const dl = $('itemSuggestions');
  dl.innerHTML = '';
  for (const f of idx) {
    const o = document.createElement('option');
    o.value = f.name;
    dl.append(o);
  }
}

// ---------- Calendar view ----------
function renderCalendar() {
  $('monthLabel').textContent = `${MONTHS[calMonth]} ${calYear}`;
  const grid = $('calGrid');
  grid.innerHTML = '';
  const first = new Date(calYear, calMonth, 1);
  const offset = (first.getDay() + 6) % 7; // Monday-first
  for (let i = 0; i < offset; i++) grid.append(Object.assign(document.createElement('div'), { className: 'cal-blank' }));
  const t = todayIso();
  const dim = daysInMonth(calYear, calMonth);
  for (let d = 1; d <= dim; d++) {
    const iso = `${calYear}-${pad(calMonth + 1)}-${pad(d)}`;
    const n = itemsFor(iso).length;
    const b = document.createElement('button');
    b.className = 'cal-day';
    if (n >= state.settings.goal) b.classList.add('met');
    else if (n > 0) b.classList.add('partial');
    if (iso === t) b.classList.add('today');
    if (iso > t) b.classList.add('future');
    b.innerHTML = `${d}${n ? `<small>${n}</small>` : ''}`;
    b.onclick = () => { currentDate = iso; showView('today'); };
    grid.append(b);
  }
  const s = monthStats(calYear, calMonth);
  const target = state.settings.target;
  $('monthSummary').innerHTML = s.logged
    ? `<div class="row" style="display:flex;justify-content:space-between"><span><b>${s.met}</b> of <b>${s.logged}</b> logged days met the goal</span>
         <span class="pill ${s.rate * 100 >= target ? 'yes' : 'no'}">${Math.round(s.rate * 100)}%</span></div>
       <div class="bar"><i style="width:${Math.round(s.rate * 100)}%"></i></div>
       <p class="muted small" style="margin:8px 0 0">Average ${(s.portions / s.logged).toFixed(1)} portions per logged day · target ${target}%</p>`
    : '<span class="muted">No entries this month yet.</span>';
}

// ---------- Stats view ----------
function renderStats() {
  $('yearLabel').textContent = statsYear;
  const target = state.settings.target;
  const rows = [];
  let tMet = 0, tLogged = 0, tPortions = 0;
  const now = new Date();
  let started = false;
  for (let m = 0; m < 12; m++) {
    const s = monthStats(statsYear, m);
    tMet += s.met; tLogged += s.logged; tPortions += s.portions;
    const isFuture = statsYear > now.getFullYear() || (statsYear === now.getFullYear() && m > now.getMonth());
    started = started || s.logged > 0;
    if (!s.logged && (isFuture || !started)) continue;
    rows.push({ m, ...s });
  }
  const tbl = $('summaryTable');
  tbl.innerHTML = `<thead><tr><th>Month</th><th>Met</th><th>Logged</th><th>Rate</th><th>${target}% goal</th></tr></thead>`;
  const tb = document.createElement('tbody');
  for (const r of rows) {
    const tr = document.createElement('tr');
    tr.className = 'clickable';
    const rate = r.rate == null ? '–' : `${Math.round(r.rate * 100)}%`;
    const pill = r.rate == null ? '' : `<span class="pill ${r.rate * 100 >= target ? 'yes' : 'no'}">${r.rate * 100 >= target ? 'Yes' : 'No'}</span>`;
    tr.innerHTML = `<td>${MONTHS_SHORT[r.m]}</td><td>${r.met}</td><td>${r.logged}</td><td>${rate}</td><td>${pill}</td>`;
    tr.onclick = () => { calYear = statsYear; calMonth = r.m; showView('calendar'); };
    tb.append(tr);
  }
  if (tLogged) {
    const tr = document.createElement('tr');
    const rate = tMet / tLogged;
    tr.innerHTML = `<td><b>Year</b></td><td><b>${tMet}</b></td><td><b>${tLogged}</b></td><td><b>${Math.round(rate * 100)}%</b></td>
      <td><span class="pill ${rate * 100 >= target ? 'yes' : 'no'}">${rate * 100 >= target ? 'Yes' : 'No'}</span></td>`;
    tb.append(tr);
  }
  tbl.append(tb);

  const st = streaks();
  const yearIdx = foodIndex(d => d.startsWith(`${statsYear}-`));
  $('kpis').innerHTML = [
    [`${st.current}🔥`, 'Current streak (days)'],
    [st.best, 'Best streak (days)'],
    [tLogged ? (tPortions / tLogged).toFixed(1) : '–', `Avg portions / day (${statsYear})`],
    [yearIdx.size, `Different foods (${statsYear})`],
  ].map(([v, l]) => `<div class="kpi"><div class="v">${v}</div><div class="l">${l}</div></div>`).join('');

  const top = [...yearIdx.values()].sort((a, b) => b.count - a.count).slice(0, 10);
  const max = top.length ? top[0].count : 1;
  const ol = $('topFoods');
  ol.innerHTML = '';
  if (!top.length) ol.innerHTML = '<li class="muted">No data for this year.</li>';
  for (const f of top) {
    const li = document.createElement('li');
    li.innerHTML = `<span class="name"></span><span class="bar"><i style="width:${(f.count / max) * 100}%"></i></span><span class="c">${f.count}</span>`;
    li.querySelector('.name').textContent = f.name;
    ol.append(li);
  }
}

function renderHeader() {
  const { current } = streaks();
  const b = $('streakBadge');
  b.hidden = current < 2;
  b.textContent = `🔥 ${current}-day streak`;
}

function renderSettings() {
  $('setGoal').value = state.settings.goal;
  $('setTarget').value = state.settings.target;
  if (!$('importYear').value) $('importYear').value = new Date().getFullYear();
  $('versionInfo').textContent = `5 a Day v${APP_VERSION} · ${Object.keys(state.entries).length} days stored`;
}

function renderAll() {
  renderHeader();
  renderToday();
  renderCalendar();
  renderStats();
  renderSettings();
}

// ---------- Navigation ----------
function showView(name) {
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${name}`));
  document.querySelectorAll('.tabbar button').forEach(b => b.classList.toggle('active', b.dataset.view === name));
  renderAll();
  window.scrollTo(0, 0);
}
document.querySelectorAll('.tabbar button').forEach(b => b.onclick = () => {
  if (b.dataset.view === 'today' && document.querySelector('#view-today.active')) currentDate = todayIso();
  showView(b.dataset.view);
});

$('prevDay').onclick = () => { currentDate = addDays(currentDate, -1); renderToday(); };
$('nextDay').onclick = () => { currentDate = addDays(currentDate, 1); renderToday(); };
$('dateLabel').onclick = () => {
  const p = $('datePicker');
  if (p.showPicker) { try { p.showPicker(); return; } catch {} }
  currentDate = todayIso(); renderToday();
};
$('datePicker').onchange = e => { if (e.target.value) { currentDate = e.target.value; renderToday(); } };
$('prevMonth').onclick = () => { if (--calMonth < 0) { calMonth = 11; calYear--; } renderCalendar(); };
$('nextMonth').onclick = () => { if (++calMonth > 11) { calMonth = 0; calYear++; } renderCalendar(); };
$('prevYear').onclick = () => { statsYear--; renderStats(); };
$('nextYear').onclick = () => { statsYear++; renderStats(); };

$('addForm').onsubmit = e => {
  e.preventDefault();
  const inp = $('itemInput');
  // Allow "apple, pear, kiwi" to add several at once.
  const parts = inp.value.split(',').map(s => s.trim()).filter(Boolean);
  parts.forEach(addItem);
  inp.value = '';
};

// ---------- Settings ----------
$('setGoal').onchange = e => {
  const v = Math.max(1, Math.min(20, parseInt(e.target.value, 10) || 5));
  state.settings.goal = v; save(); renderAll();
};
$('setTarget').onchange = e => {
  const v = Math.max(1, Math.min(100, parseInt(e.target.value, 10) || 80));
  state.settings.target = v; save(); renderAll();
};

function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.append(a);
  a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 1000);
}

$('exportJson').onclick = () => {
  download(`5-a-day-backup-${todayIso()}.json`, JSON.stringify({ app: '5-a-day', version: 1, ...state }, null, 1), 'application/json');
};
$('exportCsv').onclick = () => {
  const esc = v => `"${String(v).replace(/"/g, '""')}"`;
  const lines = [['Date', 'Portions', 'Goal met', 'Items'].map(esc).join(',')];
  for (const d of Object.keys(state.entries).sort()) {
    const it = state.entries[d];
    lines.push([d, it.length, it.length >= state.settings.goal ? 'Yes' : 'No', it.join('; ')].map(esc).join(','));
  }
  download(`5-a-day-${todayIso()}.csv`, '\ufeff' + lines.join('\r\n'), 'text/csv;charset=utf-8');
};

function mergeEntries(incoming) {
  let days = 0;
  for (const [date, items] of Object.entries(incoming)) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !Array.isArray(items)) continue;
    const clean = items.map(String).map(s => s.trim()).filter(Boolean);
    if (!clean.length) continue;
    state.entries[date] = clean;
    days++;
  }
  save();
  return days;
}

$('importJson').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const entries = data.entries || data;
    const days = mergeEntries(entries);
    if (data.settings) { state.settings = { ...state.settings, ...data.settings }; save(); }
    renderAll();
    toast(`Restored ${days} days`);
  } catch (err) {
    toast('Could not read that backup file');
  }
};

function loadScript(src) {
  return new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.onload = res; s.onerror = rej;
    document.head.append(s);
  });
}

// Parses the "5 a day" workbook layout: month sheets, "Day N" header row, "Item N" rows.
function parseWorkbook(wb, defaultYear) {
  const out = {};
  const re = new RegExp(`^(${MONTHS.join('|')})\\s*(\\d{2}|\\d{4})?$`, 'i');
  for (const sheetName of wb.SheetNames) {
    const m = sheetName.trim().match(re);
    if (!m) continue;
    const month = MONTHS.findIndex(x => x.toLowerCase() === m[1].toLowerCase());
    const year = m[2] ? (m[2].length === 2 ? 2000 + Number(m[2]) : Number(m[2])) : defaultYear;
    const rows = XLSX.utils.sheet_to_json(wb.Sheets[sheetName], { header: 1, raw: true, defval: null });
    const headerRow = rows.find(r => r && r.some(c => typeof c === 'string' && /^day\s*\d+$/i.test(c.trim())));
    if (!headerRow) continue;
    const dayCols = {};
    headerRow.forEach((c, i) => {
      const dm = typeof c === 'string' && c.trim().match(/^day\s*(\d+)$/i);
      if (dm) dayCols[i] = Number(dm[1]);
    });
    const itemRows = rows.filter(r => r && typeof r[0] === 'string' && /^item\s*\d+/i.test(r[0].trim()));
    const dim = daysInMonth(year, month);
    for (const [col, day] of Object.entries(dayCols)) {
      if (day < 1 || day > dim) continue;
      const items = itemRows
        .map(r => r[col])
        .filter(v => typeof v === 'string' && v.trim()) // skip blanks and stray numbers
        .map(cleanName);
      if (items.length) out[`${year}-${pad(month + 1)}-${pad(day)}`] = items;
    }
  }
  return out;
}

$('importXlsx').onchange = async e => {
  const file = e.target.files[0];
  e.target.value = '';
  if (!file) return;
  try {
    toast('Reading workbook…');
    if (!window.XLSX) await loadScript('xlsx.full.min.js');
    const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
    const year = parseInt($('importYear').value, 10) || new Date().getFullYear();
    const entries = parseWorkbook(wb, year);
    const n = Object.keys(entries).length;
    if (!n) { toast('No day entries found in that workbook'); return; }
    if (!confirm(`Import ${n} days from "${file.name}"? Days that already have entries will be replaced.`)) return;
    mergeEntries(entries);
    const latest = Object.keys(entries).sort().pop();
    statsYear = Number(latest.slice(0, 4));
    renderAll();
    toast(`Imported ${n} days ✅`);
  } catch (err) {
    console.error(err);
    toast('Could not read that Excel file');
  }
};

$('resetAll').onclick = () => {
  if (!confirm('Delete ALL your data from this device? Download a backup first if unsure.')) return;
  if (!confirm('Really delete everything? This cannot be undone.')) return;
  state = defaultState();
  save();
  renderAll();
  toast('All data deleted');
};

// Refresh "Today" when the app is reopened on a new day.
let lastSeenDay = todayIso();
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && todayIso() !== lastSeenDay) {
    if (currentDate === lastSeenDay) currentDate = todayIso();
    lastSeenDay = todayIso();
    renderAll();
  }
});

// ---------- Service worker (offline + install) ----------
if ('serviceWorker' in navigator) {
  window.addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));
}

renderAll();
