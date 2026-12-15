/* Headless-проверка стартовых арсеналов: грузит js/util.js + weapons.js +
   terrain.js + game.js (+ расширения) в vm (DOM-заглушки) и проверяет:
   - карту ARSENALS: четыре ключа min/std/rich/unlim, валидация гостя
     (ARSENALS[m.ar]) принимает новый ключ;
   - arsenalAmmo (game.js): 'unlim' — ВЕСЬ пул Infinity (секреты включительно,
     новое оружие автоматически), 'rich' — секреты arty/railgun в нули (убраны
     из «Богатого»), остальное из таблицы; 'min'/'std' не изменились;
   - non-mutation: w.ammo таблицы НЕ мутируется вызовами arsenalAmmo,
     результат — свежая копия (порт ящиков _rollCrateWeapon катается из
     таблицы);
   - незнакомый ключ — дефолт из таблицы (защита);
   - проводка: startMatch берёт заряды через arsenalAmmo(this.arsenal).
   Дока (refreshWeaponBtns прячет 0-зарядное) и пасхалка «Золотой след»
   (guard game.arsenal !== 'unlim' в updateHUD) — browser-only, main.js
   в vm не грузится. Каждый многооперационный eval — в IIFE: top-level const
   в vm разделяет глобальную лексическую область между вызовами. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

// ---- DOM-заглушки ----
const fakeCtx = new Proxy({}, {
  get(t, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (p === 'canvas') return { width: 1280, height: 720 };
    if (typeof p === 'string' && !(p in t)) return () => {};
    return t[p];
  },
  set(t, p, v) { t[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };
const ctx = vm.createContext({
  console,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => fakeCanvas,
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
});
const root = path.join(__dirname, '..');
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js']) {
  vm.runInContext(fs.readFileSync(path.join(root, 'js', f), 'utf8'), ctx, { filename: f });
}

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}
const ev = (expr) => vm.runInContext(expr, ctx);

// ---- глушим звук (конвенция отладки) ----
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);

/* =====================================================================
   1. Карта ARSENALS
   ===================================================================== */
t('четыре арсенала: min/std/rich/unlim (валидация гостя ARSENALS[m.ar] принимает новый ключ)',
  ev(`['min', 'std', 'rich', 'unlim'].every(k => !!ARSENALS[k]) &&
      (ARSENALS['unlim'] ? 'unlim' : 'rich') === 'unlim'`));
t('unlim — особый ключ: флаг all === true; у rich/std/min флага нет',
  ev(`ARSENALS.unlim.all === true && !ARSENALS.rich.all && !ARSENALS.std.all && !ARSENALS.min.all`));

/* =====================================================================
   2. arsenalAmmo: «Безлимитный»
   ===================================================================== */
t('arsenalAmmo — top-level функция game.js (видна всем классическим скриптам)',
  ev(`typeof arsenalAmmo === 'function'`));
t('unlim: ВЕСЬ пул Infinity (длина = числу орудий)', ev(`(() => {
  const a = arsenalAmmo('unlim');
  return a.length === WEAPONS.length && a.every(x => x === Infinity);
})()`));
t('unlim: секреты (котаклизм/артобстрел/рейлган) тоже ∞', ev(`(() => {
  const a = arsenalAmmo('unlim');
  const wi = k => WEAPONS.findIndex(w => w.key === k);
  return a[wi('meteor')] === Infinity && a[wi('arty')] === Infinity && a[wi('railgun')] === Infinity;
})()`));
t('unlim: базовое оружие (базука/рыба) не сломано — ∞', ev(`(() => {
  const a = arsenalAmmo('unlim');
  return a[WEAPONS.findIndex(w => w.key === 'bazooka')] === Infinity &&
         a[WEAPONS.findIndex(w => w.key === 'fish')] === Infinity;
})()`));
t('unlim: новое оружие в WEAPONS_DATA автоматически ∞ (ключи не перечислены — флаг all)',
  ev(`WEAPONS.every((w, i) => arsenalAmmo('unlim')[i] === Infinity)`));

