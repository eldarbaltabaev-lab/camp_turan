// Проверка checks-core.js на вымышленных данных: node tests/checks.test.js
const assert = require('assert');
const C = require('../checks-core.js');
let n = 0; const t = (name, f) => { f(); n++; };
const p = (name, o = {}) => ({ file: 'А.xlsx', night: false, sheet: 'День', row: 10, loc: 'ABK', name, tab: '', company: '', lbx: false, ...o });
const rep = (...a) => C.repeats(a), B = { file: 'Б.xlsx' }, N = { night: true };

t('один человек в двух файлах', () => { const r = rep(p('Тестов Иван'), p('Иван ТЕСТОВ', B), p('Примеров Марат')); assert.deepStrictEqual([r.same.length, r.maybe.length, r.extra], [1, 0, { day: 1, night: 0 }]); });
t('буква ё, точки, латинская «о»', () => assert.strictEqual(rep(p('Пётр Oбразцoв'), p('Образцов, Петр.', B)).same.length, 1));
t('день и ночь: повтор, но лишней порции нет', () => { const r = rep(p('Тестов Иван'), p('Тестов Иван', N)); assert.deepStrictEqual([r.same.length, r.extra], [1, { day: 0, night: 0 }]); });
t('табельный с нулями впереди', () => assert.strictEqual(rep(p('Тестов Иван', { tab: '00555001' }), p('', { ...B, tab: '555001' }), p('Другой Человек')).same.length, 1));
t('один табельный, разные имена: решает человек', () => { const r = rep(p('Тестов Иван', { tab: '555001' }), p('Примеров Марат', { ...B, tab: '555001' })); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 1]); });
t('тёзки с разными табельными не повтор', () => { const r = rep(p('Тестов Иван', { tab: '1' }), p('Тестов Иван', { ...B, tab: '2' })); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 0]); });
t('тёзки в разных компаниях: решает человек', () => { const r = rep(p('Тестов Иван', { company: 'ТОО Пример' }), p('Тестов Иван', { ...B, company: 'ТОО Образец' })); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 1]); });
t('одна компания записана по-разному', () => assert.strictEqual(rep(p('Тестов Иван', { company: 'ТОО «Пример»' }), p('Тестов Иван', { ...B, company: 'пример' })).same.length, 1));
t('табельный и чужая компания: решает человек', () => { const r = rep(p('Тестов Иван', { tab: '555001' }), p('Тестов Иван', { ...B, company: 'ТОО Пример' })); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 1]); });
t('с табельным и без него, компания не указана', () => assert.strictEqual(rep(p('Тестов Иван', { tab: '555001' }), p('Тестов Иван', B)).same.length, 1));
t('инициалы: решает человек', () => { const r = rep(p('Тестов И.И.'), p('Тестов И. И.', B)); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 1]); });
t('отчество есть только в одной заявке', () => { const r = rep(p('Тестов Иван'), p('Тестов Иван Петрович', B)); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 1]); });
t('одно слово и пустые имена не сравниваем', () => { const r = rep(p('Гость'), p('Гость', B), p(''), p('', B)); assert.deepStrictEqual([r.same.length, r.maybe.length], [0, 0]); });
const many = (o) => ['Аа', 'Бб', 'Вв', 'Гг', 'Дд', 'Ее'].map((w, i) => p(`Тестов${w} Иван`, { ...o, row: 10 + i }));
t('один файл загружен дважды', () => { const r = C.repeats([...many(), ...many(B), p('Тестов Лишний')]); assert.deepStrictEqual([r.twins.length, r.twins[0].n, r.same.every((g) => g.twin), r.extra.day], [1, 6, true, 6]); });
t('у копии файла короткая ночь тоже одной строкой', () => { const r = C.repeats([...many(), ...many(B), p('Ночной Тест', N), p('Ночной Тест', { ...B, ...N })]); assert.deepStrictEqual([r.twins.length, r.same.every((g) => g.twin), r.extra], [2, true, { day: 6, night: 1 }]); });
t('ночь скопирована с дня', () => { const r = C.repeats([...many(), ...many(N)]); assert.deepStrictEqual([r.twins.length, r.twins[0].a.file === r.twins[0].b.file, r.extra.day], [1, true, 0]); });
t('трижды в одну смену: две лишние', () => assert.deepStrictEqual(rep(p('Тестов Иван'), p('Тестов Иван', { row: 11 }), p('Тестов Иван', B)).extra, { day: 2, night: 0 }));

