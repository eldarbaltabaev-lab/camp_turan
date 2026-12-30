import { parseWorkbook } from './excel-parser.js?v=12';
import { countWorkbook, sumResults, getCategories } from './counter.js?v=12';
import { resolveLocation, isLunchbox } from './classifier.js?v=12';




const dropzone = document.getElementById('dropzone');
const fileInput = document.getElementById('file-input');
const statusEl = document.getElementById('status');
const resultsEl = document.getElementById('results');
const summaryEl = document.getElementById('summary');

let processing = false;

/* ---------- Панели (Что нового и Справка) ---------- */
/* ---------- Панели (Что нового и Справка) ---------- */
(function initPanels() {
  const whatsNewBtn = document.getElementById('whatsNewBtn');
  const whatsNewPanel = document.getElementById('whatsNewPanel');
  const whatsNewClose = document.getElementById('whatsNewClose');

  const helpBtn = document.getElementById('helpBtn');
  const helpPanel = document.getElementById('helpPanel');
  const helpClose = document.getElementById('helpClose');

  // Функция для закрытия всех панелей
  function closeAll() {
    if (whatsNewPanel) whatsNewPanel.classList.add('hidden');
    if (helpPanel) helpPanel.classList.add('hidden');
  }

  // Настройка кнопки "Что нового"
  if (whatsNewBtn && whatsNewPanel) {
    whatsNewBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = whatsNewPanel.classList.contains('hidden');
      closeAll();
      if (isHidden) whatsNewPanel.classList.remove('hidden');
    });
  }

  // Настройка кнопки "Справка"
  if (helpBtn && helpPanel) {
    helpBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      const isHidden = helpPanel.classList.contains('hidden');
      closeAll();
      if (isHidden) helpPanel.classList.remove('hidden');
    });
  }

  // Крестики закрытия
  if (whatsNewClose) whatsNewClose.addEventListener('click', closeAll);
  if (helpClose) helpClose.addEventListener('click', closeAll);

  // Клик вне панелей закрывает их
  document.addEventListener('click', (e) => {
    const inWhatsNew = whatsNewPanel && whatsNewPanel.contains(e.target);
    const inHelp = helpPanel && helpPanel.contains(e.target);
    const inBtnWhatsNew = whatsNewBtn && whatsNewBtn.contains(e.target);
    const inBtnHelp = helpBtn && helpBtn.contains(e.target);

    if (!inWhatsNew && !inHelp && !inBtnWhatsNew && !inBtnHelp) {
      closeAll();
    }
  });

  // Esc закрывает
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') closeAll();
  });
})();


/* ---------- Состояние ---------- */
let lastResults = [];
let lastErrors = [];
let activeLocation = null; // { key, period } | null

/* ---------- Drag & drop ---------- */

dropzone.addEventListener('click', () => fileInput.click());

fileInput.addEventListener('change', (e) => {
  const files = [...(e.target.files ?? [])];
  if (files.length) takeFiles(files);
  fileInput.value = '';
});

['dragenter', 'dragover'].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.add('hover');
  });
});

['dragleave', 'drop'].forEach((evt) => {
  dropzone.addEventListener(evt, (e) => {
    e.preventDefault();
    dropzone.classList.remove('hover');
  });
});

dropzone.addEventListener('drop', (e) => {
  const files = [...(e.dataTransfer?.files ?? [])]
    .filter((f) => /\.xlsx?$/i.test(f.name));
  if (files.length) takeFiles(files);
});

