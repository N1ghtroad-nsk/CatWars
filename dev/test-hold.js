/* Headless-проверка «оружия в лапах» (сидящий кот):
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки; render.js грузится —
   fakeCtx-Proxy переживёт вызовы canvas) и проверяет:
   - классификацию weaponHoldKind по ВСЕЙ таблице (tube/gun/radio/throw/null)
     и её устойчивость к JSON round-trip (таблица гостю от хоста);
   - _updateHold: посидел на месте — сел (sitT→1), пошёл — встал (→0), чужой
     ход/конец матча/сон/мыло/стан — не садится; замах windT едет за aim.power
     и тает; бросковый жест throwT/throwW ставит tryFire (у метательного) и
     НЕ ставит у трубы; тик живёт вне guard'а state==='playing';
   - гейт отрисовки _holdWeapon (активный кот: своей команды — выбор, врага —
     foeAim; без foeAim чужой ход даёт null) и зеркальный
     угол прицела _holdAimAngle (face=-1: π−a, кламп — ствол не смотрит сквозь
     тело и в грунт);
   - СМОК отрисовки: drawCat не падает ни на одном оружии таблицы (сидя,
     вставая, с замахом и броском, оба face);
   - протокол НЕ тронут: массив кота снапшота — по-прежнему 9 полей. */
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
  fakeCtx,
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
for (const f of ['util.js', 'weapons.js', 'terrain.js', 'game.js', 'fx.js', 'ai.js', 'crates.js', 'combat.js', 'render.js']) {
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

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.WI = {};
  for (const w of WEAPONS) WI[w.key] = WEAPONS.indexOf(w);
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600 };
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    const enemy = mkCat(1, 0, 3200, 584, g.teamAmmo[1]);
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = shooter;
    cats[CATS_PER_TEAM] = enemy;
    g.cats = cats;
    g.shooter = shooter; g.enemy = enemy;
    return g;
  };
`, ctx);

/* =====================================================================
   1. Классификация оружия (weaponHoldKind)
   ===================================================================== */
const KINDS = {
  tube: ['bazooka', 'fishgun', 'flak', 'arty'],
  gun: ['mg', 'flamer', 'railgun', 'shotgun', 'traumat'],
  radio: ['air', 'lava', 'meteor'],
  throwK: ['fish', 'yarn', 'milk', 'rock', 'pot', 'mouse', 'mint', 'mine', 'cluster',
    'valerian', 'balloon', 'cuke', 'bug', 'blackhole', 'nest', 'spring', 'soap',
    'boomerang', 'snow', 'molotov'],
  none: ['beam', 'pointer', 'zap', 'teleport', 'swap', 'dynamite', 'jetpack'],
};
/* Количество оружия НЕ хардкодим: после каждого нового оружия в таблице
   правки этого файла не нужны (грабля двустволки: 36-е оружие прошло мимо
   зашитых «35» — тест падал, пока не начали замечать). Проверка строже
   счётчика: каждый ключ таблицы лежит ровно в одном классе (нет пропусков
   и дублей). */
const NW = ev('WEAPONS.length');
const listedKeys = Object.values(KINDS).flat();
const tableKeys = ev('WEAPONS.map(w => w.key)');
t('в таблице ' + NW + ' оружия — все разложены по классам (без пропусков и дублей)',
  listedKeys.length === NW &&
  new Set(listedKeys).size === listedKeys.length &&
  tableKeys.every(k => listedKeys.includes(k)));
for (const [k, keys] of Object.entries(KINDS)) {
  const want = k === 'throwK' ? 'throw' : k === 'none' ? null : k;
  const bad = keys.filter(key => ev(`weaponHoldKind(WEAPONS[WI['${key}']])`) !== want);
  t('класс ' + String(want) + ': ' + keys.join(','), bad.length === 0);
}
t('классификация переживает JSON round-trip (таблица гостю)',
  ev(`WEAPONS.every(w => weaponHoldKind(JSON.parse(JSON.stringify(w))) === weaponHoldKind(w))`));

/* =====================================================================
   2. _updateHold: посадка, вставание, гейты
   ===================================================================== */
ev(`
  globalThis.h1 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.fish;
    for (let i = 0; i < 30; i++) g._updateHold(1 / 60);   // 0.5 с на месте
    const sit = g.shooter.sitT;
    // пошёл: +3 px за кадр = 180 px/с > HOLD_SPD
    for (let i = 0; i < 30; i++) { g.shooter.x += 3; g._updateHold(1 / 60); }
    const stand = g.shooter.sitT;
    return { sit, stand };
  })();
