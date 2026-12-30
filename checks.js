/* checks.js · окна вкладки «Подсчёт»: «Повторы», «Кто прислал заявки», «Заменить файл?», «Начать новый день?». Правила — checks-core.js.
   В подсчёте, печати и выгрузке ничего не меняет, только показывает.
   Хранит в браузере (IndexedDB, big-store.js) ключ senders-v1: кто присылал заявки в последние 10 загрузок и кого больше не ждать.
   «Завершить сеанс» этот список не удаляет. */
(() => {
  'use strict';
  const C = window.ChecksCore, KEY = 'senders-v1';
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const pl = (n, a, b, c) => { const x = n % 10, y = n % 100; return x === 1 && y !== 11 ? a : x >= 2 && x <= 4 && (y < 10 || y >= 20) ? b : c; };
  const icon = (n) => (window.Icon ? Icon(n) : ''), when = (ts) => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });
  const shift = (night) => `<span class="pd-chip ${night ? 'night' : 'day'}">${night ? 'Ночь' : 'День'}</span>`;

  let state = { rep: null, rec: null, hist: null, exp: null };

  /* ---------- окно ---------- */
  // o: { icon, title, lead, body, foot, warn, copy: () => текст, on: (act, el, win) => {} }. Обещание отдаёт data-act кнопки, которой закрыли окно, или null
  function open(o) {
    return new Promise((done) => {
      pdInjectStyles();
      const back = document.activeElement, el = document.createElement('div'); el.className = 'pd-overlay ck-overlay';
      const draw = (x) => { el.innerHTML = `<div class="pd-card ck-card ${x.warn ? 'pd-warn' : ''}" role="dialog" aria-modal="true" aria-labelledby="ckTitle"><div class="pd-head"><span class="pd-icon" aria-hidden="true">${icon(x.icon)}</span><div><div class="pd-title" id="ckTitle">${x.title}</div><p class="pd-lead">${x.lead}</p></div></div><div class="pd-body">${x.body || ''}</div><div class="pd-foot">${x.copy ? '<button type="button" class="pd-link" data-act="copy">Скопировать список</button>' : ''}<div class="pd-foot-r">${x.foot || '<button type="button" class="pd-btn pd-primary" data-close="ok">Понятно</button>'}</div></div></div>`; o = x; };
      draw(o); document.body.appendChild(el); (el.querySelector('.pd-primary') || el.querySelector('button')).focus();
      const close = (r) => { document.removeEventListener('keydown', key, true); el.remove(); if (back && back.isConnected) back.focus(); done(r); };
      const key = (e) => {
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); close(null); return; }
        if (e.key === 'Tab') { const b = [...el.querySelectorAll('button')], a = document.activeElement; if (e.shiftKey ? a === b[0] : a === b.at(-1)) { e.preventDefault(); (e.shiftKey ? b.at(-1) : b[0]).focus(); } return; }
        e.stopPropagation();                                   // клавиши сайта под окном не срабатывают
      };
      document.addEventListener('keydown', key, true);
      el.addEventListener('click', (e) => {
        if (e.target === el) return close(null);
        const b = e.target.closest('button'); if (!b) return;
        if (b.dataset.close) return close(b.dataset.close);
        if (b.dataset.act === 'copy') { const t = o.copy(), say = (s) => { b.textContent = s; setTimeout(() => { b.textContent = 'Скопировать список'; }, 1600); }; (navigator.clipboard ? navigator.clipboard.writeText(t) : Promise.reject()).then(() => say('Скопировано'), () => say('Не получилось скопировать')); return; }
        if (o.on) o.on(b.dataset.act, b, { draw });
      });
    });
  }

  /* ---------- повторы ---------- */
  const at = (p) => `<span class="ck-at">${shift(p.night)}<span>${esc(p.file)}${p.loc && p.loc !== 'UNKNOWN' ? ' · ' + esc(p.loc) : ''}${p.lbx ? ' · ланчбокс' : ''} · строка ${p.row}</span></span>`;
  const title = (g) => { const n = g.items.map((p) => p.name).sort((a, b) => b.length - a.length)[0], t = g.items.find((p) => p.tab)?.tab; return `<b>${esc(n || 'Без имени')}</b>${t ? ` <small>${esc(t)}</small>` : ''}`; };
  const group = (g, note) => `<li class="ck-li"><div>${title(g)}${note ? `<small class="ck-why">${esc(note)}</small>` : ''}</div>${g.items.map(at).join('')}</li>`;
  const part = (h, list, f) => (list.length ? `<h3 class="ck-h">${h} <span>${list.length}</span></h3><ul class="pd-list">${list.map(f).join('')}</ul>` : '');
  function showRepeats() {
    const r = state.rep, one = r.same.filter((g) => !g.twin && (g.day > 1 || g.night > 1)), both = r.same.filter((g) => !g.twin && g.day <= 1 && g.night <= 1);
    const x = r.extra, sum = [x.day && `день ${x.day}`, x.night && `ночь ${x.night}`].filter(Boolean).join(', ');
    const twin = r.twins.map((t) => `<div class="pd-note"><b>Почти одинаковые списки</b>${esc(t.a.file)} ${shift(t.a.night)} и ${t.a.file === t.b.file ? 'там же' : esc(t.b.file)} ${shift(t.b.night)}<br>Общих людей: ${t.n}. ${t.a.night === t.b.night ? 'Возможно, одна заявка загружена дважды.' : 'Возможно, список ночи скопирован с дня.'}</div>`).join('');
    const line = (g) => `${g.items[0].name || 'Без имени'}: ${g.items.map((p) => `${p.night ? 'ночь' : 'день'}, ${p.file}, строка ${p.row}`).join('; ')}`;
    return open({ icon: 'copy', warn: true, title: r.same.length ? 'Повторы в заявках' : 'Похожие записи в заявках',
      lead: `${sum ? `Лишних порций: <b>${sum}</b>. ` : ''}Итог не изменён: что убрать, решаете вы. Исправьте файл и загрузите его снова.`,
      body: twin + part('Дважды в одну смену', one, (g) => group(g)) + part('И в день, и в ночь', both, (g) => group(g)) + part('Проверьте сами', r.maybe, (g) => group(g, g.why)),
      copy: () => [...r.twins.map((t) => `Почти одинаковые списки: ${t.a.file} (${t.a.night ? 'ночь' : 'день'}) и ${t.b.file} (${t.b.night ? 'ночь' : 'день'}), общих людей ${t.n}`), ...[...one, ...both].map(line), ...r.maybe.map((g) => `Проверить (${g.why}): ${line(g)}`)].join('\n') });
  }

  /* ---------- кто прислал ---------- */
  const name = (s) => esc(s.a || 'Без адресатора'), locs = (s) => esc(s.l.join(', ') || 'объект не указан');
  function sendersView() {
    const e = state.exp, off = state.hist.off, left = e.need - e.prior;
    const row = (s, small, btn) => `<li class="ck-li ck-row"><div><b>${name(s)}</b><small class="ck-why">${locs(s)}${small ? ' · ' + small : ''}</small></div>${btn || ''}</li>`;
    return { icon: 'users', warn: e.missing.length > 0, title: 'Кто прислал заявки',
      lead: left > 0 ? `Сайт запоминает, от кого приходят заявки. Подсказывать, кого не хватает, начнёт ещё через <b>${left}</b> ${pl(left, 'день', 'дня', 'дней')} с загрузками.`
        : `Сравнение с прошлыми загрузками (${e.prior}). Сайт ждёт тех, кто прислал заявку не меньше ${e.need} раз.`,
      body: part('Не прислали', e.missing, (s, i) => row(s, `прислали ${s.seen} из ${e.prior}, последний раз ${when(s.last)}`, `<button type="button" class="pd-btn ck-sm" data-act="off" data-i="${i}">Не ждать</button>`))
        + part('Сменился адресатор', e.swap, (s) => row(s.now, `раньше ${name(s.was)}`)) + part('Прислали', state.rec.list, (s) => row(s))
        + part('Больше не жду', off, (s, i) => row(s, '', `<button type="button" class="pd-btn ck-sm" data-act="on" data-i="${i}">Снова ждать</button>`)),
      copy: e.missing.length ? () => e.missing.map((s) => `${s.a || 'Без адресатора'}: ${s.l.join(', ')}`).join('\n') : null };
  }
  function showSenders() {
    const on = async (act, b, win) => {
      const off = state.hist.off;
      if (act === 'off') { const s = state.exp.missing[+b.dataset.i]; off.push({ a: s.a, l: [...s.l] }); } else if (act === 'on') off.splice(+b.dataset.i, 1); else return;
      state.exp = C.expected(state.hist, state.rec); win.draw({ ...sendersView(), on }); document.querySelector('.ck-overlay .pd-primary')?.focus(); paint(); await keep();
      try { const m = JSON.parse(localStorage.getItem('suite-day-count')); if (m) localStorage.setItem('suite-day-count', JSON.stringify({ ...m, ...brief() })); } catch (e) { /* отметки для «Главной» нет */ }
    };
    return open({ ...sendersView(), on });
  }
  const brief = () => ({ missing: state.exp ? state.exp.missing.length : 0, repeats: state.rep ? state.rep.same.length : 0 });      // для отметки на «Главной»
  const keep = async () => { if (window.BigStore) await window.BigStore.set(KEY, state.hist); };

  /* ---------- отметки в строке под итогом ---------- */
  let box = null, total = 0;
  const chip = (act, ic, html, cls) => `<button type="button" class="fact fact-btn ${cls}" data-check="${act}">${icon(ic)}<span>${html}</span></button>`;
  function paint() {
    if (!box || !box.isConnected) return;
    box.querySelectorAll('[data-check]').forEach((b) => b.remove());
    const r = state.rep, e = state.exp, out = [];
    out.push(state.rec ? chip('senders', 'users', `Адресаторов: <b>${total}</b>`, '') : `<span class="fact" data-check="">${icon('users')}<span>Адресаторов: <b>${total}</b></span></span>`);
    if (e && e.missing.length) out.push(chip('senders', 'alert', `Не прислали: <b>${e.missing.length}</b>`, 'warn'));
    if (r && r.same.length) out.push(chip('repeats', 'alert', `Повторы: <b>${r.same.length}</b>`, 'warn')); else if (r && r.maybe.length) out.push(chip('repeats', 'users', `Похожие имена: <b>${r.maybe.length}</b>`, ''));
    box.firstElementChild ? box.firstElementChild.insertAdjacentHTML('afterend', out.join('')) : (box.innerHTML = out.join(''));
  }
  document.addEventListener('click', (ev) => { const b = ev.target.closest('button[data-check]'); if (b) (b.dataset.check === 'repeats' ? showRepeats : showSenders)(); });

  /* people и senders собирает script.js после разбора файлов; dates — даты из шапок; ts — время загрузки */
  async function run({ people, senders, dates, ts }) {
    state = { rep: null, rec: null, hist: null, exp: null };
    try { state.rep = C.repeats(people); } catch (e) { console.warn('checks: повторы', e); }
    if (!window.BigStore || !senders.length) return;
    try {
      const { hist, rec } = C.remember(await window.BigStore.get(KEY), ts, C.dayOf(dates, ts), senders);
      state.hist = hist; state.rec = rec; state.exp = C.expected(hist, rec); await keep();
    } catch (e) { console.warn('checks: кто не прислал', e); state.rec = state.exp = null; }
  }

  /* ---------- файлы уже загружены, пришли новые ---------- */
  const files = (n) => `<b>${n}</b> ${pl(n, 'файл', 'файла', 'файлов')}`, btn = (act, text, main) => `<button type="button" class="pd-btn ${main ? 'pd-primary' : ''}" data-close="${act}">${text}</button>`;
  // тот же файл уже загружен. same: [{ old, now, equal }] — имена и совпало ли содержимое; rest — сколько ещё новых файлов.
  // Отдаёт 'yes' (заменить), 'no' (оставить прежний) или null (закрыли окно, ничего не делать)
  function askReplace(same, rest) {
    const n = same.length, note = (x) => (x.equal ? (x.now === x.old ? 'не изменился' : `тот же файл, что «${esc(x.old)}»`) : 'содержимое другое');
    return open({ icon: 'file', title: n === 1 ? 'Заменить файл?' : 'Заменить файлы?',
      lead: `${n === 1 ? 'Такой файл уже загружен.' : `Уже загружены: ${files(n)}.`}${rest ? ` Остальные новые (${rest}) добавятся в любом случае.` : ''}`,
      body: `<ul class="pd-list">${same.map((x) => `<li class="ck-li"><b>${esc(x.now)}</b><small class="ck-why">${note(x)}</small></li>`).join('')}</ul>`,
      foot: btn('no', n === 1 ? 'Оставить прежний' : 'Оставить прежние') + btn('yes', 'Заменить', true) });
  }
  // загруженные файлы старше полусуток: скорее всего, начался новый день. Отдаёт 'new', 'add' или null
  function askDay(old, fresh, ts) {
    return open({ icon: 'calendar', title: 'Начать новый день?', lead: `На сайте ещё лежат: ${files(old)}, загрузка от ${when(ts)}. Новых: ${files(fresh)}. Если добавить, люди посчитаются вместе.`,
      foot: btn('add', 'Добавить к прежним') + btn('new', 'Начать заново', true) });
  }

  // el — строка подробностей под карточками итога, n — сколько адресаторов в файлах
  window.Checks = { run, brief, askReplace, askDay, mount(el, n) { box = el; total = n; paint(); } };
})();
