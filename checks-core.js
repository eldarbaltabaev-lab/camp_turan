/* checks-core.js · правила двух подсказок на вкладке «Подсчёт»: повторы людей и «кто не прислал».
   Только расчёт: ничего не рисует, не хранит и в подсчёте не меняет. Окна — checks.js.
   Проверка на вымышленных данных: node tests/checks.test.js */
(function (root, make) { const api = make(); if (typeof module === 'object' && module.exports) module.exports = api; else root.ChecksCore = api; })(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  /* ---------- имена ---------- */
  const LOOK = { a: 'а', b: 'в', c: 'с', e: 'е', h: 'н', k: 'к', m: 'м', o: 'о', p: 'р', t: 'т', x: 'х', y: 'у', i: 'і' };
  // слова имени: без регистра, «ё», точек и лишних пробелов; латинские буквы внутри русского слова заменяются похожими русскими
  function words(s) {
    return String(s ?? '').toLowerCase().replace(/ё/g, 'е').split(/[^\p{L}]+/u).filter(Boolean)
      .map((w) => (/[а-яәіңғүұқөһ]/.test(w) ? w.replace(/[a-z]/g, (c) => LOOK[c] || c) : w));
  }
  const nameKey = (s) => words(s).sort().join(' ');
  const full = (s) => words(s).filter((w) => w.length > 1).length >= 2;      // есть и фамилия, и имя, а не инициалы
  const org = (s) => words(s).filter((w) => !/^(тоо|ооо|ао|ип|llp|ltd|llc|too)$/.test(w)).join(' ');

  /* ---------- повторы ----------
     people: [{ file, night, sheet, row, loc, name, tab, company, lbx }]
     same — точно один человек (табельный или полное имя); maybe — похоже, но решать человеку;
     twins — два листа с почти одинаковыми списками (файл загружен дважды, ночь скопирована с дня). */
  function repeats(people) {
    const P = people.map((p, i) => ({ ...p, i, key: nameKey(p.name), tab: String(p.tab || '').replace(/^0+/, '') }));
    const same = [], maybe = [], used = new Set();
    const by = (f) => { const m = new Map(); for (const p of P) { const k = f(p); if (k) (m.get(k) || m.set(k, []).get(k)).push(p); } return m; };
    const uniq = (a) => [...new Set(a.filter(Boolean))], orgOf = (p) => org(p.company) || (p.tab ? 'kaz minerals aktogay' : '');   // у кого табельный номер, тот работает там же, где считает «Для WFM»
    const add = (to, items, why) => { const id = items.map((p) => p.i).sort((a, b) => a - b).join(); if (items.length > 1 && !used.has(id)) { used.add(id); to.push({ items: [...items].sort((a, b) => a.night - b.night || a.i - b.i), why }); } };

    // табельный один: тот же человек, если имена не спорят
    const names = by((p) => p.key);
    const joined = new Map();                                                // чьи записи уже собраны вместе
    for (const [, g] of by((p) => p.tab)) {
      const keys = uniq(g.map((p) => p.key)), one = keys.every((a) => keys.every((b) => a === b || inside(a, b) || inside(b, a)));
      if (!one) { add(maybe, g, 'один табельный номер, а имена разные'); continue; }
      const all = new Set(g);
      // то же полное имя без табельного в другой заявке
      for (const k of keys) if (full(k)) { const rest = names.get(k); if (uniq(rest.map((p) => p.tab)).length === 1) rest.forEach((p) => { if (!p.company || g.some((q) => orgOf(q) === orgOf(p))) all.add(p); }); }
      add(same, [...all], 'tab'); all.forEach((p) => joined.set(p.i, true));
    }
    for (const [k, g] of names) {
      const tabs = uniq(g.map((p) => p.tab)), free = g.filter((p) => !joined.has(p.i));
      if (g.length < 2 || !free.length) continue;
      if (!full(k)) { if (k.includes(' ')) add(maybe, g, 'совпали фамилия и инициалы'); continue; }
      if (tabs.length > 1) { add(maybe, g, 'имя одинаковое, табельные разные, а у кого-то табельного нет'); continue; }
      if (uniq(g.map(orgOf)).length > 1) { add(maybe, g, 'имя одинаковое, компании разные'); continue; }
      add(same, g, 'name');
    }
    // «Иванов Иван» и «Иванов Иван Петрович»
    const three = new Map();
    for (const k of names.keys()) { const w = k.split(' '); if (w.length === 3 && w.every((x) => x.length > 1)) for (let i = 0; i < 3; i++) { const s = w.filter((_, j) => j !== i).join(' '); (three.get(s) || three.set(s, []).get(s)).push(k); } }
    for (const [k, g] of names) if (full(k) && three.has(k)) for (const l of three.get(k)) {
      const all = [...g, ...names.get(l)]; if (uniq(all.map((p) => p.tab)).length < 2 && !same.some((s) => all.every((p) => s.items.some((q) => q.i === p.i)))) add(maybe, all, 'в одной заявке имя с отчеством, в другой без');
    }

    // почти одинаковые листы
    const unit = (p) => p.file + '\u0000' + p.night, size = new Map(), pair = new Map();
    P.forEach((p) => size.set(unit(p), (size.get(unit(p)) || 0) + 1));
    for (const s of same) { const u = uniq(s.items.map(unit)).sort(); for (let a = 0; a < u.length; a++) for (let b = a + 1; b < u.length; b++) { const k = u[a] + '\u0001' + u[b]; pair.set(k, (pair.get(k) || 0) + 1); } }
    const twins = [], twin = new Set();
    const files = (k) => k.split('\u0001').map((u) => u.split('\u0000')[0]).join('\u0001'), alike = new Set();     // пары файлов, уже признанных копиями: у них сравниваем и короткие смены
    for (const [k, n] of [...pair].sort((x, y) => y[1] - x[1])) { const [a, b] = k.split('\u0001'); if ((n >= 5 || alike.has(files(k))) && n >= .8 * Math.min(size.get(a), size.get(b))) { twin.add(k); if (files(k).split('\u0001')[0] !== files(k).split('\u0001')[1]) alike.add(files(k)); const at = (u) => { const [file, night] = u.split('\u0000'); return { file, night: night === 'true' }; }; twins.push({ a: at(a), b: at(b), n }); } }
    for (const s of same) { const u = uniq(s.items.map(unit)).sort(); s.twin = u.length === 2 && s.items.length === 2 && twin.has(u.join('\u0001')); }

    let day = 0, night = 0;
    for (const s of same) { const d = s.items.filter((p) => !p.night).length, n = s.items.length - d; s.day = d; s.night = n; day += Math.max(0, d - 1); night += Math.max(0, n - 1); }
    return { same, maybe, twins, extra: { day, night } };
  }
  // все слова короткого имени есть в длинном, и их не меньше двух
  function inside(a, b) { const x = a.split(' ').filter((w) => w.length > 1), y = b.split(' '); return x.length >= 2 && x.every((w) => y.includes(w)); }

  /* ---------- кто не прислал ----------
     list — кто прислал: [{ a: адресатор или '', l: [объекты] }]
     hist — { days: [{ ts, day, list }], off: [кого не ждём] }: память о прошлых загрузках, хранит checks.js */
  const KEEP = 10, LOOKBACK = 5, NEED = 3, NEAR = 14 * 36e5;
  // один человек: совпали слова, у одного из двух вместо имени может стоять инициал
  function sameSender(p, q) {
    if (!p.a !== !q.a) return false;
    if (!p.a) return p.l.some((x) => q.l.some((y) => nameKey(x) === nameKey(y)));
    let [s, l] = [words(p.a), words(q.a)]; if (s.length > l.length) [s, l] = [l, s];
    const left = [...l]; let solid = 0;
    for (const w of [...s].sort((a, b) => b.length - a.length)) {
      const j = left.findIndex((x) => x === w || ((w.length === 1 || x.length === 1) && x[0] === w[0])); if (j < 0) return false;
      if (left[j] === w && w.length > 2) solid++; left.splice(j, 1);
    }
    return s.length ? solid > 0 : nameKey(p.a) === nameKey(q.a);
  }
  const has = (list, s) => list.find((x) => sameSender(x, s));
  const place = (p, q) => p.l.some((x) => q.l.some((y) => nameKey(x) && nameKey(x) === nameKey(y)));
  function join(list, add) { for (const s of add) { const was = has(list, s); if (!was) list.push({ a: s.a, l: [...s.l] }); else { if (s.a.length > was.a.length) was.a = s.a; s.l.forEach((x) => { if (!was.l.some((y) => nameKey(y) === nameKey(x))) was.l.push(x); }); } } return list; }

  // дата заявок: чаще всего встречается в файлах и близка ко дню загрузки. Нет такой — null
  function dayOf(dates, ts) {
    const n = new Map(); dates.forEach((d) => { const off = (Date.parse(d + 'T12:00:00') - ts) / 864e5; if (off > -3 && off < 4) n.set(d, (n.get(d) || 0) + 1); });
    return [...n].sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? 1 : -1))[0]?.[0] || null;
  }
  // загрузка за тот же день дополняет запись, а не заводит новую
  function remember(hist, ts, day, list) {
    const h = { days: (hist?.days || []).map((d) => ({ ...d, list: d.list.map((s) => ({ a: s.a, l: [...s.l] })) })), off: [...(hist?.off || [])] };
    let rec = h.days.find((d) => d.ts === ts) || h.days.find((d) => (day && d.day ? d.day === day : Math.abs(d.ts - ts) < NEAR));
    if (!rec) h.days.push((rec = { ts, day, list: [] }));
    join(rec.list, list); if (!rec.day) rec.day = day;
    h.days.sort((a, b) => a.ts - b.ts); h.days = h.days.slice(-KEEP);
    return { hist: h, rec };
  }
  function expected(hist, rec) {
    const prior = hist.days.filter((d) => d !== rec && d.ts < rec.ts).slice(-LOOKBACK), all = [];
    prior.forEach((d) => d.list.forEach((s) => { let e = has(all, s); if (!e) all.push((e = { a: s.a, l: [], seen: 0, last: 0 })); s.l.forEach((x) => { if (!e.l.some((y) => nameKey(y) === nameKey(x))) e.l.push(x); }); if (s.a.length > e.a.length) e.a = s.a; e.seen++; e.last = d.ts; }));
    const usual = prior.length < NEED ? [] : all.filter((s) => s.seen >= NEED && !has(hist.off, s)), gone = usual.filter((s) => !has(rec.list, s));
    // на том же объекте сегодня другой адресатор, который раньше с этим вместе почти не появлялся: смена вахты, а не пропажа
    const swap = [], missing = [], taken = new Set();
    for (const s of gone) {
      const by = rec.list.find((n) => !taken.has(n) && n.a && place(n, s) && prior.filter((d) => has(d.list, n) && has(d.list, s)).length < s.seen / 2);
      if (by) { taken.add(by); swap.push({ was: s, now: by }); } else missing.push(s);
    }
    return { missing, swap, prior: prior.length, need: NEED, usual: usual.length };
  }

  /* ---------- даты в шапке заявки ---------- */
  const MON = ['янв|jan', 'фев|feb', 'мар|mar', 'апр|apr', 'ма[йя]|may', 'июн|jun', 'июл|jul', 'авг|aug', 'сен|sep', 'окт|oct', 'ноя|nov', 'дек|dec'].map((s) => new RegExp('^(' + s + ')', 'i'));
  function datesIn(text) {
    const out = [], s = String(text ?? ''), put = (y, m, d) => { y = +y; if (y < 100) y += 2000; m = +m; d = +d; if (m >= 1 && m <= 12 && d >= 1 && d <= 31 && y > 2000 && y < 2100) out.push(`${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`); };
    for (const m of s.matchAll(/(\d{4})-(\d{1,2})-(\d{1,2})/g)) put(m[1], m[2], m[3]);
    for (const m of s.matchAll(/(?:^|[^\d.\/-])(\d{1,2})[.\/-](\d{1,2})[.\/-](\d{4}|\d{2})(?!\d|[.\/-]\d)/g)) { put(m[3], m[2], m[1]); if (m[1] !== m[2]) put(m[3], m[1], m[2]); }     // 17.12.2026 и 12/17/26: какая верна, решит близость ко дню загрузки
    for (const m of s.matchAll(/(\d{1,2})[\s-]+([A-Za-zА-Яа-я]{3,})[\s,-]+(\d{4}|\d{2})(?!\d)/g)) { const k = MON.findIndex((r) => r.test(m[2])); if (k >= 0) put(m[3], k + 1, m[1]); }
    return out;
  }

  return { words, nameKey, repeats, sameSender, dayOf, remember, expected, datesIn };
});