`);
const h1 = ev('h1');
t('стоял на месте — сел (sitT → 1)', Math.abs(h1.sit - 1) < 1e-6);
t('пошёл — встал (sitT → 0)', h1.stand === 0);

ev(`
  globalThis.h2 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.bazooka;
    // ЧУЖОЙ ход: в hotseat localTeam всегда равна turnTeam — берём режим host
    // (localTeam = 0), а ходим командой 1: ни свой, ни враг не садятся
    g.mode = 'host'; g.turnTeam = 1; g.turnIdx = 0;       // активный — враг (кот 1.0)
    for (let i = 0; i < 30; i++) g._updateHold(1 / 60);
    const enemySit = g.enemy.sitT, ownSit = g.shooter.sitT;
    // конец матча: все встают
    g.mode = 'hotseat'; g.turnTeam = 0; g.state = 'over';
    for (let i = 0; i < 30; i++) g._updateHold(1 / 60);
    const overSit = g.shooter.sitT;
    return { enemySit, ownSit, overSit };
  })();
`);
const h2 = ev('h2');
t('на чужом ходу (host) враг НЕ садится, свой тоже', h2.enemySit === 0 && h2.ownSit === 0);
t('после конца матча коты встают', h2.overSit === 0);

ev(`
  globalThis.h3 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.fish;
    const out = {};
    g.shooter.sleeping = true;  for (let i = 0; i < 30; i++) g._updateHold(1 / 60); out.sleep = g.shooter.sitT;
    g.shooter.sleeping = false; g.shooter.slipT = 0.3;    for (let i = 0; i < 30; i++) g._updateHold(1 / 60); out.slip = g.shooter.sitT;
    g.shooter.slipT = 0;        g.shooter.lockT = 0.3;    for (let i = 0; i < 30; i++) g._updateHold(1 / 60); out.lock = g.shooter.sitT;
    g.shooter.lockT = 0;
    // оружие без видимого вооружения (балка) — не садится
    g.selectedWeapon = WI.beam; for (let i = 0; i < 30; i++) g._updateHold(1 / 60); out.beam = g.shooter.sitT;
    return out;
  })();
`);
const h3 = ev('h3');
t('спящий/на мыле/в стане — не садится', h3.sleep === 0 && h3.slip === 0 && h3.lock === 0);
t('балка (kind null) — кот не садится', h3.beam === 0);

/* =====================================================================
   3. Замах (windT) и бросковый жест (throwT/throwW)
   ===================================================================== */
ev(`
  globalThis.h4 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.fish;
    g.phase = 'aim';
    g.aim.charging = true; g.aim.power = 60;
    for (let i = 0; i < 60; i++) g._updateHold(1 / 60);
    const wind = g.shooter.windT;
    // отпустил — замах тает
    g.aim.charging = false; g.aim.power = 0;
    for (let i = 0; i < 60; i++) g._updateHold(1 / 60);
    const windOff = g.shooter.windT;
    // НЕ метательное (базука) — windT не копится
    g.selectedWeapon = WI.bazooka;
    g.aim.charging = true; g.aim.power = 80;
    for (let i = 0; i < 60; i++) g._updateHold(1 / 60);
    const tubeWind = g.shooter.windT;
    return { wind, windOff, tubeWind };
  })();
`);
const h4 = ev('h4');
t('замах едет за aim.power (60 → ~0.6)', Math.abs(h4.wind - 0.6) < 0.02);
t('после отпуска замах тает', h4.windOff < 0.02);
t('у трубы (bazooka) windT не копится', h4.tubeWind === 0);

ev(`
  globalThis.h5 = (function () {
    const g = mkGame();
    // метательное (рыба): tryFire ставит бросковый жест
    g.selectedWeapon = WI.fish;
    const ok = g.tryFire(0, -0.7, 50, WI.fish);
    const th = { ok, throwT: g.shooter.throwT, throwW: g.shooter.throwW };
    for (let i = 0; i < 30; i++) g._updateHold(1 / 60);
    th.decayed = g.shooter.throwT;
    // труба (базука): жест НЕ ставится
    const g2 = mkGame();
    g2.selectedWeapon = WI.bazooka;
    g2.tryFire(0, -0.7, 50, WI.bazooka);
    th.tubeThrowT = g2.shooter.throwT;
    return th;
  })();
