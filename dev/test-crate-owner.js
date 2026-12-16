/* Headless-проверка атрибуции урона содержимого ящиков припасов:
   ящик — СРЕДА, и его детонация не атрибутируется ни одной команде
   (owner -1: stats.dmg/kills, MVP, lastHitBy). Раньше ветки field
   (мята/пузырь/чёрная дыра) и cucumber в crateBoom захардкодили owner: 0 —
   взрыв мяты (48) и чёрной дыры (36) в конце поля попадал в stats.dmg[0]
   и фраги команды 0 независимо от того, кто подорвал ящик. Проверки:
   - пул ящиков действительно содержит полевое оружие и огурец (баг достижим);
   - crateBoom: поле/огурец рождаются с owner -1;
   - мята/чёрная дыра: после истечения поля взрыв бьёт по коту (hp падает),
     но stats.dmg[0]/[1] нули, lastHitBy -1; смерть не засчитывает фраги
     ни одной команде (deaths/causes — потери команды жертвы, как и было);
   - пузырь (dmg 0): поля без взрыва, кот цел;
   - регрессия: общая ветка (камнемет) нейтральна как раньше;
   - регрессия: поле, брошенное ИГРОКОМ (owner = команда), атрибутируется;
   - смоук: crateBoom + 40 кадров updateSprays/updateProjectiles для всего
     пула ящиков — без исключений.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-ai-target.js. */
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

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.WI = {};
  for (const k of ['mint', 'balloon', 'blackhole', 'cuke', 'rock'])
    WI[k] = WEAPONS.findIndex(w => w.key === k);
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'ai';
    g.turnTeam = 1; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999;
    return g;
  };
  /* ростер ПОЗИЦИОННЫЙ (как в test-ai-target); list: [team, idx, x, y, hp] */
  globalThis.mkRoster = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const dummy = new Cat(team, i % CATS_PER_TEAM, -9999, -9999, 'dummy', g.teamAmmo[team]);
      dummy.alive = false;
      cats.push(dummy);
    }
    for (const [team, idx, x, y, hp] of list) {
      const c = new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, g.teamAmmo[team]);
      if (hp !== undefined) c.hp = hp;
      cats[team * CATS_PER_TEAM + idx] = c;
    }
    g.cats = cats;
    return cats;
  };
  /* РОВНАЯ земля (грунт 600); slipProfile — заглушка мыла (в симуляции
     читается только prof.hw; render.js в стенде не грузится) */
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
      slipProfile: () => ({ hw: 10, cols: [] }),
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
  /* ящик с ЗАФИКСИРОВАННЫМ содержимым (cr.w уважается _crateWeapon) */
  globalThis.mkCrate = function (g, x, y, wi) {
    const cr = { x, y, vy: 0, t: 0, landed: true, tx: x, ty: y, w: wi, mimic: false, golden: false };
    g.crates.push(cr);
    return cr;
  };
  /* прогнать снаряды до исчезновения (поле детонирует по fuse) */
  globalThis.runShots = function (g, maxFrames) {
    let f = 0;
    while (g.projectiles.length && f < (maxFrames || 400)) { g.updateProjectiles(1 / 60); f++; }
    return f;
  };
`, ctx);

/* =====================================================================
   0. Пул ящиков содержит полевое оружие и огурец — баг атрибуции достижим
   ===================================================================== */
ev(`
  globalThis.e0 = (function () {
    const pool = [];
    for (let i = 0; i < WEAPONS.length; i++)
      if (WEAPONS[i].ammo !== Infinity && !WEAPONS[i].build && !WEAPONS[i].secret) pool.push(i);
    return {
      mint: pool.includes(WI.mint), balloon: pool.includes(WI.balloon),
      blackhole: pool.includes(WI.blackhole), cuke: pool.includes(WI.cuke),
    };
  })();