// кто не прислал
const D = 864e5, T0 = Date.parse('2026-12-01T21:00:00Z'), s = (a, ...l) => ({ a, l }), iso = (ts) => new Date(ts).toISOString().slice(0, 10);
const run = (days, off = []) => { let hist = { days: [], off }, rec; days.forEach((list, i) => { ({ hist, rec } = C.remember(hist, T0 + i * D, iso(T0 + i * D), list)); }); return { ...C.expected(hist, rec), hist, rec }; };
const A1 = s('Первый Адресатор', 'АБК'), A2 = s('Второй Адресатор', 'ММА'), A3 = s('Третий Адресатор', 'ММА');
t('первые три дня молчит', () => assert.deepStrictEqual(run([[A1, A2], [A1, A2], [A1]]).missing, []));
t('на четвёртый день видит пропажу', () => { const r = run([[A1, A2], [A1, A2], [A1, A2], [A1]]); assert.deepStrictEqual([r.missing.length, r.missing[0].a, r.missing[0].seen], [1, 'Второй Адресатор', 3]); });
t('редкий гость не ожидается', () => assert.deepStrictEqual(run([[A1, A2], [A1], [A1], [A1], [A1]]).missing, []));
t('сменился адресатор на том же объекте', () => { const r = run([[A1, A2], [A1, A2], [A1, A2], [A1, A3]]); assert.deepStrictEqual([r.missing.length, r.swap.length, r.swap[0].now.a], [0, 1, 'Третий Адресатор']); });
t('двое с одного объекта: второй не прикрывает первого', () => assert.strictEqual(run([[A1, A2, A3], [A1, A2, A3], [A1, A2, A3], [A1, A3]]).missing.length, 1));
t('инициалы и подпись с телефоном — тот же адресатор', () => { assert.ok(C.sameSender(s('Первый А.', 'АБК'), A1)); assert.ok(C.sameSender(s('Первый Адресатор, тел. 000', 'АБК'), A1)); assert.ok(!C.sameSender(s('Первый Борис', 'АБК'), A1)); });
t('без адресатора — по объекту', () => { assert.ok(C.sameSender(s('', 'АБК'), s('', 'абк'))); assert.ok(!C.sameSender(s('', 'АБК'), A1)); });
t('«Не ждать» действует', () => assert.deepStrictEqual(run([[A1, A2], [A1, A2], [A1, A2], [A1]], [A2]).missing, []));
t('догрузка в тот же день дополняет запись', () => { let { hist } = C.remember(null, T0, '2026-12-01', [A1]); const r = C.remember(hist, T0 + 3 * 36e5, '2026-12-01', [A2]); assert.deepStrictEqual([r.hist.days.length, r.rec.list.length], [1, 2]); });
t('без даты в файлах: за полдня — та же загрузка, через сутки — новая', () => { const { hist } = C.remember(null, T0, null, [A1]); assert.strictEqual(C.remember(hist, T0 + 8 * 36e5, null, [A1]).hist.days.length, 1); assert.strictEqual(C.remember(hist, T0 + D, null, [A1]).hist.days.length, 2); });
t('хранится не больше десяти загрузок', () => assert.strictEqual(run(Array(14).fill([A1])).hist.days.length, 10));
t('восстановление сеанса ничего не добавляет', () => { const { hist } = C.remember(null, T0, null, [A1]); assert.deepStrictEqual(C.remember(hist, T0, null, [A1]).hist, hist); });
t('даты в шапке', () => { assert.deepStrictEqual(C.datesIn('Дата: 17.12.2026'), ['2026-12-17']); assert.ok(C.datesIn('12/17/26').includes('2026-12-17')); assert.deepStrictEqual(C.datesIn('17 декабря 2026 г.'), ['2026-12-17']); assert.deepStrictEqual(C.datesIn('17-Dec-26'), ['2026-12-17']); assert.deepStrictEqual(C.datesIn('тел. 8-777-000-00-00, форма 1.2.3.4'), []); });
t('дата далеко от дня загрузки не берётся', () => assert.strictEqual(C.dayOf(['2024-01-01', '2024-01-01', '2026-12-02'], T0), '2026-12-02'));
console.log(`checks: все проверки пройдены (${n})`);
