/* big-store.js · хранилище для больших списков (снимок из файлов, активные сотрудники, справочник).
   localStorage вмещает всего ~5 МБ на сайт, поэтому большие данные лежат в IndexedDB браузера
   (там лимит в сотни МБ и больше). Если IndexedDB недоступна или переполнена, данные остаются
   в переменной страницы (MEM) — работают, пока вкладка открыта.
   Старые значения из localStorage переносятся сюда при первом чтении и удаляются оттуда.
   Другие вкладки узнают об изменениях через BroadcastChannel('big-store').
   API: BigStore.get(key) → Promise<значение|null>, set(key, value) → Promise<'db'|'mem'>, del(key), onChange(cb(key)). */
(() => {
  'use strict';
  const DB = 'camp-turan', STORE = 'kv';
  const MEM = new Map();                       // запасной вариант: данные только в памяти страницы
  const chan = 'BroadcastChannel' in window ? new BroadcastChannel('big-store') : null;

  let dbP = null;
  function db() {
    if (!dbP) dbP = new Promise((res) => {
      try {
        const rq = indexedDB.open(DB, 1);
        rq.onupgradeneeded = () => rq.result.createObjectStore(STORE);
        rq.onsuccess = () => res(rq.result);
        rq.onerror = () => res(null);
        rq.onblocked = () => res(null);
      } catch (e) { res(null); }
    });
    return dbP;
  }
  function tx(mode, fn) {
    return db().then((d) => new Promise((res, rej) => {
      if (!d) return rej(new Error('IndexedDB недоступна'));
      const t = d.transaction(STORE, mode), rq = fn(t.objectStore(STORE));
      t.oncomplete = () => res(rq.result);
      t.onerror = t.onabort = () => rej(t.error || new Error('IndexedDB: ошибка записи'));
    }));
  }

  async function get(key) {
    if (MEM.has(key)) return MEM.get(key);
    let v;
    try { v = await tx('readonly', (s) => s.get(key)); } catch (e) { v = undefined; }
    if (v !== undefined) return v;
    // перенос из localStorage (данные, сохранённые прежней версией сайта)
    let raw = null;
    try { raw = localStorage.getItem(key); } catch (e) { /* нет доступа */ }
    if (raw == null) return null;
    try { v = JSON.parse(raw); } catch (e) { return null; }
    if ((await set(key, v, true)) === 'db') { try { localStorage.removeItem(key); } catch (e) { /* не страшно */ } }
    return v;
  }

  async function set(key, value, quiet) {
    let where = 'db';
    try { await tx('readwrite', (s) => s.put(value, key)); MEM.delete(key); }
    catch (e) { console.warn('big-store: сохраняю в памяти страницы', key, e); MEM.set(key, value); where = 'mem'; }
    try { localStorage.removeItem(key); } catch (e) { /* освобождаем старое место */ }
    if (!quiet && chan) chan.postMessage(key);
    return where;
  }

  async function del(key) {
    MEM.delete(key);
    try { await tx('readwrite', (s) => s.delete(key)); } catch (e) { /* нечего удалять */ }
    try { localStorage.removeItem(key); } catch (e) { /* нет доступа */ }
    if (chan) chan.postMessage(key);
  }

  function onChange(cb) { if (chan) chan.addEventListener('message', (e) => cb(e.data)); }

  window.BigStore = { get, set, del, onChange };
})();
