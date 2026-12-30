/* «Повторы», «Не прислали», повторная загрузка файлов. Запуск: node tests/checks.e2e.js (рядом нужна папка «Главной», см. README). Данные вымышленные. */
const L = require('../../eldarbaltabaev-lab.github.io/tests/lib.js'),
  t = L.score('повторы и «Не прислали»'),
  is = (c, n, x) => t(n, c, x);
const D = 864e5,
  row = (i, n, t, c, l) => [i + 1, l || '', n, t || '', 'Рабочий', '', c || 'ТОО Пример'];
const form = (loc, a, date, P) => [
  ['Заявка на питание'],
  ['НАЗВАНИЕ ОБЪЕКТА: ' + loc],
  ['Представитель клиента', '', a],
  ['Дата', '', date],
  [],
  [],
  [],
  [],
  ['№', 'Прим.', 'Ф.И.О. / Name & Surname', 'Табельный', 'Должность', 'Подпись', 'Компания / Company'],
  ...P.map((p, i) => row(i, ...[].concat(p))),
];
const W = 'Аистов Белкин Ветров Горин Дубов Ершов Жаров Зимин Ильин Котов'.split(' '),
  M = (k, o) => W.map((w, i) => [`${w} ${k}${'абвгдежзик'[i]}`]).slice(0, o);