// Файлы уже загружены: новые добавляются к ним. Вопросы (окна — checks.js) только в двух случаях:
// закинули тот же файл — заменить ли; прежние лежат больше полусуток — не начать ли новый день. Закрыли окно — ничего не меняется
let asking = false;
const equal = (a, b) => { if (a.byteLength !== b.byteLength) return false; const x = new Uint8Array(a), y = new Uint8Array(b); return x.every((v, i) => v === y[i]); };
async function takeFiles(files) {
  let old = window.importedFiles || [];
  if (processing || asking) return;
  if (!old.length) return handleFiles(files);
  asking = true;
  try {
    if (window.Checks && Date.now() - window.importedTs > 12 * 36e5) {
      const day = await window.Checks.askDay(old.length, files.length, window.importedTs);
      if (!day) return;
      if (day === 'new') old = [];
    }
    // тот же файл: совпало имя или содержимое (скачанный второй раз «Заявка (1).xlsx»)
    const same = [];
    for (const f of old.length ? files : []) {
      const buf = await f.arrayBuffer(), was = old.find((o) => o.name === f.name) || old.find((o) => equal(o.buffer, buf));
      if (was) same.push({ f, was, old: was.name, now: f.name, equal: equal(was.buffer, buf) });
    }
    if (same.length) {
      const answer = window.Checks ? await window.Checks.askReplace(same, files.length - same.length) : 'yes';
      if (!answer) return;
      if (answer === 'yes') old = old.filter((o) => !same.some((x) => x.was === o));
      else files = files.filter((f) => !same.some((x) => x.f === f));
    }
  } finally { asking = false; }
  if (!files.length) return;
  const names = new Set(files.map((f) => f.name)), added = old.length ? files.length : 0;
  return handleFiles([...old.map((f) => new File([f.buffer], f.name)), ...files], 0, old.length ? lastErrors.filter((e) => !names.has(e.fileName)) : [], added);
}

/* ---------- Обработка ---------- */
window.importedFiles = [];
window.importedTs = 0;            // время загрузки; при восстановлении берётся сохранённое (см. roster-sync.js)

/* ---------- Сеанс: загруженные файлы хранятся в IndexedDB (big-store.js) до «Завершить сеанс» ---------- */
const SESSION_KEY = 'main-files-v1';
const endBtn = document.getElementById('endSession');
// есть загруженные файлы: видна кнопка «Завершить сеанс», а зона загрузки становится узкой полосой «Добавить файлы»
const dzLabel = dropzone.querySelector('.dropzone-inner strong');
const showEnd = (on) => {
  if (endBtn) endBtn.hidden = !on;
  dropzone.classList.toggle('compact', !!on);
  if (dzLabel) dzLabel.textContent = on ? 'Добавить файлы: перетащите сюда или нажмите' : 'Перетащите файлы сюда';
};

async function saveSession(saved, ts) {
  if (!window.BigStore || !saved.length) return;
  const where = await window.BigStore.set(SESSION_KEY, { ts, files: saved });
  if (where === 'mem') console.warn('Сеанс не сохранён: хранилище браузера недоступно, после обновления файлы придётся загрузить заново');
}

async function restoreSession() {
  if (!window.BigStore) return;
  const s = await window.BigStore.get(SESSION_KEY);
  if (!s || !Array.isArray(s.files) || !s.files.length) return;
  const files = s.files.map((f) => new File([f.buffer], f.name));
  await handleFiles(files, s.ts);
}

async function endSession() {
  if (!confirm('Завершить сеанс? Загруженные файлы, список для вкладки «Для WFM» и отчёты турникета будут удалены из браузера.\nСправочник имён, список активных сотрудников и список тех, кто присылает заявки, останутся.')) return;
  if (window.BigStore) {
    await window.BigStore.del(SESSION_KEY);
    await window.BigStore.del('roster-snapshot-v1');
    await window.BigStore.del('turnstile-v1'); // отчёты вкладки «Турникет» относятся к тому же дню
  }
  try { localStorage.removeItem('roster-copied-v1'); } catch (e) { /* нет доступа */ }
  window.importedFiles = [];
  window.importedTs = 0;
  activeLocation = null;
  lastResults = [];
  lastErrors = [];
  resultsEl.innerHTML = '';
  summaryEl.classList.add('hidden');
  summaryEl.innerHTML = '';
  const panel = document.getElementById('filterPanel');
  if (panel) { panel.classList.add('hidden'); panel.innerHTML = ''; }
  statusEl.textContent = 'Сеанс завершён: данные очищены';
  showEnd(false);
}
if (endBtn) endBtn.addEventListener('click', endSession);

