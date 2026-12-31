const test = require('node:test');
const assert = require('node:assert/strict');
const C = require('../core.js');

const amounts = (type, dose) => {
  const r = C.calculate(type, dose);
  return [r.total, ...r.pours.map((p) => p.amount)];
};

test('설계 문서의 확인용 예시', () => {
  assert.deepEqual(amounts('hot', 15), [225, 45, 60, 60, 60]);
  assert.deepEqual(amounts('hot', 12.5), [187, 37, 50, 50, 50]);
  assert.deepEqual(amounts('ice', 17), [170, 34, 45, 45, 46]);
  assert.deepEqual(amounts('ice', 20), [200, 40, 53, 53, 54]);
});

test('붓는 시각', () => {
  const times = (t) => C.calculate(t, 15).pours.map((p) => C.formatTime(p.time));
  assert.deepEqual(times('hot'), ['0:00', '0:30', '1:00', '1:30']);
  assert.deepEqual(times('ice'), ['0:00', '0:40', '1:10', '1:40']);
});

test('1~100g 모든 0.1g 단위에서 합계가 정확하다', () => {
  for (const type of ['hot', 'ice']) {
    for (let t = 10; t <= 1000; t++) {
      const r = C.calculate(type, Number((t / 10).toFixed(1)));
      assert.equal(r.total, Math.floor((t * C.MODES[type].ratio) / 10));
      assert.equal(r.pours.reduce((s, p) => s + p.amount, 0), r.total);
      assert.ok(r.pours.every((p) => Number.isInteger(p.amount) && p.amount > 0));
    }
  }
});

test('원두량 입력 검사', () => {
  assert.equal(C.parseDose('12,5').value, 12.5);
  assert.equal(C.parseDose('15.').value, 15);
  for (const bad of ['', '0', '0.9', '100.1', '12.55', 'abc', '-5']) assert.ok(C.parseDose(bad).error, bad);
});

test('시간 입력', () => {
  assert.equal(C.parseTime('0:45'), 45);
  assert.equal(C.parseTime('45'), 45);
  assert.equal(C.parseTime('130'), 90);
  assert.equal(C.formatTime(C.parseTime('90')), '1:30');
  assert.equal(C.parseTime('abc'), null);
});

test('백업을 되살리고 같은 레시피는 바꾼다', () => {
  const a = C.cleanRecipe({ id: 'a', name: '가', pours: [{ time: 0, amount: 40 }] });
  const b = C.cleanRecipe({ id: 'b', name: '나' });
  const link = C.cleanLink({ id: 'l', name: '쇼핑몰', url: 'example.com' });
  const backup = C.readBackup(C.makeBackup([a, b], [link]));
  assert.deepEqual(backup, { recipes: [a, b], links: [link] });
  const restored = backup.recipes;
  const merged = C.mergeById([{ ...a, name: '바뀐 이름' }, { ...b, id: 'c' }], restored);
  assert.deepEqual(merged.map((r) => [r.id, r.name]), [['a', '가'], ['c', '나'], ['b', '나']]);
});

test('잘못된 백업은 거절한다', () => {
  assert.equal(C.readBackup('엉뚱한 글'), null);
  assert.equal(C.readBackup('{"recipes":[]}'), null);
  assert.deepEqual(C.readBackup('{"app":"my-coffee-guide","recipes":[null,{"name":""}]}'), { recipes: [], links: [] });
});

test('바로가기가 없던 예전 백업도 불러온다', () => {
  const old = C.readBackup('{"app":"my-coffee-guide","version":1,"recipes":[{"id":"a","name":"가"}]}');
  assert.equal(old.recipes[0].name, '가');
  assert.deepEqual(old.links, []);
});

test('바로가기 주소', () => {
  assert.equal(C.normalizeUrl(' example.com/a?b=1 '), 'https://example.com/a?b=1');
  assert.equal(C.normalizeUrl('http://example.com'), 'http://example.com/');
  assert.equal(C.normalizeUrl('example.com:8080'), 'https://example.com:8080/');
  assert.ok(C.normalizeUrl('커피.com'));
  for (const bad of ['', '커피', 'a b.com', 'javascript:alert(1)', 'https://', 'data:text/html,x', 'https://.com']) assert.equal(C.normalizeUrl(bad), null, bad);
  assert.equal(C.cleanLink({ name: '나쁨', url: 'javascript:alert(1)' }), null);
});

test('레시피 종류', () => {
  const type = (t) => C.cleanRecipe({ name: '가', type: t }).type;
  assert.deepEqual(['hot', 'ice', 'universal', '없는 종류', 'toString', undefined].map(type), ['hot', 'ice', 'universal', 'hot', 'hot', 'hot']);
});

test('백업을 다시 불러와도 쌓은 드립 기록은 남는다', () => {
  const log = (id, text) => ({ id, time: 1, text });
  const now = C.cleanRecipe({ id: 'a', name: '지금', logs: [log('1', '고친 기록'), log('2', '새 기록')] });
  const file = C.cleanRecipe({ id: 'a', name: '파일', logs: [log('1', '예전 기록'), log('3', '지웠던 기록')] });
  const [merged] = C.mergeRecipes([now], [file]);
  assert.equal(merged.name, '파일');
  assert.deepEqual(merged.logs.map((l) => l.text), ['고친 기록', '지웠던 기록', '새 기록']);
  assert.equal(C.mergeRecipes([now], [C.cleanRecipe({ id: 'a', name: '기록 없는 파일' })])[0].logs.length, 2);
  assert.deepEqual(C.cleanRecipe({ name: '예전 레시피' }).logs, []);
  assert.deepEqual(C.cleanRecipe({ name: '가', logs: [null, { text: '' }, { text: '때 없음' }] }).logs, []);
});

test('두 잔으로 나누기', () => {
  const r = { dose: 30, water: 270, server: 249 };
  assert.equal(C.cupAmount({ ...r, measured: null }), 105);
  assert.equal(C.cupAmount({ ...r, measured: 459 }), 105);
  assert.equal(C.cupAmount({ ...r, measured: 451 }), 101);
  assert.equal(C.cupAmount({ ...r, server: 300, measured: 451 }), 76);
  assert.equal(C.cupAmount({ ...r, measured: 249 }), null);
  assert.equal(C.cupAmount({ ...r, water: 60 }), null);
  assert.equal(C.cleanRecipe({ name: '예전 레시피' }).dilution, null);
});

test('지난번에 잰 커피 양', () => {
  const r = (coffee, dose = 30) => C.cleanRecipe({ id: 'a', name: '가', dose, water: 270, coffee });
  assert.equal(C.cleanRecipe({ name: '예전 레시피' }).coffee, null);
  assert.equal(r(0).coffee, null);
  assert.equal(C.readBackup(C.makeBackup([r(206)], [])).recipes[0].coffee, 206);
  assert.equal(C.keepCoffee(r(206), { dose: 30, water: 270 }), 206);
  assert.equal(C.keepCoffee(r(206), { dose: 20, water: 270 }), null);
  assert.equal(C.keepCoffee(null, { dose: 30, water: 270 }), null);
  assert.equal(C.mergeRecipes([r(206)], [r(200)])[0].coffee, 206);
  assert.equal(C.mergeRecipes([r(null)], [r(200)])[0].coffee, 200);
  assert.equal(C.mergeRecipes([r(206)], [r(130, 20)])[0].coffee, 130);
});