const file = (n, loc, a, date, day, night) => L.X(n, L.book({ День: form(loc, a, date, day), ...(night ? { Ночь: form(loc, a, date, night) } : {}) }));
(async () => {
  const s = await L.serve(L.NEW),
    b = await L.launch();
  const open = async (o = {}, ls = {}) => {
    const c = await L.ctx(b, o),
      p = await c.newPage();
    await p.addInitScript((l) => {
      for (const k in l) localStorage.setItem(k, l[k]);
    }, ls);
    await p.goto(s.url + '/camp_turan/');
    return [c, p];
  };
  const load = async (p, f, ans) => {
    const t = await p.textContent('#status');
    await p.setInputFiles('#file-input', f);
    if (ans) {
      await p.click(`.ck-overlay [data-close=${ans}]`);
    }
    await p.waitForFunction(
      () =>
        /^Готово/.test(document.querySelector('#status').textContent) && !document.querySelector('.dropzone.processing') && document.querySelector('.facts'),
    );
    await p.waitForTimeout(250);
  };
  const facts = (p) => p.$$eval('.facts .fact', (e) => e.map((x) => x.innerText.trim())),
    head = (p) => p.textContent('#summary h2'),
    kpi = (p) => p.$$eval('.kpi-v', (e) => e.map((x) => +x.textContent));
  const jobs = [];
  jobs.push(async () => {
    // обычный день без подсказок, потом повторы
    const [c, p] = await open();
    const d = '30.12.2026';
    await load(p, [file('1.xlsx', 'АБК', 'Первый Адресатор', d, M('А', 8), M('Б', 4)), file('2.xlsx', 'ММА', 'Второй Адресатор', d, M('В', 7))]);
    let f = await facts(p);
    is(!f.some((x) => /Повтор|Не прислали|Похож/.test(x)), 'обычный день: подсказок нет', f);
    is(f[1] === 'Адресаторов: 2', 'адресаторов 2', f);
    const k0 = await kpi(p);
    await p.click('[data-check=senders]');
    is(/ещё через 3 дня/.test(await p.textContent('.ck-overlay')), 'учится', await p.textContent('.ck-overlay .pd-lead'));
    await p.keyboard.press('Escape');
    is(!(await p.$('.ck-overlay')), 'Esc закрывает');
    // добавить третий файл с повторами
    await load(p, [
      file(
        '3.xlsx',
        'ОКСИДНЫЙ цех',
        'Третий Адресатор',
        d,
        [['Аистов Аа'], ['Новый Человек', 555001], ['Новый Человек', 555001], ['Белкин Аб', '', 'ТОО Другая']],
        [['Ветров Ав']],
      ),
    ]);
    is(/3 файлам/.test(await head(p)) && /новых: 1/.test(await p.textContent('#status')), 'новый файл добавился без вопроса', await p.textContent('#status'));
    f = await facts(p);
    is(f.includes('Повторы: 3'), 'повторов три', f);
    const k = await kpi(p);
    is(k[0] === k0[0] + 4 && k[1] === k0[1] + 1, 'итог не изменён сайтом', [k0, k]);
    await p.click('[data-check=repeats]');
    const w = await p.innerText('.ck-overlay');
    is(/Лишних порций: день 2\b/.test(w) && !/ночь \d+\. Итог/.test(w), 'лишние порции', w.slice(0, 200));
    is(/3\.xlsx · OXD · строка 11/.test(w) && /строка 12/.test(w), 'файл и строка', w);
    is(/И в день, и в ночь 1/.test(w.replace(/\n/g, ' ')), 'день и ночь', w);
    is(/компании разные/.test(w), 'проверьте сами', w);
    await p.context().grantPermissions(['clipboard-read', 'clipboard-write']);
    await p.click('.ck-overlay [data-act=copy]');
    await p.waitForTimeout(150);
    is(/строка 11/.test(await p.evaluate(() => navigator.clipboard.readText())), 'копирование списка');
    await p.click('.ck-overlay [data-close=ok]');
    // проверка строки по самому файлу: 9 строк шапки + заголовок в 9-й → первый человек в 10-й
    await p.reload();
    await p.waitForSelector('.facts');
    await p.waitForTimeout(300);
    is((await facts(p)).includes('Повторы: 3') && /3 файлам/.test(await head(p)), 'после обновления всё на месте', await facts(p));
    const wait = (n) =>
        p
          .waitForFunction((n) => new RegExp('^Готово: ' + n + ' ').test(document.querySelector('#status').textContent) && document.querySelector('.facts'), n)
          .then(() => p.waitForTimeout(250)),
      drop = async (f) => {
        await p.setInputFiles('#file-input', f);
        await p.waitForSelector('.ck-overlay');
        return p.innerText('.ck-overlay');
      };
    // тот же файл, исправленный: спрашивает, заменяет, а не удваивает
    const fix = file('3.xlsx', 'ОКСИДНЫЙ цех', 'Третий Адресатор', d, M('Г', 5));
    let q = await drop([fix]);
    is(/Заменить файл\?/.test(q) && /содержимое другое/.test(q), 'вопрос о замене', q);
    await p.click('.ck-overlay [data-close=no]');
    await p.waitForTimeout(250);
    is((await facts(p)).includes('Повторы: 3') && /3 файлам/.test(await head(p)), '«Оставить прежний»');
    await drop([fix]);
    await p.keyboard.press('Escape');
    await p.waitForTimeout(200);
    is((await facts(p)).includes('Повторы: 3'), 'закрыли окно: ничего не изменилось');
    await drop([fix]);
    await p.click('.ck-overlay [data-close=yes]');
    await p.waitForFunction(
      () => ![...document.querySelectorAll('.fact')].some((x) => /Повтор/.test(x.innerText)) && /новых: 1/.test(document.querySelector('#status').textContent),
    );
    is(/3 файлам/.test(await head(p)), 'заменили: файлов по-прежнему три', await head(p));
    // без изменений, под другим именем, вместе с новым
    q = await drop([fix]);
    is(/не изменился/.test(q), 'тот же файл без изменений', q);
    await p.keyboard.press('Escape');
    q = await drop([L.X('3 (1).xlsx', fix.buffer), file('4.xlsx', 'АБК', 'Х', d, M('Д', 2))]);
    is(/тот же файл, что «3\.xlsx»/.test(q) && /Остальные новые \(1\) добавятся/.test(q), 'копия под другим именем', q);
    await p.click('.ck-overlay [data-close=no]');
    await wait(4);
    is(
      JSON.stringify(await p.evaluate(() => importedFiles.map((f) => f.name))) === '["1.xlsx","2.xlsx","3.xlsx","4.xlsx"]',
      'прежний остался, новый добавился',
      await p.evaluate(() => importedFiles.map((f) => f.name)),
    );
    q = await drop([file('1.xlsx', 'АБК', 'Первый Адресатор', d, M('Е', 3)), file('2.xlsx', 'ММА', 'Второй Адресатор', d, M('Ж', 3))]);
    is(/Заменить файлы\?/.test(q), 'несколько сразу', q);
    await p.click('.ck-overlay [data-close=yes]');
    await p.waitForFunction(() => /новых: 2/.test(document.querySelector('#status').textContent) && document.querySelector('.facts'));
    is(/4 файлам/.test(await head(p)) && (await kpi(p))[0] === 3 + 3 + 5 + 2, 'заменены оба', await kpi(p));
    // битый файл: ошибка не пропадает при добавлении
    await p.setInputFiles('#file-input', [{ name: 'битый.xlsx', mimeType: 'application/octet-stream', buffer: Buffer.from('PK\u0003\u0004не файл') }]);
    await p.waitForFunction(() => /ошибок: 1/.test(document.querySelector('#status').textContent) && document.querySelector('.facts'));
    await p.setInputFiles('#file-input', [file('6.xlsx', 'АБК', 'Х', d, M('И', 2))]);
    await p.waitForFunction(() => /новых: 1, ошибок: 1/.test(document.querySelector('#status').textContent) && document.querySelector('.facts'));
    is(/5 файлам/.test(await head(p)), 'ошибка прежнего файла видна и после добавления', await p.textContent('#status'));
    // копия файла в первой же загрузке
    await p.click('#endSession');
    await load(p, [file('5.xlsx', 'АБК', 'Первый Адресатор', d, M('А', 8), M('Б', 4)), file('5 (1).xlsx', 'АБК', 'Первый Адресатор', d, M('А', 8), M('Б', 4))]);
    await p.click('[data-check=repeats]');
    const t = await p.innerText('.ck-overlay');
    is(/Почти одинаковые списки/i.test(t) && /Общих людей: 8/.test(t) && !/строка/.test(t), 'копия файла одной строкой', t);
    await p.keyboard.press('Escape');
    is(!c.er.length, 'ошибки', c.er);
    await c.close();
  });
  jobs.push(async () => {
    // четыре дня подряд
    const [c, p] = await open();
    const day = (n) => {
      const t = new Date(Date.now() - n * D);
      return [t.getTime(), `${String(t.getDate()).padStart(2, '0')}.${String(t.getMonth() + 1).padStart(2, '0')}.${t.getFullYear()}`];
    };
    const set = (d, who) => who.map((w, i) => file(`${w[1]}_${i}.xlsx`, w[0], w[1], d, M('АБВ'[i], 5)));
    const A = ['АБК', 'Первый Адресатор'],
      B = ['ММА', 'Второй Адресатор'],
      G = ['ОКСИДНЫЙ цех', 'Третий Адресатор'],
      G2 = ['ОКСИДНЫЙ цех', 'Четвёртый Адресатор'];
    for (const n of [3, 2, 1]) {
      const [ts, d] = day(n);
      await p.evaluate((t) => {
        const R = Date;
        window.__D = window.__D || R;
        const O = window.__D;
        window.Date = class extends O {
          constructor(...a) {
            a.length ? super(...a) : super(t);
          }
          static now() {
            return t;
          }
        };
      }, ts);
      await load(p, set(d, [A, B, G]), n < 3 ? 'new' : '');
      is(!(await facts(p)).some((x) => /Не прислали/.test(x)), 'день ' + n + ': молчит', await facts(p));
    }
    await p.evaluate(() => {
      window.Date = window.__D;
    });
    const d = day(0)[1];
    await p.setInputFiles('#file-input', set(d, [A, G2]));
    is((await p.$eval('.ck-overlay .pd-primary', (e) => e.textContent)) === 'Начать заново', 'вчерашние файлы: предлагает новый день');
    await p.click('.ck-overlay [data-close=new]');
    await p.waitForFunction(() => /^Готово: 2/.test(document.querySelector('#status').textContent) && document.querySelector('.facts'));
    await p.waitForTimeout(250);
    is((await facts(p)).includes('Не прислали: 1'), 'пропажа видна', await facts(p));
    await p.click('.facts [data-check=senders] >> nth=1');
    let w = (await p.innerText('.ck-overlay')).replace(/\n+/g, ' | ');
    is(/Второй Адресатор/.test(w) && /прислали 3 из 3/.test(w), 'кто не прислал', w);
    is(/Сменился адресатор 1 \| Четвёртый Адресатор \| ОКСИДНЫЙ цех · раньше Третий/.test(w), 'смена вахты', w);
    await p.keyboard.press('Escape');
    await p.reload();
    await p.waitForSelector('.facts');
    await p.waitForTimeout(300);
    is((await facts(p)).includes('Не прислали: 1'), 'после обновления', await facts(p));
    // опоздавшая заявка
    const back = await p.evaluate(() => window.importedFiles.length);
    await load(p, set(d, [A, B]).slice(1));
    is(
      back === 2 && /3 файлам/.test(await head(p)) && !(await facts(p)).some((x) => /Не прислали/.test(x)),
      'опоздавшую добавили: отметка ушла',
      await facts(p),
    );
    // не ждать и снова ждать
    const hist = await p.evaluate(async () => {
      const h = await BigStore.get('senders-v1');
      return { n: h.days.length, l: h.days.at(-1).list.length };
    });
    is(hist.n === 4 && hist.l === 3, 'в памяти четыре дня', hist);
    await p.evaluate(async () => {
      const h = await BigStore.get('senders-v1');
      h.days.at(-1).list = h.days.at(-1).list.filter((s) => !/Второй/.test(s.a));
      await BigStore.set('senders-v1', h);
    });
    await p.evaluate(() => {
      window.importedTs -= 864e5;
    });
    await load(p, set(d, [A, G2]), 'new');
    await p.click('.facts .warn[data-check=senders]');
    await p.click('.ck-overlay [data-act=off]');
    await p.waitForTimeout(150);
    is(!(await facts(p)).some((x) => /Не прислали/.test(x)) && /Больше не жду/.test(await p.innerText('.ck-overlay')), '«Не ждать»', await facts(p));
    await p.keyboard.press('Escape');
    await p.reload();
    await p.waitForSelector('.facts');
    await p.waitForTimeout(300);
    is(!(await facts(p)).some((x) => /Не прислали/.test(x)), 'запомнилось', await facts(p));
    await p.click('[data-check=senders]');
    await p.click('.ck-overlay [data-act=on]');
    await p.waitForTimeout(150);
    is((await facts(p)).includes('Не прислали: 1'), '«Снова ждать»', await facts(p));
    await p.keyboard.press('Escape');
    await p.click('#endSession');
    await p.waitForTimeout(300);
    is((await p.evaluate(async () => (await BigStore.get('senders-v1')).days.length)) === 4, '«Завершить сеанс» память не стирает');
    is(!c.er.length, 'ошибки', c.er);
    await c.close();
  });
  for (const [st, th, w, h] of [
    ['strict', 'light', 1366, 768],
    ['sea', 'light', 390, 800],
    ['aurora', 'dark', 1366, 768],
    ['strict', 'dark', 360, 700],
  ])
    jobs.push(async () => {
      const [c, p] = await open({ viewport: { width: w, height: h } }, { 'suite-style': st, theme: th });
      await load(p, [
        file('Заявка_1.xlsx', 'АБК', 'Первый Адресатор', '30.12.2026', M('А', 8), M('А', 2)),
        file('Заявка_очень_длинное_имя_файла_от_подрядчика_номер_два.xlsx', 'ММА', 'Второй Адресатор', '30.12.2026', [
          ...M('А', 3),
          ['Белкин Аб', '', 'ТОО Другая'],
        ]),
      ]);
      is(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth), st + w + ' без прокрутки вбок');
      await p.click('[data-check=repeats]');
      await p.waitForTimeout(350);
      const q = await p.evaluate(() => {
        const r = document.querySelector('.ck-card').getBoundingClientRect(),
          b = document.querySelector('.ck-card .pd-body');
        return { in: r.left >= 0 && r.right <= innerWidth && r.top >= 0 && r.bottom <= innerHeight + 1, sx: b.scrollWidth <= b.clientWidth + 1 };
      });
      is(q.in && q.sx, st + w + ' окно помещается', q);
      is(!c.er.length, st + w + ' ошибки', c.er);
      await c.close();
    });
  jobs.push(async () => {
    // без новых файлов всё работает по-старому
    const c = await L.ctx(b),
      p = await c.newPage();
    await c.route('**/checks*.js*', (r) => r.abort());
    await p.goto(s.url + '/camp_turan/');
    await load(p, L.REQ);
    const f = await facts(p);
    is(f[1] === 'Адресаторов: 3', 'без checks.js итог на месте', f);
    is(!c.er.length, 'без checks.js ошибки', c.er);
    await c.close();
  });
  await Promise.all(
    jobs.map(async (j, i) => {
      try {
        await j();
      } catch (e) {
        t(i + ' ' + String(e).slice(0, 400), false);
      }
    }),
  );
  await b.close();
  t.done();
})().catch(t.done);