// restoreTs — время из сохранённого сеанса (файлы восстанавливаются после перехода/обновления страницы)
// oldErrors — ошибки прежних файлов, added — сколько новых: когда их добавляют к загруженным
async function handleFiles(files, restoreTs, oldErrors = [], added = 0) {
  if (processing) return;
  processing = true;

  resultsEl.innerHTML = '';
  summaryEl.classList.add('hidden');
  summaryEl.innerHTML = '';

  const panel = document.getElementById('filterPanel');
  if (panel) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
  }

  activeLocation = null;
  lastResults = [];
  lastErrors = [];

  window.importedFiles = [];
  window.importedTs = restoreTs || Date.now();
  const saved = [];

  const total = files.length;
  showProgress(0, total);

  const results = [];
  const errors = [...oldErrors];
  const people = [], senders = [], dates = [];   // для подсказок «Повторы» и «Не прислали» (checks.js)

 for (let i = 0; i < files.length; i++) {
  const file = files[i];
  setDropzoneText(`${i + 1} из ${total}`, file.name);

  try {
    const buffer = await file.arrayBuffer();
    
    // Читаем файл ОДИН раз
    const workbook = XLSX.read(buffer, { type: 'array' });
    window.importedFiles.push({ name: file.name, workbook, buffer });
    saved.push({ name: file.name, buffer });

    // Передаем готовый workbook в парсер (он больше не читает файл заново)
    const { sheets } = parseWorkbook(workbook); 
    
    const counted = countWorkbook(sheets);
    results.push({ fileName: file.name, sheets: sheets.length, ...counted });
    for (const s of sheets) {
      const loc = resolveLocation(s.rawLocation).key;
      for (const e of s.employees) people.push({ file: file.name, sheet: s.name, night: s.isNight, row: e.row, loc, name: e.who, tab: e.isTab ? e.name : '', company: e.company, lbx: isLunchbox(e.rowText) });
      if (s.employees.length || s.addressor) senders.push({ a: (s.addressor || '').trim(), l: s.rawLocation ? [String(s.rawLocation).trim()] : [] });
      dates.push(...new Set(s.dates));
    }
  } catch (err) {
    console.error('Ошибка при обработке', file.name, err);
    errors.push({ fileName: file.name, message: err.message });
  }

  setProgress(((i + 1) / total) * 100);
  await new Promise((r) => setTimeout(r, 0));
}
  hideProgress();
  statusEl.textContent = `Готово: ${results.length} из ${total + oldErrors.length} обработано${
    added ? `, новых: ${added}` : ''}${errors.length ? `, ошибок: ${errors.length}` : ''
  }`;

  if (window.Checks && results.length) await window.Checks.run({ people, senders, dates, ts: window.importedTs });
  if (results.length) {
    const sum = sumResults(results);
    renderSummary(sum, results.length, results, errors);
    markDay(sum, results.length, errors.length);
  }

  renderResults(results, errors);
  if (!restoreTs) await saveSession(saved, window.importedTs);
  showEnd(window.importedFiles.length > 0);
  processing = false;
  // эффект стиля после удачного подсчёта (штамп, чайки или звёзды) приходит из /common/fx.js; без него ничего не происходит
  if (!restoreTs && results.length && !errors.length && window.SUITE && SUITE.cheer) SUITE.cheer('Посчитано');
}

/* ---------- Отметка для «Главной»: когда и сколько посчитано. Только числа, без имён. Ключ suite-day-count, читает её day.js «Главной» ---------- */
function markDay(sum, files, errors) {
  const people = (c) => Object.entries(c).reduce((a, [k, v]) => (k === 'LBX' ? a : a + (v || 0)), 0);
  const lbx = (sum.day.counts.LBX || 0) + (sum.night.counts.LBX || 0);
  const mark = { ts: window.importedTs, files, errors, day: people(sum.day.counts), night: people(sum.night.counts), lbx, ...(window.Checks ? window.Checks.brief() : {}) };
  try { localStorage.setItem('suite-day-count', JSON.stringify(mark)); } catch (e) { /* память браузера закрыта: «Главная» просто не покажет отметку */ }
}

/* ---------- Прогресс ---------- */

