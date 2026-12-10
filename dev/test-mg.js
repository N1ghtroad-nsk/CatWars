/* Headless-проверка мяу-пулемёта («прижат + ствол идёт за мышью»):
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) и проверяет:
   - таблицу: burst.turn (скорость доворота ствола) живёт в normalizeWeapons
     и в JSON round-trip (таблица гостю);
   - tryFire: очередь с owner/ownerIdx, фаза flight, отход, заряд;
   - ПРИЖАТИЕ: во время очереди кот не ходит и не прыгает (юнит: applyCatControl
     + интеграция: полный update), canMoveLocal закрыт; после очереди — ходит;
   - ствол: доворот за aim.angle (фолбэк без курсора) и за курсором
     (worldFromScreen), ограниченная скорость, кратчайшая дуга, мёртвая зона,
     точка вылета едет за котом; ящичная очередь (без owner) — среда: угол
     стоит и кота НЕ прижимает; мёртвый кот — без падений;
   - пули рождаются уже повёрнутым углом, с авторством;
   - смоук: очередь → отход → передача хода, без ошибок;
   - протокол: снапшот не тронут (очереди не сериализуются — пули едут
     обычными снарядами). */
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
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { toasts: [] };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.MI = WEAPONS.findIndex(w => w.key === 'mg');
  // worldFromScreen живёт в render.js (стенд его не грузит): заглушка трактует
  // aim.screen как МИРОВЫЕ координаты курсора — детерминированно для тестов
  Game.prototype.worldFromScreen = function (s) {
    return s ? { x: s.x, y: s.y } : null;
  };
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600 };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  /* пара «стрелок + враг»: коты на земле (groundY 600, r=15 → посадка y=584).
     Раскладка массива cats ПОЗИЦИОННАЯ (catAt(team, idx) = cats[team*3+idx]):
     пустые слоты — мёртвые dummy (физика их пропускает). Враг далеко (3200):
     пули пулемёта (≤1000 px) его не достают */
  globalThis.mkScene = function (g) {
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
    return { shooter, enemy };
  };
`, ctx);

const MI = ev('MI');
const MW = vm.runInContext('WEAPONS[MI]', ctx);

/* =====================================================================
   1. Таблица оружия
   ===================================================================== */
t('пулемёт в таблице (key/name/icon)', MW && MW.key === 'mg' && MW.name === 'Мяу-пулемёт' && MW.icon === '🔫');
t('burst: 20 пуль, темп 0.045, разброс 0.09', MW.burst.count === 20 && MW.burst.rate === 0.045 && MW.burst.spread === 0.09);
t('burst.turn — скорость доворота ствола (2.6 рад/с)', MW.burst.turn === 2.6);
t('burst.turn пережил JSON round-trip (таблица гостю)',
  ev(`JSON.parse(JSON.stringify(WEAPONS[MI].burst)).turn === 2.6`));

/* =====================================================================
   2. tryFire: очередь с авторством, фаза, отход, заряд
   ===================================================================== */
ev(`
  globalThis.f1 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const ok = g.tryFire(0, 0, 50, MI);
    const s = g.sprays[0];
    return { ok, n: g.sprays.length, owner: s.owner, ownerIdx: s.ownerIdx,
             angle: s.angle, left: s.left, phase: g.phase, retreat: g.retreatT,
             ammo: g.teamAmmo[0][MI], x: s.x, y: s.y };
  })();
