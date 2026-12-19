/* Headless-проверка передержки осколков кластерной рыбки (CLUSTER_GRACE):
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) и проверяет:
   - константа CLUSTER_GRACE = 0.5; осколки рождаются с grace = CLUSTER_GRACE;
   - НОСИТЕЛЬ ВЗРЫВАЕТСЯ при ударе (свой radius/dmg из таблицы) И делится на
     3 осколка — и об кота, и без кота (grunt/ящик через crateBoom);
   - БАГ-СЦЕНАРИЙ: кластерная рыбка бьётся прямо в кота — кот получает РОВНО
     ОДИН взрыв носителя (не тройную детонацию осколков в первый же кадр);
     осколки рождены ВНИТРИ хитбокса кота, но первые ~0.5 с НЕ детонируют об
     него: проходят сквозь, живы и летят, потом детонируют как обычно;
   - юнит: осколок с grace, зависший в хитбоксе кота, проходит сквозь него;
     когда grace истёк — детонирует (урон + откидка);
   - юнит: осколок БЕЗ grace (пересборка снапшотом у наблюдателя — конвенция
     «нет grace = истёк») — детонирует в первый же кадр;
   - регрессия: обычное оружие (базука, без grace) детонирует о кота как раньше;
   - протокол: grace в снапшот НЕ едет (массив снаряда — 9 полей);
   - смоук: 120 кадров обновления с осколками в полёте — без ошибок. */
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
  globalThis.CI = WEAPONS.findIndex(w => w.key === 'cluster');
  globalThis.BAZ_WI = WEAPONS.findIndex(w => w.key === 'bazooka');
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
    // плоская земля (groundY 600, isSolid ниже 600 — осколки детонируют о грунт),
    // без препятствий; вода не нужна; explode — заглушка кратера ({removed, floods} для _floodFx)
    g.terrain = { isSolid: (x, y) => y >= 600, groundY: () => 600, surfaceY: () => 600, explode: () => ({ removed: 0, floods: [] }) };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0; // детерминизм: без ветра осколки летят строго по расчёту
    return g;
  };
  /* пара «стрелок + враг» (как в test-mg): коты на земле (groundY 600, r=15 →
     посадка y=584). Раскладка массива cats ПОЗИЦИОННАЯ: пустые слоты — мёртвые
     dummy (физика их пропускает). */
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
  /* осколок кластера (то, что рождает impactProjectile) */
  globalThis.mkFrag = (x, y, extra) => Object.assign({
    kind: 'cluster', w: CI, small: 1, x: x, y: y,
    vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0,
  }, extra || {});
`, ctx);

/* =====================================================================
   1. Константа, взрыв носителя и рождение осколков
   ===================================================================== */
ev(`
  globalThis.f1 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    const hp0 = shooter.hp;
    // родитель-кластер бьётся ПРЯМО В КОТА: impactProjectile ВЗРЫВАЕТ его
    // (свой radius/dmg) и делит в точке удара на осколки — те рождаются
    // внутри хитбокса кота
    const p = { kind: 'cluster', w: CI, x: shooter.x, y: shooter.y, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 };
    g.impactProjectile(p, shooter);
    const frags = g.projectiles.slice();
    return {
      hp0, hp: shooter.hp, craters, n: frags.length,
      allSmall: frags.every(q => q.small === 1),
      allGrace: frags.every(q => q.grace === CLUSTER_GRACE),
      grace: CLUSTER_GRACE,
      nearCat: frags.every(q => Math.hypot(q.x - shooter.x, q.y - shooter.y) < shooter.r + 8),
    };
  })();
`);
const f1 = ev('f1');
t('CLUSTER_GRACE = 0.5 с', f1.grace === 0.5);
t('носитель ВЗРЫВАЕТСЯ при ударе (кратер + урон 26 в упор)', f1.craters === 1 && f1.hp === f1.hp0 - 26);
t('дробление: 3 осколка, все small', f1.n === 3 && f1.allSmall);
t('осколки рождаются С grace = CLUSTER_GRACE', f1.allGrace);
t('осколки рождаются ВНУТРИ хитбокса кота (собственно баг)', f1.nearCat);

/* =====================================================================
   2. Баг-сценарий: бросок точно в кота — РОВНО ОДИН взрыв (носителя),
       осколки первые ~0.5 с проходят сквозь кота и не добавляет детонаций
   ===================================================================== */
ev(`
  globalThis.f2 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    const hp0 = shooter.hp;
    // носитель в точке кота, ст=0: первый же подшаг — прямое попадание →
    // взрыв носителя + рождение осколков
    g.projectiles.push({ kind: 'cluster', w: CI, x: shooter.x, y: shooter.y, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 });
    g.updateProjectiles(1 / 60); // кадр 1: носитель взорвался, родились осколки
    const born = g.projectiles.length;
    const bornGrace = g.projectiles.every(q => q.grace > 0);
    // ещё 19 кадров (итого ~0.33 с): grace не истёк (0.5 − 20/60 ≈ 0.17),
    // даже самый медленный осколок не успевает достать грунт (y≥600 — с 0.45 с)
    for (let i = 0; i < 19; i++) g.updateProjectiles(1 / 60);
    const cratersDuring = craters;
    const hpDuring = shooter.hp;
    const alive = g.projectiles.length;
    const graceLeft = Math.min.apply(null, g.projectiles.map(q => q.grace));
    // ещё 100 кадров (~1.7 с): осколки детонируют (о грунт или догрели кота)
    for (let i = 0; i < 100; i++) g.updateProjectiles(1 / 60);
    return {
      hp0, hpDuring, born, bornGrace, cratersDuring, cratersAfter: craters,
      alive, graceLeft,
    };
  })();