function showProgress(done, total) {
  dropzone.classList.add('processing');
  setProgress(0);
  setDropzoneText(`0 из ${total}`, 'Подготовка…');
}

function setProgress(percent) {
  dropzone.style.setProperty('--progress', percent + '%');
}

function hideProgress() {
  dropzone.classList.remove('processing');
  dropzone.style.setProperty('--progress', '0%');
  setDropzoneText('Перетащите файлы сюда', 'или нажмите, чтобы выбрать');
}

function setDropzoneText(mainText, hintText) {
  const strong = dropzone.querySelector('.dropzone-inner strong');
  const hint = dropzone.querySelector('.dropzone-inner .gr');
  if (strong) strong.textContent = mainText;
  if (hint) hint.textContent = hintText;
}

/* ---------- Рендер: итог ---------- */

function renderSummary(sum, fileCount, results, errors = []) {
  summaryEl.classList.remove('hidden');
  summaryEl.innerHTML = '';

  const h = document.createElement('h2');
  h.textContent = `Общий итог по ${fileCount} ${fileCount % 10 === 1 && fileCount % 100 !== 11 ? 'файлу' : 'файлам'}`;
  summaryEl.append(h);
  const kpis = renderKpis(sum, fileCount, results, errors);
  summaryEl.append(kpis);
  if (window.Checks) window.Checks.mount(kpis.querySelector('.facts'), Number(kpis.dataset.addrs));   // «Адресаторов», «Не прислали», «Повторы»

  const grid = document.createElement('div');
  grid.className = 'summary-grid';

  const dayFiles = countFilesByLocation(results, 'day');
  const nightFiles = countFilesByLocation(results, 'night');

  grid.append(
    renderSummaryTable('День', sum.day, dayFiles, { clickable: true, period: 'day' }),
    renderSummaryTable('Ночь', sum.night, nightFiles, { clickable: true, period: 'night' })
  );
  summaryEl.append(grid);
}

/* Карточки с крупными числами и строка подробностей над таблицами итога */
const nf = (n) => n.toLocaleString('ru-RU');
const pct = (a, b) => (b ? Math.round((a / b) * 100) : 0);
function plural(n, one, few, many) {
  const m10 = n % 10, m100 = n % 100;
  return m10 === 1 && m100 !== 11 ? one : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? few : many;
}
function renderKpis(sum, fileCount, results, errors) {
  const people = (c) => Object.entries(c).reduce((a, [k, v]) => (k === 'LBX' ? a : a + (v || 0)), 0);
  const locCount = (c) => Object.entries(c).filter(([k, v]) => k !== 'LBX' && k !== 'UNKNOWN' && v > 0).length;
  const day = people(sum.day.counts), night = people(sum.night.counts), all = day + night;
  const lbxD = sum.day.counts.LBX || 0, lbxN = sum.night.counts.LBX || 0;
  const unknown = (sum.day.counts.UNKNOWN || 0) + (sum.night.counts.UNKNOWN || 0);
  const sheets = results.reduce((a, r) => a + (r.sheets || 0), 0);
  const addrs = new Set(results.flatMap((r) => [r.addressorDay, r.addressorNight]).filter(Boolean).map((a) => a.trim()));
  let top = null;
  for (const k of getCategories()) {
    if (k === 'LBX' || k === 'UNKNOWN') continue;
    const v = (sum.day.counts[k] || 0) + (sum.night.counts[k] || 0);
    if (v && (!top || v > top.v)) top = { k, v };
  }
  const card = (label, value, note, cls = '') => `<div class="kpi ${cls}"><span class="kpi-l">${label}</span><b class="kpi-v">${nf(value)}</b><small class="kpi-n">${note}</small></div>`;
  const fact = (icon, html, cls = '') => `<span class="fact ${cls}">${window.Icon ? Icon(icon) : ''}<span>${html}</span></span>`;
  const box = document.createElement('div');
  box.className = 'summary-kpis';
  box.dataset.addrs = addrs.size;
  box.innerHTML = `<div class="kpi-row">
      ${card('День', day, `${plural(day, 'человек', 'человека', 'человек')} · ${locCount(sum.day.counts)} ${plural(locCount(sum.day.counts), 'локация', 'локации', 'локаций')}`, 'kpi-day')}
      ${card('Ночь', night, `${plural(night, 'человек', 'человека', 'человек')} · ${locCount(sum.night.counts)} ${plural(locCount(sum.night.counts), 'локация', 'локации', 'локаций')}`, 'kpi-night')}
      ${card('Всего', all, `день ${pct(day, all)}% · ночь ${pct(night, all)}%, без LBX`, 'kpi-all')}
      ${card('Ланчбоксы (LBX)', lbxD + lbxN, `день ${nf(lbxD)} · ночь ${nf(lbxN)}`, 'kpi-lbx')}
    </div>
    <div class="facts">
      ${fact('file', `Файлов: <b>${nf(fileCount)}</b>, листов: <b>${nf(sheets)}</b>`)}
      ${window.Checks ? '' : fact('users', `Адресаторов: <b>${nf(addrs.size)}</b>`)}
      ${top ? fact('target', `Больше всего: <b>${top.k}</b> — ${nf(top.v)} (${pct(top.v, all)}%)`) : ''}
      ${fact(unknown ? 'alert' : 'check', `Без локации: <b>${nf(unknown)}</b>`, unknown ? 'warn' : 'ok')}
      ${fact(errors.length ? 'alert' : 'check', `Ошибок в файлах: <b>${nf(errors.length)}</b>`, errors.length ? 'warn' : 'ok')}
    </div>`;
  return box;
}