`);
const f1 = ev('f1');
t('tryFire открыл очередь (1 шт., 20 пуль)', f1.ok && f1.n === 1 && f1.left === 20);
t('очередь помнит автора (owner/ownerIdx) — для MVP и прижатия', f1.owner === 0 && f1.ownerIdx === 0);
t('фаза flight + окно отхода открыто', f1.phase === 'flight' && f1.retreat === 3.0);
t('заряд списан (2 → 1)', f1.ammo === 1);
t('точка вылета — у кота (x, y−6)', f1.x === 500 && f1.y === 578);

/* =====================================================================
   3. Прижатие: во время очереди кот не ходит и не прыгает
   ===================================================================== */
// юнит: applyCatControl при активной очереди
ev(`
  globalThis.f2 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    const c = shooter;
    g.keyDir = 1; g.keyJump = true;
    g.applyCatControl(1 / 60);
    const r = { vx: c.vx, vy: c.vy, buf: c.jumpBufT, keyJump: g.keyJump,
                canMove: g.canMoveLocal(), phase: g.phase };
    // буфер прыжка, НАКОПЛЕННЫЙ до выстрела, при очереди гасится
    c.jumpBufT = 0.1; g.keyJump = false; g.keyDir = -1;
    g.applyCatControl(1 / 60);
    r.bufCleared = c.jumpBufT === 0;
    r.vxBack = c.vx;
    return r;
  })();
`);
const f2 = ev('f2');
t('прижат: vx не набрал (dir принудительно 0)', f2.vx === 0);
t('прижат: не прыгнул (vy = 0)', f2.vy === 0);
t('прижат: нажатие прыжка съедено (keyJump сброшен)', f2.keyJump === false);
t('прижат: буфер прыжка, накопленный до выстрела, погашен', f2.bufCleared);
t('прижат: canMoveLocal закрыт во время очереди', f2.canMove === false && f2.phase === 'flight');
t('прижат: обратное направление тоже не идёт (vx = 0)', f2.vxBack === 0);

// интеграция: полный update — кот стоит во время очереди и ходит после
ev(`
  globalThis.f3 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.keyDir = 1;
    let xHalf = null, xSprayEnd = null, sprayDone = false;
    for (let i = 0; i < 150; i++) {
      g.update(1 / 60);
      if (i === 29) xHalf = shooter.x;                       // t ≈ 0.5 с — очередь идёт
      if (!sprayDone && g.sprays.length === 0) {             // кадр после конца очереди
        sprayDone = true; xSprayEnd = shooter.x;
      }
    }
    for (let i = 0; i < 20; i++) g.update(1 / 60);           // отход: идём дальше
    return { xHalf, sprayDone, xSprayEnd, xEnd: shooter.x,
             retreat: g.retreatT, canMove: g.canMoveLocal() };
  })();
`);
const f3 = ev('f3');
t('интеграция: во время очереди кот СТОИТ (x ≈ 500 через 0.5 с)', Math.abs(f3.xHalf - 500) < 0.5);
t('интеграция: очередь кончилась сама (~0.9 с)', f3.sprayDone);
t('интеграция: конец очереди — кот всё ещё на месте', Math.abs(f3.xSprayEnd - 500) < 1.0);
t('интеграция: после очереди кот идёт (отход открыт)', f3.xEnd > 520 && f3.retreat > 0 && f3.canMove === true);

/* =====================================================================
   4. Ствол: доворот за мышью с ограниченной скоростью
   ===================================================================== */
// фолбэк (курсор не задавал aim.screen): цель — aim.angle
ev(`
  globalThis.f4 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);                 // ствол на 0 (вправо)
    g.aim.screen = null;                     // курсора нет — фолбэк на aim.angle
    g.aim.angle = -Math.PI / 2;              // цель — ВВЕРХ
    const s = g.sprays[0];
    const a0 = s.angle;
    g.updateSprays(0.1);                     // 0.1 с ≈ 0.26 рад — за один шаг не докрутит
    const a1 = s.angle;
    const step1 = a1 - a0;
    for (let i = 0; i < 60; i++) g.updateSprays(1 / 60);   // ещё 1 с — доводка завершится
    return { a0, a1, step1, aEnd: s.angle, turn: WEAPONS[MI].burst.turn };
  })();