`);
const s0 = ev('e0');
t('пул ящиков: мята, пузырь, чёрная дыра и огурец в пуле (баг достижим)',
  s0.mint && s0.balloon && s0.blackhole && s0.cuke);

/* =====================================================================
   1. crateBoom: поле и огурец рождаются с owner -1 (среда)
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [[1, 0, 4000, 585]]);
    mkCrate(g, 1000, 570, WI.mint);
    g.crateBoom(0);
    const p = g.projectiles[0];
    const g2 = mkGame(mkFlat());
    mkRoster(g2, [[1, 0, 4000, 585]]);
    mkCrate(g2, 1000, 575, WI.cuke);
    g2.crateBoom(0);
    const q = g2.projectiles[0];
    return {
      mintOwner: p ? p.owner : null, mintSt: p ? p.st : null,
      mintKind: p ? p.kind : null, mintFuse: p ? p.fuse : null,
      mintFuseWant: WEAPONS[WI.mint].fieldT,
      cukeOwner: q ? q.owner : null, cukeSt: q ? q.st : null, cukeY: q ? q.y : null,
      cratesLeft: g.crates.length + g2.crates.length,
    };
  })();
`);
const s1 = ev('e1');
t('crateBoom (мята): поле рождается с owner -1, st=3, fuse=fieldT',
  s1.mintOwner === -1 && s1.mintSt === 3 && s1.mintKind === 'mint' && s1.mintFuse === s1.mintFuseWant);
t('crateBoom (огурец): страшилка рождается с owner -1, st=2, привязка к грунту (gy-4)',
  s1.cukeOwner === -1 && s1.cukeSt === 2 && s1.cukeY === 596);
t('crateBoom: ящик убран из массива (защита от цепных)', s1.cratesLeft === 0);

/* =====================================================================
   2. Мята из ящика: взрыв бьёт по коту, но НЕ атрибутируется команде
   (старый баг: owner 0 → весь урон и фраги в stats команды 0)
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 4000, 585],            // активный бот — далеко, выживший (checkWipe)
      [1, 1, 1060, 585],            // жертва: 60 px от ящика (мята fieldR 240 — втянет)
      [0, 0, 3000, 585],
    ]);
    mkCrate(g, 1000, 570, WI.mint);
    g.crateBoom(0);
    runShots(g, 400);               // поле тикает 2.2 с и детонирует
    const v = g.catAt(1, 1);
    return {
      hp: v.hp, alive: v.alive, lastHitBy: v.lastHitBy,
      dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
      kills0: g.stats.kills[0], kills1: g.stats.kills[1],
      shotsLeft: g.projectiles.length,
    };
  })();
`);
const s2 = ev('e2');
t('мята из ящика: кот получил урон (hp < 100), выжил', s2.hp < 100 && s2.hp > 0 && s2.alive);
t('мята из ящика: урон НЕ атрибутирован ни одной команде (stats.dmg нули)',
  s2.dmg0 === 0 && s2.dmg1 === 0);
t('мята из ящика: lastHitBy -1, фрагов нет', s2.lastHitBy === -1 && s2.kills0 === 0 && s2.kills1 === 0);
t('мята из ящика: поле детонировало и убрано (снарядов нет)', s2.shotsLeft === 0);

/* =====================================================================
   3. Смерть от ящика: потери команды жертвы — да, фрагов — нет
   ===================================================================== */
ev(`
  globalThis.e3 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 4000, 585],
      [1, 1, 1050, 585, 5],         // хрупкая жертва рядом с ящиком
      [0, 0, 3000, 585],
    ]);
    mkCrate(g, 1000, 570, WI.blackhole);
    g.crateBoom(0);
    runShots(g, 500);               // чёрная дыра: fieldT 3.0 с
    const v = g.catAt(1, 1);
    return {
      dead: !v.alive, hp: v.hp,
      dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
      kills0: g.stats.kills[0], kills1: g.stats.kills[1],
      deaths1: g.stats.deaths[1], causeBoom: g.stats.causes['boom'] || 0,
      pendingOver: g.pendingOver,
    };
  })();
`);
const s3 = ev('e3');
t('чёрная дыра из ящика: жертва погибла (hp 0, не жива)', s3.dead && s3.hp === 0);
t('чёрная дыра из ящика: урон/фраги не начислены ни команде',
  s3.dmg0 === 0 && s3.dmg1 === 0 && s3.kills0 === 0 && s3.kills1 === 0);
t('чёрная дыра из ящика: смерть учтена как потеря команды жертвы (deaths/causes)',
  s3.deaths1 === 1 && s3.causeBoom === 1);
t('матч не завершён prematurely (у команды 1 есть выживший)', s3.pendingOver === -1);