function countFilesByLocation(results, period) {
  const counts = {};
  for (const r of results) {
    const data = r[period];
    if (!data) continue;
    for (const key of getCategories()) {
      if ((data.counts[key] || 0) > 0) {
        counts[key] = (counts[key] || 0) + 1;
      }
    }
  }
  return counts;
}

function renderSummaryTable(title, data, fileCounts = {}, opts = {}) {
  const wrap = document.createElement('div');

  const h = document.createElement('h3');
  h.textContent = title;
  wrap.append(h);

  const table = document.createElement('table');
  table.className = 'counts';
  if (opts.clickable) table.classList.add('clickable');

  const tbody = document.createElement('tbody');
  const zeros = [];
  for (const key of getCategories()) {
    const value = data.counts[key];
    if (key === 'UNKNOWN' && value === 0) continue;
    // карточка файла: нулевые локации не занимают строку, а собираются в одну строку «остальные: 0»
    if (opts.hideZero && !value) { zeros.push(key); continue; }

    const filesCount = fileCounts[key] || 0;
    const filesText = filesCount ? `${filesCount} ${pluralFiles(filesCount)}` : '';

    const tr = document.createElement('tr');
    tr.innerHTML = `
      <td class="key-cell">${key}</td>
      <td class="files-cell">${filesText}</td>
      <td class="value-cell">${value}</td>
    `;
    if (key === 'LBX') tr.classList.add('lbx');
    if (key === 'UNKNOWN') tr.classList.add('unknown');

    if (opts.clickable) {
      tr.dataset.key = key;
      tr.dataset.period = opts.period;
      tr.addEventListener('click', () => toggleLocationFilter(key, opts.period));
    }

    tbody.append(tr);
  }
  if (zeros.length) {
    const tr = document.createElement('tr');
    tr.className = 'zero-row';
    tr.innerHTML = `<td class="key-cell" colspan="2" title="${zeros.join(', ')}">${tbody.children.length ? 'ещё' : 'все'} ${zeros.length} ${zeros.length === 1 ? 'локация' : zeros.length < 5 ? 'локации' : 'локаций'}</td><td class="value-cell">0</td>`;
    tbody.append(tr);
  }

  table.append(tbody);
  wrap.append(table);

  return wrap;
}

function pluralFiles(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return 'файл';
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 10 || mod100 >= 20)) return 'файла';
  return 'файлов';
}

/* ---------- Рендер: карточки файлов + фильтр ---------- */

function renderResults(results, errors) {
  lastResults = results;
  lastErrors = errors;
  activeLocation = null;

  applyFilter();
}

