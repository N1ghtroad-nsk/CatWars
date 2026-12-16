/* Headless-проверка дельт заряда балки (placeBeam): бесконечные заряды НЕ
   едут по сети. Баг: placeBeam пушил дельту в снапшот БЕЗ guard'а Infinity
   (в tryFire такой guard есть) — в арсенале «Безлимитный» балка ∞, дельта
   Infinity после round-tripa провода (JSON: Infinity → null) записывалась
   applySnapshot'ом в пул наблюдателя как null, и балка исчезала из его дока
   на всю партию (условие refreshWeaponBtns/selectWeapon: ammo > 0).
   Проверки:
   - таблица/арсеналы: балка build, ammo 5 в таблице, ∞ в «Безлимитном»;
   - placeBeam с конечным зарядом: списание, дельта [кат, оружие, остаток],
     op 'beam', фаза flight, paintBeam вызван (регрессия — синк не сломан);
   - placeBeam с ∞ (unlim): заряд не тает, ДЕЛЬТЫ НЕТ, op 'beam' есть,
     фаза flight (сам фикс); повторные установки дельти не накапливают;
   - провод host→наблюдатель (JSON round-trip, конвенция протокола): пул
     наблюдателя остаётся ∞ (не null), балка видима в его лоce, op отрисован;
   - провод с конечным зарядом: дельта доезжает (регрессия);
   - регрессия конвенции: tryFire с ∞-базукой дельты не шлёт;
   - смоук: снапшот сериализуется и применяется без исключений.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-shotgun.js. */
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

// ---- глушим звук (конвенция отладки), но записываем тосты ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { toasts: [] };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.BEAM = WEAPONS.findIndex(w => w.build);
  globalThis.BAZ = WEAPONS.findIndex(w => w.bazooka);
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    /* установка балки: paintBeam записываем в __beams (гостю op 'beam'
       в applySnapshot тоже зовёт terrain.paintBeam) */
    g.__beams = [];
    g.terrain = {
      isSolid: () => false,
      groundY: () => null,
      surfaceY: () => 600,
      paintBeam: (x, y, ang) => { g.__beams.push([x, y, ang]); },
      explode: () => ({ removed: 0, floods: [] }),
    };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.turnCount = 0; g.crateWait = 999; // детерминизм passTurn (развозка не включается)
    return g;
  };
  /* стрелок 0.0 на 500 + враг далеко (beamBlocked не срабатывает: балка
     ставится в 2000); остальные слоты — мёртвые dummy (раскладка позиционная) */
  globalThis.mkScene = function (g) {
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    shooter.onGround = true;
    const enemy = mkCat(1, 0, 3200, 584, g.teamAmmo[1]);
    enemy.onGround = true;
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = shooter;
    cats[CATS_PER_TEAM] = enemy;
    g.cats = cats;
    return { shooter, enemy };
  };
`, ctx);

/* =====================================================================
   1. Таблица оружия и арсеналы — баг достижим
   ===================================================================== */
t('балка в таблице (флаг build, заряды 5)',
  ev(`BEAM >= 0 && WEAPONS[BEAM].build === 1 && WEAPONS[BEAM].ammo === 5`));
t('unlim: балка автоматически ∞ (флаг all)', ev(`arsenalAmmo('unlim')[BEAM] === Infinity`));

/* =====================================================================
   2. placeBeam с конечным зарядом: дельта уходит (регрессия синка)
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(); mkScene(g);
    const ok = g.placeBeam(2000, 590, 0);
    return {
      ok, ammo: g.teamAmmo[0][BEAM],
      am: JSON.parse(JSON.stringify(g.net.pendingAmmo)),
      ops: g.net.pendingOps.map(o => o[0]),
      phase: g.phase, painted: g.__beams.length,
    };
  })();
`);
const s2 = ev('e2');
t('placeBeam (конечный заряд): установка прошла, заряд 5 → 4', s2.ok === true && s2.ammo === 4);
t('placeBeam (конечный заряд): дельта [кат, оружие, остаток] в pendingAmmo',
  s2.am.length === 1 && s2.am[0][0] === 0 && s2.am[0][1] === ev('BEAM') && s2.am[0][2] === 4);
t('placeBeam: op beam + фаза flight + paintBeam вызван',
  s2.ops.indexOf('beam') >= 0 && s2.phase === 'flight' && s2.painted === 1);

/* =====================================================================
   3. placeBeam с ∞ (unlim) — сам фикс: дельты НЕТ
   ===================================================================== */
