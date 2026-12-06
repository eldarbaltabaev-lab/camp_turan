/* roster-core.js · логика вкладки «Для WFM» (без DOM, чтобы её можно было тестировать).

   Справочник (master) — записи { id, name, company, keys: [..] }:
     name — правильное имя; company — компания; keys — как этот человек приходит в заявках (другие написания, табельные).
   Человек = имя + компания. Тёзки из разных компаний остаются разными записями, даже если правильное имя у них одинаковое:
   их различают написания в заявках (keys) или компания из файла заявки.
   Совпадение ТОЧНОЕ после нормализации: регистр, ё/е, лишние пробелы, точки и запятые не мешают;
   у табельных номеров не учитываются ведущие нули. Ничего «примерного» автоматически не подставляется. */
(function (root) {
  'use strict';

  const ACTIVE_V = 2;                          // версия формата сохранённого списка активных сотрудников
  const TAB_COMPANY = 'KAZ MINERALS AKTOGAY';  // у кого в заявке стоит табельный номер, тот работает здесь

  const isDigits = (s) => /^\d+$/.test(String(s ?? '').trim());

  // как в export.js: даты и прочий «не табельный» мусор — не имя
  const isDateLike = (v) => {
    const s = String(v ?? '').trim();
    return /^[\d\s.\-\/:]+$/.test(s) && /[.\-\/:]/.test(s);
  };

  function norm(s) {
    let v = String(s ?? '')
      .normalize('NFKC')
      .replace(/[\u200b-\u200d\ufeff]/g, '')
      .replace(/\u00a0/g, ' ')
      .toLowerCase()
      .replace(/ё/g, 'е')
      .replace(/[.,;]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    if (/^\d+$/.test(v)) v = v.replace(/^0+(?=\d)/, '');
    return v;
  }

  // ключ «набор слов»: «Иван Иванов» и «Иванов Иван» дают один и тот же ключ
  function wkey(s) {
    const w = norm(s).split(' ').filter(Boolean);
    return w.length >= 2 ? w.sort().join(' ') : '';
  }
  function skey(s) { return norm(s).split(' ').filter(Boolean).sort().join(' '); }

  const uid = () => Math.random().toString(36).slice(2, 9) + Date.now().toString(36);

  /* ---------- компании ---------- */
  // Одну и ту же компанию в разных выгрузках пишут по-разному: «ТОО «KAZ MINERALS AKTOGAY» (КАЗ МИНЕРАЛЗ АКТОГАЙ)»
  // и «KAZ MINERALS AKTOGAY». Для сравнения убираем кавычки, скобки с пояснением и форму собственности.
  const LEGAL = new Set(['тоо', 'too', 'ао', 'ao', 'ооо', 'ooo', 'llp', 'llc', 'ltd', 'jsc', 'ип', 'ip', 'тов', 'оао', 'зао', 'кгкп', 'kgkp']);
  function cnorm(s) {
    const base = String(s ?? '').normalize('NFKC').toLowerCase().replace(/ё/g, 'е');
    const pick = (x) => x.replace(/[^a-zа-я0-9]+/g, ' ').trim().split(' ').filter((w) => w && !LEGAL.has(w)).join(' ');
    return pick(base.replace(/\([^)]*\)/g, ' ')) || pick(base);
  }

  // Когда внутри файла компания не написана, её ищем в названии файла: берём самую длинную компанию
  // из списка активных, которая целиком (по словам) встречается в названии.
  function companyFromFileName(fileName, companies) {
    const base = String(fileName ?? '').replace(/\.[a-z0-9]{2,5}$/i, '');
    const f = ' ' + cnorm(base) + ' ';
    let best = '', bestLen = 0;
    const seen = new Set();
    (companies || []).forEach((c) => {
      const k = cnorm(c);
      if (!k || k.length < 3 || seen.has(k)) return;
      seen.add(k);
      if (f.includes(' ' + k + ' ') && k.length > bestLen) { best = c; bestLen = k.length; }
    });
    return best;
  }

  /* ---------- индекс справочника ---------- */
  const push = (m, k, v) => { let a = m.get(k); if (!a) m.set(k, (a = [])); if (!a.includes(v)) a.push(v); };

  function createBook(master) {
    const kidx = new Map(), nidx = new Map(), widx = new Map();
    master.forEach((rec) => {
      const nn = norm(rec.name);
      push(nidx, nn, rec);
      (rec.keys || []).forEach((k) => { const n = norm(k); if (n && n !== nn) push(kidx, n, rec); });
      [rec.name, ...(rec.keys || [])].forEach((k) => { if (!isDigits(norm(k))) { const w = wkey(k); if (w) push(widx, w, rec); } });
    });

    // hintCo — компания из файла заявки: помогает отличить тёзок.
    // st: same — уже написано правильно; changed — найдено и будет заменено;
    //     none — нет в справочнике (sug — подсказка: то же имя в другом порядке слов);
    //     amb — подходит несколько людей (тёзки или один ключ у разных людей)
    function classify(raw, hintCo) {
      const n = norm(raw), ex = kidx.get(n) || [];
      let cands = [...new Set([...ex, ...(nidx.get(n) || [])])];
      if (cands.length) {
        if (cands.length > 1 && hintCo) {
          const hk = cnorm(hintCo), f = cands.filter((r) => cnorm(r.company) === hk);
          if (f.length) cands = f;
        }
        if (cands.length > 1) { const e2 = cands.filter((r) => ex.includes(r)); if (e2.length === 1) cands = e2; }
        if (cands.length === 1) return { st: cands[0].name === raw ? 'same' : 'changed', rec: cands[0], name: cands[0].name };
        return { st: 'amb', recs: cands, names: [...new Set(cands.map((r) => r.name))] };
      }
      const w = wkey(raw), s = w ? widx.get(w) : null;
      return { st: 'none', sug: s && s.length === 1 ? s[0] : null };
    }
    return { classify, size: master.length };
  }

  /* ---------- добавление в справочник ---------- */
  const recKey = (name, company) => norm(name) + '|' + cnorm(company);

  // Индекс для быстрых вставок: по (имя + компания) и по одному имени
  function mapByName(master) {
    const idx = { byKey: new Map(), byName: new Map() };
    master.forEach((r) => { idx.byKey.set(recKey(r.name, r.company), r); push(idx.byName, norm(r.name), r); });
    return idx;
  }

  function cleanKeys(keys, nameNorm) {
    const seen = new Set(), out = [];
    (keys || []).forEach((k) => {
      const t = String(k ?? '').trim(), n = norm(t);
      if (!t || !n || n === nameNorm || seen.has(n)) return;
      seen.add(n); out.push(t);
    });
    return out;
  }

  // Добавляет человека или дописывает ему написания. Тёзки из РАЗНЫХ компаний остаются разными людьми.
  // Возвращает 'added' | 'updated' | 'same' | null
  function upsert(master, name, keys, idx, company) {
    name = String(name ?? '').trim();
    if (!name) return null;
    const n = norm(name), co = String(company ?? '').trim(), ks = cleanKeys(keys, n), I = idx || mapByName(master);
    let rec = I.byKey.get(recKey(name, co)), changed = false;
    if (!rec) {
      const same = I.byName.get(n) || [];
      if (!co && same.length === 1) rec = same[0];                               // компания не указана: дописываем единственному одноимённому
      else if (co) {
        const blank = same.filter((r) => !r.company);                              // раньше добавили без компании: это он же, проставляем компанию
        if (blank.length === 1) { rec = blank[0]; I.byKey.delete(recKey(rec.name, '')); rec.company = co; I.byKey.set(recKey(rec.name, co), rec); changed = true; }
      }
    }
    if (rec) {
      ks.forEach((k) => { if (!rec.keys.some((x) => norm(x) === norm(k))) { rec.keys.push(k); changed = true; } });
      return changed ? 'updated' : 'same';
    }
    rec = { id: uid(), name, company: co, keys: ks };
    master.push(rec); I.byKey.set(recKey(name, co), rec); push(I.byName, n, rec);
    return 'added';
  }

  /* ---------- таблица с правильными именами ---------- */
  const HDR_ANY = /фио|ф\.\s*и\.\s*о|имя|name|фамил|табел|таб\.|\bid\b|номер|№|employee|сотрудник|ключ|правильн|как пришло|заявк|компан|company/i;
  const HDR_NAME = /фио|ф\.\s*и\.\s*о|имя|name|фамил|сотрудник|правильн/i;
  const HDR_KEY = /табел|таб\.|\bid\b|номер|№|ключ|как пришло|заявк|исходн/i;
  const HDR_COMP = /компан|company|организац|подрядчик/i;

  function analyzeTable(rows) {
    rows = (rows || []).filter((r) => r.some((c) => String(c ?? '').trim() !== ''));
    const hasHeader = rows.length > 0 && rows[0].some((c) => HDR_ANY.test(String(c ?? '')));
    const head = hasHeader ? rows[0].map((c) => String(c ?? '').trim()) : [];
    const data = hasHeader ? rows.slice(1) : rows;
    const ncol = rows.reduce((m, r) => Math.max(m, r.length), 0);
    const cols = [];
    for (let c = 0; c < ncol; c++) {
      let filled = 0, digit = 0, letters = 0, sample = '';
      data.forEach((r) => {
        const v = String(r[c] ?? '').trim();
        if (!v) return;
        filled++;
        if (!sample) sample = v;
        if (/^\d+$/.test(v)) digit++;
        else if (/[A-Za-zА-Яа-яЁё]/.test(v)) letters++;
      });
      cols.push({ filled, digit, letters, sample, head: head[c] || '' });
    }
    const textish = (c) => c && c.filled > 0 && c.letters / c.filled >= 0.6;

    // Привычный формат: 1 колонка — как пришло в заявках, 2 — правильный вариант, 3 — компания (без заголовка)
    if (!hasHeader && ncol >= 3 && cols[0].filled && textish(cols[1]) && textish(cols[2])) {
      return { hasHeader, head, data, cols, nameCol: 1, keyCols: [0], companyCol: 2, layout: 'asked-correct-company' };
    }

    let nameCol = -1;
    cols.forEach((c, i) => { if (HDR_NAME.test(c.head) && !HDR_KEY.test(c.head) && nameCol < 0) nameCol = i; });
    if (nameCol < 0) {
      let best = -1;
      cols.forEach((c, i) => { if (c.letters > best) { best = c.letters; nameCol = i; } });
    }
    let companyCol = -1;
    cols.forEach((c, i) => { if (companyCol < 0 && i !== nameCol && HDR_COMP.test(c.head)) companyCol = i; });
    const keyCols = [];
    cols.forEach((c, i) => {
      if (i === nameCol || i === companyCol || !c.filled) return;
      if (HDR_KEY.test(c.head) || c.digit / c.filled >= 0.6) keyCols.push(i);
    });
    return { hasHeader, head, data, cols, nameCol: Math.max(nameCol, 0), keyCols, companyCol, layout: '' };
  }

  // mode: 'add' | 'replace'; companyCol — колонка с компанией или -1. Возвращает { master, add, upd, skip }
  function importRows(master, data, nameCol, keyCols, mode, companyCol) {
    const out = mode === 'replace' ? [] : master;
    const idx = mapByName(out);
    let add = 0, upd = 0, skip = 0;
    data.forEach((row) => {
      const name = String(row[nameCol] ?? '').trim();
      if (!name || isDigits(name) || isDateLike(name)) { skip++; return; }
      const keys = keyCols.map((c) => String(row[c] ?? '').trim()).filter(Boolean);
      const co = companyCol >= 0 ? String(row[companyCol] ?? '').trim() : '';
      const r = upsert(out, name, keys, idx, co);
      if (r === 'added') add++; else if (r === 'updated') upd++;
    });
    return { master: out, add, upd, skip };
  }

  /* ---------- список активных сотрудников (выгрузка: Табельный, Name, Surname, Компания, Cost Center) ---------- */
  const clean1 = (v) => String(v ?? '').trim().replace(/\s+/g, ' ');
  const cleanTab = (v) => { const s = String(v ?? '').trim(); return /^\d+$/.test(s) ? s.replace(/^0+/, '') : ''; };  // «0» значит «табельного нет»

  // Строка списка: [имя, фамилия, номер компании, кост-код, табельный, имя кириллицей, фамилия кириллицей]
  function parseActive(rows) {
    let h = -1, cols = null;
    for (let i = 0; i < Math.min(rows.length, 15); i++) {
      const r = rows[i].map((c) => String(c ?? '').trim());
      const f = (re) => r.findIndex((c) => re.test(c));
      const name = f(/^name$/i), sur = f(/^surname$/i);
      if (name >= 0 && sur >= 0) {
        h = i; cols = { name, sur, co: f(/компан|company/i), cc: f(/cost\s*cent|кост/i), tab: f(/табел/i), cn: f(/^имя$/i), cs: f(/^фамилия$/i) };
        break;
      }
    }
    if (h < 0) return { error: 'Не нашёл колонки Name и Surname. Нужна выгрузка «Список активных сотрудников».' };
    if (cols.co < 0 || cols.cc < 0) return { error: 'Не нашёл колонки «Компания» и «Cost Center».' };
    const comp = new Map(), out = [];
    let skipped = 0;
    for (let i = h + 1; i < rows.length; i++) {
      const r = rows[i], name = clean1(r[cols.name]), sur = clean1(r[cols.sur]);
      if (!name || !sur) { skipped++; continue; }
      const company = clean1(r[cols.co]);
      let ci = comp.get(company);
      if (ci === undefined) { ci = comp.size; comp.set(company, ci); }
      const row = [name, sur, ci, clean1(r[cols.cc]), cols.tab >= 0 ? cleanTab(r[cols.tab]) : ''];
      const cn = cols.cn >= 0 ? clean1(r[cols.cn]) : '', cs = cols.cs >= 0 ? clean1(r[cols.cs]) : '';
      if ((cn || cs) && (norm(cn) !== norm(name) || norm(cs) !== norm(sur))) row.push(cn, cs);   // кириллица, если отличается
      out.push(row);
    }
    return { data: { v: ACTIVE_V, companies: [...comp.keys()], rows: out }, count: out.length, skipped, tabs: out.filter((r) => r[4]).length };
  }

  const isSix = (c) => /^\d{6}$/.test(c);
  const sortCodes = (a) => a.sort((x, y) => (isSix(y) - isSix(x)) || (x < y ? -1 : x > y ? 1 : 0));

  function createActiveIndex(data) {
    const comps = data.companies, ck = comps.map(cnorm), rows = data.rows, byName = new Map(), byTab = new Map();
    rows.forEach((r, i) => {
      push(byName, skey(r[0] + ' ' + r[1]), i);
      if (r[5] || r[6]) push(byName, skey((r[5] || '') + ' ' + (r[6] || '')), i);
      if (r[4]) push(byTab, r[4], i);
    });
    const rowName = (i) => rows[i][0] + ' ' + rows[i][1];

    function companiesOf(idxs) {
      const m = new Map();
      idxs.forEach((i) => {
        const r = rows[i], c = comps[r[2]];
        if (!m.has(c)) m.set(c, new Set());
        if (r[3]) m.get(c).add(r[3]);
      });
      return [...m].map(([company, s]) => ({ company, codes: sortCodes([...s]) }));
    }
    function fromRows(idxs, via) {
      const s = new Set();
      idxs.forEach((i) => { if (rows[i][3]) s.add(rows[i][3]); });
      const codes = sortCodes([...s]);
      if (!codes.length) return null;
      return codes.length === 1 ? { st: 'ok', code: codes[0], via } : { st: 'multi', codes, via };
    }

    // Сначала по табельному (если он есть и найден), потом по «Имя Фамилия + Компания».
    // st: ok (один кост-код) | multi (несколько) | nocode (нет в списке) | nocomp (имя есть, но в другой компании) | nocompany (компания не указана)
    // tabName — как человек записан в списке по табельному (для проверки и для тех, кого нет в справочнике)
    function lookup(name, company, tab) {
      const t = cleanTab(tab);
      if (t) {
        let ti = byTab.get(t) || [];
        if (ti.length > 1) {                                   // один табельный у нескольких: сужаем по имени, потом по компании
          const k = skey(name), byN = ti.filter((i) => skey(rowName(i)) === k);
          if (byN.length) ti = byN;
          else if (norm(company)) { const c2 = cnorm(company), byC = ti.filter((i) => ck[rows[i][2]] === c2); if (byC.length) ti = byC; }
        }
        if (ti.length) {
          const r = fromRows(ti, 'tab');
          if (r) { r.tabName = rowName(ti[0]); return r; }
        }
      }
      const idxs = byName.get(skey(name)) || [];
      if (!idxs.length) return { st: 'nocode' };
      const cands = companiesOf(idxs);
      if (!norm(company)) return { st: 'nocompany', cands };
      const k = cnorm(company), same = idxs.filter((i) => ck[rows[i][2]] === k);
      if (!same.length) return { st: 'nocomp', cands };
      const r = fromRows(same, 'name');
      return r || { st: 'nocode' };
    }
    // человек по табельному (для тех, кого нет в справочнике): имя из списка и кост-код
    function byTabOnly(tab) {
      const t = cleanTab(tab);
      const ti = t ? byTab.get(t) || [] : [];
      if (ti.length !== 1) return null;
      const r = fromRows(ti, 'tab');
      return r ? Object.assign(r, { tabName: rowName(ti[0]) }) : null;
    }
    // подсказка при добавлении человека: в каких компаниях это имя есть в списке активных
    function candidates(name) {
      if (norm(name).split(' ').filter(Boolean).length < 2) return [];
      return companiesOf(byName.get(skey(name)) || []).map((c) => ({ company: c.company, code: c.codes[0] || '' })).slice(0, 6);
    }
    return { lookup, byTabOnly, candidates, size: rows.length, companyList: [...new Set(comps)].filter(Boolean).sort((a, b) => a.localeCompare(b)) };
  }

  // Список считается свежим, если загружен сегодня или вчера после 20:00 (то есть «этой ночью»)
  function isFresh(ts, now) {
    if (!ts) return false;
    const n = new Date(now || Date.now()), cutoff = new Date(n.getFullYear(), n.getMonth(), n.getDate()).getTime() - 4 * 3600 * 1000;
    return ts >= cutoff;
  }

  const api = {
    ACTIVE_V, TAB_COMPANY, norm, wkey, skey, cnorm, isDigits, isDateLike, uid, recKey, companyFromFileName,
    createBook, mapByName, upsert, analyzeTable, importRows, parseActive, createActiveIndex, isFresh,
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else root.RosterCore = api;
})(typeof window !== 'undefined' ? window : globalThis);