`);
const f2 = ev('f2');
t('баг-сценарий: носитель распался на 3 осколка', f2.born === 3);
t('осколки рождаются с grace', f2.bornGrace);
t('фикс: кот получает РОВНО ОДИН взрыв носителя за ~0.33 с (осколки не детонируют об него)',
  f2.hpDuring === f2.hp0 - 26 && f2.cratersDuring === 1);
t('осколки живы, grace ещё не истёк через 0.33 с', f2.alive === 3 && f2.graceLeft > 0);
t('осколки НЕ всесмертельны: после grace детонируют (кратеры > 1)', f2.cratersAfter >= 2);

/* =====================================================================
   3. Юнит: grace защищает даже осколок, зависший в хитбоксе;
      когда истёк — детонирует
   ===================================================================== */
ev(`
  globalThis.f3 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const hp0 = shooter.hp;
    // осколок с vy=-225 возвращается на высоту кота к t=0.5с (гравитация 900):
    // всё время, пока grace активен, он внутри хитбокса
    g.projectiles.push(mkFrag(shooter.x, shooter.y, { vy: -225, grace: CLUSTER_GRACE }));
    let hpDuringGrace = hp0, aliveDuring = 1;
    for (let i = 0; i < 25; i++) { // 25 frames: grace 0.5 − 25/60 > 0
      g.updateProjectiles(1 / 60);
      if (shooter.hp < hp0 || g.projectiles.length === 0) { hpDuringGrace = shooter.hp; aliveDuring = g.projectiles.length; break; }
    }
    let frames = 25, err = null;
    try {
      while (frames < 60 && g.projectiles.length > 0) { g.updateProjectiles(1 / 60); frames++; }
    } catch (e) { err = String(e); }
    return { hp0, hpDuringGrace, aliveDuring, hpAfter: shooter.hp, gone: g.projectiles.length === 0, frames, err };
  })();
`);
const f3 = ev('f3');
t('юнит: осколок внутри хитбокса с grace не детонирует 25 кадров', f3.hpDuringGrace === f3.hp0 && f3.aliveDuring === 1);
t('юнит: когда grace истёк — осколок детонирует (урон)', f3.err === null && f3.gone && f3.hpAfter < f3.hp0);
t('юнит: детонация сразу после истечения grace (~0.5 с, не позже)', f3.frames <= 40);

/* =====================================================================
   4. Юнит: нет grace (пересборка снапшотом) — детонирует сразу
   ===================================================================== */
ev(`
  globalThis.f4 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const hp0 = shooter.hp;
    // конвенция «нет grace = истёк» (undefined > 0 → false): осколок
    // рождается без поля — как при пересборке снапшотом
    g.projectiles.push(mkFrag(shooter.x, shooter.y, {}));
    g.updateProjectiles(1 / 60);
    return { hp0, hp: shooter.hp, gone: g.projectiles.length === 0 };
  })();
`);
const f4 = ev('f4');
t('юнит: осколок без grace детонирует о кота в первый же кадр', f4.hp < f4.hp0 && f4.gone);

/* =====================================================================
   5. Наземный сценарий: взрыв у лап кота — осколки рождаются
      рядом; носитель ЖЕ взорвался своим радиусом/уроном (см. проверки ниже)
   ===================================================================== */
ev(`
  globalThis.f5 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    const hp0 = shooter.hp;
    // родитель бьётся о грунт у лап кота (groundY 600): взрыв носителя в
    // 16 px от центра кота (d=16, reach=55 → урон round(26·0.84)=22);
    // осколки рождаются на y=594 — внутри хитбокса кота
    const p = { kind: 'cluster', w: CI, x: shooter.x, y: 600, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 };
    g.impactProjectile(p, null);
    const born = g.projectiles.length;
    for (let i = 0; i < 10; i++) g.updateProjectiles(1 / 60); // 0.17 с: grace цел
    const cratersDuring = craters, hpDuring = shooter.hp;
    for (let i = 0; i < 100; i++) g.updateProjectiles(1 / 60);
    return { hp0, born, hpDuring, cratersDuring, cratersAfter: craters };
  })();