ev(`
  globalThis.e3 = (function () {
    const g = mkGame(); mkScene(g);
    g.teamAmmo[0][BEAM] = Infinity;
    const ok = g.placeBeam(2000, 590, 0);
    const first = { ok, ammo: g.teamAmmo[0][BEAM], am: g.net.pendingAmmo.length,
                    ops: g.net.pendingOps.length, phase: g.phase };
    /* повторные установки (фаза сбрасывается как после endTurnOnSettle):
       дельты не накапливаются */
    for (let i = 0; i < 3; i++) {
      g.phase = 'aim';
      g.placeBeam(2200 + i * 100, 590, 0);
    }
    return { first, amAfter: g.net.pendingAmmo.length, opsAfter: g.net.pendingOps.length,
             ammo: g.teamAmmo[0][BEAM] };
  })();
`);
const s3 = ev('e3');
t('placeBeam (∞): установка прошла, заряд остался Infinity', s3.first.ok === true && s3.first.ammo === Infinity);
t('placeBeam (∞): ДЕЛЬТЫ НЕТ (фикс — раньше тут была [кат, балка, Infinity])',
  s3.first.am === 0 && s3.amAfter === 0);
t('placeBeam (∞): op beam ставится, фаза flight — установка работает',
  s3.first.ops === 1 && s3.first.phase === 'flight' && s3.opsAfter === 4);

/* =====================================================================
   4. Провод host→наблюдатель (JSON round-trip): пул не ломается
   (баг: Infinity → null в applySnapshot, балка исчезала из дока на матч)
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const host = mkGame(); mkScene(host);
    host.teamAmmo[0][BEAM] = Infinity;
    host.placeBeam(2000, 590, 0);
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot())); // конвенция провода
    const guest = mkGame(); mkScene(guest);
    guest.teamAmmo[0][BEAM] = Infinity;   // гость наследует «Безлимитный» от хоста
    guest.applySnapshot(snap);
    const c = guest.cats[0];
    return {
      ammo: c.ammo[BEAM], isNull: c.ammo[BEAM] === null,
      dockVisible: c.ammo[BEAM] > 0,      // условие refreshWeaponBtns/selectWeapon
      painted: guest.__beams.length,      // op 'beam' отрисован наблюдателю
    };
  })();
`);
const s4 = ev('e4');
t('наблюдатель (unlim): пул остался Infinity, НЕ null (баг починен)',
  s4.ammo === Infinity && !s4.isNull);
t('наблюдатель (unlim): балка видима в его доке (ammo > 0)', s4.dockVisible === true);
t('наблюдатель: op beam применён (пиксели балки на карте гостя)', s4.painted === 1);

/* =====================================================================
   5. Провод с конечным зарядом: дельта доезжает (регрессия синка)
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const host = mkGame(); mkScene(host);
    host.placeBeam(2000, 590, 0);                       // 5 → 4, дельта [0, BEAM, 4]
    const snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
    const guest = mkGame(); mkScene(guest);
    guest.applySnapshot(snap);
    return { ammo: guest.cats[0].ammo[BEAM] };
  })();
`);
const s5 = ev('e5');
t('наблюдатель (конечный заряд): дельта синхронизирована (5 → 4)', s5.ammo === 4);

/* =====================================================================
   6. Регрессия конвенции: tryFire с ∞-базукой дельты не шлёт
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(); mkScene(g);
    g.teamAmmo[0][BAZ] = Infinity;
    const ok = g.tryFire(0, -0.6, 50, BAZ);
    return { ok, ammo: g.teamAmmo[0][BAZ], am: g.net.pendingAmmo.length };
  })();
`);
const s6 = ev('e6');
t('tryFire (∞-базука): конвенция прежняя — без дельт, заряд ∞',
  s6.ok === true && s6.ammo === Infinity && s6.am === 0);

/* =====================================================================
   7. Смоук: снапшот сериализуется и применяется без исключений
   ===================================================================== */
ev(`
  globalThis.e7 = (function () {
    let err = null;
    try {
      const g = mkGame(); mkScene(g);
      g.teamAmmo[0][BEAM] = Infinity;
      g.placeBeam(2000, 590, 0);
      const snap = JSON.parse(JSON.stringify(g.buildSnapshot()));
      const guest = mkGame(); mkScene(guest);
      guest.applySnapshot(snap);
      for (let f = 0; f < 30; f++) guest.updateGuest(1 / 60);
    } catch (e) { err = String(e); }
    return { err };
  })();
`);
const s7 = ev('e7');
t('смоук: placeBeam → снапшот → applySnapshot → 30 кадров updateGuest без ошибок',
  s7.err === null, s7.err === null ? '' : '— ' + s7.err);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