`);
const h5 = ev('h5');
t('tryFire метательным: throwT = THROW_T, throwW = сила/100',
  h5.ok === true && Math.abs(h5.throwT - ev('THROW_T')) < 1e-9 && Math.abs(h5.throwW - 0.5) < 1e-9);
t('бросковый жест тает', h5.decayed === 0);
t('tryFire трубой: броскового жеста нет', h5.tubeThrowT === 0);

/* =====================================================================
   4. Гейт отрисовки и зеркальный угол прицела
   ===================================================================== */
ev(`
  globalThis.h6 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.bazooka;
    const own = g._holdWeapon();
    g.mode = 'host'; g.turnTeam = 1;
    const theirs = g._holdWeapon();
    g.mode = 'hotseat'; g.turnTeam = 0; g.state = 'over';
    const over = g._holdWeapon();
    g.state = 'playing'; g.selectedWeapon = WI.beam;
    const beam = g._holdWeapon();
    return { own: own && { team: own.c.team, kind: own.kind, key: own.w.key }, theirs, over, beam };
  })();
`);
const h6 = ev('h6');
t('_holdWeapon: свой активный кот — {kind: tube}',
  h6.own && h6.own.team === 0 && h6.own.kind === 'tube' && h6.own.key === 'bazooka');
t('_holdWeapon: чужой ход / конец матча / балка — null',
  h6.theirs === null && h6.over === null && h6.beam === null);

const aimCases = ev(`
  globalThis.h7 = (function () {
    const g = mkGame();
    const out = [];
    const cases = [[1, -0.7, -0.7], [1, 2.5, HOLD_AIM_MAX], [-1, -(Math.PI - 0.7), -0.7], [-1, -0.7, HOLD_AIM_MIN], [1, -3.0, HOLD_AIM_MIN]];
    for (const [face, a, want] of cases) {
      g.shooter.face = face; g.aim.angle = a;
      out.push([g._holdAimAngle(g.shooter, a), want]);
    }
    return out;
  })();
`);
t('угол прицела: face=1 — как есть, с клампом',
  Math.abs(aimCases[0][0] - aimCases[0][1]) < 1e-9 && Math.abs(aimCases[1][0] - aimCases[1][1]) < 1e-9);
t('угол прицела: face=-1 — зеркало (π−a) с клампом',
  Math.abs(aimCases[2][0] - aimCases[2][1]) < 1e-6 && Math.abs(aimCases[3][0] - aimCases[3][1]) < 1e-9);
t('угол прицела: назад (−3.0 при face=1) — кламп снизу',
  Math.abs(aimCases[4][0] - aimCases[4][1]) < 1e-9);

/* =====================================================================
   5. СМОК отрисовки: drawCat не падает на каждом оружии
   ===================================================================== */
ev(`
  globalThis.h8 = (function () {
    const g = mkGame();
    let n = 0;
    for (let wi = 0; wi < WEAPONS.length; wi++) {
      g.selectedWeapon = wi;
      for (const sit of [0, 0.5, 1]) {
        g.shooter.sitT = sit;
        for (const face of [1, -1]) {
          g.shooter.face = face;
          g.aim.angle = -0.7; g.aim.charging = true; g.aim.power = 70;
          g.shooter.windT = 0.8; g.shooter.throwT = 0.1; g.shooter.throwW = 0.6;
          g.drawCat(fakeCtx, g.shooter);   // должен отрисоваться без исключений
          g.drawCat(fakeCtx, g.enemy);     // чужой кот — без оружия
          n += 2;
        }
      }
    }
    return n;
  })();
`);
t('смок: drawCat отрисовал ' + ev('h8') + ' поз (все оружия × посадки × face) без ошибок',
  ev('h8') === NW * 3 * 2 * 2);

/* =====================================================================
   6. Интеграция: полный update() тикает посадку (вызов вне playing-guard)
   ===================================================================== */
ev(`
  globalThis.h9 = (function () {
    const g = mkGame();
    g.selectedWeapon = WI.bazooka;
    for (let i = 0; i < 40; i++) g.update(1 / 60);
    const sit = g.shooter.sitT;
    // конец матча внутри update: кот встаёт сам (tick живёт вне guard'а)
    g.state = 'over';
    for (let i = 0; i < 40; i++) g.update(1 / 60);
    return { sit, over: g.shooter.sitT };
  })();
`);
const h9 = ev('h9');
t('интеграция: update() сажает стоящего кота', Math.abs(h9.sit - 1) < 1e-6);
t('интеграция: после конца матча встал', h9.over === 0);

/* =====================================================================
   7. Протокол НЕ тронут
   ===================================================================== */
t('снапшот: массив кота — 9 полей (sitT/windT/throwT по сети не едут)',
  ev(`mkGame().buildSnapshot().c[0].length === 9`));

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
