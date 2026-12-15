/* Headless-проверка рейлгана: грузит js/util.js + weapons.js + terrain.js +
   game.js в vm (DOM-заглушки) и проверяет:
   - таблицу и арсеналы (секрет, старт 0 во всех min/std/rich — рейлган
     убран из «Богатого» в карту rich; вне пула ящиков, в пуле золотого,
     SECRET_WI не сбился на котаклизм);
   - railgunCast: кривую урона 10→90 за 3840 px, прошив (несколько котов),
     исключение стрелка, геометрию (перпендикуляр, граница мира, кламп dist),
     атрибуцию урона/смерть;
   - tryFire: заряды, фаза, отход, луч, railCam, событие 'rail', звук;
   - наблюдателя (applySnapshot 'rail'): визуал+камера ДА, урон НЕТ;
   - камеру: ветка railCam старше camFree, последовательность, сбросы;
   - таяние лучей и wire-формат события. */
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

// ---- глушим звук (конвенция отладки) + пишущий счётчик выстрела рейлгана ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { railgun: 0, toasts: [] };
  Sfx.railgun = function () { __rec.railgun++; };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.RI = WEAPONS.findIndex(w => w.key === 'railgun');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600,
      beamHole: () => ({ removed: 0, floods: null }) };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  // пара «стрелок + жертвы вдоль луча» для тестов каста/выстрела.
  // Раскладка массива cats ПОЗИЦИОННАЯ (catAt(team, idx) = cats[team*CATS_PER_TEAM+idx]):
  // пустые слоты заполняем мёртвыми котами-dummy (railgunCast их пропускает)
  globalThis.mkScene = function (g, dists, perpOff) {
    const shooter = mkCat(0, 0, 500, 500, g.teamAmmo[0]);
    g.teamAmmo[0][RI] = 5;
    const enemies = dists.map((d, i) => {
      const e = mkCat(1, i, 500 + d, 500 + (perpOff || 0), g.teamAmmo[1]);
      return e;
    });
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = shooter;
    for (const e of enemies) cats[CATS_PER_TEAM + e.idx] = e;
    g.cats = cats;
    return { shooter, enemies };
  };
`, ctx);

const RI = ev('RI');
const RW = vm.runInContext('WEAPONS[RI]', ctx);

/* =====================================================================
   1. Таблица и арсеналы
   ===================================================================== */
t('рейлган в таблице (key/name/icon)', RW && RW.key === 'railgun' && RW.name === 'Рейлган' && RW.icon === '📡');
t('конфиг railgun {10, 90, 3840} пережил normalizeWeapons',
  RW.railgun && RW.railgun.dmg0 === 10 && RW.railgun.dmg1 === 90 && RW.railgun.dist === 3840);
t('3840 px = три стандартных экрана (3×VIEW_W)', ev('VIEW_W') * 3 === 3840);
t('флаг secret (вне пула ящиков, только золотой)', RW.secret === 1);
t('заряды в таблице 1 (дефолт; в стартовых арсеналах перекрыт нулём)', RW.ammo === 1);
t('ИИ не использует (нет флага ai)', !RW.ai);
t('эффективные заряды: min/std/rich — 0 (rich теперь в карте, артобстрел убран из богатого)', ev(`
  ['min', 'std', 'rich'].map(k => {
    const ov = ARSENALS[k];
    return (ov && ov.railgun !== undefined) ? ov.railgun : WEAPONS[RI].ammo;
  }).join(',') === '0,0,0'
`));
t('SECRET_WI по-прежнему указывает на КОТАКЛИЗМ (пасхалка не сбита)',
  ev(`WEAPONS[SECRET_WI].key === 'meteor' && WEAPONS[SECRET_WI].secret && WEAPONS[SECRET_WI].meteor`));
t('рейлган — единственный новый секрет в пуле (секретов ровно 3)', ev(`WEAPONS.filter(w => w.secret).length === 3`));

/* ---- пулы ящиков ---- */
ev(`
  globalThis.pool = (function () {
    const g = mkGame();
    let leak = 0, secretPicks = 0, railPicks = 0;
    for (let i = 0; i < 400; i++) {
      const r = g._rollCrateWeapon();
      if (WEAPONS[r].secret) leak++;
    }
    for (let i = 0; i < 400; i++) {
      const s = g._pickSecretWeapon();
      if (WEAPONS[s].secret) secretPicks++;
      if (s === RI) railPicks++;
    }
    return { leak, secretPicks, railPicks };
  })();
