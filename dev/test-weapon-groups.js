/* Headless-проверка логических рядов дока и клавиш 1–8.
 * Грузит weapons.js и реальные функции weaponDockGroups/cycleWeaponGroup
 * из main.js в vm; DOM для проверки раскладки — лёгкая заглушка.
 * Достоверность: фичевые проверки зависят от WEAPON_GROUPS и новых функций
 * main.js; на HEAD без группировки они падают, а канонические индексы таблицы
 * отдельно не меняются. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

const root = path.join(__dirname, '..');
const mainSrc = fs.readFileSync(path.join(root, 'js/main.js'), 'utf8');
const cssSrc = fs.readFileSync(path.join(root, 'css/style.css'), 'utf8');
let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

const ctx = vm.createContext({ console });
for (const f of ['util.js', 'weapons.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}
// В game.js WEAPONS — let; для изолированного теста достаточно той же таблицы.
vm.runInContext('globalThis.WEAPONS = WEAPONS_DATA;', ctx);
const ev = expr => vm.runInContext(expr, ctx);
const weapons = ev('WEAPONS');
const byKey = key => weapons.findIndex(w => w.key === key);
const dockStart = mainSrc.indexOf('function weaponDockOrder()');
const dockEnd = mainSrc.indexOf('\nfunction buildWeaponDock()', dockStart);
const dockSrc = dockStart >= 0 && dockEnd > dockStart ? mainSrc.slice(dockStart, dockEnd) : '';
const hasDock = !!dockSrc && ev('typeof WEAPON_GROUPS !== "undefined"');
if (hasDock) vm.runInContext(dockSrc, ctx, { filename: 'main-weapon-groups.js' });

const expected = [
  ['launchers', ['bazooka', 'fishgun', 'arty']],
  ['grenades', ['fish', 'cluster', 'yarn', 'rock', 'pot']],
  ['smallarms', ['traumat', 'mg', 'shotgun', 'flamer', 'railgun']],
  ['mines', ['mine', 'spring', 'soap', 'molotov', 'dynamite']],
  ['exotic', ['mouse', 'bug', 'nest', 'boomerang', 'snow']],
  ['air', ['air', 'lava', 'zap', 'meteor']],
  ['mobility', ['beam', 'teleport', 'swap', 'milk']],
  ['behavior', ['cuke', 'valerian', 'blackhole', 'mint', 'pointer', 'balloon']],
];
const groups = hasDock ? ev('weaponDockGroups()') : [];
const actual = groups.map(g => [g.key, g.items.map(i => weapons[i].key)]);
t('восемь логических рядов с заданным составом', JSON.stringify(actual) === JSON.stringify(expected));
const flat = groups.reduce((a, g) => a.concat(g.items), []);
t('каждое из 37 оружий встречается ровно один раз',
  hasDock && flat.length === weapons.length && new Set(flat).size === weapons.length &&
  weapons.every((w, i) => flat.includes(i)));
t('ширина сетки — шесть колонок', hasDock && ev('weaponDockColumns(weaponDockGroups())') === 6);
t('выбранное оружие зелёное, супер-оружие золотое',
  /#wdock-cur\s*\{[^}]*border:\s*1px solid #70e39a/.test(cssSrc) &&
  /\.witem\.sel\s*\{[^}]*border-color:\s*#70e39a/.test(cssSrc) &&
  /\.witem\.golden\s*\{[^}]*border-color:\s*#ffd479/.test(cssSrc) &&
  /\.witem\.golden\.sel\s*\{[^}]*border-color:\s*#70e39a/.test(cssSrc));

const fixedKeys = ['traumat', 'mg', 'shotgun', 'flamer', 'railgun', 'fishgun', 'arty',
  'air', 'lava', 'zap', 'meteor', 'teleport', 'dynamite'];
t('fixedPow: весь ряд 3, рыбомёт/артобстрел, авиаудары, телепорт и динамит',
  fixedKeys.every(key => {
    const w = weapons[byKey(key)];
    return !!w && w.fixedPow === 1;
  }) && !weapons[byKey('bazooka')].fixedPow && !weapons[byKey('fish')].fixedPow);

// ---- Цикличность 1–8: реальная функция, не копия её логики ----
const inv = { ammo: weapons.map(() => 1) };
const game = {
  cats: [{}], selectedWeapon: byKey('fish'), dblLock: false,
  invCat: () => inv,
};
const messages = [];
ctx.game = game;
ctx.toast = msg => messages.push(msg);
ctx.selectWeapon = i => { game.selectedWeapon = i; };
function cycle(group, selected, ammo) {
  if (!hasDock) return -1;
  inv.ammo = ammo || weapons.map(() => 1);
  game.selectedWeapon = selected;
  ev('cycleWeaponGroup(' + group + ', 1)');
  return game.selectedWeapon;
}
const allAmmo = weapons.map(() => 1);
allAmmo[byKey('bazooka')] = Infinity;
t('1 из чужого ряда выбирает первую пушку ряда',
  cycle(0, byKey('fish'), allAmmo) === byKey('bazooka'));
t('повторное 1 листает к следующей пушке ряда',
  cycle(0, byKey('bazooka'), allAmmo) === byKey('fishgun'));
t('листание доходит до последней пушки ряда',
  cycle(0, byKey('fishgun'), allAmmo) === byKey('arty'));
t('листание зациклено на первой пушке',
  cycle(0, byKey('arty'), allAmmo) === byKey('bazooka'));
t('памяти последнего по ряду нет: из другого ряда снова первая',
  cycle(0, byKey('mine'), allAmmo) === byKey('bazooka'));
const limited = allAmmo.slice();
limited[byKey('fishgun')] = 0;
limited[byKey('arty')] = 0;
t('листание пропускает оружие с нулём зарядов',
  cycle(0, byKey('fish'), limited) === byKey('bazooka') &&
  cycle(0, byKey('bazooka'), limited) === byKey('bazooka'));
const emptyAmmo = weapons.map(() => 0);
messages.length = 0;
const beforeEmpty = game.selectedWeapon;
const emptyResult = cycle(0, byKey('fish'), emptyAmmo);
t('пустой ряд не меняет выбор и показывает только общий текст',
  emptyResult === byKey('fish') && messages.length === 1 &&
  !messages[0].includes('Гранатомёты'));

// ---- DOM-заглушка для реальных buildWeaponDock/refreshWeaponBtns ----
class FakeClassList {
  constructor(el) { this.el = el; }
  values() { return (this.el._className || '').split(/\s+/).filter(Boolean); }
  contains(name) { return this.values().includes(name); }
  toggle(name, force) {
    const values = this.values();
    const has = values.includes(name);
    const add = force === undefined ? !has : !!force;
    if (add && !has) values.push(name);
    if (!add && has) values.splice(values.indexOf(name), 1);
    this.el._className = values.join(' ');
    return add;
  }
}
class FakeEl {
  constructor(tag) {
    this.tagName = tag || 'div';
    this.children = [];
    this.dataset = {};
    this.style = { setProperty(k, v) { this[k] = v; } };
    this._className = '';
    this.classList = new FakeClassList(this);
    this.ct = { textContent: '' };
    this._innerHTML = '';
  }
  set className(v) { this._className = v; }
  get className() { return this._className; }
  set innerHTML(v) { this._innerHTML = v; if (v === '') this.children = []; }
  get innerHTML() { return this._innerHTML; }
  appendChild(child) { this.children.push(child); child.parentNode = this; return child; }
  addEventListener() {}
  setAttribute() {}
  querySelector(selector) { return selector === '.ct' ? this.ct : null; }
}
if (hasDock) {
  const buildStart = mainSrc.indexOf('function buildWeaponDock()');
  const buildEnd = mainSrc.indexOf('\nbuildWeaponDock();', buildStart);
  const refreshStart = mainSrc.indexOf('function refreshWeaponBtns()');
  const refreshEnd = mainSrc.indexOf('\n/* ---------- HUD', refreshStart);
  const buildSrc = buildStart >= 0 && buildEnd > buildStart ? mainSrc.slice(buildStart, buildEnd) : '';
  const refreshSrc = refreshStart >= 0 && refreshEnd > refreshStart ? mainSrc.slice(refreshStart, refreshEnd) : '';
  const elements = {};
  const el = id => elements[id] || (elements[id] = new FakeEl());
  ctx.document = { createElement: tag => new FakeEl(tag) };
  ctx.$ = el;
  ctx.wdockList = el('wdock-list');
  ctx.wdockButtons = [];
  ctx.wdockRows = [];
  ctx.wdockCols = 6;
  ctx.hideWeaponTip = () => {};
  ctx.showWeaponTip = () => {};
  ctx.iconHTML = () => '';
  ctx.updateBeamSpin = () => {};
  ctx.updateWeaponTip = () => {};
  ctx.tipIdx = -1;
  game.cats = [];
  game.selectedWeapon = byKey('bazooka');
  game.dblLock = false;
  if (buildSrc && refreshSrc) {
    vm.runInContext(buildSrc + '\n' + refreshSrc, ctx, { filename: 'main-dock-dom.js' });
    ev('buildWeaponDock(); refreshWeaponBtns();');
  }
  t('DOM содержит восемь рядов, цифры 1–8 и без названий групп',
    !!buildSrc && ctx.wdockRows.length === 8 &&
    ctx.wdockRows.every((row, i) => row.number.textContent === String(i + 1)) &&
    !/group\.name|keyHint/.test(buildSrc));
  const visibleEmpty = ctx.wdockRows.map(row =>
    row.placeholders.filter(ph => ph.style.display !== 'none').length);
  t('неполные ряды добиваются пустыми ячейками справа',
    JSON.stringify(visibleEmpty) === JSON.stringify([3, 1, 1, 1, 1, 3, 2, 0]));

  const noAmmo = weapons.map(() => 0);
  noAmmo[byKey('bazooka')] = Infinity;
  noAmmo[byKey('fish')] = Infinity;
  inv.ammo = noAmmo;
  game.cats = [{}];
  game.selectedWeapon = byKey('bazooka');
  ev('refreshWeaponBtns()');
  t('ряд без доступных стволов полностью скрыт',
    ctx.wdockRows[2].el.classList.contains('empty') &&
    ctx.wdockRows[2].el.style.display === 'none' &&
    ctx.wdockRows[2].placeholders.every(ph => ph.style.display === 'none'));
  t('при частичном расходе заглушки пересчитываются',
    ctx.wdockRows[0].placeholders.filter(ph => ph.style.display !== 'none').length === 5);
} else {
  t('DOM содержит восемь рядов, цифры 1–8 и без названий групп', false);
  t('неполные ряды добиваются пустыми ячейками справа', false);
  t('ряд без доступных стволов полностью скрыт', false);
  t('при частичном расходе заглушки пересчитываются', false);
}

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
