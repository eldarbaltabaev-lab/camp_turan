// Проверка turnstile-core.js на вымышленных данных: node tests/turnstile.test.js
const assert = require('assert');
const T = require('../turnstile-core.js');

assert.strictEqual(T.canonWord('Жунусов'), T.canonWord('Zhunussov'));
assert.strictEqual(T.canonWord('Хасенов'), T.canonWord('Khassenov'));
assert.strictEqual(T.canonWord('Ерлан'), T.canonWord('Yerlan'));
assert.deepStrictEqual(T.nameKeys('Тестов Иван Петрович').length, 3);

const head = ['№', 'Full Name', 'Personnel Number', 'Organization', 'Date', '1.Breakfast', '', '2.Lunch', '', '3.Night Dinner', ''];
const rows = [['Meals report by company'], ['From 12/17/2026 00:00 to 12/17/2026 23:59'], head,
  [1, 'Testov Ivan', 0, 'ТОО Пример', '12/17/2026', '07:10', 'Turan Canteen Tripod 1', '12:40', 'Turan Canteen Tripod 1', '', ''],
  [2, 'Другой Человек', 555001, 'ТОО Пример', '12/17/2026', '', '', '', '', '01:15', 'Turan Canteen Tripod 2'],
  [3, 'Kerege Person', 555002, 'ТОО Пример', '12/17/2026', '', '', '13:00', 'Tripod_1 Canteen_Kerege', '', ''],
  ['', 'Total']];
const r = T.parseReport(rows, 'x.xlsx');
assert.ok(!r.error, r.error);
assert.strictEqual(r.people.length, 3);
assert.strictEqual(r.people[0].tab, '');
assert.strictEqual(r.people[0].meals.lunch.canteen, 'Туран');
assert.strictEqual(r.people[2].meals.lunch.canteen, 'Кереге');
assert.deepStrictEqual(r.meals.map((m) => m.kind).sort(), ['breakfast', 'dinner', 'lunch']);

const snap = { fileNames: ['a.xlsx'], groups: [
  { night: false, loc: 'ABK', addr: 'Адресатор А.', emps: ['Тестов Иван', '555002', 'Никто Нигде'], cos: ['ТОО Пример', '', ''], fi: [0, 0, 0] },
  { night: true, loc: 'ABK', addr: 'Адресатор А.', emps: ['555001', 'Тестов Иван'], cos: ['', ''], fi: [0, 0] }] };
const res = T.check(snap, T.buildIndex([r]), T.buildBridge(null));
assert.strictEqual(res.day.people, 3);
assert.strictEqual(res.day.found, 2);
assert.strictEqual(res.day.ate, 2);            // обед: Тестов (по имени) и 555002 (по табельному)
assert.strictEqual(res.night.ate, 1);          // ночной обед только у 555001
assert.strictEqual(res.night.rows.find((x) => x.ate).via, 'tab');
assert.strictEqual(res.day.rows.find((x) => x.raw === 'Тестов Иван').via, 'name');
console.log('turnstile: все проверки пройдены');