`);
const pool = ev('pool');
t('обычный пул ящиков 400× — ни одного секрета (рейлган не выпадает)', pool.leak === 0);
t('золотой пул 400× — всегда секрет', pool.secretPicks === 400);
t('золотой пул выдаёт и рейлган (случайный секрет)', pool.railPicks > 0);

/* =====================================================================
   2. railgunCast: урон, прошив, геометрия
   ===================================================================== */
// кривая урона: жертвы на 0/480/1280/2560/3840 px вправо
ev(`
  globalThis.cast1 = (function () {
    const g = mkGame();
    const { shooter, enemies } = mkScene(g, [0, 480, 1280, 2560, 3840]);
    const cast = g.railgunCast(500, 496, 0, WEAPONS[RI], 0, 0, shooter);
    return {
      hits: cast.hits.map(h => [h.c.idx, h.dmg]),
      hps: enemies.map(e => e.hp),
      ex: cast.ex, ey: cast.ey,
    };
  })();
`);
const c1 = ev('cast1');
t('кривая урона: 0 px → 10', c1.hits[0] && c1.hits[0][1] === 10);
t('кривая урона: 480 px → 20', c1.hits[1] && c1.hits[1][1] === 20);
t('кривая урона: 1280 px → 37 (округление 36.67)', c1.hits[2] && c1.hits[2][1] === 37);
t('кривая урона: 2560 px → 63 (округление 63.33)', c1.hits[3] && c1.hits[3][1] === 63);
t('кривая урона: 3840 px → 90', c1.hits[4] && c1.hits[4][1] === 90);
t('урон применён к hp жертв', c1.hps[0] === 90 && c1.hps[4] === 10);
t('хиты отсортированы по дистанции', JSON.stringify(c1.hits.map(h => h[0])) === '[0,1,2,3,4]');
t('конец луча на 3840 px (даль не превышена)', Math.abs(c1.ex - 4340) < 0.01 && c1.ey === 496);

// за дальностью — мимо; граница мира режет луч
ev(`
  globalThis.cast2 = (function () {
    const g = mkGame();
    const far = mkCat(1, 0, 500 + 4000, 500, g.teamAmmo[1]);   // за 3840
    const wall = mkCat(1, 1, 5150, 500, g.teamAmmo[1]);          // за границей мира (WORLD_W 5200)
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), far, wall];
    const shooter = g.cats[0];
    const cast = g.railgunCast(500, 496, 0, WEAPONS[RI], 0, 0, shooter);
    return { hits: cast.hits.length, farHp: far.hp, wallHp: wall.hp, ex: cast.ex };
  })();
`);
const c2 = ev('cast2');
t('жертва за 3840 px — не поражена (даль луча)', c2.hits === 0 && c2.farHp === 100);
t('луч не летит дальше мира (x=500 вправо: конец у WorldW)', c2.ex <= 5200);

// вертикальный луч: граница мира сверху режет длину
ev(`
  globalThis.cast3 = (function () {
    const g = mkGame();
    const near = mkCat(1, 0, 500, 446, g.teamAmmo[1]);  // 50 px вверх
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), near];
    const shooter = g.cats[0];
    const cast = g.railgunCast(500, 496, -Math.PI / 2, WEAPONS[RI], 0, 0, shooter);
    // кот у самой границы мира (y=40): дистанция 456 — в пределах
    const edge = mkCat(1, 1, 500, 30, g.teamAmmo[1]);
    g.cats.push(edge);
    const cast2 = g.railgunCast(500, 496, -Math.PI / 2, WEAPONS[RI], 0, 0, shooter);
    return { nearDmg: cast.hits.length ? cast.hits[0].dmg : -1, ey: cast.ey, edgeHit: cast2.hits.some(h => h.c === edge) };
  })();
