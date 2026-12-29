/* turnstile.js · вкладка «Турникет» (page4.html).
   Загружает выгрузки турникета (Meals report by company), хранит их в IndexedDB (ключ turnstile-v1, big-store.js)
   и показывает, кто из заявок вкладки «Подсчёт» ел в столовой: днём — обед в любом городке, ночью — ночной обед в ВГ «Туран».
   Только для справки: данные «Для WFM» не меняются. Логика сверки — turnstile-core.js. */
(() => {
  'use strict';
  const T = window.TurnstileCore, Big = window.BigStore;
  const KEY = 'turnstile-v1', SNAP_KEY = 'roster-snapshot-v1', ACT_KEY = 'roster-active-v1';
  const $ = (s, r = document) => r.querySelector(s);
  const I = (n) => (window.Icon ? Icon(n) : '');
  const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (m) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[m]));
  const nf = (n) => Number(n || 0).toLocaleString('ru-RU');
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : (m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20)) ? b : c; };
  const VIA = { tab: ['по табельному', 'ok'], list: ['через список активных', 'ok'], name: ['по имени — проверьте', 'warn'] };
  const LIM = 60;

  let reports = [], snap = null, active = null, res = null;
  // side — какая часть открыта: «День» или «Ночь» (запоминается; по умолчанию с 20:00 до 06:00 — ночь)
  const hour = new Date().getHours();
  let savedSide = null; try { savedSide = localStorage.getItem('ts-side'); } catch (e) { /* нет доступа */ }
  const view = { side: savedSide === 'day' || savedSide === 'night' ? savedSide : (hour >= 20 || hour < 6 ? 'night' : 'day'), day: 'ate', night: 'ate', q: '', more: new Set() };

  /* ---------- уведомление ---------- */
  let toastT = 0;
  function toast(text, kind) {
    let t = $('#tsToast');
    if (!t) { t = document.createElement('div'); t.id = 'tsToast'; t.className = 'rs-toast'; t.setAttribute('role', 'status'); document.body.appendChild(t); }
    t.className = 'rs-toast show ' + (kind || ''); t.textContent = text;
    clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('show'), 4000);
  }

  /* ---------- загрузка файлов ---------- */
  async function importFiles(files) {
    if (!window.XLSX) return toast('Библиотека Excel не загрузилась. Проверьте интернет и обновите страницу', 'er');
    const ok = [], bad = [];
    for (const f of files) {
      try {
        const wb = XLSX.read(await f.arrayBuffer(), { type: 'array' });
        const rows = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, raw: false, defval: '' });
        const r = T.parseReport(rows, f.name);
        if (r.error) bad.push(`${f.name}: ${r.error}`); else { r.ts = Date.now(); ok.push(r); }
      } catch (e) { bad.push(`${f.name}: ${e.message || e}`); }
    }
    if (ok.length) {
      reports = reports.filter((r) => !ok.some((n) => n.fileName === r.fileName)).concat(ok);
      const w = await Big.set(KEY, { reports });
      recompute();
      toast(`Загружено отчётов: ${ok.length}${w === 'mem' ? '. Хранилище браузера недоступно: отчёты живут до закрытия страницы' : ''}`, w === 'mem' ? 'wr' : 'ok');
    }
    if (bad.length) toast('Не удалось прочитать: ' + bad.join('; '), 'er');
  }
  async function removeReport(name) {
    reports = reports.filter((r) => r.fileName !== name);
    if (reports.length) await Big.set(KEY, { reports }); else await Big.del(KEY);
    recompute();
  }

  function recompute() {
    const index = T.buildIndex(reports);
    res = T.check(snap, index, T.buildBridge(active));
    res.index = index;
    render();
  }

  /* ---------- вывод ---------- */
  const mealTotals = (r) => { const c = { breakfast: 0, lunch: 0, supper: 0, dinner: 0 }; r.people.forEach((p) => Object.keys(p.meals).forEach((k) => c[k]++)); return c; };
  const reportDate = (r) => { const m = /from\s+(\d+)\/(\d+)\/(\d+)/i.exec(r.period || ''); return m ? `${m[2].padStart(2, '0')}.${m[1].padStart(2, '0')}.${m[3]}` : ''; };

  function renderFiles() {
    if (!reports.length) {
      return `<div class="ts-hint">${I('info')}<div><b>Отчёты ещё не загружены.</b> День: после обеда загрузите отчёты всех городков — Кереге, Туран, Перманент.
        Ночь: после ночного обеда загрузите отчёт Турана, в нём есть колонка <b>Night Dinner</b>. Файлы можно перетащить на страницу.</div></div>`;
    }
    return `<ul class="ts-files">${reports.map((r) => {
      const c = mealTotals(r), d = reportDate(r);
      const parts = [`${nf(r.people.length)} ${plural(r.people.length, 'человек', 'человека', 'человек')}`];
      if (c.breakfast) parts.push(`завтрак ${nf(c.breakfast)}`);
      if (c.lunch) parts.push(`обед ${nf(c.lunch)}`);
      if (c.supper) parts.push(`ужин ${nf(c.supper)}`);
      if (c.dinner) parts.push(`ночной обед ${nf(c.dinner)}`);
      return `<li title="${esc(r.fileName)}">${I('file')}<b>${esc(r.canteen || 'Столовая не определена')}</b>${d ? `<span>${d}</span>` : ''}<span>${parts.join(' · ')}</span>
        <button type="button" class="ts-x" data-act="rm" data-name="${esc(r.fileName)}" title="Убрать отчёт" aria-label="Убрать отчёт">${I('x')}</button></li>`;
    }).join('')}</ul>`;
  }

  // доп. колонка для справки: днём — завтрак, ночью — обычный ужин (Dinner)
  const extraTd = (e) => `<td class="ts-meal">${e ? `${esc(e.time)}<small>${esc(e.canteen || e.point)}</small>` : '<span class="ts-no">—</span>'}</td>`;

  function rowHtml(r, kind) {
    const h = r.hits.find((e) => e.p.meals[kind]) || r.hits[0], p = h.p, m = r.meal || p.meals[kind] || null, b = p.meals.breakfast, v = VIA[r.via] || ['', ''];
    const extra = r.hits.length > 1 ? `<span class="ts-more" title="${esc(r.hits.slice(1).map((e) => e.p.name + (e.p.org ? ' · ' + e.p.org : '')).join('\n'))}">ещё ${r.hits.length - 1}</span>` : '';
    const coDiff = r.co && p.org && r.co.toLowerCase() !== p.org.toLowerCase();
    return `<tr class="${r.ate ? 'ate' : ''}">
      <td><b>${esc(r.raw)}</b><small title="${esc(r.places.join('\n'))}">${esc(r.places.slice(0, 2).join('; '))}${r.places.length > 2 ? ` <span class="ts-more">ещё ${r.places.length - 2}</span>` : ''}</small></td>
      <td>${esc(p.name)}${p.tab ? ` <span class="ts-tab">таб. ${esc(p.tab)}</span>` : ''} ${extra}<small class="ts-via ${v[1]}">${v[0]}</small></td>
      <td>${esc(p.org || '—')}${coDiff ? `<small>в заявке: ${esc(r.co)}</small>` : ''}</td>
      <td class="ts-meal">${m ? `<b>${esc(m.time)}</b><small>${esc(m.canteen || m.point)}</small>` : '<span class="ts-no">нет</span>'}</td>
      ${extraTd(kind === 'lunch' ? b : p.meals.supper)}
    </tr>`;
  }

  function renderSide(side, kind) {
    const data = res[side], isDay = side === 'day', title = isDay ? 'День: обед в столовой' : 'Ночь: ночной обед в ВГ «Туран»';
    const meal = isDay ? 'обедали' : 'были на ночном обеде';
    const needFile = isDay ? !res.index.hasLunch : !res.index.hasDinner;
    let body;
    if (!snap || !snap.groups || !snap.groups.length) body = `<div class="ts-hint">${I('alert')}<div>Нет заявок. Загрузите файлы заявок на вкладке «Подсчёт» — люди из них появятся здесь.</div></div>`;
    else if (needFile) body = `<div class="ts-hint">${I('info')}<div>${isDay ? 'Нет отчёта с обедом (Lunch). Загрузите отчёты городков после обеда.' : 'В загруженных отчётах нет колонки <b>Night Dinner</b>. После ночного обеда загрузите отчёт Турана — в нём она есть. Обычный ужин (Dinner) ночным обедом не считается.'}</div></div>`;
    else {
      const q = view.q.trim().toLowerCase();
      let rows = data.rows.filter((r) => view[side] === 'all' || r.ate);
      if (q) rows = rows.filter((r) => (r.raw + ' ' + r.co + ' ' + r.places.join(' ') + ' ' + r.hits.map((e) => e.p.name + ' ' + e.p.org).join(' ')).toLowerCase().includes(q));
      const shown = view.more.has(side) ? rows : rows.slice(0, LIM);
      body = `<div class="ts-tools">
          <div class="rs-seg ts-seg" role="group">
            <button type="button" class="${view[side] === 'ate' ? 'on' : ''}" data-act="mode" data-side="${side}" data-mode="ate">${isDay ? 'Обедали' : 'Ели ночью'} <i>${nf(data.ate)}</i></button>
            <button type="button" class="${view[side] === 'all' ? 'on' : ''}" data-act="mode" data-side="${side}" data-mode="all">Все найденные <i>${nf(data.found)}</i></button>
          </div>
          <button type="button" class="rs-btn" data-act="copy" data-side="${side}"${rows.length ? '' : ' disabled'}>${I('copy')}Скопировать (${nf(rows.length)})</button>
        </div>
        ${rows.length ? `<div class="rs-bkwrap"><table class="ts-tb"><thead><tr><th>В заявке</th><th>В турникете</th><th>Организация</th><th>${isDay ? 'Обед' : 'Ночной обед'}</th><th>${isDay ? 'Завтрак' : 'Ужин'}</th></tr></thead>
          <tbody>${shown.map((r) => rowHtml(r, kind)).join('')}</tbody></table>
          ${rows.length > shown.length ? `<button type="button" class="rs-mini rs-showall" data-act="more" data-side="${side}">Показать всех: ещё ${nf(rows.length - shown.length)}</button>` : ''}</div>`
          : `<div class="ts-empty">${I('check')}${view[side] === 'ate' ? `Никто из ${isDay ? 'дневных' : 'ночных'} заявок не ${isDay ? 'обедал в столовой' : 'был на ночном обеде'}.` : 'Ничего не найдено.'}</div>`}`;
    }
    return `<section class="ts-side ${data.ate && !needFile ? 'has-ate' : ''}">
      <div class="ts-sh"><h2>${title}</h2>
        <div class="ts-kpi"><span>В ${isDay ? 'дневных' : 'ночных'} заявках <b>${nf(data.people)}</b></span><span>найдено в турникете <b>${nf(data.found)}</b></span>
          <span class="${needFile ? '' : data.ate ? 'bad' : 'good'}">${meal} <b>${needFile ? '—' : nf(data.ate || 0)}</b></span></div></div>
      ${body}</section>`;
  }

  function render() {
    const app = $('#tsApp');
    const snapInfo = snap && snap.groups ? `Заявки: <b>${nf(snap.fileCount)}</b> ${plural(snap.fileCount, 'файл', 'файла', 'файлов')} с вкладки «Подсчёт», загружены ${new Date(snap.ts).toLocaleString('ru', { day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit' })}` : 'Заявки не загружены';
    const actInfo = active ? 'список активных загружен — помогает находить по латинскому имени' : 'список активных не загружен (поиск по табельному и по имени)';
    app.innerHTML = `
      <div class="ts-load">
        <div class="ts-lt"><button type="button" class="rs-btn rs-primary" data-act="load">${I('upload')}Загрузить отчёты турникета</button>
          ${reports.length ? `<button type="button" class="rs-btn" data-act="clear">${I('trash')}Очистить</button>` : ''}
          <span class="ts-src">${snapInfo} · ${actInfo}</span></div>
        ${renderFiles()}
      </div>
      <div class="rs-seg ts-period" role="tablist" aria-label="День или ночь">
        <button type="button" role="tab" aria-selected="${view.side === 'day'}" class="${view.side === 'day' ? 'on' : ''}" data-act="side" data-side="day">${I('sun')}День <i>${res.index.hasLunch ? nf(res.day.ate) : '—'}</i></button>
        <button type="button" role="tab" aria-selected="${view.side === 'night'}" class="${view.side === 'night' ? 'on' : ''}" data-act="side" data-side="night">${I('moon')}Ночь <i>${res.index.hasDinner ? nf(res.night.ate) : '—'}</i></button>
      </div>
      ${reports.length && snap && snap.groups ? `<label class="ts-search">${I('search')}<input type="search" placeholder="Поиск по имени, компании, адресатору" value="${esc(view.q)}" data-act="q"></label>` : ''}
      ${view.side === 'day' ? renderSide('day', 'lunch') : renderSide('night', 'dinner')}`;
  }

  /* ---------- копирование списка ---------- */
  async function copySide(side) {
    const kind = side === 'day' ? 'lunch' : 'dinner';
    const rows = res[side].rows.filter((r) => view[side] === 'all' || r.ate);
    const text = ['В заявке\tВ турникете\tТабельный\tОрганизация\tСтоловая\tВремя\tГде в заявке']
      .concat(rows.map((r) => { const p = (r.hits.find((e) => e.p.meals[kind]) || r.hits[0]).p, m = r.meal || p.meals[kind]; return [r.raw, p.name, p.tab, p.org, m ? m.canteen || m.point : '', m ? m.time : '', r.places.join('; ')].join('\t'); }))
      .join('\n');
    try { await navigator.clipboard.writeText(text); toast(`Скопировано строк: ${rows.length}. Вставьте в Excel`, 'ok'); }
    catch (e) { toast('Не удалось скопировать: разрешите доступ к буферу обмена', 'er'); }
  }

  /* ---------- события ---------- */
  async function init() {
    [reports, snap, active] = await Promise.all([Big.get(KEY).then((v) => (v && v.reports) || []), Big.get(SNAP_KEY), Big.get(ACT_KEY)]);
    if (reports.some((r) => r.pv !== 2)) { reports = reports.map(T.upgrade); await Big.set(KEY, { reports }); }
    recompute();
    const file = $('#tsFile');
    file.addEventListener('change', () => { const f = [...file.files]; file.value = ''; if (f.length) importFiles(f); });
    const app = $('#tsApp');
    app.addEventListener('click', async (e) => {
      const b = e.target.closest('[data-act]'); if (!b || b.disabled) return;
      const a = b.dataset.act;
      if (a === 'load') file.click();
      else if (a === 'rm') removeReport(b.dataset.name);
      else if (a === 'clear') { if (confirm('Убрать все загруженные отчёты турникета?')) { reports = []; await Big.del(KEY); recompute(); } }
      else if (a === 'side') { view.side = b.dataset.side; try { localStorage.setItem('ts-side', view.side); } catch (err) { /* нет доступа */ } render(); }
      else if (a === 'mode') { view[b.dataset.side] = b.dataset.mode; view.more.delete(b.dataset.side); render(); }
      else if (a === 'more') { view.more.add(b.dataset.side); render(); }
      else if (a === 'copy') copySide(b.dataset.side);
    });
    let qt = 0;
    app.addEventListener('input', (e) => {
      if (e.target.dataset.act !== 'q') return;
      view.q = e.target.value; clearTimeout(qt);
      qt = setTimeout(() => { const pos = e.target.selectionStart; render(); const i = $('[data-act="q"]'); i.focus(); i.setSelectionRange(pos, pos); }, 200);
    });
    addEventListener('dragover', (e) => { if (e.dataTransfer && [...e.dataTransfer.types].includes('Files')) e.preventDefault(); });
    addEventListener('drop', (e) => { if (!e.dataTransfer || !e.dataTransfer.files.length) return; e.preventDefault(); importFiles([...e.dataTransfer.files].filter((f) => /\.xlsx?$/i.test(f.name))); });
    // заявки, список активных или отчёты поменялись в другой вкладке
    Big.onChange(async (key) => {
      if (key === SNAP_KEY) snap = await Big.get(SNAP_KEY);
      else if (key === ACT_KEY) active = await Big.get(ACT_KEY);
      else if (key === KEY) reports = (((await Big.get(KEY)) || {}).reports || []).map(T.upgrade);
      else return;
      recompute();
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
