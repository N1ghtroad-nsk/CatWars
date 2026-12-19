/* Headless-проверка падения динамита без грунта под точкой установки:
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) и проверяет:
   - dynamiteSpot: грунт найден → {fall:false, y=gy-7}; грунта нет →
     {fall:true, y=уровень лап} (раньше шашка ЗАВИСАЛА в воздухе);
   - tryFire на плоской земле — регрессия: шашка рождается сразу st=2;
   - tryFire у края обрыва: шашка рождается st=0 (падает), фитиль горит;
   - падение ВЕРТИКАЛЬНОЕ: x не меняется, y растёт, vy набирает гравитацию;
   - фитиль тикает ВО ВРЕМЯ падения (отсчёт от установки, как у воткнутой);
   - приземление: st → 2, привязка к поверхности (gy-7), vy=0, затем
     отсчёт продолжается и на нуле — ВЗРЫВ (кратер + удаление);
   - шашка держит ХОД и в падении, и лёжа (_liveShots, фаза flight);
   - вода: шашка тонет (всплеск + событие splash, БЕЗ взрыва — мокрая не горит);
   - цепная детонация: чужой взрыв рядом детонирует и ПАДАЮЩУЮ шашку;
   - фитиль догорел в полёте — взрыв на месте (высокое падение);
   - протокол: снапшот везёт падающую шашку (9 полей, st=0, fuseT>0);
   - смоук: 150 кадров update() с падающей шашкой — без ошибок. */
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
  globalThis.DYN_WI = WEAPONS.findIndex(w => w.dynamite);
  globalThis.BAZ_WI = WEAPONS.findIndex(w => w.key === 'bazooka');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  /* базовая игра: состояние/фаза/арсеналы/ветер; terrain задаёт тест */
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; // без развозки припасов (смоук не уходит в фазу supply)
    return g;
  };
  /* коты ПОЗИЦИОННО (как в test-mg/test-cluster-grace): пустые слоты — мёртвые dummy */
  globalThis.mkCats = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999, null);
      dummy.alive = false;
      cats.push(dummy);
    }
    for (const [team, idx, x, y] of list) cats[team * CATS_PER_TEAM + idx] = mkCat(team, idx, x, y, g.teamAmmo[team]);
    g.cats = cats;
    return cats;
  };
  /* РОВНАЯ земля (грунт 600 везде) — регрессия обычной установки */
  globalThis.mkFlat = function () {
    return {
      w: 5200, h: 1500,
      isSolid: (x, y) => y >= 600,
      groundY: (x, fromY, maxDrop) => {
        const y0 = Math.max(0, fromY | 0);
        const y1 = Math.min(1500, (fromY + (maxDrop === undefined ? 500 : maxDrop)) | 0);
        for (let y = y0; y < y1; y++) if (y >= 600) return y;
        return null;
      },
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
  /* КРАЙ ОБРЫВА: платформа x < 520 (грунт 600), за краем — пропасть,
     грунт только на глубине 900. Кот на платформе у самого края: точка
     установки (x+28) уходит за край → грунта в окне 56 px нет → падение */
  globalThis.mkCliff = function () {
    return {
      w: 5200, h: 1500,
      isSolid: (x, y) => (x < 520 ? y >= 600 : y >= 900),
      groundY: (x, fromY, maxDrop) => {
        const x0 = x | 0;
        const y0 = Math.max(0, fromY | 0);
        const y1 = Math.min(1500, (fromY + (maxDrop === undefined ? 500 : maxDrop)) | 0);
        for (let y = y0; y < y1; y++) if (x0 < 520 ? y >= 600 : y >= 900) return y;
        return null;
      },
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
  /* МОРЕ: суша x < 60 (грунт 600), далее вода до дна (маска от 1080).
     Кот у самой кромки: точка установки — над водой → шашка тонет */
  globalThis.mkSea = function () {
    const w = 128, h = 1500;
    const mask = new Uint8Array(w * h);
    for (let y = 1080; y < h; y++) for (let x = 60; x < w; x++) mask[y * w + x] = 1;
    return {
      w, h, waterMask: mask,
      isSolid: (x, y) => x < 60 && y >= 600,
      groundY: (x, fromY, maxDrop) => {
        const x0 = x | 0;
        if (x0 >= 60) return null;
        const y0 = Math.max(0, fromY | 0);
        const y1 = Math.min(h, (fromY + (maxDrop === undefined ? 500 : maxDrop)) | 0);
        for (let y = y0; y < y1; y++) if (y >= 600) return y;
        return null;
      },
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
`, ctx);

/* =====================================================================
   1. dynamiteSpot: грунт есть / грунта нет
   ===================================================================== */
ev(`
  globalThis.s1 = (function () {
    const g = mkGame(mkFlat());
    mkCats(g, [[0, 0, 500, 584]]);
    const flat = g.dynamiteSpot(g.cats[0]);
    const g2 = mkGame(mkCliff());
    mkCats(g2, [[0, 0, 500, 584]]);
    const cliff = g2.dynamiteSpot(g2.cats[0]);
    return {
      flat, cliff,
      face: g.cats[0].face,
    };
  })();
`);
const s1 = ev('s1');
t('dynamiteSpot на плоской земле: fall=false, y=грунт-7, x впереди кота',
  s1.flat.fall === false && s1.flat.y === 593 && s1.flat.x === 500 + s1.face * 28);
t('dynamiteSpot у края обрыва: fall=true, y=уровень лап (раньше — зависание в воздухе)',
  s1.cliff.fall === true && s1.cliff.y === 580 && s1.cliff.x === 528);

/* =====================================================================
   2. Регрессия: tryFire на плоской земле — шашка сразу st=2
   ===================================================================== */
ev(`
  globalThis.s2 = (function () {
    const g = mkGame(mkFlat());
    const cats = mkCats(g, [[0, 0, 500, 584]]);
    const ammo0 = cats[0].ammo[DYN_WI];
    const ok = g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    return {
      ok, n: g.projectiles.length, st: p && p.st, y: p && p.y,
      vx: p && p.vx, vy: p && p.vy, fuseT: p && p.fuseT,
      phase: g.phase, retreat: g.retreatT, ammo0, ammo1: cats[0].ammo[DYN_WI],
      evShot: g.net.pendingEvents.some(e => e.k === 'shot' && e.dy === 1),
    };
  })();
`);
const s2 = ev('s2');
t('регрессия: на плоской земле шашка рождается сразу лёжащей (st=2, на грунте)',
  s2.ok && s2.n === 1 && s2.st === 2 && s2.y === 593 && s2.vx === 0 && s2.vy === 0);
t('регрессия: фитиль заведён (fuseT=dynFuse), фаза flight, отход открыт, заряд списан, событие shot',
  s2.fuseT === 3 && s2.phase === 'flight' && s2.retreat > 0 && s2.ammo1 === s2.ammo0 - 1 && s2.evShot);

/* =====================================================================
   3. tryFire у края обрыва: шашка рождается ПАДАЮЩЕЙ (st=0)
   ===================================================================== */
ev(`
  globalThis.s3 = (function () {
    const g = mkGame(mkCliff());
    const cats = mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    return {
      n: g.projectiles.length, st: p.st, x: p.x, y: p.y,
      vx: p.vx, vy: p.vy, fuseT: p.fuseT,
      live: g._liveShots(), phase: g.phase,
    };
  })();
`);
const s3 = ev('s3');
t('край обрыва: шашка рождается падающей (st=0) на уровне лап, не висит в воздухе',
  s3.n === 1 && s3.st === 0 && s3.x === 528 && s3.y === 580 && s3.vx === 0 && s3.vy === 0);
t('край обрыва: фитиль горит с рождения, шашка держит ход (_liveShots, фаза flight)',
  s3.fuseT === 3 && s3.live === true && s3.phase === 'flight');

/* =====================================================================
   4. Падение вертикальное + фитиль тикает в полёте
   ===================================================================== */
ev(`
  globalThis.s4 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    const x0 = p.x, y0 = p.y;
    let maxDx = 0;
    for (let i = 0; i < 20; i++) { // ~0.33 с падения
      g.updateProjectiles(1 / 60);
      maxDx = Math.max(maxDx, Math.abs(p.x - x0));
    }
    return {
      maxDx, dy: p.y - y0, vy: p.vy, st: p.st,
      fuseT: p.fuseT, full: WEAPONS[DYN_WI].dynFuse,
    };
  })();
`);
const s4 = ev('s4');
t('падение ВЕРТИКАЛЬНОЕ: x не меняется, y растёт, vy набирает гравитацию',
  s4.maxDx === 0 && s4.dy > 10 && s4.vy > 100 && s4.st === 0);
t('фитиль тикает ВО ВРЕМЯ падения (отсчёт идёт от установки)',
  s4.fuseT < s4.full - 0.25 && s4.fuseT > s4.full - 0.45);

/* =====================================================================
   5. Приземление: st → 2, привязка к грунту, отсчёт продолжается, взрыв
   ===================================================================== */
ev(`
  globalThis.s5 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    // падаем до приземления (грунт на глубине 900)
    let frames = 0;
    while (p.st === 0 && frames < 240) { g.updateProjectiles(1 / 60); frames++; }
    const landed = { st: p.st, y: p.y, vy: p.vy, x: p.x, fuseT: p.fuseT };
    // лёжа отсчёт продолжается и на нуле — ВЗРЫВ
    let f2 = 0;
    while (g.projectiles.length && f2 < 400) { g.updateProjectiles(1 / 60); f2++; }
    return { landed, frames, craters, gone: g.projectiles.length === 0, fuseAtLand: landed.fuseT };
  })();
`);
const s5 = ev('s5');
t('приземление: st → 2, привязка к поверхности (грунт 900 − 7), vy обнулён',
  s5.landed.st === 2 && s5.landed.y === 893 && s5.landed.vy === 0 && s5.landed.x === 528);
t('фитиль не сбрасывается при приземлении (остаток < dynFuse)',
  s5.fuseAtLand < 3 && s5.fuseAtLand > 1.5);
t('после приземления отсчёт добивает: ВЗРЫВ (кратер) и шашка удалена',
  s5.gone && s5.craters >= 1);

/* =====================================================================
   6. Вода: шашка тонет без взрыва
   ===================================================================== */
ev(`
  globalThis.s6 = (function () {
    const g = mkGame(mkSea());
    mkCats(g, [[0, 0, 40, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    g.net.pendingEvents.length = 0;
    let frames = 0;
    while (g.projectiles.length && frames < 400) { g.updateProjectiles(1 / 60); frames++; }
    return {
      gone: g.projectiles.length === 0, craters, frames,
      splash: g.net.pendingEvents.some(e => e.k === 'splash'),
    };
  })();
`);
const s6 = ev('s6');
t('вода: шашка тонет (удалена, событие splash, БЕЗ взрыва — мокрая не горит)',
  s6.gone && s6.splash && s6.craters === 0);

/* =====================================================================
   7. Цепная детонация: чужой взрыв детонирует и ПАДАЮЩУЮ шашку
   ===================================================================== */
ev(`
  globalThis.s7 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    for (let i = 0; i < 10; i++) g.updateProjectiles(1 / 60); // падает в воздухе
    const stDuring = p.st, yDuring = p.y;
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    // чужой взрыв (базука врага) вплотную к падающей шашке
    g.explode(p.x, p.y + 30, WEAPONS[BAZ_WI], undefined, 1, 0);
    return { stDuring, yDuring, craters, gone: g.projectiles.length === 0 };
  })();
`);
const s7 = ev('s7');
t('цепная: чужой взрыв рядом детонирует ПАДАЮЩУЮ шашку (досрочно)',
  s7.stDuring === 0 && s7.yDuring < 890 && s7.gone && s7.craters === 2);

/* =====================================================================
   8. Фитиль догорел в полёте — взрыв на месте
   ===================================================================== */
ev(`
  globalThis.s8 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    const p = g.projectiles[0];
    p.y = 200; p.fuseT = 0.05; // высокое падение с почти сгоревшим фитилём
    let craters = 0;
    g.terrain.explode = () => { craters++; return { removed: 0, floods: [] }; };
    let frames = 0;
    while (g.projectiles.length && frames < 60) { g.updateProjectiles(1 / 60); frames++; }
    return { craters, gone: g.projectiles.length === 0, yAtBoom: p.y, frames };
  })();
`);
const s8 = ev('s8');
t('фитиль догорел в полёте — взрыв на месте (шашка ещё высоко, не у земли)',
  s8.gone && s8.craters === 1 && s8.yAtBoom < 800);

/* =====================================================================
   9. Протокол: снапшот везёт падающую шашку (st=0, fuseT>0)
   ===================================================================== */
ev(`
  globalThis.s9 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584]]);
    g.tryFire(0, 0, 50, DYN_WI);
    g.updateProjectiles(1 / 60);
    const snap = g.buildSnapshot();
    const a = snap.p[0];
    return { n: snap.p.length, widths: snap.p.map(q => q.length), st: a[6], fuseT: a[8], owner: a[7] };
  })();
`);
const s9 = ev('s9');
t('протокол: падающая шашка едет снапшотом (9 базовых полей + ownerIdx, st=0, fuseT>0, owner)',
  s9.n === 1 && s9.widths.every(w => w === 10) && s9.st === 0 && s9.fuseT > 0 && s9.owner === 0);

/* =====================================================================
   10. Смоук: 150 кадров update() с падающей шашкой — без ошибок
   ===================================================================== */
ev(`
  globalThis.s10 = (function () {
    const g = mkGame(mkCliff());
    mkCats(g, [[0, 0, 500, 584], [1, 0, 3200, 584]]);
    g.terrain.explode = () => ({ removed: 0, floods: [] });
    g.tryFire(0, 0, 50, DYN_WI);
    let err = null;
    try {
      for (let i = 0; i < 150; i++) g.update(1 / 60);
    } catch (e) { err = String(e); }
    return { err, state: g.state };
  })();
`);
const s10 = ev('s10');
t('смоук: 150 кадров update() с падением/приземлением без ошибок' + (s10.err ? ' — ' + s10.err : ''),
  s10.err === null && s10.state === 'playing');

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