`);
const c3 = ev('cast3');
t('вертикальный луч вверх: попадание на 50 px (урон ~11)', c3.nearDmg === 11 && c3.ey < 496);
t('кот у верхней границы мира (y=30) тоже бьётся', c3.edgeHit === true);

// перпендикуляр: 10 px — в цель, 25 px — мимо
ev(`
  globalThis.cast4 = (function () {
    const g = mkGame();
    const inHit = mkCat(1, 0, 1500, 506, g.teamAmmo[1]);   // +6 от оси (500)
    const miss = mkCat(1, 1, 1500, 471, g.teamAmmo[1]);    // −29 от оси
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), inHit, miss];
    const shooter = g.cats[0];
    const cast = g.railgunCast(500, 496, 0, WEAPONS[RI], 0, 0, shooter);
    return { hitIn: cast.hits.some(h => h.c === inHit), hitMiss: cast.hits.some(h => h.c === miss),
             inHp: inHit.hp, missHp: miss.hp };
  })();
`);
const c4 = ev('cast4');
t('перпендикуляр 10 px — попадает (толщина луча c.r+3)', c4.hitIn && c4.inHp < 100);
t('перпендикуляр 29 px — мимо', !c4.hitMiss && c4.missHp === 100);

// прошив: свой кот на линии тоже получает (командного filter нет), стрелок исключён
ev(`
  globalThis.cast5 = (function () {
    const g = mkGame();
    const own = mkCat(0, 1, 900, 500, g.teamAmmo[0]);   // свой на линии
    const foe = mkCat(1, 5, 1300, 500, g.teamAmmo[1]);  // idx 5 — не путать с idx стрелка (0)
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), own, foe];
    const shooter = g.cats[0];
    const cast = g.railgunCast(500, 496, 0, WEAPONS[RI], 0, 0, shooter);
    return { ids: cast.hits.map(h => h.c.idx), ownHp: own.hp, foeHp: foe.hp, shooterHp: shooter.hp };
  })();
`);
const c5 = ev('cast5');
t('прошив: свой кот на линии поражения (sorted по t: свой первым)', c5.ids.length === 2 && c5.ids[0] === 1);
t('прошив: враг тоже поражён', c5.foeHp < 100);
t('стрелок исключён (выстрел себе под лапы не бьёт)', c5.shooterHp === 100 && c5.ids.indexOf(0) < 0);

// атрибуция и смерть
ev(`
  globalThis.cast6 = (function () {
    const g = mkGame();
    const weak = mkCat(1, 0, 500 + 3840, 500, g.teamAmmo[1]); // 90 урона — не убивает (hp 100 → 10)
    weak.hp = 50;
    const sleeper = mkCat(1, 1, 500 + 100, 500, g.teamAmmo[1]);
    sleeper.sleeping = true;
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), weak, sleeper];
    const shooter = g.cats[0];
    g.railgunCast(500, 496, 0, WEAPONS[RI], 0, 0, shooter);
    return {
      weakHp: weak.hp, weakAlive: weak.alive, weakCause: weak.deathCause,
      kills0: g.stats.kills[0], deaths1: g.stats.deaths[1],
      dieEvents: g.net.pendingEvents.filter(e => e.k === 'die').length,
      shooterDmg: shooter.dmg, teamDmg0: g.stats.dmg[0],
      sleeperWoke: !sleeper.sleeping, sleeperHp: sleeper.hp,
    };
  })();
`);
const c6 = ev('cast6');
t('смерть: hp в 0, alive=false, причина boom', c6.weakHp === 0 && !c6.weakAlive && c6.weakCause === 'boom');
t('смерть: фраг засчитан команде автора (stats.kills[0])', c6.kills0 === 1);
t('смерть: событие die уехало в сеть', c6.dieEvents === 1);
t('авторство: личный dmg стрелка и dmg команды растут', c6.shooterDmg > 0 && c6.teamDmg0 === c6.shooterDmg);
t('урон будит спящего', c6.sleeperWoke && c6.sleeperHp < 100);

/* =====================================================================
   3. tryFire
   ===================================================================== */
ev(`
  globalThis.fire1 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g, [1280, 2560]);
    g.selectedWeapon = RI;
    g.aim.angle = 0; g.aim.charging = true; g.aim.power = 77;
    const ok = g.tryFire(0, 0, 100, RI);
    const railEv = g.net.pendingEvents.find(e => e.k === 'rail');
    return {
      ok, ammo: g.teamAmmo[0][RI], phase: g.phase, waitT: g.waitT,
      retreatT: g.retreatT, beams: g.beams.length,
      beam: g.beams[0] ? { ex: g.beams[0].ex, ey: g.beams[0].ey, x: g.beams[0].x, y: g.beams[0].y } : null,
      railCam: g.railCam ? g.railCam.list.length : 0,
      railEv: railEv ? { x: railEv.x, y: railEv.y, a: railEv.a, hits: railEv.hits } : null,
      sfx: __rec.railgun, shots: g.stats.shots[0],
      charging: g.aim.charging, power: g.aim.power,
      retry: g.tryFire(0, 0, 100, RI),
      wire: railEv ? JSON.parse(JSON.stringify(railEv)) : null,
    };
  })();