/* =====================================================================
   4. Пузырь (field push, dmg 0): поля без взрыва — кот цел, статистика чиста
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 4000, 585],
      [1, 1, 1060, 585],
      [0, 0, 3000, 585],
    ]);
    mkCrate(g, 1000, 570, WI.balloon);
    g.crateBoom(0);
    const p = g.projectiles[0];
    const owner = p ? p.owner : null;
    runShots(g, 300);               // bubble fieldT 1.3 с — без взрыва (dmg 0)
    const v = g.catAt(1, 1);
    return {
      owner, hp: v.hp, shotsLeft: g.projectiles.length,
      dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
    };
  })();
`);
const s4 = ev('e4');
t('пузырь из ящика: поле с owner -1', s4.owner === -1);
t('пузырь из ящика: без взрыва — кот не получил урона, снаряд убран',
  s4.hp === 100 && s4.shotsLeft === 0);
t('пузырь из ящика: статистика чиста', s4.dmg0 === 0 && s4.dmg1 === 0);

/* =====================================================================
   5. Регрессия: общая ветка crateBoom (тяжёлый корм) нейтральна как раньше
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 4000, 585],
      [1, 1, 1060, 585],
      [0, 0, 3000, 585],
    ]);
    mkCrate(g, 1000, 570, WI.rock);
    g.crateBoom(0);                 // impactProjectile → explode мгновенно (owner -1)
    const v = g.catAt(1, 1);
    return {
      hp: v.hp, lastHitBy: v.lastHitBy,
      dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
    };
  })();
`);
const s5 = ev('e5');
t('регрессия (тяжёлый корм): урон есть, атрибуции нет (owner -1 — как было)',
  s5.hp < 100 && s5.dmg0 === 0 && s5.dmg1 === 0 && s5.lastHitBy === -1);

/* =====================================================================
   6. Регрессия: поле, брошенное ИГРОКОМ (owner = команда), атрибутируется
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 4000, 585],            // «стрелок» (ownerIdx 0) — далеко
      [0, 0, 1060, 585],            // жертва рядом с точкой поля
    ]);
    /* как в tryFire: снаряд с owner/ownerIdx стрелявшего */
    const p = { kind: 'mint', w: WI.mint, x: 1000, y: 570, vx: 0, vy: 0, fuse: 0, owner: 1, ownerIdx: 0, t: 0, st: 0 };
    g.projectiles.push(p);
    g.armField(p, WEAPONS[WI.mint]);
    runShots(g, 400);
    const v = g.catAt(0, 0);
    return {
      hp: v.hp, lastHitBy: v.lastHitBy,
      dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1],
      shooterDmg: g.catAt(1, 0).dmg,
    };
  })();
`);
const s6 = ev('e6');
t('регрессия (мята ИГРОКОМ): урон атрибутирован команде стрелявшего',
  s6.hp < 100 && s6.dmg1 > 0 && s6.dmg0 === 0 && s6.lastHitBy === 1);
t('регрессия (мята ИГРОКОМ): личный урон зачётчику (MVP) начислен', s6.shooterDmg > 0);

/* =====================================================================
   7. Смоук: crateBoom + 40 кадров updateSprays/updateProjectiles для всего
      пула ящиков — без исключений (среда не должна ни во что падать)
   ===================================================================== */
ev(`
  globalThis.e7 = (function () {
    const bad = [];
    for (let i = 0; i < WEAPONS.length; i++) {
      if (WEAPONS[i].ammo === Infinity || WEAPONS[i].build || WEAPONS[i].secret) continue;
      let err = null;
      try {
        const g = mkGame(mkFlat());
        mkRoster(g, [
          [1, 0, 4000, 585],
          [1, 1, 1060, 585],        // жертва в зоне многих веток
          [0, 0, 3000, 585],
        ]);
        mkCrate(g, 1000, 570, i);
        g.crateBoom(0);
        for (let f = 0; f < 40; f++) { g.updateSprays(1 / 60); g.updateProjectiles(1 / 60); }
      } catch (e) { err = WEAPONS[i].key + ': ' + e; }
      if (err) bad.push(err);
    }
    return { bad };
  })();
`);
const s7 = ev('e7');
t('смоук: crateBoom + 40 кадров для всего пула ящиков без ошибок'
  + (s7.bad.length ? ' — ' + s7.bad.join('; ') : ''), s7.bad.length === 0);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
