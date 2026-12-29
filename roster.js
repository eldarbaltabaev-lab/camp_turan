/* roster.js · вкладка «Имена» (page3.html)
   1) читает список, который «Подсчёт» сохранила после разбора файлов (roster-sync.js);
   2) сопоставляет его со справочником правильных имён (roster-core.js) и подставляет верные имена;
   3) даёт добавить в справочник тех, кого в нём нет, и выгрузить результат в Excel.
   Всё хранится в браузере. Большие данные — roster-snapshot-v1 (список из файлов), roster-active-v1 (активные)
   и roster-master-v1 (справочник) — лежат в IndexedDB через big-store.js, а не в localStorage (там всего ~5 МБ). */
(() => {
  'use strict';
  const Core = window.RosterCore;
  const { norm, isDigits, isDateLike } = Core;
  const SNAP_KEY = 'roster-snapshot-v1', MASTER_KEY = 'roster-master-v1', ACT_KEY = 'roster-active-v1', PICK_KEY = 'roster-pick-v1';

  const $ = (s, r = document) => r.querySelector(s);
  const I = (n) => (window.Icon ? Icon(n) : '');   // иконка из icons.js
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) ? b : c; };
  const load = (k, fb) => { try { const r = localStorage.getItem(k); return r ? JSON.parse(r) : fb; } catch (e) { return fb; } };

  /* ---------- состояние ---------- */
  const Big = window.BigStore;
  let snap = null;                // загружаются из IndexedDB в init() → loadBig()
  const sane = (m) => (Array.isArray(m) ? m : []).filter((r) => r && r.name)
    .map((r) => ({ id: r.id || Core.uid(), name: String(r.name), keys: Array.isArray(r.keys) ? r.keys.map(String) : [], company: String(r.company || '') }));
  let master = [];
  let book = Core.createBook(master);
  let stats = null;
  // список активных сотрудников (кост-коды) и выбранные вручную кост-коды, когда у человека их несколько
  let active = null, oldActive = false, actIdx = null;
  function setActive(a) {
    active = a;
    oldActive = !!(active && active.data && active.data.v !== Core.ACTIVE_V);   // сохранён до поиска по табельному: нужно загрузить заново
    if (oldActive) active = null;
    actIdx = active && active.data && active.data.rows ? Core.createActiveIndex(active.data) : null;
    nameCo.clear();
  }
  // чтение больших данных из IndexedDB (или из памяти страницы, если IndexedDB недоступна)
  async function loadBig(key) {
    if (!key || key === SNAP_KEY) { snap = await Big.get(SNAP_KEY); copied = loadCopied(); }
    if (!key || key === MASTER_KEY) master = sane(await Big.get(MASTER_KEY));
    if (!key || key === ACT_KEY) setActive(await Big.get(ACT_KEY));
  }
  let picks = load(PICK_KEY, {});
  if (!picks || typeof picks !== 'object') picks = {};
  let wfm = null;
  // Быстродействие: в блоке сначала показываются первые ROWS_LIM строк, остальные — по кнопке «Показать всех».
  // Копирование и подсчёты работают со всеми людьми. Раскрытые блоки помнятся в opened, пока страница открыта.
  const ROWS_LIM = 30, opened = new Set();
  const moreBtn = (key, total) => `<button type="button" class="rs-mini rs-showall" data-act="showall" data-key="${esc(key)}">Показать всех: ещё ${total - ROWS_LIM}</button>`;
  const view = { tab: 'wfm', period: 'day', filter: 'all', q: '', bq: '', wco: '', wad: '', wsh: '', wonly: false };

  function saveMaster() {
    Big.set(MASTER_KEY, master).then((w) => { if (w === 'mem') toast('Справочник сохранён только до закрытия страницы: хранилище браузера недоступно', 'wr'); });
    return true;
  }

  function savePicks() { try { localStorage.setItem(PICK_KEY, JSON.stringify(picks)); } catch (e) { toast('Не удалось сохранить выбор кост-кода', 'er'); } }

  /* ---------- уведомление и окна ---------- */
  let toastT = 0;
  function toast(text, kind) {
    let t = $('#rsToast');
    if (!t) { t = document.createElement('div'); t.id = 'rsToast'; t.className = 'rs-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'rs-toast show ' + (kind || '');
    t.textContent = text;
    clearTimeout(toastT);
    toastT = setTimeout(() => { t.classList.remove('show'); }, 3600);
  }

  /* o: { title, sub, body, okText, cancelText (null — без отмены), onOpen(ov), onOk(ov) → значение | false } → Promise<значение|null> */
  function openModal(o) {
    return new Promise((resolve) => {
      const ov = document.createElement('div');
      ov.className = 'rs-ov';
      ov.innerHTML = `<div class="rs-modal" role="dialog" aria-modal="true" aria-labelledby="rsmT">
        <div class="rs-mh"><div class="rs-mt" id="rsmT">${esc(o.title)}</div>${o.sub ? `<p class="rs-ms">${o.sub}</p>` : ''}</div>
        <div class="rs-mb">${o.body || ''}</div>
        <div class="rs-mf">${o.cancelText === null ? '' : `<button type="button" class="rs-btn" data-m="cancel">${esc(o.cancelText || 'Отмена')}</button>`}
          <button type="button" class="rs-btn rs-primary" data-m="ok">${esc(o.okText || 'Готово')}</button></div></div>`;
      document.body.appendChild(ov);
      const prev = document.activeElement;
      if (o.onOpen) o.onOpen(ov);
      (ov.querySelector('[data-focus]') || ov.querySelector('[data-m="ok"]')).focus();

      function close(v) {
        document.removeEventListener('keydown', onKey, true);
        ov.remove();
        if (prev && prev.focus) { try { prev.focus(); } catch (e) { /* ничего */ } }
        resolve(v);
      }
      function submit() { const v = o.onOk ? o.onOk(ov) : true; if (v !== false) close(v); }
      function onKey(e) {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
        if (e.key === 'Enter' && e.target.tagName === 'INPUT' && e.target.type === 'text') { e.preventDefault(); e.stopPropagation(); submit(); return; }
        if (e.key === 'Tab') {
          const items = [...ov.querySelectorAll('button,input,select,textarea')].filter((x) => !x.disabled);
          if (!items.length) return;
          const f = items[0], l = items[items.length - 1];
          if (e.shiftKey && document.activeElement === f) { e.preventDefault(); l.focus(); }
          else if (!e.shiftKey && document.activeElement === l) { e.preventDefault(); f.focus(); }
          return;
        }
        e.stopPropagation(); // горячие клавиши сайта не должны срабатывать под окном
      }
      document.addEventListener('keydown', onKey, true);
      ov.addEventListener('click', (e) => {
        if (e.target === ov) { close(null); return; }
        const b = e.target.closest('[data-m]');
        if (!b) return;
        if (b.dataset.m === 'ok') submit(); else close(null);
      });
    });
  }

  const confirmBox = (title, text, okText) => openModal({ title, sub: text, okText: okText || 'Да', cancelText: 'Отмена' });

  // Окно записи справочника: имя, компания (нужна для кост-кода) и другие написания
  function recordDialog({ title, sub, name, company, keys, okText, selfId }) {
    const dl = actIdx ? `<datalist id="rsCoList">${actIdx.companyList.map((c) => `<option value="${esc(c)}"></option>`).join('')}</datalist>` : '';
    return openModal({
      title, sub, okText,
      body: `<label class="rs-f">Правильное имя
          <input type="text" id="rsName" data-focus value="${esc(name || '')}" placeholder="Имя Фамилия" autocomplete="off"></label>
        <label class="rs-f">Компания <span class="rs-opt">по ней ищется кост-код</span>
          <input type="text" id="rsCompany" value="${esc(company || '')}" list="rsCoList" placeholder="Начните вводить название" autocomplete="off"></label>${dl}
        <div class="rs-cands" id="rsCands"></div>
        <p class="rs-note2" id="rsNote" hidden></p>
        <label class="rs-f">Другие написания и табельные номера <span class="rs-opt">по одному в строке, необязательно</span>
          <textarea id="rsKeys" rows="3" placeholder="как этого человека пишут в заявках, например 12345">${esc((keys || []).join('\n'))}</textarea></label>
        <p class="rs-err" id="rsErr" hidden></p>`,
      onOpen: (ov) => {
        const nm = ov.querySelector('#rsName'), co = ov.querySelector('#rsCompany'), box = ov.querySelector('#rsCands');
        const draw = () => {
          const c = actIdx ? actIdx.candidates(nm.value) : [];
          box.innerHTML = c.length
            ? `<div class="rs-pt">Есть в списке активных. Нажмите, чтобы взять компанию:</div>` + c.map((x) => `<button type="button" class="rs-mini" data-co="${esc(x.company)}">${esc(x.company)}${x.code ? ' · ' + esc(x.code) : ''}</button>`).join('')
            : '';
        };
        const note = ov.querySelector('#rsNote');
        const drawNote = () => {
          const n = norm(nm.value), ck = Core.cnorm(co.value);
          const same = n ? master.filter((r) => r.id !== selfId && norm(r.name) === n) : [];
          if (!same.length) { note.hidden = true; return; }
          note.hidden = false;
          note.innerHTML = same.some((r) => Core.cnorm(r.company) === ck)
            ? 'Такой человек уже есть в этой компании: написания допишутся к нему.'
            : `<b>Тёзка.</b> «${esc(nm.value.trim())}» уже есть в справочнике (${esc(same.map((r) => r.company || 'без компании').join('; '))}). Это будет отдельный человек: их различают написания в заявках и компания.`;
        };
        nm.addEventListener('input', () => { draw(); drawNote(); });
        co.addEventListener('input', drawNote);
        drawNote();
        box.addEventListener('click', (e) => { const b = e.target.closest('[data-co]'); if (b) { co.value = b.dataset.co; co.focus(); } });
        draw();
      },
      onOk: (ov) => {
        const n = ov.querySelector('#rsName').value.trim(), co = ov.querySelector('#rsCompany').value.trim(), err = ov.querySelector('#rsErr');
        const fail = (msg, sel) => { err.hidden = false; err.textContent = msg; ov.querySelector(sel).focus(); return false; };
        if (!n || isDigits(n) || isDateLike(n)) return fail('Введите имя буквами. Табельный номер добавьте в поле ниже.', '#rsName');
        if (!co) return fail('Укажите компанию: без неё не найти кост-код.', '#rsCompany');
        const ks = ov.querySelector('#rsKeys').value.split('\n').map((s) => s.trim()).filter(Boolean);
        return { name: n, company: co, keys: ks };
      },
    });
  }

  /* ---------- общий пересчёт ---------- */
  function computeStats() {
    const s = { all: 0, changed: 0, same: 0, none: 0, amb: 0, day: { n: 0, miss: 0 }, night: { n: 0, miss: 0 }, names: new Map(), ids: 0 };
    if (!snap || !snap.groups) return s;
    snap.groups.forEach((g) => {
      const p = g.night ? s.night : s.day;
      g.emps.forEach((raw, i) => {
        const c = book.classify(raw, hintFor(g, i, raw).co);
        s.all++; s[c.st]++; p.n++;
        if (c.st === 'none' || c.st === 'amb') p.miss++;
        if (c.st === 'none') { if (isDigits(raw)) s.ids++; else { const n = norm(raw); if (!s.names.has(n)) s.names.set(n, raw); } }
      });
    });
    return s;
  }
  function refresh() {
    book = Core.createBook(master);
    buildFco();
    stats = computeStats();
    renderInfo(); renderStats(); renderToolbar();
    if (view.tab === 'list') renderRows(); else if (view.tab === 'book') renderBook(); else renderWfm();
  }
  function commit(msg, kind) { if (saveMaster()) refresh(); if (msg) toast(msg, kind || 'ok'); }

  /* ---------- шапка страницы: что загружено ---------- */
  function renderInfo() {
    const box = $('#rsInfo');
    const when = snap && snap.ts ? new Date(snap.ts).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' }) : '';
    const left = snap && snap.groups && snap.groups.length
      ? `Из файлов: <b>${snap.fileCount}</b> ${plural(snap.fileCount, 'файл', 'файла', 'файлов')}, <b>${snap.groups.length}</b> ${plural(snap.groups.length, 'группа', 'группы', 'групп')} «локация · адресатор», загружено ${esc(when)}`
      : 'Файлов пока нет: загрузите их на вкладке «Подсчёт», и список появится здесь сам';
    const right = master.length
      ? `Справочник имён: <b>${master.length}</b> ${plural(master.length, 'запись', 'записи', 'записей')}`
      : 'Справочник имён пуст: загрузите таблицу с правильными именами';
    box.innerHTML = `<span class="rs-i1">${left}</span><span class="rs-i2${master.length ? '' : ' warn'}">${right}</span>`;
  }

  function renderStats() {
    const s = stats, F = view.filter;
    const tile = (key, label, val, cls) => `<button type="button" class="rs-tile ${cls || ''}${F === key ? ' on' : ''}" data-f="${key}"><span class="rs-tl">${label}</span><span class="rs-tv">${val}</span></button>`;
    $('#rsStats').innerHTML =
      tile('all', 'Всего записей', s.all) + tile('changed', 'Заменено', s.changed, 'ok') + tile('same', 'Уже верно', s.same) +
      tile('none', 'Нет в списке', s.none, s.none ? 'warn' : '') + (s.amb ? tile('amb', 'Неоднозначно', s.amb, 'amb') : '');
    $('#rsCntList').textContent = s.all || '';
    $('#rsCntBook').textContent = master.length || '';
  }

  function renderToolbar() {
    const bulk = $('#rsBulk'), n = stats.names.size;
    bulk.hidden = !n;
    bulk.innerHTML = `${I('plus')}Добавить ненайденных (${n})`;
    bulk.title = stats.ids ? `Только имена. Ещё ${stats.ids} табельных без имени добавьте вручную` : 'Добавить в справочник все ненайденные имена как правильные';
    $('#rsXls').disabled = !(snap && snap.groups && snap.groups.length);
    document.querySelectorAll('#rsSeg button').forEach((b) => {
      const p = b.dataset.p, st = stats[p];
      b.classList.toggle('on', view.period === p);
      b.querySelector('i').innerHTML = st.n ? `${st.n}${st.miss ? ' · ' + st.miss + I('alert') : ''}` : '';
    });
    document.querySelectorAll('#rsTabs button').forEach((b) => b.classList.toggle('on', b.dataset.tab === view.tab));
    $('#rsPaneList').hidden = view.tab !== 'list';
    $('#rsPaneBook').hidden = view.tab !== 'book';
    $('#rsPaneWfm').hidden = view.tab !== 'wfm';
    $('#rsStats').style.display = view.tab === 'wfm' ? 'none' : '';   // счётчики относятся к вкладке «Список»
    $('#rsCntWfm').innerHTML = active && Core.isFresh(active.ts) ? '' : I('alert');
  }

  /* ---------- список ---------- */
  function rowHtml(raw, c) {
    const R = esc(raw);
    if (c.st === 'same') return `<li class="rs-row st-same"><b class="rs-new">${R}</b><span class="rs-chip same">Верно</span></li>`;
    if (c.st === 'changed') return `<li class="rs-row st-changed"><span class="rs-old">${R}</span><span class="rs-arr" aria-hidden="true">→</span><b class="rs-new">${esc(c.name)}</b><span class="rs-chip ok">Заменено</span></li>`;
    if (c.st === 'amb') return `<li class="rs-row st-amb"><span class="rs-raw">${R}</span><span class="rs-chip amb">Тёзки или несколько совпадений</span><div class="rs-sugline">${c.recs.map((r) => `<button type="button" class="rs-mini" data-act="pickrec" data-raw="${R}" data-rec="${esc(r.id)}" title="Запомнить, что такое написание в заявке относится к нему">Это: ${esc(r.name)} · ${esc(r.company || 'без компании')}</button>`).join('')}</div></li>`;
    const label = isDigits(raw) ? 'ID не найден' : 'Нет в списке';
    const sug = c.sug ? `<button type="button" class="rs-mini sug" data-act="sug" data-raw="${R}" data-rec="${esc(c.sug.id)}" title="То же имя в другом порядке слов">Похоже: ${esc(c.sug.name)} · принять</button>` : '';
    return `<li class="rs-row st-none"><span class="rs-raw">${R}</span><span class="rs-chip none">${label}</span>${sug}<button type="button" class="rs-mini" data-act="add" data-raw="${R}">${I('plus')}В список</button></li>`;
  }

  function renderRows() {
    const box = $('#rsRows');
    if (!snap || !snap.groups || !snap.groups.length) {
      box.innerHTML = `<div class="rs-empty"><div class="rs-eic">${I('layers')}</div><b>Пока нечего показывать</b><p>Загрузите файлы на вкладке «Подсчёт». Как только они обработаются, список появится здесь автоматически.</p><a class="rs-btn rs-primary" href="index.html">На вкладку «Подсчёт»</a></div>`;
      return;
    }
    const q = norm(view.q), night = view.period === 'night';
    let html = '', shown = 0;
    snap.groups.forEach((g) => {
      if (g.night !== night) return;
      const items = [];
      let miss = 0;
      g.emps.forEach((raw, i) => {
        const c = book.classify(raw, hintFor(g, i, raw).co);
        if (view.filter !== 'all' && c.st !== view.filter) return;
        if (q && !norm(`${raw} ${c.name || ''} ${(c.names || []).join(' ')} ${g.loc} ${g.addr}`).includes(q)) return;
        if (c.st === 'none' || c.st === 'amb') miss++;
        items.push([raw, c]);
      });
      if (!items.length) return;
      shown += items.length;
      const gk = `l${night ? 'n' : 'd'}|${g.loc}|${g.addr}`, all = opened.has(gk);
      html += `<section class="rs-group"><header class="rs-gh"><div class="rs-gt"><b>${esc(g.loc)}</b><span class="rs-addr">${esc(g.addr)}</span></div>
        <span class="rs-gc">${items.length} ${plural(items.length, 'человек', 'человека', 'человек')}${miss ? ` · <em>${miss} нет в списке</em>` : ''}</span></header>
        <ul class="rs-rows">${(all ? items : items.slice(0, ROWS_LIM)).map(([raw, c]) => rowHtml(raw, c)).join('')}</ul>${items.length > ROWS_LIM && !all ? moreBtn(gk, items.length) : ''}</section>`;
    });
    box.innerHTML = html || `<div class="rs-empty"><div class="rs-eic">${I('search')}</div><b>Ничего не найдено</b><p>Измените поиск или сбросьте фильтр: нажмите «Всего записей».</p></div>`;
  }

  /* ---------- справочник ---------- */
  function renderBook() {
    const q = norm(view.bq), box = $('#rsBookRows');
    const list = master.map((r, i) => [r, i]).filter(([r]) => !q || norm(r.name + ' ' + r.keys.join(' ')).includes(q));
    if (!master.length) {
      box.innerHTML = `<div class="rs-empty"><div class="rs-eic">${I('book')}</div><b>Справочник пуст</b><p>Загрузите таблицу с правильными именами или добавьте имя вручную. Ненайденных из файлов можно добавить прямо на вкладке «Список».</p></div>`;
      return;
    }
    const LIM = 400, part = list.slice(0, LIM);
    box.innerHTML = `<div class="rs-bkwrap"><table class="rs-bk"><thead><tr><th>№</th><th>Правильное имя</th><th>Компания</th><th>Другие написания и ID</th><th></th></tr></thead><tbody>${
      part.map(([r, i]) => `<tr><td class="n">${i + 1}</td><td><b>${esc(r.name)}</b></td><td class="co">${r.company ? esc(r.company) : '<span class="rs-miss">не указана</span>'}</td><td>${r.keys.map((k) => `<span class="rs-key">${esc(k)}</span>`).join('') || '<span class="rs-dash">—</span>'}</td>
        <td class="act"><button type="button" class="rs-mini" data-act="edit" data-id="${esc(r.id)}" title="Изменить">${I('pencil')}</button><button type="button" class="rs-mini del" data-act="del" data-id="${esc(r.id)}" title="Удалить">${I('trash')}</button></td></tr>`).join('')
    }</tbody></table></div>${list.length > LIM ? `<p class="rs-more">Показаны первые ${LIM} из ${list.length}. Уточните поиск.</p>` : ''}${!list.length ? '<p class="rs-more">Ничего не найдено.</p>' : ''}`;
  }

  /* ---------- действия ---------- */
  async function addFromRaw(raw) {
    const digits = isDigits(raw);
    const res = await recordDialog({
      title: 'Добавить в справочник',
      sub: (digits ? `В файле стоит табельный номер <b>${esc(raw)}</b>. Укажите, чей он: имя запишется как правильное.` : `Имя <b>${esc(raw)}</b> станет правильным. Если в файле опечатка, поправьте его: написание из файла тоже будет заменяться на это имя.`)
        + (fcoMap.has(norm(raw)) ? ` Компания подставлена ${SRC[fcoMap.get(norm(raw)).src]}: проверьте её.` : ''),
      name: digits ? '' : raw, company: fcoMap.has(norm(raw)) ? fcoMap.get(norm(raw)).co : '', keys: [], okText: 'Добавить',
    });
    if (!res) return;
    const r = Core.upsert(master, res.name, [raw, ...res.keys], undefined, res.company);
    commit(r === 'added' ? `Добавлено: ${res.name}` : `Дописано к «${res.name}»`);
  }

  function takeSuggestion(raw, id) {
    const rec = master.find((r) => r.id === id);
    if (!rec) return;
    if (!rec.keys.some((k) => norm(k) === norm(raw))) rec.keys.push(raw);
    commit(`«${raw}» теперь заменяется на «${rec.name}»`);
  }

  async function addAllMissing() {
    const names = [...stats.names.values()];
    if (!names.length) return;
    const ok = await confirmBox('Добавить ненайденных?',
      `В справочник попадут <b>${names.length}</b> ${plural(names.length, 'имя', 'имени', 'имён')} в том виде, как они записаны в файлах, <b>без компании</b>: её нужно будет указать потом, иначе не найдётся кост-код.${stats.ids ? ` Ещё ${stats.ids} табельных номеров без имени останутся, их добавляют по одному.` : ''}`,
      `Добавить ${names.length}`);
    if (!ok) return;
    const map = Core.mapByName(master);
    let add = 0;
    names.forEach((n) => { if (Core.upsert(master, n, [], map) === 'added') add++; });
    commit(`Добавлено в справочник: ${add}`);
  }

  async function editRec(id) {
    const rec = master.find((r) => r.id === id);
    if (!rec) return;
    const res = await recordDialog({ title: 'Изменить запись', name: rec.name, company: rec.company || fileCompanyFor(rec), keys: rec.keys, okText: 'Сохранить', selfId: rec.id });
    if (!res) return;
    const nn = norm(res.name), seen = new Set();
    rec.name = res.name; rec.company = res.company;
    rec.keys = res.keys.filter((k) => { const n = norm(k); if (!n || n === nn || seen.has(n)) return false; seen.add(n); return true; });
    commit('Запись сохранена');
  }

  async function addManual() {
    const res = await recordDialog({ title: 'Добавить имя', name: '', company: '', keys: [], okText: 'Добавить' });
    if (!res) return;
    const r = Core.upsert(master, res.name, res.keys, undefined, res.company);
    commit(r === 'added' ? `Добавлено: ${res.name}` : 'Такое имя уже есть, написания дописаны');
  }

  async function removeRec(id) {
    const rec = master.find((r) => r.id === id);
    if (!rec) return;
    const ok = await confirmBox('Удалить из справочника?', `<b>${esc(rec.name)}</b> перестанет подставляться в список.`, 'Удалить');
    if (!ok) return;
    master = master.filter((r) => r.id !== id);
    commit('Удалено');
  }

  async function clearBook() {
    if (!master.length) return;
    const ok = await confirmBox('Очистить весь справочник?', `Будет удалено записей: <b>${master.length}</b>. Если нужно, сначала скачайте список.`, 'Очистить');
    if (!ok) return;
    master = [];
    commit('Справочник очищен');
  }

  function downloadBook() {
    if (!window.XLSX) return toast('Библиотека Excel не загрузилась. Проверьте интернет и обновите страницу', 'er');
    if (!master.length) return toast('Справочник пуст', 'wr');
    const maxK = master.reduce((m, r) => Math.max(m, r.keys.length), 0);
    const head = ['Правильное имя', 'Компания', ...Array.from({ length: maxK }, (_, i) => `Ключ ${i + 1}`)];
    const ws = XLSX.utils.aoa_to_sheet([head, ...master.map((r) => [r.name, r.company || '', ...r.keys])]);
    ws['!cols'] = head.map((_, i) => ({ wch: i === 0 ? 40 : i === 1 ? 36 : 18 }));
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, 'Имена');
    XLSX.writeFile(wb, `Справочник_имён_${new Date().toISOString().slice(0, 10)}.xlsx`);
    toast('Справочник сохранён', 'ok');
  }

  /* ---------- загрузка таблицы с правильными именами ---------- */
  async function readTable(file) {
    if (!window.XLSX) throw new Error('Библиотека Excel не загрузилась. Проверьте интернет и обновите страницу');
    const buf = await file.arrayBuffer();
    let wb;
    if (/\.csv$/i.test(file.name)) {
      let txt;
      try { txt = new TextDecoder('utf-8', { fatal: true }).decode(buf); } catch (e) { txt = new TextDecoder('windows-1251').decode(buf); }
      wb = XLSX.read(txt, { type: 'string' });
    } else wb = XLSX.read(buf, { type: 'array' });
    return XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
  }

  const colLetter = (i) => { let s = '', n = i; do { s = String.fromCharCode(65 + n % 26) + s; n = Math.floor(n / 26) - 1; } while (n >= 0); return s; };

  async function importFile(file) {
    let rows;
    try { rows = await readTable(file); } catch (e) { return toast('Не удалось прочитать файл: ' + (e.message || e), 'er'); }
    const a = Core.analyzeTable(rows);
    if (!a.data.length || !a.cols.length) return toast('В таблице не нашлось данных', 'er');
    const label = (i) => { const c = a.cols[i]; return `${colLetter(i)} · ${c.head || '«' + c.sample.slice(0, 26) + '»'}`; };
    const body = `<label class="rs-f">Колонка с правильным именем
        <select id="rsMapName">${a.cols.map((c, i) => `<option value="${i}"${i === a.nameCol ? ' selected' : ''}>${esc(label(i))}</option>`).join('')}</select></label>
      <label class="rs-f">Колонка с компанией <span class="rs-opt">необязательно</span>
        <select id="rsMapCo"><option value="-1">— нет —</option>${a.cols.map((c, i) => `<option value="${i}"${i === a.companyCol ? ' selected' : ''}>${esc(label(i))}</option>`).join('')}</select></label>
      <div class="rs-f">Как человек приходит в заявках <span class="rs-opt">колонки с написаниями из заявок и табельными номерами</span>
        <div class="rs-checks" id="rsMapKeys">${a.cols.map((c, i) => `<label class="rs-ck"><input type="checkbox" value="${i}"${a.keyCols.includes(i) ? ' checked' : ''}><span>${esc(label(i))}</span></label>`).join('')}</div></div>
      ${master.length ? `<div class="rs-f">Что сделать со справочником
        <div class="rs-checks"><label class="rs-ck"><input type="radio" name="rsMode" value="add" checked><span>Добавить к текущему (${master.length})</span></label>
        <label class="rs-ck"><input type="radio" name="rsMode" value="replace"><span>Заменить его целиком</span></label></div></div>` : ''}
      <div class="rs-prev" id="rsPrev"></div>`;
    const draw = (ov) => {
      const nc = +ov.querySelector('#rsMapName').value, cc = +ov.querySelector('#rsMapCo').value;
      const ks = [...ov.querySelectorAll('#rsMapKeys input:checked')].map((x) => +x.value).filter((x) => x !== nc && x !== cc);
      ov.querySelector('#rsPrev').innerHTML = `<div class="rs-pt">Так прочитаются первые строки (всего ${a.data.length})</div>` +
        a.data.slice(0, 3).map((r) => `<div class="rs-pr"><b>${esc(String(r[nc] ?? '').trim() || '—')}</b>${cc >= 0 && String(r[cc] ?? '').trim() ? `<span class="rs-key co">${esc(String(r[cc]).trim())}</span>` : ''}${ks.map((c) => `<span class="rs-key">${esc(String(r[c] ?? '').trim())}</span>`).join('')}</div>`).join('');
    };
    const res = await openModal({
      title: 'Загрузка таблицы имён',
      sub: `Файл <b>${esc(file.name)}</b>. ${a.layout ? 'Распознан привычный формат: как пришло в заявках, правильный вариант, компания.' : ''} Проверьте, какая колонка что содержит.`,
      okText: 'Загрузить', body,
      onOpen: (ov) => { draw(ov); ov.addEventListener('change', () => draw(ov)); },
      onOk: (ov) => {
        const nc = +ov.querySelector('#rsMapName').value, cc = +ov.querySelector('#rsMapCo').value;
        const ks = [...ov.querySelectorAll('#rsMapKeys input:checked')].map((x) => +x.value).filter((x) => x !== nc && x !== cc);
        const m = ov.querySelector('input[name="rsMode"]:checked');
        return { nc, cc, ks, mode: m ? m.value : 'add' };
      },
    });
    if (!res) return;
    const r = Core.importRows(master, a.data, res.nc, res.ks, res.mode, res.cc);
    master = r.master;
    commit(`Таблица загружена: добавлено ${r.add}, дополнено ${r.upd}${r.skip ? `, пропущено строк ${r.skip}` : ''}. Всего в справочнике: ${master.length}`);
  }

  /* ---------- выгрузка в Excel: тот же вид, что у «Экспорт в Excel» на вкладке «Подсчёт», но с правильными именами ---------- */
  function exportXls() {
    if (!snap || !snap.groups || !snap.groups.length) return toast('Нет данных для выгрузки', 'wr');
    const maps = { day: new Map(), night: new Map() };
    snap.groups.forEach((g) => {
      const m = g.night ? maps.night : maps.day, key = `${g.loc}||${g.addr}`;
      if (!m.has(key)) m.set(key, { loc: g.loc, addr: g.addr, emps: [] });
      g.emps.forEach((raw, i) => {
        const c = book.classify(raw, hintFor(g, i, raw).co);
        m.get(key).emps.push({ t: c.st === 'same' || c.st === 'changed' ? c.name : raw, miss: c.st === 'none' || c.st === 'amb' });
      });
    });
    const col = (map, sfx) => {
      const out = [];
      Array.from(map.keys()).sort().forEach((k) => {
        const g = map.get(k), n = Math.max(2, g.emps.length);
        for (let i = 0; i < n; i++) {
          const a = i === 0 ? esc(g.loc) : i === 1 ? esc(g.addr) : '', e = g.emps[i];
          out.push({ a, ac: `blk-${sfx}`, b: e ? esc(e.t) : '', bc: e ? `emp-${sfx}${e.miss ? ' miss' : ''}` : '' });
        }
      });
      return out;
    };
    const cd = col(maps.day, 'day'), cn = col(maps.night, 'night'), max = Math.max(cd.length, cn.length), z = { a: '', ac: '', b: '', bc: '' };
    let html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel" xmlns="http://www.w3.org/TR/REC-html40"><head><meta charset="UTF-8"><style>
      table { border-collapse: collapse; font-family: Arial, sans-serif; }
      th, td { border: 1px solid #999; padding: 6px 10px; mso-number-format: "\\@"; }
      .title-day, .title-night { background: #1F3A8A; color: white; font-weight: bold; text-align: center; font-size: 16px; }
      .head { background: #B4C7E7; font-weight: bold; text-align: center; }
      .blk-day { background: #F8CBAD; color: #833C0B; } .emp-day { background: #FEF9E7; text-align: right; }
      .blk-night { background: #B4A7D6; color: #20124D; } .emp-night { background: #F3F0F9; text-align: right; }
      .miss { color: #C00000; font-weight: bold; }
      .spacer { border: none; background: #ffffff; width: 40px; }
    </style></head><body><table><thead>
      <tr><th class="title-day">ДЕНЬ</th><th class="title-day"></th><th class="spacer"></th><th class="title-night">НОЧЬ</th><th class="title-night"></th></tr>
      <tr><th class="head">Объект / Адресатор</th><th class="head">Сотрудники / ID</th><th class="spacer"></th><th class="head">Объект / Адресатор</th><th class="head">Сотрудники / ID</th></tr>
      </thead><tbody>`;
    for (let i = 0; i < max; i++) {
      const d = cd[i] || z, n = cn[i] || z;
      html += `<tr><td class="${d.ac}">${d.a}</td><td class="${d.bc}">${d.b}</td><td class="spacer"></td><td class="${n.ac}">${n.a}</td><td class="${n.bc}">${n.b}</td></tr>`;
    }
    html += '</tbody></table></body></html>';
    const url = URL.createObjectURL(new Blob([html], { type: 'application/vnd.ms-excel;charset=utf-8;' }));
    const a = document.createElement('a');
    a.href = url; a.download = `Выгрузка_с_правильными_именами_${new Date().toISOString().slice(0, 10)}.xls`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    toast(stats.none ? `Выгрузка сохранена. Не найденные в справочнике выделены красным (${stats.none})` : 'Выгрузка сохранена', 'ok');
  }

  /* ---------- вкладка «Для WFM»: имя, 1, кост-код ---------- */
  const fmtTs = (ts) => new Date(ts).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' });
  const fmtTime = (ts) => new Date(ts).toLocaleTimeString('ru', { hour: '2-digit', minute: '2-digit' });
  const isActiveFile = (f) => /активн|active/i.test(f.name);
  const hash = (s) => { let h = 5381; for (let i = 0; i < s.length; i++) h = ((h << 5) + h + s.charCodeAt(i)) | 0; return (h >>> 0).toString(36); };
  const SRC = { tab: 'по табельному', file: 'из файла заявки', name: 'из названия файла', master: 'из справочника' };

  async function importActive(file) {
    if (!window.XLSX) return toast('Библиотека Excel не загрузилась. Проверьте интернет и обновите страницу', 'er');
    toast('Читаю список активных сотрудников, это займёт несколько секунд…', 'wr');
    await new Promise((r) => setTimeout(r, 40));
    let rows;
    try {
      const wb = XLSX.read(await file.arrayBuffer(), { type: 'array' });
      rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
    } catch (e) { return toast('Не удалось прочитать файл: ' + (e.message || e), 'er'); }
    const r = Core.parseActive(rows);
    if (r.error) return toast(r.error, 'er');
    const next = { ts: Date.now(), file: file.name, data: r.data };
    const where = await Big.set(ACT_KEY, next);
    setActive(next);
    refresh();
    toast(`Список активных загружен: ${r.count} сотрудников, из них с табельным: ${r.tabs}`
      + (where === 'mem' ? '. Хранилище браузера недоступно: список сохранён до закрытия страницы' : ''), where === 'mem' ? 'wr' : 'ok');
  }

  // Компания человека в заявке: 1) колонка «Компания» файла (у кого табельный, это Актогай), 2) название файла
  const nameCo = new Map();
  function coFromName(fname) {
    if (!actIdx || !fname) return '';
    if (!nameCo.has(fname)) nameCo.set(fname, Core.companyFromFileName(fname, actIdx.companyList));
    return nameCo.get(fname);
  }
  function hintFor(g, i, raw) {
    const c = g.cos ? g.cos[i] : '';
    if (c) return { co: c, src: isDigits(raw) && c === Core.TAB_COMPANY ? 'tab' : 'file' };
    const fn = snap.fileNames && g.fi ? snap.fileNames[g.fi[i]] : (g.files && g.files.length === 1 ? g.files[0] : '');
    const fc = coFromName(fn);
    return fc ? { co: fc, src: 'name' } : { co: '', src: '' };
  }
  let fcoMap = new Map();
  function buildFco() {
    fcoMap = new Map();
    if (!snap || !snap.groups) return;
    snap.groups.forEach((g) => g.emps.forEach((raw, i) => {
      const n = norm(raw);
      if (fcoMap.has(n)) return;
      const h = hintFor(g, i, raw);
      if (h.co) fcoMap.set(n, h);
    }));
  }
  const fileCompanyFor = (rec) => { for (const x of [rec.name, ...rec.keys]) { const h = fcoMap.get(norm(x)); if (h) return h.co; } return ''; };

  // Блоки «Копировали»: помнятся, пока не загружены новые файлы; блок считается скопированным, пока его строки не изменились
  const COPIED_KEY = 'roster-copied-v1';
  function loadCopied() {
    const c = load(COPIED_KEY, null), ts = snap ? snap.ts : 0;
    return c && c.snap === ts && c.items && Array.isArray(c.stack) ? c : { snap: ts, items: {}, stack: [] };
  }
  let copied = loadCopied();
  function saveCopied() { try { localStorage.setItem(COPIED_KEY, JSON.stringify(copied)); } catch (e) { /* не страшно */ } }
  function markCopied(blocks) {
    const act = [];
    blocks.forEach((b) => {
      if (!b.ready) return;
      act.push({ ck: b.ck, label: b.label, prev: copied.items[b.ck] || null });
      copied.items[b.ck] = { t: Date.now(), sig: b.sig };
    });
    if (!act.length) return;
    copied.stack.push(act);
    if (copied.stack.length > 50) copied.stack.shift();
    saveCopied();
  }
  function undoCopy() {
    const act = copied.stack.pop();
    if (!act) return;
    act.forEach((a) => { if (a.prev) copied.items[a.ck] = a.prev; else delete copied.items[a.ck]; });
    saveCopied(); refresh();
    toast(act.length === 1 ? `Блок «${act[0].label}» вернулся наверх` : `Вернулись блоки: ${act.length}`, 'ok');
  }

  const wfLine = (p) => `${p.name}\t1\t${p.code}`;   // три колонки: имя, единица, кост-код. Без заголовка, как в WFM

  function applyLookup(p, r) {
    p.st = r.st; p.code = r.code; p.codes = r.codes; p.cands = r.cands; p.via = r.via; p.tabName = r.tabName;
    p.tabWarn = !!(p.rec && r.via === 'tab' && r.tabName && Core.skey(r.tabName) !== Core.skey(p.rec.name));
    if (r.st === 'multi') {
      p.pickKey = (p.rec ? p.rec.id : p.key) + '|' + p.ck;
      const pk = picks[p.pickKey];
      if (pk && r.codes.includes(pk)) { p.code = pk; p.st = 'ok'; p.sel = true; }
    }
  }

  // Люди из файлов → правильные имена из справочника → компания → кост-код из списка активных.
  // Сначала по табельному, потом по «Имя Фамилия + Компания».
  function computeWfm() {
    const w = { blocks: [], total: 0, ready: 0, bad: 0, addrs: [], cos: [] };
    if (!snap || !snap.groups) return w;
    const addrs = new Set(), map = new Map();
    snap.groups.forEach((g) => {
      addrs.add(g.addr);
      if (view.wad && g.addr !== view.wad) return;
      if (view.wsh && (view.wsh === 'night') !== !!g.night) return;
      g.emps.forEach((raw, i) => {
        const h = hintFor(g, i, raw), c = book.classify(raw, h.co);
        const rec = c.st === 'same' || c.st === 'changed' ? c.rec : null;
        const key = rec ? 'r' + rec.id : 'u' + norm(raw) + '|' + Core.cnorm(h.co);
        let p = map.get(key);
        if (!p) { p = { key, rec, raw, name: rec ? rec.name : raw, amb: c.st === 'amb' ? c.recs : null, fco: '', fsrc: '' }; map.set(key, p); }
        if (!p.fco && h.co) { p.fco = h.co; p.fsrc = h.src; }
      });
    });
    w.addrs = [...addrs].sort((a, b) => a.localeCompare(b, 'ru'));

    const people = [...map.values()];
    people.forEach((p) => {
      p.tab = isDigits(p.raw) ? p.raw : (p.rec ? (p.rec.keys.find(isDigits) || '') : '');
      if (p.amb) { p.st = 'amb'; p.ck = '@amb'; p.co = 'Нужно уточнить: тёзки'; return; }
      const mco = p.rec ? (p.rec.company || '') : '';
      const co = mco || (p.tab ? Core.TAB_COMPANY : p.fco);
      p.coSrc = mco ? 'master' : (p.tab ? 'tab' : (p.fco ? p.fsrc : ''));
      p.ck = Core.cnorm(co) || '@none'; p.co = co || 'Без компании';
      if (!p.rec) {
        // человека нет в справочнике: пробуем найти его в списке активных самого (по табельному или по имени из файла и компании)
        let r = null;
        if (actIdx) {
          if (p.tab) { r = actIdx.byTabOnly(p.tab); if (r) { p.name = r.tabName; p.viaList = 'tab'; } }
          else if (co) { const q = actIdx.lookup(p.raw, co, ''); if (q.st === 'ok' || q.st === 'multi') { r = q; p.viaList = 'name'; } }
        }
        if (!r) { p.st = 'unk'; p.ck = '@unk'; p.co = 'Не в справочнике'; return; }
        applyLookup(p, r);
        return;
      }
      if (!actIdx) { p.st = 'noactive'; return; }
      applyLookup(p, actIdx.lookup(p.rec.name, co, p.tab));
    });

    // название блока: самая частая запись компании, при равенстве самая короткая
    const votes = new Map();
    people.forEach((p) => { const m = votes.get(p.ck) || votes.set(p.ck, new Map()).get(p.ck); m.set(p.co, (m.get(p.co) || 0) + 1); });
    const nice = (ck) => [...votes.get(ck)].sort((a, b) => b[1] - a[1] || a[0].length - b[0].length)[0][0];
    people.forEach((p) => { p.co = nice(p.ck); });

    // варианты фильтра по компании считаем по людям выбранного адресатора и смены
    const cos = new Map();
    people.forEach((p) => { const e = cos.get(p.ck) || cos.set(p.ck, { ck: p.ck, label: p.co, n: 0 }).get(p.ck); e.n++; });
    const order = (ck) => (ck === '@none' ? 1 : ck === '@amb' ? 2 : ck === '@unk' ? 3 : 0);
    w.cos = [...cos.values()].sort((a, b) => order(a.ck) - order(b.ck) || a.label.localeCompare(b.label, 'ru'));
    if (view.wco && !cos.has(view.wco)) view.wco = '';

    const shown = people.filter((p) => (!view.wco || p.ck === view.wco) && (!view.wonly || p.st !== 'ok'));
    const blocks = new Map();
    shown.forEach((p) => {
      const b = blocks.get(p.ck) || blocks.set(p.ck, { ck: p.ck, label: p.co, people: [], ready: 0 }).get(p.ck);
      b.people.push(p); if (p.st === 'ok') b.ready++;
    });
    w.blocks = [...blocks.values()];
    w.blocks.forEach((b) => {
      b.people.sort((x, y) => x.name.localeCompare(y.name, 'ru'));
      b.lines = b.people.filter((p) => p.st === 'ok').map(wfLine);
      b.sig = hash(b.lines.join('\n'));
      const it = copied.items[b.ck];
      b.copied = !!(b.ready && it && it.sig === b.sig);
      b.copiedAt = b.copied ? it.t : 0;
    });
    // уже скопированные блоки уходят в самый низ
    w.blocks.sort((a, b) => (a.copied - b.copied) || (order(a.ck) - order(b.ck)) || a.label.localeCompare(b.label, 'ru'));
    w.total = shown.length; w.ready = shown.filter((p) => p.st === 'ok').length; w.bad = w.total - w.ready;
    return w;
  }

  function wfStatus(p) {
    const id = esc(p.rec ? p.rec.id : '');
    const sel = (p.codes && p.pickKey) ? `<select class="wf-sel" data-pick="${esc(p.pickKey)}"><option value="">Выберите кост-код</option>${p.codes.map((c) => `<option value="${esc(c)}"${c === p.code ? ' selected' : ''}>${esc(c)}</option>`).join('')}</select>` : '';
    const cands = (p.cands || []).slice(0, 3).map((c) => `<button type="button" class="rs-mini" data-act="takeco" data-id="${id}" data-co="${esc(c.company)}" title="Записать эту компанию человеку">${esc(c.company)}${c.codes[0] ? ' · ' + esc(c.codes[0]) : ''}</button>`).join('');
    const hint = (t) => `<span class="wf-hint">${t}</span>`;
    const notes = [];
    if (p.via === 'tab') notes.push(p.viaList === 'tab' ? 'имя и кост-код по табельному из списка активных' : 'кост-код по табельному');
    if (p.tabWarn) notes.push(`<b>по табельному в списке: ${esc(p.tabName)}</b>`);
    if (p.viaList === 'name') notes.push('имя и компания из файла проверены по списку активных');
    if (p.coSrc && p.coSrc !== 'master' && p.coSrc !== 'tab') notes.push(`компания ${SRC[p.coSrc]}`);
    const add = (p.viaList && !isDigits(p.raw)) ? `<button type="button" class="rs-mini" data-act="add" data-raw="${esc(p.raw)}">${I('plus')}В список</button>` : '';
    const nt = notes.length ? hint(notes.join(' · ')) : '';
    switch (p.st) {
      case 'ok': return `${sel}${nt}${add}`;
      case 'multi': return `<span class="rs-chip amb">Несколько кост-кодов</span>${sel}${nt}`;
      case 'nocode': return `<span class="rs-chip none">Нет в списке активных</span>${hint('Новичок? Он появится после ночного обновления')}`;
      case 'nocomp': return `<span class="rs-chip none">Компания не совпала</span>${cands ? `<div class="wf-cands"><span>В списке он в:</span>${cands}</div>` : ''}<button type="button" class="rs-mini" data-act="setco" data-id="${id}">Изменить компанию</button>${nt}`;
      case 'nocompany': return `<span class="rs-chip none">Нет компании</span>${cands ? `<div class="wf-cands"><span>В списке он в:</span>${cands}</div>` : ''}<button type="button" class="rs-mini" data-act="setco" data-id="${id}">Указать</button>`;
      case 'noactive': return '<span class="rs-chip none">Нет списка активных</span>';
      case 'amb': return `<span class="rs-chip amb">Тёзки: чей это?</span><div class="wf-cands">${p.amb.map((r) => `<button type="button" class="rs-mini" data-act="pickrec" data-raw="${esc(p.raw)}" data-rec="${esc(r.id)}" title="Запомнить, что такое написание в заявке относится к нему">Это: ${esc(r.name)} · ${esc(r.company || 'без компании')}</button>`).join('')}</div>`;
      default: return `<span class="rs-chip none">Нет в справочнике</span><button type="button" class="rs-mini" data-act="add" data-raw="${esc(p.raw)}">${I('plus')}В список</button>${p.fco ? hint(`компания ${SRC[p.fsrc] || ''}: ${esc(p.fco)}`) : ''}`;
    }
  }

  function renderWfm() {
    const w = wfm = computeWfm();
    const fresh = !!active && Core.isFresh(active.ts);
    $('#rsActCard').innerHTML = `<div class="wf-act${fresh ? '' : ' stale'}">
        <div class="wf-al"><div class="wf-at">Список активных сотрудников <span class="wf-night">Обновлять каждую ночь!</span></div>
          <div class="wf-ai">${active ? `Загружен ${esc(fmtTs(active.ts))} · сотрудников: <b>${actIdx.size}</b> · файл ${esc(active.file || '')}` : (oldActive ? 'Список сохранён в старом формате: загрузите его заново, теперь ищем ещё и по табельному' : 'Не загружен: кост-коды берутся из него')}</div></div>
        <button type="button" class="rs-btn rs-primary" data-act="actload">${I('folder')}${active ? 'Обновить список' : 'Загрузить список'}</button></div>
      ${fresh ? '' : `<div class="wf-warn">${I('alert')}${active ? `Список не обновлён этой ночью (загружен ${esc(fmtTs(active.ts))}). Загрузите свежий файл, иначе новые сотрудники не найдутся.` : 'Загрузите список активных сотрудников, иначе кост-коды взять неоткуда.'}</div>`}`;

    if (!snap || !snap.groups || !snap.groups.length) {
      $('#rsWfmBar').innerHTML = '';
      $('#rsWfm').innerHTML = `<div class="rs-empty"><div class="rs-eic">${I('layers')}</div><b>Пока нет файлов</b><p>Загрузите файлы на вкладке «Подсчёт»: люди из них попадут сюда.</p><a class="rs-btn rs-primary" href="index.html">На вкладку «Подсчёт»</a></div>`;
      return;
    }
    const opt = (v, label, cur) => `<option value="${esc(v)}"${v === cur ? ' selected' : ''}>${esc(label)}</option>`;
    const last = copied.stack[copied.stack.length - 1];
    const undoLabel = last ? (last.length === 1 ? last[0].label : `${last.length} ${plural(last.length, 'блок', 'блока', 'блоков')}`) : '';
    $('#rsWfmBar').innerHTML = `<div class="wf-filters">
        <label class="wf-fl">Компания<select data-w="wco">${opt('', 'Все компании', view.wco)}${w.cos.map((c) => opt(c.ck, `${c.label} (${c.n})`, view.wco)).join('')}</select></label>
        <label class="wf-fl">Адресатор<select data-w="wad">${opt('', 'Все адресаторы', view.wad)}${w.addrs.map((a) => opt(a, a, view.wad)).join('')}</select></label>
        <label class="wf-fl">Смена<select data-w="wsh">${opt('', 'День и ночь', view.wsh)}${opt('day', 'День', view.wsh)}${opt('night', 'Ночь', view.wsh)}</select></label>
        <label class="rs-ck wf-only"><input type="checkbox" data-w="wonly"${view.wonly ? ' checked' : ''}><span>Только требующие внимания</span></label></div>
      <div class="wf-sum"><span>Людей: <b>${w.total}</b> · готово к копированию: <b class="ok">${w.ready}</b> · требуют внимания: <b class="${w.bad ? 'bad' : ''}">${w.bad}</b></span>
        <span class="wf-sumb"><button type="button" class="rs-btn" data-act="wundo"${last ? '' : ' disabled'} title="${last ? 'Вернуть наверх: ' + esc(undoLabel) : 'Пока нечего возвращать'}">${I('undo')}Вернуть последнее${last ? ` (${esc(undoLabel)})` : ''}</button>
        <button type="button" class="rs-btn" data-act="wcopyall"${w.ready ? '' : ' disabled'}>${I('copy')}Копировать всё (${w.ready})</button></span></div>`;

    $('#rsWfm').innerHTML = w.blocks.length ? w.blocks.map((b) => `<section class="rs-group wf-block${b.copied ? ' wf-done' : ''}"><header class="rs-gh"><div class="rs-gt"><b>${esc(b.label)}</b></div>
        <span class="rs-gc">${b.people.length} ${plural(b.people.length, 'человек', 'человека', 'человек')}${b.people.length - b.ready ? ` · <em>${b.people.length - b.ready} требуют внимания</em>` : ''}</span></header>
        <div class="rs-bkwrap"><table class="wf-tb"><tbody>${(opened.has('w' + b.ck) ? b.people : b.people.slice(0, ROWS_LIM)).map((p) => `<tr class="${p.st === 'ok' ? 'ok' : 'bad'}"><td class="nm">${esc(p.name)}</td><td class="one">1</td><td class="cc">${p.st === 'ok' ? esc(p.code) : '—'}</td><td class="stc">${wfStatus(p)}</td></tr>`).join('')}</tbody></table>${b.people.length > ROWS_LIM && !opened.has('w' + b.ck) ? moreBtn('w' + b.ck, b.people.length) : ''}</div>
        <footer class="wf-foot"><button type="button" class="rs-btn rs-primary" data-act="wcopy" data-ck="${esc(b.ck)}"${b.ready ? '' : ' disabled'}>${I('copy')}Копировать для WFM (${b.ready})</button>
          ${b.copied ? `<span class="wf-copied">${I('check')}Уже копировали в ${esc(fmtTime(b.copiedAt))}</span>` : ''}
          ${b.people.length - b.ready ? `<span class="wf-skip">В копирование не войдут: ${b.people.length - b.ready}</span>` : ''}</footer></section>`).join('')
      : `<div class="rs-empty"><div class="rs-eic">${I('search')}</div><b>Ничего не найдено</b><p>Измените фильтры сверху.</p></div>`;
  }

  async function copyLines(lines) {
    if (!lines.length) { toast('Нечего копировать', 'wr'); return false; }
    const text = lines.join('\n');
    let ok = false;
    try { await navigator.clipboard.writeText(text); ok = true; }
    catch (e) {
      const ta = document.createElement('textarea'); ta.value = text; ta.style.cssText = 'position:fixed;opacity:0;';
      document.body.appendChild(ta); ta.select();
      try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
      ta.remove();
    }
    toast(ok ? `Скопировано строк: ${lines.length}. Вставьте в WFM` : 'Не удалось скопировать. Разрешите доступ к буферу обмена и повторите', ok ? 'ok' : 'er');
    return ok;
  }
  async function copyBlocks(blocks) {
    const ok = await copyLines(blocks.flatMap((b) => b.lines));
    if (ok) { markCopied(blocks); refresh(); }
  }

  function takeCompany(id, co) {
    const rec = master.find((r) => r.id === id);
    if (!rec) return;
    rec.company = co;
    commit(`Компания «${co}» записана для «${rec.name}»`);
  }

  // Тёзки: запомнить, что именно такое написание в заявке относится к выбранному человеку
  function assignKey(raw, recId) {
    const rec = master.find((r) => r.id === recId);
    if (!rec) return;
    if (norm(raw) === norm(rec.name)) return toast('Написание совпадает с правильным именем: различайте тёзок по компании в файле заявки', 'wr');
    if (!rec.keys.some((k) => norm(k) === norm(raw))) rec.keys.push(raw);
    commit(`«${raw}» теперь относится к «${rec.name}» (${rec.company || 'без компании'})`);
  }

  /* ---------- каркас страницы и события ---------- */
  async function init() {
    await loadBig();
    $('#rsApp').innerHTML = `
      <div class="rs-info" id="rsInfo"></div>
      <div class="rs-stats" id="rsStats"></div>
      <div class="rs-tabs" id="rsTabs" role="tablist">
        <button type="button" role="tab" data-tab="list">Список <span class="rs-cnt" id="rsCntList"></span></button>
        <button type="button" role="tab" data-tab="book">Справочник <span class="rs-cnt" id="rsCntBook"></span></button>
        <button type="button" role="tab" data-tab="wfm">Копирование <span class="rs-cnt warn" id="rsCntWfm"></span></button>
      </div>
      <div id="rsPaneList">
        <div class="rs-bar">
          <button type="button" class="rs-btn rs-primary" id="rsLoad">${I('folder')}Загрузить таблицу имён</button>
          <button type="button" class="rs-btn" id="rsBulk" hidden></button>
          <button type="button" class="rs-btn" id="rsXls">${I('download')}Скачать Excel</button>
        </div>
        <div class="rs-bar2">
          <div class="rs-seg" id="rsSeg">
            <button type="button" data-p="day">День<i></i></button>
            <button type="button" data-p="night">Ночь<i></i></button>
          </div>
          <input type="text" id="rsQ" placeholder="Поиск по имени, локации, адресатору" autocomplete="off">
        </div>
        <div id="rsRows"></div>
      </div>
      <div id="rsPaneBook" hidden>
        <div class="rs-bar">
          <button type="button" class="rs-btn rs-primary" id="rsLoad2">${I('folder')}Загрузить таблицу имён</button>
          <button type="button" class="rs-btn" id="rsAddOne">${I('plus')}Добавить имя</button>
          <button type="button" class="rs-btn" id="rsDown">${I('save')}Скачать справочник</button>
          <button type="button" class="rs-btn rs-danger" id="rsClear">Очистить</button>
        </div>
        <div class="rs-bar2"><input type="text" id="rsBQ" placeholder="Поиск по справочнику" autocomplete="off"></div>
        <div id="rsBookRows"></div>
      </div>
      <div id="rsPaneWfm" hidden>
        <div id="rsActCard"></div>
        <div id="rsWfmBar"></div>
        <div id="rsWfm"></div>
      </div>
      <input type="file" id="rsActFile" accept=".xlsx,.xls" hidden>`;

    const file = $('#rsFile');
    ['#rsLoad', '#rsLoad2'].forEach((s) => $(s).addEventListener('click', () => file.click()));
    file.addEventListener('change', () => { const f = file.files[0]; file.value = ''; if (f) (isActiveFile(f) ? importActive(f) : importFile(f)); });
    const actFile = $('#rsActFile');
    actFile.addEventListener('change', () => { const f = actFile.files[0]; actFile.value = ''; if (f) importActive(f); });
    $('#rsApp').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act="showall"]'); if (!b) return;
      e.stopPropagation(); opened.add(b.dataset.key); refresh();
    }, true);
    const pane = $('#rsPaneWfm');
    pane.addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
      const a = b.dataset.act;
      if (a === 'actload') actFile.click();
      else if (a === 'wcopy') { const bl = wfm && wfm.blocks.find((x) => x.ck === b.dataset.ck); if (bl) copyBlocks([bl]); }
      else if (a === 'wcopyall') { if (wfm) copyBlocks(wfm.blocks.filter((bl) => bl.ready)); }
      else if (a === 'wundo') undoCopy();
      else if (a === 'pickrec') assignKey(b.dataset.raw, b.dataset.rec);
      else if (a === 'takeco') takeCompany(b.dataset.id, b.dataset.co);
      else if (a === 'setco') editRec(b.dataset.id);
      else if (a === 'add') addFromRaw(b.dataset.raw);
    });
    pane.addEventListener('change', (e) => {
      const t = e.target;
      if (t.dataset.w) { view[t.dataset.w] = t.type === 'checkbox' ? t.checked : t.value; refresh(); }
      else if (t.dataset.pick !== undefined) {
        if (t.value) picks[t.dataset.pick] = t.value; else delete picks[t.dataset.pick];
        savePicks(); refresh();
      }
    });
    $('#rsBulk').addEventListener('click', addAllMissing);
    $('#rsXls').addEventListener('click', exportXls);
    $('#rsAddOne').addEventListener('click', addManual);
    $('#rsDown').addEventListener('click', downloadBook);
    $('#rsClear').addEventListener('click', clearBook);

    $('#rsTabs').addEventListener('click', (e) => { const b = e.target.closest('[data-tab]'); if (b) { view.tab = b.dataset.tab; refresh(); } });
    $('#rsSeg').addEventListener('click', (e) => { const b = e.target.closest('[data-p]'); if (b) { view.period = b.dataset.p; refresh(); } });
    $('#rsStats').addEventListener('click', (e) => {
      const b = e.target.closest('[data-f]'); if (!b) return;
      view.filter = view.filter === b.dataset.f ? 'all' : b.dataset.f;
      view.tab = 'list'; refresh();
    });
    let qt = 0;
    $('#rsQ').addEventListener('input', (e) => { view.q = e.target.value; clearTimeout(qt); qt = setTimeout(renderRows, 120); });
    $('#rsBQ').addEventListener('input', (e) => { view.bq = e.target.value; clearTimeout(qt); qt = setTimeout(renderBook, 120); });

    $('#rsRows').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'add') addFromRaw(b.dataset.raw);
      else if (b.dataset.act === 'sug') takeSuggestion(b.dataset.raw, b.dataset.rec);
      else if (b.dataset.act === 'pickrec') assignKey(b.dataset.raw, b.dataset.rec);
    });
    $('#rsBookRows').addEventListener('click', (e) => {
      const b = e.target.closest('[data-act]'); if (!b) return;
      if (b.dataset.act === 'edit') editRec(b.dataset.id); else if (b.dataset.act === 'del') removeRec(b.dataset.id);
    });

    // перетаскивание таблицы прямо на страницу
    addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    addEventListener('drop', (e) => {
      if (!e.dataTransfer || !e.dataTransfer.files.length) return;
      e.preventDefault();
      const f = e.dataTransfer.files[0];
      if (isActiveFile(f) || view.tab === 'wfm') importActive(f); else importFile(f);
    });

    // «Подсчёт» в другой вкладке загрузила новые файлы / справочник изменили в другой вкладке
    addEventListener('storage', (e) => {
      if (e.key === COPIED_KEY) { copied = loadCopied(); refresh(); }
      else if (e.key === PICK_KEY) { picks = load(PICK_KEY, {}) || {}; refresh(); }
    });
    // большие данные изменили в другой вкладке (big-store.js сообщает через BroadcastChannel)
    Big.onChange((key) => { if ([SNAP_KEY, ACT_KEY, MASTER_KEY].includes(key)) loadBig(key).then(refresh); });
    refresh();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