`);
const f1 = ev('fire1');
t('tryFire: выстрел True', f1.ok === true);
t('tryFire: заряд списан (5 → 4)', f1.ammo === 4);
t('tryFire: фаза flight, waitT 0', f1.phase === 'flight' && f1.waitT === 0);
t('tryFire: «отход» открыт (retreatT > 0)', f1.retreatT > 0);
t('tryFire: луч родился (1 в this.beams)', f1.beams === 1);
t('tryFire: луч идёт на 3840 px вправо от кота', f1.beam && Math.abs(f1.beam.ex - (f1.beam.x + 3840)) < 0.01 && f1.beam.ey === f1.beam.y);
t('tryFire: railCam показывает ДВУХ пораженных', f1.railCam === 2);
t('tryFire: событие rail с парами [team,idx]', f1.railEv && Array.isArray(f1.railEv.hits) && f1.railEv.hits.length === 2 && Array.isArray(f1.railEv.hits[0]));
t('tryFire: wire-формат события переживает JSON round-trip', f1.wire && f1.wire.hits.length === 2 && typeof f1.wire.a === 'number');
t('tryFire: звук Sfx.railgun сыгран', f1.sfx === 1);
t('tryFire: выстрел засчитан (stats.shots)', f1.shots === 1);
t('tryFire: зарядка сброшена (charging false, power 0)', f1.charging === false && f1.power === 0);
t('tryFire: повторный выстрел в фазе flight отклонён', f1.retry === false);

ev(`
  globalThis.fire2 = (function () {
    const g = mkGame();
    mkScene(g, [1280]);
    g.teamAmmo[0][RI] = 0;
    g.selectedWeapon = RI;
    const ok = g.tryFire(0, 0, 100, RI);
    return { ok, toast: __rec.toasts.length ? __rec.toasts[__rec.toasts.length - 1] : '' };
  })();
`);
const f2 = ev('fire2');
t('tryFire: 0 зарядов — отказ и тост', f2.ok === false && /заряды кончились/i.test(f2.toast));

ev(`
  globalThis.fire3 = (function () {
    // без попаданий: луч есть, railCam НЕ ставится (камеру показывать некого)
    const g = mkGame();
    mkScene(g, [5000]); // жертва за дальностью
    g.selectedWeapon = RI;
    const ok = g.tryFire(0, 0, 100, RI);
    return { ok, beams: g.beams.length, railCam: g.railCam, hits: (g.net.pendingEvents.find(e => e.k === 'rail') || {}).hits };
  })();
`);
const f3 = ev('fire3');
t('промах: луч есть, railCam нет, hits пуст', f3.ok && f3.beams === 1 && f3.railCam === null && Array.isArray(f3.hits) && f3.hits.length === 0);

/* =====================================================================
   4. Наблюдатель: applySnapshot с событием rail
   ===================================================================== */
ev(`
  globalThis.obs1 = (function () {
    const g = mkGame();
    g.mode = 'guest'; g.guestHasToken = false;
    const shooter = mkCat(0, 0, 500, 500, g.teamAmmo[0]);
    const victim = mkCat(1, 0, 1780, 500, g.teamAmmo[1]);
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = shooter; cats[CATS_PER_TEAM] = victim;
    g.cats = cats;
    const m = {
      w: 0, ph: 'flight', tt: 0, ti: 0, tl: 12, po: -1, hd: 0, cf: 0, rt: 2,
      c: [[0, 0, 500, 500, 100, 1, 1, 0, 0], [1, 0, 1780, 500, 100, 1, -1, 0, 0]],
      p: [], o: [], am: [], sc: [], lb: [], sl: [], pt: null,
      e: [{ k: 'rail', x: 500, y: 496, a: 0, hits: [[1, 0]] }],
    };
    const before = __rec.railgun;
    g.applySnapshot(m);
    return {
      beams: g.beams.length, railCam: g.railCam ? g.railCam.list.length : 0,
      sfx: __rec.railgun - before, victimHp: victim.hp, victimAlive: victim.alive,
      cam: g.cam, shake: g.shake > 0,
    };
  })();
