/* Плавающие кнопки: место, размер, читаемость, экспорт, печать, завершение сеанса. Запуск: node tests/buttons.e2e.js (рядом нужна папка «Главной», см. README). Данные вымышленные. */
const L = require('../../eldarbaltabaev-lab.github.io/tests/lib.js'),
  t = L.score('кнопки в углу'),
  is = (c, n, x) => t(n, c, x);
const box = (p) =>
  p.evaluate(() => {
    const r = (e) => {
      const b = e.getBoundingClientRect();
      return { x: b.left, y: b.top, r: b.right, b: b.bottom, w: b.width, h: b.height };
    };
    return {
      btn: r(document.querySelector('.print-buttons')),
      each: [...document.querySelectorAll('.print-btn')]
        .filter((e) => !e.hidden)
        .map((e) => ({ ...r(e), fs: parseFloat(getComputedStyle(e).fontSize), over: e.scrollWidth > e.clientWidth + 1 })),
      main: [...document.querySelectorAll('#summary,#results>*,.dropzone')].filter((e) => e.offsetWidth).map(r),
      vw: document.documentElement.clientWidth,
      vh: innerHeight,
      sw: document.documentElement.scrollWidth,
    };
  });
(async () => {
  const s = await L.serve(L.NEW),
    b = await L.launch();
  const open = async (o, ls = {}, files = true) => {
    const c = await L.ctx(b, o),
      p = await c.newPage();
    await p.addInitScript((l) => {
      for (const k in l) localStorage.setItem(k, l[k]);
      window.__pr = 0;
      window.print = () => {
        window.top.__pr++;
      };
    }, ls);
    await p.goto(s.url + '/camp_turan/');
    if (files) {
      await p.setInputFiles('#file-input', L.REQ);
      await p.waitForSelector('#endSession:not([hidden])');
      await p.waitForTimeout(500);
    }
    return [c, p];
  };
  const jobs = [];
  for (const [w, h] of [
    [1920, 960],
    [1736, 900],
    [1600, 800],
    [1366, 650],
    [1024, 768],
    [1000, 700],
  ])
    for (const st of ['strict', 'sea', 'aurora'])
      jobs.push(async () => {
        const n = `${st} ${w}`,
          [c, p] = await open({ viewport: { width: w, height: h } }, { 'suite-style': st, theme: st === 'sea' ? 'dark' : 'light' });
        for (const y of [0, 500, 1e6]) {
          await p.evaluate((y) => scrollTo({ top: y, behavior: 'instant' }), y);
          await p.waitForTimeout(60);
          const q = await box(p);
          is(Math.abs(q.vw - q.btn.r - 24) < 2 && Math.abs(q.vh - q.btn.b - 24) < 2, n + ' в углу при прокрутке ' + y, q.btn);
          is(
            q.main.every((m) => m.r <= q.btn.x - 8),
            n + ' не закрывают таблицу',
            [q.btn.x, ...q.main.map((m) => m.r)],
          );
          is(q.sw <= q.vw, n + ' без прокрутки вбок', [q.sw, q.vw]);
          is(q.each.length === 4 && q.each.every((e) => e.h >= 58 && e.fs === 17 && !e.over), n + ' размер', q.each);
        }
        is(!c.er.length, n + ' ошибки', c.er);
        await c.close();
      });
  for (const [w, h] of [
    [1920, 960],
    [1366, 650],
    [1000, 700],
    [768, 800],
    [600, 800],
    [390, 800],
    [360, 700],
  ])
    jobs.push(async () => {
      const [c, p] = await open({ viewport: { width: w, height: h } }, { 'suite-style': 'aurora', theme: 'dark' });
      await p.evaluate(() => scrollTo({ top: 900, behavior: 'instant' }));
      await p.waitForSelector('.to-top.show');
      await p.waitForTimeout(500);
      const q = await p.evaluate(() => {
        const r = (e) => {
            const b = e.getBoundingClientRect();
            return [b.left, b.top, b.right, b.bottom];
          },
          u = document.querySelector('.to-top'),
          a = r(u),
          z = r(document.querySelector('.print-buttons')),
          x = (m, n) => m[0] < n[2] && n[0] < m[2] && m[1] < n[3] && n[1] < m[3];
        return {
          over: x(a, z),
          cards: [...document.querySelectorAll('#summary,#results>*')].some((e) => x(a, r(e))),
          hit: u.contains(document.elementFromPoint((a[0] + a[2]) / 2, (a[1] + a[3]) / 2)),
          a,
          z,
        };
      });
      is(!q.over && q.hit, 'наверх видна ' + w, q);
      if (w >= 1000) is(!q.cards, 'наверх не на карточке ' + w, q);
      await p.click('.to-top');
      await p.waitForFunction(() => scrollY < 5);
      is(true, 'наверх работает');
      await c.close();
    });
  for (const w of [360, 390, 600, 768, 900])
    jobs.push(async () => {
      const [c, p] = await open({ viewport: { width: w, height: 800 } }, { 'suite-style': 'sea', theme: 'light' }),
        n = 'узкий ' + w;
      let q = await box(p);
      is(q.sw <= q.vw, n + ' без прокрутки вбок', [q.sw, q.vw]);
      is(
        q.each.every((e) => e.h >= 54 && !e.over && e.x >= 0 && e.r <= q.vw),
        n + ' кнопки целые',
        q.each,
      );
      await p.evaluate(() => scrollTo({ top: 1e6, behavior: 'instant' }));
      await p.waitForTimeout(80);
      q = await box(p);
      is(q.main.at(-1).b <= q.btn.y, n + ' последняя карточка выше кнопок', [q.main.at(-1).b, q.btn.y]);
      await c.close();
    });
  jobs.push(async () => {
    const [c, p] = await open({ viewport: { width: 1366, height: 650 } }, { 'suite-style': 'strict', theme: 'light' });
    const [d] = await Promise.all([p.waitForEvent('download', { timeout: 15000 }), p.click('#exportBtn')]);
    is(/\.xls$/.test(d.suggestedFilename()), 'экспорт', d.suggestedFilename());
    for (const id of ['#printDay', '#printNight']) {
      const before = await p.evaluate(() => window.__pr);
      const pop = c.waitForEvent('page', { timeout: 4000 }).catch(() => null);
      await p.click(id);
      await p.waitForTimeout(1500);
      const w = await Promise.race([pop, p.waitForTimeout(100)]);
      const r = await p.evaluate(() => ({
        n: window.__pr,
        dlg: (document.querySelector('.pd-overlay,.pd-ov,[class^=pd-]') || {}).innerText || '',
        fr: document.querySelectorAll('iframe').length,
      }));
      is(w || r.n > before || r.dlg || r.fr, 'печать ' + id, { before, ...r });
      await p.keyboard.press('Escape');
    }
    // список стилей открыт: кнопки под ним, а не поверх
    await p.evaluate(() => document.querySelector('suite-bar').shadowRoot.querySelector('.st').click());
    const top = await p.evaluate(() => {
      const r = document.querySelector('suite-bar').shadowRoot.querySelector('.pop').getBoundingClientRect();
      return {
        t: document.elementFromPoint(r.right - 20, r.bottom - 12)?.tagName,
        b: r.bottom,
        y: document.querySelector('.print-buttons').getBoundingClientRect().top,
      };
    });
    is(top.t === 'SUITE-BAR', 'список стилей поверх кнопок', top);
    await p.keyboard.press('Escape');
    await p.emulateMedia({ media: 'print' });
    is((await p.evaluate(() => getComputedStyle(document.querySelector('.print-buttons')).display)) === 'none', 'на бумаге кнопок нет');
    await p.emulateMedia({ media: 'screen' });
    await p.reload();
    await p.waitForSelector('#endSession:not([hidden])');
    is(true, 'после обновления сеанс на месте');
    await p.click('#endSession');
    await p.waitForTimeout(500);
    is((await p.isHidden('#endSession')) && /завершён/.test(await p.textContent('#status')), 'сеанс завершён', await p.textContent('#status'));
    is(await p.isVisible('#exportBtn'), 'остальные кнопки на месте');
    is(!c.er.length, 'ошибки', c.er);
    await c.close();
  });
  jobs.push(async () => {
    const [c, p] = await open({ viewport: { width: 1366, height: 768 } }, {}, false);
    is(await p.isHidden('#endSession'), 'без файлов «Завершить сеанс» скрыта');
    const j = await p.evaluate(async () => {
      const e = document.querySelector('.print-buttons');
      const o = [];
      for (let i = 0; i < 6; i++) {
        o.push(Math.round(innerHeight - e.getBoundingClientRect().bottom));
        await new Promise((r) => setTimeout(r, 60));
      }
      return o;
    });
    is(new Set(j).size === 1, 'не прыгают при открытии', j);
    await c.close();
  });
  for (const style of ['aurora', 'neon'])
    jobs.push(async () => {
      const c = await L.ctx(b, { viewport: { width: 1366, height: 768 } }),
        p = await c.newPage();
      await c.route('**/common/suite.js', (r) => r.abort());
      await p.addInitScript((s) => {
        localStorage.setItem('site-style', s);
        localStorage.setItem('aurora-v1', '1');
      }, style);
      await p.goto(s.url + '/camp_turan/');
      await p.setInputFiles('#file-input', L.REQ);
      await p.waitForSelector('#endSession:not([hidden])');
      await p.waitForTimeout(500);
      const q = await box(p);
      is(
        q.each.length === 4 && q.each.every((e) => e.h >= 58) && q.main.every((m) => m.r <= q.btn.x - 8) && Math.abs(q.vh - q.btn.b - 24) < 2,
        'без общего файла ' + style,
        q,
      );
      await c.close();
    });
  for (const u of ['page2.html', 'page3.html', 'page4.html'])
    jobs.push(async () => {
      const c = await L.ctx(b, { viewport: { width: 1366, height: 768 } }),
        p = await c.newPage();
      await p.goto(s.url + '/camp_turan/' + u);
      await p.waitForTimeout(400);
      const m = await p.evaluate(() => {
        const e = document.querySelector('.container').getBoundingClientRect();
        return [e.left, document.documentElement.clientWidth - e.right];
      });
      is(Math.abs(m[0] - m[1]) < 2, u + ' по центру', m);
      is(!c.er.length, u + ' ошибки', c.er);
      await c.close();
    });
  // читаемость
  const lum = (h) => {
      const v = [1, 3, 5].map((i) => parseInt(h.substr(i, 2), 16) / 255).map((c) => (c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4));
      return 0.2126 * v[0] + 0.7152 * v[1] + 0.0722 * v[2];
    },
    cr = (a, b) => {
      const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
      return (x + 0.05) / (y + 0.05);
    };
  for (const [n, f, ...g] of [
    ['экспорт', '#ffffff', '#0d8259', '#07633f'],
    ['день', '#2b1800', '#fbbf24', '#f59e0b'],
    ['ночь', '#ffffff', '#4f46c8', '#2f2a86'],
    ['сеанс', '#ffffff', '#5b6a80', '#334155'],
  ])
    g.forEach((x) => is(cr(f, x) >= 4.5, 'контраст ' + n, cr(f, x)));
  const q = [...jobs];
  await Promise.all(
    Array.from({ length: 5 }, async () => {
      while (q.length) {
        const j = q.shift();
        try {
          await j();
        } catch (e) {
          t(String(e).slice(0, 400), false);
        }
      }
    }),
  );
  await b.close();
  t.done();
})().catch(t.done);