/* =====================================================================
   3. arsenalAmmo: «Богатый» — секреты убраны
   ===================================================================== */
t('rich: артобстрел и рейлган — 0 (убраны из «Богатого» по просьбе владельца)', ev(`(() => {
  const a = arsenalAmmo('rich');
  const wi = k => WEAPONS.findIndex(w => w.key === k);
  return a[wi('arty')] === 0 && a[wi('railgun')] === 0;
})()`));
t('rich: остальное — как в таблице WEAPONS_DATA (котаклизм 0 из таблицы, коктейль 3, балка 5)', ev(`(() => {
  const a = arsenalAmmo('rich');
  const wi = k => WEAPONS.findIndex(w => w.key === k);
  return a[wi('meteor')] === WEAPONS[wi('meteor')].ammo &&
         a[wi('molotov')] === 3 && a[wi('beam')] === 5 &&
         WEAPONS.every((w, i) => (w.key === 'arty' || w.key === 'railgun') ? a[i] === 0 : a[i] === w.ammo);
})()`));
t('rich: карта ARSENALS.rich содержит ровно arty/railgun в нули',
  ev(`Object.keys(ARSENALS.rich).sort().join(',') === 'arty,railgun' &&
      ARSENALS.rich.arty === 0 && ARSENALS.rich.railgun === 0`));

/* =====================================================================
   4. arsenalAmmo: «Минимальный»/«Стандартный» — регрессия
   ===================================================================== */
t('min: молоко и пулемёт по одному, остальное конечное 0, секреты 0', ev(`(() => {
  const a = arsenalAmmo('min');
  const wi = k => WEAPONS.findIndex(w => w.key === k);
  return a[wi('milk')] === 1 && a[wi('mg')] === 1 && a[wi('yarn')] === 0 &&
         a[wi('arty')] === 0 && a[wi('railgun')] === 0 && a[wi('meteor')] === 0;
})()`));
t('std: регрессия карты (клубок 3, мина 1, dynamite 1, секреты 0)', ev(`(() => {
  const a = arsenalAmmo('std');
  const wi = k => WEAPONS.findIndex(w => w.key === k);
  return a[wi('yarn')] === 3 && a[wi('mine')] === 1 && a[wi('dynamite')] === 1 &&
         a[wi('arty')] === 0 && a[wi('railgun')] === 0;
})()`));

/* =====================================================================
   5. Таблица не мутируется; результат — свежая копия
   ===================================================================== */
t('w.ammo таблицы НЕ мутируется ни одним вызовом arsenalAmmo', ev(`(() => {
  const snap = WEAPONS.map(w => (w.ammo === Infinity ? 'I' : w.ammo)).join(',');
  for (const k of ['min', 'std', 'rich', 'unlim', 'nope']) arsenalAmmo(k);
  return WEAPONS.map(w => (w.ammo === Infinity ? 'I' : w.ammo)).join(',') === snap;
})()`));
t('результат — копия: правка пула не течёт в таблицу (порт ящиков цел)', ev(`(() => {
  const a = arsenalAmmo('rich');
  a[0] = 42; a[1] = -7;
  return WEAPONS[0].ammo === Infinity && WEAPONS[1].ammo > 0;
})()`));
t('незнакомый ключ — дефолт из таблицы (защита: ARSENALS[key] || {})', ev(`(() => {
  const a = arsenalAmmo('nope');
  return WEAPONS.every((w, i) => a[i] === w.ammo);
})()`));

/* =====================================================================
   6. Проводка startMatch
   ===================================================================== */
t('startMatch берёт стартовые заряды через arsenalAmmo(this.arsenal)',
  fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8').includes('arsenalAmmo(this.arsenal)'));
t('в startMatch не осталось старого инлайн-перебора ARSENALS (арсенал — только через хелпер)',
  !/ARSENALS\[this\.arsenal\]/.test(fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8')));

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
