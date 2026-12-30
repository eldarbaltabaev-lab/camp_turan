/* roster-sync.js · подключается на вкладке «Подсчёт» (type="module") после script.js.
   Как только файлы обработаны (в строке статуса появляется «Готово…»), сохраняет в хранилище браузера (IndexedDB, см. big-store.js)
   тот же список, что собирает экспорт: локация, адресатор, сотрудники (День и Ночь отдельно).
   Для каждого сотрудника сохраняется ещё компания и файл, из которого он взят:
     • в заявке вместо имени табельный номер → KAZ MINERALS AKTOGAY;
     • иначе компания из колонки «Компания / Company» файла (её читает excel-parser.js);
     • если в файле компании нет, вкладка «Для WFM» возьмёт её из названия файла.
   Вкладка «Для WFM» читает всё это отсюда. script.js не изменяется. */
import { parseWorkbook } from './excel-parser.js?v=11';

const SNAP_KEY = 'roster-snapshot-v1';
const TAB_COMPANY = 'KAZ MINERALS AKTOGAY';   // у кого в заявке табельный номер, тот работает здесь

// Как в export.js: имя как в файле, даты и пустые значения пропускаются
const cleanName = (n) => (n == null ? '' : String(n).trim());
const isDateLike = (v) => {
  const s = String(v ?? '').trim();
  return /^[\d\s.\-\/:]+$/.test(s) && /[.\-\/:]/.test(s);
};

function buildSnapshot(files) {
  const map = new Map(), fileNames = [];
  files.forEach((file, fidx) => {
    fileNames[fidx] = file.name;
    let sheets;
    try { sheets = parseWorkbook(file.workbook).sheets; } catch (e) { console.warn('roster-sync:', file.name, e); return; }
    sheets.forEach((sheet) => {
      if (!sheet.employees || !sheet.employees.length) return;
      const addr = sheet.addressor ? sheet.addressor.trim() : 'Без адресатора';
      const loc = sheet.rawLocation ? sheet.rawLocation.trim() : 'Без локации';
      const night = !!sheet.isNight;
      const key = `${night ? 'n' : 'd'}||${loc}||${addr}`;
      let g = map.get(key);
      if (!g) map.set(key, (g = { night, loc, addr, files: [], emps: [], cos: [], fi: [] }));
      if (!g.files.includes(file.name)) g.files.push(file.name);
      sheet.employees.forEach((emp) => {
        const name = cleanName(emp.name);
        if (!name || isDateLike(name)) return;
        g.emps.push(name);
        g.cos.push(emp.isTab ? TAB_COMPANY : String(emp.company ?? '').trim());   // компания из файла (может быть пустой)
        g.fi.push(fidx);                                                           // номер файла в snapshot.fileNames
      });
    });
  });
  const groups = [...map.values()].filter((g) => g.emps.length);
  const k = (g) => `${g.loc}||${g.addr}`;
  groups.sort((a, b) => (k(a) < k(b) ? -1 : k(a) > k(b) ? 1 : 0));
  return { v: 2, ts: window.importedTs || Date.now(), fileCount: files.length, fileNames, groups };
}

function save() {
  const files = window.importedFiles || [];
  if (!files.length) return;
  // в IndexedDB через big-store.js (localStorage для такого списка мал)
  window.BigStore.set(SNAP_KEY, buildSnapshot(files))
    .then((w) => { if (w === 'mem') console.warn('roster-sync: хранилище недоступно, список не дойдёт до вкладки «Имена»'); });
}

const status = document.getElementById('status');
if (status) {
  let t = 0;
  new MutationObserver(() => {
    if (!/^Готово/.test(status.textContent.trim())) return;
    clearTimeout(t);
    t = setTimeout(save, 60);
  }).observe(status, { childList: true, characterData: true, subtree: true });
}