`);
const f4 = ev('f4');
t('фолбэк: ствол крутится к aim.angle (вверх)', f4.a1 < f4.a0 && f4.aEnd < -1.5);
t('фолбэк: за 0.1 с довёрнут НЕ больше чем turn·dt (ограниченная скорость)',
  Math.abs(f4.step1) <= f4.turn * 0.1 + 1e-9);
t('фолбэк: за секунду ствол лёг на цель (−π/2)', Math.abs(f4.aEnd + Math.PI / 2) < 1e-6);

// кратчайшая дуга: цель за «спиной» (3.0 → −3.0 через π, а не через 0)
ev(`
  globalThis.f5 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.aim.screen = null;
    const s = g.sprays[0];
    s.angle = 3.0;                    // почти π
    g.aim.angle = -3.0;               // почти −π: кратко через π (+0.28), долго через 0 (−6.0)
    g.updateSprays(1 / 60);
    const after = s.angle;
    for (let i = 0; i < 240; i++) g.updateSprays(1 / 60);
    return { after, aEnd: s.angle };
  })();
`);
const f5 = ev('f5');
t('кратчайшая дуга: ствол пошёл ЧЕРЕЗ π (угол вырос), а не через 0', f5.after > 3.0);
t('кратчайшая дуга: довёрнут до −3.0 (через π — тот же угол, +2π)',
  Math.abs(f5.aEnd - (2 * Math.PI - 3.0)) < 1e-6);

// курсор: worldFromScreen(aim.screen) — цель от кота до «мировой точки» курсора
ev(`
  globalThis.f6 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    const s = g.sprays[0];
    // заглушка worldFromScreen: aim.screen = мировая точка курсора.
    // Курсор на 45° вверх-вправо от кота (500, 578)
    g.aim.screen = { x: shooter.x + 200, y: shooter.y - 6 - 200 };
    g.updateSprays(0.2);              // 0.52 рад — до −π/4 (0.785) за один шаг не доходит
    const a1 = s.angle;
    for (let i = 0; i < 120; i++) g.updateSprays(1 / 60);
    const aEnd = s.angle;
    // мёртвая зона: курсор впритык к коту (≤6 px) — цель = СОХРАНЁННЫЙ aim.angle
    // (pointermove в main.js его при близком курсоре не меняет), ствол не дёргается
    g.aim.angle = s.angle;
    g.aim.screen = { x: shooter.x + 2, y: shooter.y - 6 };
    const aBefore = s.angle;
    g.updateSprays(1 / 60);
    return { a1, aEnd, dead: s.angle === aBefore };
  })();
`);
const f6 = ev('f6');
t('курсор: ствол довёрнут к −π/4 (45° вверх)', f6.a1 < 0 && Math.abs(f6.aEnd + Math.PI / 4) < 1e-6);
t('курсор в мёртвой зоне (≤6 px) — угол не дёрнулся', f6.dead === true);

// точка вылета едет за котом (физика сдвинула кота — пули из новых лап)
ev(`
  globalThis.f7 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    const s = g.sprays[0];
    shooter.x += 100; shooter.y -= 40;      // «откинуло» кота физикой
    g.updateSprays(1 / 60);
    return { sx: s.x, sy: s.y, cx: shooter.x, cy: shooter.y };
  })();
`);
const f7 = ev('f7');
t('точка вылета следует за котом (x, y−6)', f7.sx === f7.cx && f7.sy === f7.cy - 6);

// ящичная очередь (без owner, как мимик в crates.js) — среда: угол стоит,
// кота НЕ прижимает (даже в фазе отхода)
ev(`
  globalThis.f8 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    // отход после ДРУГОГО оружия (очереди от кота нет) + ящичная очередь мимика
    g.phase = 'flight'; g.retreatT = 2.0;
    g.sprays.push({ left: 10, t: 0, w: MI, x: 500, y: 500, angle: 0.5 });
    g.aim.screen = { x: 2000, y: 578 };     // курсор далеко — ящичную очередь НЕ ведёт
    g.updateSprays(1 / 60);
    const s = g.sprays[0];
    const angleKept = s.angle === 0.5 && s.x === 500;
    g.keyDir = 1;
    g.applyCatControl(1 / 60);
    const walked = shooter.vx > 0;
    g.keyDir = 0;
    return { angleKept, walked, canMove: g.canMoveLocal() };
  })();