`);
const o1 = ev('obs1');
t('наблюдатель: луч проигран (beams +1)', o1.beams === 1);
t('наблюдатель: railCam по списку жертв из события', o1.railCam === 1);
t('наблюдатель: звук рейлгана сыгран', o1.sfx === 1);
t('наблюдатель: УРОН НЕ проигран (hp жертвы цел — придёт снапшотом)', o1.victimHp === 100 && o1.victimAlive === true);
t('наблюдатель: тряска кадра от выстрела', o1.shake === true);

ev(`
  globalThis.obs2 = (function () {
    // старый симулятор без события rail: наблюдатель просто не видит луча
    const g = mkGame();
    g.mode = 'guest'; g.guestHasToken = false;
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), mkCat(1, 0, 1780, 500, g.teamAmmo[1])];
    const m = { w: 0, ph: 'flight', tt: 0, ti: 0, tl: 12, po: -1, hd: 0, cf: 0,
      c: [], p: [], o: [], am: [], sc: [], lb: [], sl: [], e: [] };
    g.applySnapshot(m);
    return { beams: g.beams.length, railCam: g.railCam };
  })();
`);
const o2 = ev('obs2');
t('наблюдатель: без события rail лучей нет (старый симулятор)', o2.beams === 0 && o2.railCam === null);

/* =====================================================================
   5. Камера: показ жертв, приоритеты, сбросы
   ===================================================================== */
ev(`
  globalThis.cam1 = (function () {
    const g = mkGame();
    const v1 = mkCat(1, 0, 1780, 500, g.teamAmmo[1]);
    const v2 = mkCat(1, 1, 3060, 500, g.teamAmmo[1]);
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), v1, v2];
    g.phase = 'flight';
    g.camFree = true;               // settle рейлгана включает camFree с первого кадра
    g.railCam = { list: [v1, v2], i: 0, t: RAIL_CAM_T };
    g.cam.x = 0; g.cam.y = 0;
    g.updateCamera(0.2);            // dt*6 > 1 — лерп насыщается: камера на первой жертве
    const first = { x: g.cam.x, y: g.cam.y };
    // таймер первой жертвы истёк — показываем вторую
    g.railCam.t = 0.001;
    g.updateCamera(0.01);           // i → 1
    g.updateCamera(0.2);            // доедаем лерп до второй жертвы
    const second = g.cam.x;
    g.railCam.t = 0.001;            // таймер второй истёк — список исчерпан
    g.updateCamera(0.01);
    return { first, second, after: g.railCam };
  })();
`);
const cm1 = ev('cam1');
t('камера: ветка railCam СТАРШЕ camFree (камера едет, несмотря на заморозку)', Math.abs(cm1.first.x - (1780 - 640)) < 1);
t('камера: последовательный переход ко второй жертве', Math.abs(cm1.second - (3060 - 640)) < 1);
t('камера: список исчерпан — railCam обнулён', cm1.after === null);

ev(`
  globalThis.cam2 = (function () {
    // не в фазе flight — показ не работает (ход сменился: например, развозка)
    const g = mkGame();
    const v1 = mkCat(1, 0, 1780, 500, g.teamAmmo[1]);
    g.cats = [mkCat(0, 0, 500, 500, g.teamAmmo[0]), v1];
    g.phase = 'supply';
    g.railCam = { list: [v1], i: 0, t: RAIL_CAM_T };
    g.cam.x = 0; g.cam.y = 0;
    g.updateCamera(0.2);
    const moved = g.cam.x !== 0;
    const kept = g.railCam !== null; // ветка не сработала — railCam цел (заснёт до flight)
    return { moved, kept };
  })();