`);
const f5 = ev('f5');
t('наземный сценарий: 3 осколка рождены у лап кота', f5.born === 3);
t('наземный сценарий: носитель взорвался у лап (урон 22), осколки за 0.17 с НЕ добавили взрывов',
  f5.hpDuring === f5.hp0 - 22 && f5.cratersDuring === 1);
t('наземный сценарий: после grace осколки детонируют', f5.cratersAfter >= 2);

/* =====================================================================
   6. Регрессия: обычное оружие (без grace) детонирует о котов как раньше
   ===================================================================== */
ev(`
  globalThis.f6 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const hp0 = shooter.hp;
    g.projectiles.push({ kind: 'bazooka', w: BAZ_WI, x: shooter.x, y: shooter.y, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 });
    g.updateProjectiles(1 / 60);
    return { hp0, hp: shooter.hp, gone: g.projectiles.length === 0 };
  })();
`);
const f6 = ev('f6');
t('регрессия: базука детонирует о кота как раньше (нет grace — нет защиты)', f6.hp < f6.hp0 && f6.gone);

/* =====================================================================
   7. Протокол: grace в снапшот НЕ входит
   ===================================================================== */
ev(`
  globalThis.f7 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.projectiles.push(mkFrag(shooter.x, shooter.y, { grace: CLUSTER_GRACE }));
    const snap = g.buildSnapshot();
    return { n: snap.p.length, widths: snap.p.map(a => a.length), json: JSON.stringify(snap).indexOf('grace') >= 0 };
  })();
`);
const f7 = ev('f7');
t('протокол: снапшот везёт осколки (9 базовых полей + ownerIdx)', f7.n === 1 && f7.widths.every(w => w === 10));
t('протокол: grace не протекает в снапшот', f7.json === false);

/* =====================================================================
   8. Смоук: 120 кадров update с осколками в полёте — без ошибок
   ===================================================================== */
ev(`
  globalThis.f8 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.projectiles.push({ kind: 'cluster', w: CI, x: shooter.x, y: shooter.y - 200, vx: 120, vy: -80, fuse: 0, owner: 0, t: 0, st: 0 });
    g.crateWait = 999;
    let err = null;
    try {
      for (let i = 0; i < 120; i++) g.update(1 / 60);
    } catch (e) { err = String(e); }
    return { err, state: g.state };
  })();
`);
const f8 = ev('f8');
t('смоук: 120 кадров без ошибок' + (f8.err ? ' — ' + f8.err : ''), f8.err === null);

/* =====================================================================
   9. Носитель взрывается и БЕЗ кота (грунт вдали от котов)
   ===================================================================== */
ev(`
  globalThis.f9 = (function () {
    const g = mkGame();
    const { shooter, enemy } = mkScene(g);
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    const hp0s = shooter.hp, hp0e = enemy.hp;
    // носитель бьётся о грунт вдали от котов (x=1500): взрыв всё равно
    // происходит + деление на осколки
    g.impactProjectile({ kind: 'cluster', w: CI, x: 1500, y: 600, vx: 0, vy: 0, fuse: 0, owner: 0, t: 0, st: 0 }, null);
    const frags = g.projectiles.slice();
    return {
      craters, n: frags.length,
      allGrace: frags.every(q => q.grace === CLUSTER_GRACE),
      hpSame: shooter.hp === hp0s && enemy.hp === hp0e,
    };
  })();
`);
const f9 = ev('f9');
t('носитель взрывается и без кота (кратер есть, коты целы)', f9.craters === 1 && f9.hpSame);
t('носитель без кота всё равно делится на 3 осколка с grace', f9.n === 3 && f9.allGrace);

/* =====================================================================
   10. Ящик с кластером: crateBoom → impactProjectile (синтетический
       снаряд без small) — носитель взрывается и делится
   ===================================================================== */
ev(`
  globalThis.f10 = (function () {
    const g = mkGame();
    mkScene(g);
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    g.crates = [{ x: 1500, y: 560, w: CI, landed: true }];
    g.crateBoom(0);
    const frags = g.projectiles.slice();
    return {
      craters, n: frags.length,
      allSmall: frags.every(q => q.small === 1),
      allGrace: frags.every(q => q.grace === CLUSTER_GRACE),
    };
  })();
`);
const f10 = ev('f10');
t('ящик с кластером: содержимое взрывается (кратер) и делится на 3 осколка с grace',
  f10.craters === 1 && f10.n === 3 && f10.allSmall && f10.allGrace);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
