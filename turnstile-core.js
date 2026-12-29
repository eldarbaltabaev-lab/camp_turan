/* turnstile-core.js · логика вкладки «Турникет» (без DOM, чтобы её можно было проверить в node).
   1) parseReport(rows, fileName) — разбирает выгрузку турникета «Meals report by company»:
      ФИО латиницей, табельный (Personnel Number, 0 — нет), организация, отдел, кост-код и для каждого приёма пищи
      (Breakfast / Lunch / Night Dinner) время прохода и турникет (по нему понятно, какая столовая).
   2) buildIndex(reports) — индекс проходов по табельному и по имени.
   3) check(snap, index, bridge) — сверяет людей из заявок (снимок вкладки «Подсчёт») с проходами:
        день  — кто в дневной заявке и обедал (Lunch) в любой столовой;
        ночь  — кто в ночной заявке и был на ночном обеде (Night Dinner).
   Сопоставление: табельный → список активных (кириллица → латиница) → транслитерация имени.
   Результат только для справки, на копирование для WFM не влияет. */
(function (root) {
  'use strict';

  const CANTEENS = [
    { re: /turan|туран/i, name: 'Туран' },
    { re: /kerege|кереге/i, name: 'Кереге' },
    { re: /permanent|перманент/i, name: 'Перманент' },
  ];
  const canteenOf = (point) => { const c = CANTEENS.find((x) => x.re.test(String(point || ''))); return c ? c.name : ''; };
  const MEAL_RE = [
    // ночной обед — только колонка с «Night»/«ночн» (Night Dinner); обычный ужин (Dinner) — отдельно, для справки
    { kind: 'dinner', re: /night|ночн/i },
    { kind: 'supper', re: /dinner|supper|ужин/i },
    { kind: 'lunch', re: /lunch|обед/i },
    { kind: 'breakfast', re: /breakfast|завтрак/i },
  ];
  const MEAL_LABEL = { breakfast: 'Завтрак', lunch: 'Обед', dinner: 'Ночной обед', supper: 'Ужин' };
  const NIGHT_RE = /night|ночн/i;

  // отчёт, сохранённый версией 3.2.0: там любой «Dinner» считался ночным обедом — переносим обычный ужин в supper
  function upgrade(r) {
    if (!r || r.pv === 2) return r;
    (r.meals || []).forEach((m) => {
      if (m.kind !== 'dinner' || NIGHT_RE.test(m.title)) return;
      m.kind = 'supper';
      (r.people || []).forEach((p) => { if (p.meals.dinner) { p.meals.supper = p.meals.dinner; delete p.meals.dinner; } });
    });
    r.pv = 2;
    return r;
  }

  const str = (v) => String(v ?? '').trim();
  const cleanTab = (v) => { const s = str(v); return /^\d+$/.test(s) && !/^0+$/.test(s) ? s.replace(/^0+/, '') : ''; };

  /* ---------- разбор отчёта ---------- */
  function parseReport(rows, fileName) {
    rows = rows || [];
    let h = -1;
    for (let i = 0; i < Math.min(rows.length, 30); i++) {
      if ((rows[i] || []).some((c) => /full\s*name|ф\.?\s*и\.?\s*о/i.test(str(c)))) { h = i; break; }
    }
    if (h < 0) return { error: 'Не нашёл строку заголовка с «Full Name». Нужна выгрузка «Meals report by company».' };
    const head = rows[h].map(str);
    const find = (re) => head.findIndex((c) => re.test(c));
    const col = { no: 0, name: find(/full\s*name|ф\.?\s*и\.?\s*о/i), tab: find(/personnel|табел/i), org: find(/organi[sz]ation|организац|компан/i),
      dept: find(/department|отдел/i), cc: find(/cost\s*code|кост/i) };
    const meals = [];
    head.forEach((c, i) => {
      const m = MEAL_RE.find((x) => x.re.test(c));
      if (m && !meals.some((x) => x.kind === m.kind)) meals.push({ kind: m.kind, col: i, title: c.replace(/^\d+\.\s*/, '') });
    });
    if (!meals.length) return { error: 'Не нашёл колонок приёмов пищи (Breakfast, Lunch, Night Dinner).' };

    let period = '';
    for (let i = 0; i < h; i++) { const t = (rows[i] || []).map(str).find((c) => /^from\s/i.test(c)); if (t) { period = t; break; } }

    const people = [], byCanteen = {};
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i] || [];
      const no = str(r[col.no]), name = str(r[col.name]);
      if (!/^\d+$/.test(no) || !name) continue;           // подытоги, итог и пустые строки
      const p = { name, tab: col.tab >= 0 ? cleanTab(r[col.tab]) : '', org: col.org >= 0 ? str(r[col.org]) : '',
        dept: col.dept >= 0 ? str(r[col.dept]) : '', cc: col.cc >= 0 ? str(r[col.cc]) : '', meals: {} };
      meals.forEach((m) => {
        const time = str(r[m.col]), point = str(r[m.col + 1]);
        if (!time) return;
        const canteen = canteenOf(point);
        p.meals[m.kind] = { time, point, canteen };
        const k = canteen || point || '—';
        (byCanteen[k] = byCanteen[k] || {})[m.kind] = (byCanteen[k][m.kind] || 0) + 1;
      });
      people.push(p);
    }
    if (!people.length) return { error: 'В файле нет строк с сотрудниками.' };
    const canteens = Object.keys(byCanteen);
    return { pv: 2, fileName: fileName || '', period, meals: meals.map((m) => ({ kind: m.kind, title: m.title })), people, byCanteen,
      canteen: canteens.length === 1 ? canteens[0] : canteens.join(', ') };
  }

  /* ---------- имена: кириллица → латиница и общий «скелет» написания ---------- */
  const CYR = { а: 'a', б: 'b', в: 'v', г: 'g', д: 'd', е: 'e', ё: 'e', ж: 'zh', з: 'z', и: 'i', й: 'y', к: 'k', л: 'l', м: 'm', н: 'n',
    о: 'o', п: 'p', р: 'r', с: 's', т: 't', у: 'u', ф: 'f', х: 'kh', ц: 'ts', ч: 'ch', ш: 'sh', щ: 'shch', ъ: '', ы: 'y', ь: '',
    э: 'e', ю: 'yu', я: 'ya', ә: 'a', ғ: 'g', қ: 'k', ң: 'n', ө: 'o', ұ: 'u', ү: 'u', һ: 'h', і: 'i' };
  function canonWord(w) {
    let s = String(w).toLowerCase().replace(/[а-яёәғқңөұүһі]/g, (c) => CYR[c] ?? c);
    s = s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z]/g, '');
    s = s.replace(/shch|sch/g, 'sh').replace(/dzh/g, 'zh').replace(/j/g, 'zh').replace(/kh/g, 'h').replace(/ts|tz/g, 'c')
      .replace(/q/g, 'k').replace(/w/g, 'v').replace(/x/g, 'ks').replace(/ph/g, 'f').replace(/y/g, 'i');
    s = s.replace(/^ie/, 'e').replace(/(.)\1+/g, '$1');
    return s;
  }
  const words = (s) => String(s ?? '').normalize('NFKC').toLowerCase().split(/[^a-zа-яёәғқңөұүһі\u00c0-\u024f]+/i).map(canonWord).filter((w) => w.length > 1);
  // ключи: все пары слов (порядок не важен) — так «Фамилия Имя Отчество» найдёт «Имя Фамилия»
  function nameKeys(s) {
    const w = [...new Set(words(s))], out = new Set();
    for (let i = 0; i < w.length; i++) for (let j = i + 1; j < w.length; j++) out.add([w[i], w[j]].sort().join(' '));
    return [...out];
  }

  /* ---------- индекс проходов ---------- */
  const push = (m, k, v) => { let a = m.get(k); if (!a) m.set(k, (a = [])); if (!a.includes(v)) a.push(v); };
  function buildIndex(reports) {
    const byTab = new Map(), byKey = new Map(), all = [];
    (reports || []).forEach((rep) => rep.people.forEach((p) => {
      const e = { p, file: rep.fileName };
      all.push(e);
      if (p.tab) push(byTab, p.tab, e);
      nameKeys(p.name).forEach((k) => push(byKey, k, e));
    }));
    const hasDinner = (reports || []).some((r) => r.meals.some((m) => m.kind === 'dinner'));
    const hasLunch = (reports || []).some((r) => r.meals.some((m) => m.kind === 'lunch'));
    return { byTab, byKey, all, hasDinner, hasLunch };
  }

  // Список активных сотрудников: кириллическое имя → латинское имя и табельный
  function buildBridge(active) {
    const m = new Map();
    const rows = active && active.data && active.data.rows;
    if (!rows) return null;
    rows.forEach((r) => {
      const lat = (r[0] || '') + ' ' + (r[1] || ''), tab = r[4] || '';
      const item = { lat, tab };
      nameKeys(lat).forEach((k) => push(m, k, item));
      if (r[5] || r[6]) nameKeys((r[5] || '') + ' ' + (r[6] || '')).forEach((k) => push(m, k, item));
    });
    return m;
  }

  /* ---------- сверка заявок с проходами ---------- */
  function lookup(raw, index, bridge) {
    const t = cleanTab(raw);
    if (t) return { via: 'tab', hits: index.byTab.get(t) || [] };
    const keys = nameKeys(raw);
    const fromKeys = (ks) => { const s = new Set(); ks.forEach((k) => (index.byKey.get(k) || []).forEach((e) => s.add(e))); return [...s]; };
    let hits = fromKeys(keys);
    if (hits.length) return { via: 'name', hits };
    if (bridge) {
      const s = new Set();
      keys.forEach((k) => (bridge.get(k) || []).forEach((b) => {
        (b.tab ? index.byTab.get(b.tab) || [] : []).forEach((e) => s.add(e));
        nameKeys(b.lat).forEach((k2) => (index.byKey.get(k2) || []).forEach((e) => s.add(e)));
      }));
      hits = [...s];
      if (hits.length) return { via: 'list', hits };
    }
    return { via: '', hits: [] };
  }

  // snap — снимок вкладки «Подсчёт» (roster-snapshot-v1): группы { night, loc, addr, emps, cos, fi }, fileNames
  function check(snap, index, bridge) {
    const res = { day: { people: 0, found: 0, rows: [] }, night: { people: 0, found: 0, rows: [] } };
    if (!snap || !snap.groups) return res;
    const seen = new Map();
    snap.groups.forEach((g) => g.emps.forEach((raw, i) => {
      const key = (g.night ? 'n' : 'd') + '|' + (cleanTab(raw) || nameKeys(raw).join(';') || raw.toLowerCase());
      let a = seen.get(key);
      if (!a) {
        a = { night: !!g.night, raw, co: (g.cos && g.cos[i]) || '', places: [], file: snap.fileNames && g.fi ? snap.fileNames[g.fi[i]] || '' : '' };
        seen.set(key, a);
      }
      const pl = g.loc + ' · ' + g.addr;
      if (!a.places.includes(pl)) a.places.push(pl);
    }));
    seen.forEach((a) => {
      const side = a.night ? res.night : res.day, kind = a.night ? 'dinner' : 'lunch';
      side.people++;
      const { via, hits } = lookup(a.raw, index, bridge);
      if (!hits.length) return;
      side.found++;
      const ate = hits.filter((e) => e.p.meals[kind]);
      side.rows.push({ ...a, via, hits, ate: ate.length > 0, meal: ate.length ? ate[0].p.meals[kind] : null });
    });
    const order = (x, y) => (y.ate - x.ate) || x.raw.localeCompare(y.raw, 'ru');
    res.day.rows.sort(order); res.night.rows.sort(order);
    res.day.ate = res.day.rows.filter((r) => r.ate).length;
    res.night.ate = res.night.rows.filter((r) => r.ate).length;
    return res;
  }

  const api = { parseReport, buildIndex, buildBridge, check, upgrade, nameKeys, canonWord, canteenOf, MEAL_LABEL };
  if (typeof module === 'object' && module.exports) module.exports = api; else root.TurnstileCore = api;
})(typeof self !== 'undefined' ? self : this);