`);
const cm2 = ev('cam2');
t('камера: вне фазы flight (развозка) показ не активен', !cm2.moved && cm2.kept);

ev(`
  globalThis.cam3 = (function () {
    // сбросы: passTurn / nextTurn / endMatch
    const g = mkGame();
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) cats.push(mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, 300 + i * 60, 500, null));
    g.cats = cats; // полная раскладка: nextTurn найдёт живого кота команды 1
    g.crateWait = 99; // без развозки — passTurn уходит в nextTurn
    g.railCam = { list: [], i: 0, t: 1 }; g.beams = [{ t: 0 }];
    g.passTurn();
    const afterPass = g.railCam;
    g.railCam = { list: [], i: 0, t: 1 };
    g.nextTurn(false);
    const afterNext = g.railCam;
    g.railCam = { list: [], i: 0, t: 1 }; g.beams = [{ t: 0 }];
    g.endMatch(0);
    return { afterPass, afterNext, afterEnd: g.railCam, beamsEnd: g.beams.length, state: g.state };
  })();
`);
const cm3 = ev('cam3');
t('сброс: passTurn гасит показ рейлгана', cm3.afterPass === null);
t('сброс: nextTurn гасит показ рейлгана', cm3.afterNext === null);
t('сброс: endMatch гасит показ и лучи', cm3.afterEnd === null && cm3.beamsEnd === 0);

/* =====================================================================
   6. Таяние лучей (update в меню — симуляция не нужна)
   ===================================================================== */
ev(`
  globalThis.decay1 = (function () {
    const g = mkGame();
    g.state = 'menu';
    g.beams = [{ x: 0, y: 0, ang: 0, ex: 100, ey: 0, t: 0 }];
    g.update(0.3);
    const mid = g.beams.length;
    g.update(0.4);
    return { mid, after: g.beams.length };
  })();
`);
const d1 = ev('decay1');
t('луч тает: через 0.3 с жив, через 0.7 с — удалён', d1.mid === 1 && d1.after === 0);

/* =====================================================================
   7. Звук: метод определён в util.js (объект Sfx заглушён выше — проверяем
      исходник, приём test-vercheck)
   ===================================================================== */
const utilSrc = fs.readFileSync(path.join(root, 'js', 'util.js'), 'utf8');
t('Sfx.railgun определён в util.js', /railgun\(\)\s*\{/.test(utilSrc));
t('звук рейлгана содержит соскоб, трески и шипение', /railgun\(\)[\s\S]*?1900[\s\S]*?bandpass[\s\S]*?loop = true/.test(utilSrc));

/* =====================================================================
   8. Тоннель: Terrain.beamHole (геометрия) + op ['rail'] (симулятор <->
      наблюдатель) + нормализация _floodFx (объект или массив областей)
   ===================================================================== */
ev(`
  globalThis.mkTerrain = function (W, H) {
    const data = new Uint8ClampedArray(W * H * 4);
    for (let i = 0; i < W * H; i++) {
      data[i << 2] = 90; data[(i << 2) + 1] = 60; data[(i << 2) + 2] = 40;
      data[(i << 2) | 3] = 255;
    }
    const calls = [];
    return {
      w: W, h: H, data, calls,
      ctx: { putImageData() {} }, imageData: {},
      _frontSync() { calls.push('front'); },
      _patchOceanHole() { calls.push('ocean'); },
      _floodCheck() { calls.push('flood'); return null; },
    };
  };
  globalThis.hole1 = (function () {
    const t = mkTerrain(200, 100);
    const res = Terrain.prototype.beamHole.call(t, 20, 50, 180, 50, 4);
    const at = (x, y) => t.data[(y * t.w + x) << 2 | 3];
    return {
      removed: res.removed, calls: t.calls.slice(),
      onLine: at(100, 50),      // середина тоннеля — воздух
      nearLine: at(100, 53),    // в радиусе 4 — воздух
      edgeOut: at(100, 58),     // за радиусом — грунт
      far: at(100, 40),         // далеко — грунт
      behind: at(10, 50),       // за началом отрезка — грунт
      capStart: at(20, 50),     // скруглённый конец — воздух
    };
  })();
  globalThis.hole2 = (function () {
    const t = mkTerrain(200, 100);
    Terrain.prototype.beamHole.call(t, 10, 10, 90, 90, 3);
    const at = (x, y) => t.data[(y * t.w + x) << 2 | 3];
    return { onDiag: at(50, 52), offDiag: at(50, 58) };  // перпендикуляр ~1.4 — воздух; ~5.7 — грунт
  })();
  globalThis.hole3 = (function () {
    // пустой грунт (всё воздух) — removed 0, пост-процессинг НЕ зовётся
    const t = mkTerrain(50, 50);
    for (let i = 0; i < 50 * 50; i++) t.data[(i << 2) | 3] = 0;
    const res = Terrain.prototype.beamHole.call(t, 5, 5, 40, 40, 4);
    return { removed: res.removed, calls: t.calls.length };
  })();