function toggleLocationFilter(key, period) {
  if (
    activeLocation &&
    activeLocation.key === key &&
    activeLocation.period === period
  ) {
    activeLocation = null;
  } else {
    activeLocation = { key, period };
  }

  highlightActiveLocation();
  applyFilter();
}

function highlightActiveLocation() {
  document.querySelectorAll('#summary table.counts tr').forEach((tr) => {
    tr.classList.remove('selected');
  });
  if (!activeLocation) return;

  document.querySelectorAll('#summary table.counts tr').forEach((tr) => {
    if (
      tr.dataset.key === activeLocation.key &&
      tr.dataset.period === activeLocation.period
    ) {
      tr.classList.add('selected');
    }
  });
}

function renderFilterPanel() {
  const panel = document.getElementById('filterPanel');
  if (!panel) return;

  if (!activeLocation) {
    panel.classList.add('hidden');
    panel.innerHTML = '';
    return;
  }

  panel.classList.remove('hidden');

  const label = activeLocation.period === 'day' ? 'День' : 'Ночь';
  panel.innerHTML = `
    <div class="filter-banner">
      <span>
        Показаны файлы с локацией
        <b>${activeLocation.key}</b> (${label})
      </span>
      <button id="filterClear" class="btn btn-secondary">Сбросить</button>
    </div>
  `;

  panel.querySelector('#filterClear').addEventListener('click', () => {
    activeLocation = null;
    highlightActiveLocation();
    applyFilter();
  });
}

function applyFilter() {
  resultsEl.innerHTML = '';

  let filtered = lastResults;

  if (activeLocation) {
    const { key, period } = activeLocation;
    filtered = lastResults.filter((r) => {
      const p = r[period];
      return p && (p.counts[key] || 0) > 0;
    });
  }

  renderFilterPanel();

  for (const r of filtered) {
    resultsEl.append(renderFileCard(r));
  }

  if (lastErrors.length && !activeLocation) {
    resultsEl.append(renderErrors(lastErrors));
  }
}

/* ---------- Рендер: карточка файла ---------- */

function renderFileCard(r) {
  const card = document.createElement('section');
  card.className = 'card file-card';

  const title = document.createElement('h3');
  title.className = 'file-title';
  title.textContent = r.fileName;
  card.append(title);

  // локация и адресатор — одной строкой (раньше было две)
  const loc = document.createElement('div');
  loc.className = 'sheet-loc';
  const addrText = formatAddressor(r.addressorDay, r.addressorNight);
  loc.textContent = `Локация в файле: ${r.rawLocation ?? '—'}` + (addrText ? ` · ${addrText}` : '');
  card.append(loc);

  const grid = document.createElement('div');
  grid.className = 'file-grid';
  grid.append(
    renderSummaryTable(`День · ${sumCounts(r.day)}`, r.day, {}, { hideZero: true }),
    renderSummaryTable(`Ночь · ${sumCounts(r.night)}`, r.night, {}, { hideZero: true })
  );
  card.append(grid);

  return card;
}

// сумма людей по всем локациям одного периода файла
function sumCounts(data) { return Object.values(data.counts || {}).reduce((a, v) => a + (Number(v) || 0), 0); }

function formatAddressor(day, night) {
  const d = (day || '').trim();
  const n = (night || '').trim();

  if (!d && !n) return null;
  if (d && n && d === n) return `Адресатор: ${d}`;
  if (d && !n) return `Адресатор: ${d}`;
  if (!d && n) return `Адресатор: ${n}`;
  return `Адресатор — День: ${d} / Ночь: ${n}`;
}

function renderErrors(errors) {
  const card = document.createElement('section');
  card.className = 'card error-card';

  const h = document.createElement('h3');
  h.textContent = `Ошибки (${errors.length})`;
  card.append(h);

  const ul = document.createElement('ul');
  for (const e of errors) {
    const li = document.createElement('li');
    li.textContent = `${e.fileName}: ${e.message}`;
    ul.append(li);
  }
  card.append(ul);

  return card;
}

restoreSession();