`);
const f8 = ev('f8');
t('ящичная очередь: угол и точка вылета НЕ следуют за курсором', f8.angleKept);
t('ящичная очередь: кота НЕ прижимает (ходит, canMoveLocal открыт)', f8.walked && f8.canMove === true);

// мёртвый кот: очередь не падает и продолжает стрелять с последнего угла
ev(`
  globalThis.f9 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.aim.screen = { x: 500, y: 100 };      // цель — вверх
    shooter.alive = false;                  // стрелок погиб посреди очереди
    let err = null;
    try {
      for (let i = 0; i < 30; i++) g.updateSprays(1 / 60);
    } catch (e) { err = String(e); }
    const s = g.sprays[0];
    return { err, angle: s ? s.angle : null, x: s ? s.x : null, bullets: g.projectiles.length };
  })();
`);
const f9 = ev('f9');
t('мёртвый кот: очередь не падает', f9.err === null);
t('мёртвый кот: угол и точка вылета заморожены (0, x=500)', f9.angle === 0 && f9.x === 500);
t('мёртвый кот: очередь всё ещё стреляет (пули рождаются)', f9.bullets > 0);

/* =====================================================================
   5. Пули: рождаются повёрнутым углом, с авторством
   ===================================================================== */
ev(`
  globalThis.f10 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.aim.screen = null;
    g.aim.angle = -Math.PI / 2;             // доводка вверх
    for (let i = 0; i < 24; i++) g.updateSprays(1 / 60);   // ~8 пуль, ствол уже вверх
    const ps = g.projectiles;
    const first = ps[0], last = ps[ps.length - 1];
    return {
      n: ps.length,
      kind: last.kind, owner: last.owner, ownerIdx: last.ownerIdx,
      firstVy: first.vy, lastVy: last.vy, firstVx: first.vx,
    };
  })();
`);
const f10 = ev('f10');
t('пули рождаются kind bullet с авторством (owner/ownerIdx)',
  f10.n > 3 && f10.kind === 'bullet' && f10.owner === 0 && f10.ownerIdx === 0);
t('первая пуля — по углу выстрела (почти горизонталь, vx вперёд)',
  Math.abs(f10.firstVy) < 200 && f10.firstVx > 800);
t('поздние пули — уже повёрнуты вверх (vy заметно отрицателен)', f10.lastVy < -300);

/* =====================================================================
   6. Смоук: очередь → отход → передача хода (полный update)
   ===================================================================== */
ev(`
  globalThis.f11 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.aim.screen = { x: shooter.x + 300, y: shooter.y - 300 }; // ствол ведёт курсор
    g.crateWait = 999;                    // развозка не должна мешать смоку хода
    let err = null, frames = 0;
    try {
      // до 6 с кадров: очередь (0.9) → отход (3.0) → settle (0.85) → passTurn
      while (frames < 360 && g.turnTeam === 0) { g.update(1 / 60); frames++; }
    } catch (e) { err = String(e); }
    return { err, frames, turn: g.turnTeam, phase: g.phase, sprays: g.sprays.length };
  })();
`);
const f11 = ev('f11');
t('смоук: 6 с симуляции без ошибок', f11.err === null);
t('смоук: ход перешёл команде 1 после очереди и отхода', f11.turn === 1 && f11.sprays === 0);

/* =====================================================================
   7. Протокол: снапшот не тронут (очереди не сериализуются)
   ===================================================================== */
ev(`
  globalThis.f12 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, MI);
    g.updateSprays(0.1);
    let err = null, snap = null;
    try { snap = JSON.stringify(g.buildSnapshot()); } catch (e) { err = String(e); }
    return { err, hasSprays: snap ? snap.indexOf('sprays') >= 0 : null,
             hasBullets: snap ? snap.indexOf('"p":[') >= 0 : null };
  })();
`);
const f12 = ev('f12');
t('снапшот строится с активной очередью без ошибок', f12.err === null);
t('очереди в снапшоте НЕТ — пули едут обычными снарядами (протокол не тронут)',
  f12.hasSprays === false && f12.hasBullets === true);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