`);
const h1 = ev('hole1'), h2 = ev('hole2'), h3 = ev('hole3');
t('тоннель: середина и near-радиус — воздух', h1.onLine === 0 && h1.nearLine === 0);
t('тоннель: за радиусом и далеко — грунт цел', h1.edgeOut === 255 && h1.far === 255 && h1.behind === 255);
t('тоннель: скруглённый конец прожжен', h1.capStart === 0);
t('тоннель: removed посчитан, пост-процессинг (канвас/передник/океан/затопление) зван',
  h1.removed > 0 && h1.calls.includes('front') && h1.calls.includes('ocean') && h1.calls.includes('flood'));
t('тоннель диагональный: по диагонали воздух, перпендикуляр — грунт', h2.onDiag === 0 && h2.offDiag === 255);
t('тоннель по воздуху: removed 0, пост-процессинг не зван', h3.removed === 0 && h3.calls === 0);

ev(`
  globalThis.op1 = (function () {
    const g = mkGame();
    mkScene(g, [1280]);
    g.selectedWeapon = RI;
    g.aim.angle = 0;
    const before = g.net.pendingOps.length;
    g.tryFire(0, 0, 100, RI);
    const ops = g.net.pendingOps.slice(before);
    return { ops, wire: ops.map(o => JSON.parse(JSON.stringify(o))) };
  })();
`);
const op1 = ev('op1');
t('tryFire кладёт op тоннеля в pendingOps (один на выстрел)', op1.ops.length === 1 && op1.ops[0][0] === 'rail');
t('op тоннеля: конец луча и толщина (стрелок 500 → 4340, th = RAIL_HOLE_R)',
  op1.ops[0][1] === 500 && op1.ops[0][2] === 496 && op1.ops[0][3] === 4340 && op1.ops[0][4] === 496 && op1.ops[0][5] === ev('RAIL_HOLE_R'));
t('op тоннеля переживает JSON round-trip (гость получит те же числа)',
  op1.wire[0][0] === 'rail' && op1.wire[0][3] === 4340 && op1.wire[0][5] === ev('RAIL_HOLE_R'));

ev(`
  globalThis.obsOp = (function () {
    const g = mkGame();
    g.mode = 'guest'; g.guestHasToken = false;
    const calls = [];
    g.terrain = {
      isSolid: () => false, groundY: () => 600, surfaceY: () => 600,
      beamHole: (a, b, c, d, e) => { calls.push([a, b, c, d, e]); return { removed: 0, floods: null }; },
    };
    g.cats = [];
    const m = { w: 0, ph: 'flight', tt: 0, ti: 0, tl: 12, po: -1, hd: 0, cf: 0,
      c: [], p: [], o: [['rail', 100, 200, 300, 400, 7]], am: [], sc: [], lb: [], sl: [], e: [] };
    g.applySnapshot(m);
    return { calls };
  })();
`);
const oop = ev('obsOp');
t('наблюдатель режет тоннель по op (те же аргументы)', oop.calls.length === 1 && JSON.stringify(oop.calls[0]) === '[100,200,300,400,7]');

ev(`
  globalThis.ffx1 = (function () {
    const g = mkGame();
    let splash = 0;
    const oldSplash = Sfx.splash; Sfx.splash = () => { splash++; };
    g._floodFx({ removed: 3, floods: [{ x0: 0, x1: 70, yTop: 100 }] }, 10, 2000);
    g._floodFx([{ x0: 0, x1: 70, yTop: 100 }], 10, 2000);  // массив напрямую — тоже
    g._floodFx({ removed: 0, floods: null }, 10, 2000);     // нет затопления — тихо
    Sfx.splash = oldSplash;
    return { splash };
  })();
`);
t('_floodFx принимает и объект {floods}, и массив областей; без затопления — no-op',
  ev('ffx1').splash === 2);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
