/* Headless-проверка «Бот различает мимиков» (идея бэклога №32):
   1) _aiCrate НЕ гоняется за ящиком-мимиком (укус стоил бы 25 hp — каждый
      четвёртый ящик развозки для бота был ловушкой, хотя игрок зуб под
      крышкой видит: флаг едет в 4-м поле sc снапшота);
   2) приземлившийся мимик РЯДОМ с врагом (≤ AI_MIMIC_R) — бот подрывает
      ящик выстрелом издалека (содержимое детонирует НА МЕСТЕ ящика —
      crateBoom, и бьёт по врагу), а бот и его коты держатся дальше
      AI_MIMIC_SAFE (содержимое скрыто: поля тянут на 200–240, динамит
      бьёт на 120); выстрел — баллистика, взрывающаяся при ударе.
   Грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-ai-retreat.js. */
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
// безопасное чтение констант: на HEAD без фичи их нет — ev бросил бы
// ReferenceError, а тест должен считать FAIL, а не падать
const evOr = (expr, dflt) => { try { return ev(expr); } catch (e) { return dflt; } };

// ---- глушим звук (конвенция отладки) ----
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
// worldFromScreen живёт в render.js (стенд его не грузит): заглушка для
// updateCamera трактует aim.screen как мировые координаты (как в test-mg.js)
vm.runInContext(`Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.FISH_WI = WEAPONS.findIndex(w => w.key === 'fish');
  globalThis.POT_WI = WEAPONS.findIndex(w => w.key === 'pot');
  globalThis.ZAP_WI = WEAPONS.findIndex(w => w.key === 'zap');
  globalThis.MILK_WI2 = WEAPONS.findIndex(w => w.key === 'milk');
  /* базовая игра ИИ: ход команды 1 (бот), фаза прицела */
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
  /* ростер ПОЗИЦИОННЫЙ (catAt(team,idx)=cats[team*CATS_PER_TEAM+idx]);
     пустые слоты — мёртвые dummy. list: [team, idx, x, y, hp] */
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
  /* РОВНАЯ земля (грунт 600) — с explode/surfaceY для смоука полного цикла */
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
      surfaceY: () => 600,
      lavaProfile: (seed) => ({ hw: 12, heights: new Array(25).fill(3) }),
      slipProfile: (seed, spread) => ({ hw: 10, heights: [] }),
    };
  };
  /* ограничить пул бота одним оружием (индекс wi) — детерминированный выстрел */
  globalThis.onlyAmmo = function (g, team, wi) {
    const a = g.teamAmmo[team];
    for (let i = 0; i < a.length; i++) a[i] = 0;
    a[wi] = WEAPONS[wi].ammo === Infinity ? Infinity : 5;
  };
`, ctx);

/* =====================================================================
   0. Структура: константы и метод определены
   ===================================================================== */
const AI_MIMIC_R = evOr('AI_MIMIC_R', -1);
const AI_MIMIC_SAFE = evOr('AI_MIMIC_SAFE', -1);
const AI_MIMIC_HIT_D = evOr('AI_MIMIC_HIT_D', -1);
const AI_MIMIC_TRAP_CHANCE = evOr('AI_MIMIC_TRAP_CHANCE', -1);
t('структура: AI_MIMIC_R < AI_MIMIC_SAFE (жертва внутри зоны, стрелок снаружи)', AI_MIMIC_R < AI_MIMIC_SAFE);
t('структура: AI_MIMIC_HIT_D > 0, AI_MIMIC_TRAP_CHANCE в (0, 1)', AI_MIMIC_HIT_D > 0 && AI_MIMIC_TRAP_CHANCE > 0 && AI_MIMIC_TRAP_CHANCE < 1);
t('структура: _aiMimicTrap — метод Game.prototype', ev('typeof Game.prototype._aiMimicTrap') === 'function');

/* =====================================================================
   1. Слой 1: _aiCrate НЕ гоняется за мимиком (обычный ящик — регрессия)
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [[1, 0, 1000, 585]]);
    const me = g.catAt(1, 0);
    me.onGround = true;
    // единственный ящик — мимик: целью не выбирается
    g.crates = [{ x: 1300, y: 585, landed: true, mimic: true }];
    const mimicSkipped = g._aiCrate(me) === null;
    // РЕГРЕССИЯ: обычный ящик — по-прежнему цель
    g.crates = [{ x: 1300, y: 585, landed: true }];
    const normalTaken = g._aiCrate(me) === g.crates[0];
    // aiThink: за мимиком не бежим (идём к цели 600 УЛЕВО — убегаем от ящика СПРАВА)
    g.crates = [{ x: 1300, y: 585, landed: true, mimic: true }];
    g.aiGoalX = 600; g.phase = 'aim'; g.retreatT = 0; g.aiChaseT = 0;
    g.aiThink(0.1);
    const think = { dir: g.aiDir, chaseT: g.aiChaseT, dead: g.aiDeadCrates.length };
    // aiPlanTurn: цель перемещения — НЕ на мимик (детерминированный рандом)
    globalThis.__r1 = Math.random;
    Math.random = () => 0.99;   // ветка «перемещение» (0.99 >= 0.6)
    const g2 = mkGame(mkFlat());
    mkRoster(g2, [[1, 0, 1000, 585], [0, 0, 2400, 585]]);
    g2.crates = [{ x: 1300, y: 585, landed: true, mimic: true }];
    g2.aiPlanTurn();
    const plan = { goal: g2.aiGoalX };
    Math.random = globalThis.__r1;
    return { mimicSkipped, normalTaken, think, plan };
  })();
`);
const s1 = ev('e1');
t('слой 1: _aiCrate пропускает мимик (null при единственном мимике)', s1.mimicSkipped);
t('слой 1: обычный ящик — цель (регрессия погони)', s1.normalTaken);
t('слой 1: aiThink не стартует погоню за мимиком (chaseT 0, идёт к цели 600)',
  s1.think.dir === -1 && s1.think.chaseT === 0 && s1.think.dead === 0);
t('слой 1: aiPlanTurn не ставит цель на мимик', s1.plan.goal !== 1300);

/* =====================================================================
   2. Слой 2: гейты _aiMimicTrap (когда ловушка НЕ предлагается)
   ===================================================================== */
ev(`
  globalThis.__r2 = Math.random;
  Math.random = () => 0.0;   // шанс ловушки проходит (0 < 0.65)
  globalThis.e2 = (function () {
    // HEAD без фичи: _aiMimicTrap нет — все проверки гейтов FAIL, без краша
    if (typeof Game.prototype._aiMimicTrap !== 'function') {
      return { valid: false, wiValid: false, foeFar: false, botNear: false, allyNear: false, chanceMiss: false, wall: false, zapOnly: false, milkOnly: false, plainCrate: false, airborne: false };
    }
    /* валидная конфигурация: бот 600, мимик 1000, враг 1045 (45 px от ящика) */
    const mk = function (opt) {
      const g = mkGame(opt && opt.wall ? (function () {
        const fl = mkFlat();
        const solid = fl.isSolid;
        fl.isSolid = (x, y) => solid(x, y) || (x >= 780 && x <= 830); // стена между ботом и ящиком
        return fl;
      })() : mkFlat());
      onlyAmmo(g, 1, opt && opt.wi !== undefined ? opt.wi : FISH_WI);
      const roster = [];
      roster.push([1, 0, opt && opt.botX !== undefined ? opt.botX : 600, 585, 100]);
      if (opt && opt.allyX !== undefined) roster.push([1, 1, opt.allyX, 585, 100]);
      if (opt && opt.foeX !== undefined) roster.push([0, 0, opt.foeX, 585, 100]);
      mkRoster(g, roster);
      g.crates = opt && opt.noCrate ? [] : [{ x: 1000, y: 585, landed: !(opt && opt.airborne), mimic: true }];
      return g;
    };
    const out = {};
    // валидная конфигурация — ловушка есть (враг ОБЯЗАТЕЛЕН: без жертвы
    // ловушка отклоняется гейтом foeNear, и гейты ниже были бы пустыми)
    const g0 = mk({ foeX: 1045 });
    const trap = g0._aiMimicTrap(g0.catAt(1, 0));
    out.valid = trap !== null && trap.cr === g0.crates[0] && trap.d < AI_MIMIC_HIT_D;
    out.wiValid = trap !== null && (function () {
      const w = WEAPONS[trap.wi];
      // пул ловушки повторяет фильтр _aiMimicTrap: баллистика ИИ, взрывом при
      // ударе (radius > 0), без отскока/раннера/молнии/авиаудара/лавы; молоко —
      // не оружие урона. Поля (мята/чёрная дыра) РАЗРЕШЕНЫ: их тянущее поле
      // (240/200) перекрыто радиусом безопасности AI_MIMIC_SAFE (300)
      return w.ai && w.radius > 0 && !(w.bounce > 0) && !w.zap && !w.plane &&
        !w.lava && !w.runner && trap.wi !== MILK_WI2;
    })();
    // враг ДАЛЕКО от ящика (445 px) — жертвы нет
    const gFoe = mk({ foeX: 1445 });
    out.foeFar = gFoe._aiMimicTrap(gFoe.catAt(1, 0)) === null;
    // бот САМ близко к ящику (150 px) — враг у ящика ЕСТЬ, отсекает дистанция бота
    const gBot = mk({ foeX: 1045, botX: 850 });
    out.botNear = gBot._aiMimicTrap(gBot.catAt(1, 0)) === null;
    // союзник близко к ящику (100 px) — враг у ящика ЕСТЬ, отсекает своя сторона
    const gAlly = mk({ foeX: 1045, allyX: 900 });
    out.allyNear = gAlly._aiMimicTrap(gAlly.catAt(1, 0)) === null;
    // шанс не прошёл (0.99 >= 0.65)
    Math.random = () => 0.99;
    const gChance = mk({ foeX: 1045 });
    out.chanceMiss = gChance._aiMimicTrap(gChance.catAt(1, 0)) === null;
    Math.random = () => 0.0;
    // стена между ботом и ящиком — выстрел недостижим (bestD >= AI_MIMIC_HIT_D)
    const gWall = mk({ foeX: 1045, wall: true });
    out.wall = gWall._aiMimicTrap(gWall.catAt(1, 0)) === null;
    // нет оружия ловушки: только молния (ящик не наводится) / только молоко
    const gZap = mk({ foeX: 1045, wi: ZAP_WI });
    out.zapOnly = gZap._aiMimicTrap(gZap.catAt(1, 0)) === null;
    const gMilk = mk({ foeX: 1045, wi: MILK_WI2 });
    out.milkOnly = gMilk._aiMimicTrap(gMilk.catAt(1, 0)) === null;
    // ящик НЕ мимик / НЕ приземлился — ловушки нет
    const gPlain = mkGame(mkFlat());
    onlyAmmo(gPlain, 1, FISH_WI);
    mkRoster(gPlain, [[1, 0, 600, 585], [0, 0, 1045, 585]]);
    gPlain.crates = [{ x: 1000, y: 585, landed: true }];
    out.plainCrate = gPlain._aiMimicTrap(gPlain.catAt(1, 0)) === null;
    const gAir = mkGame(mkFlat());
    onlyAmmo(gAir, 1, FISH_WI);
    mkRoster(gAir, [[1, 0, 600, 585], [0, 0, 1045, 585]]);
    gAir.crates = [{ x: 1000, y: 585, landed: false, mimic: true }];
    out.airborne = gAir._aiMimicTrap(gAir.catAt(1, 0)) === null;
    return out;
  })();
  Math.random = globalThis.__r2;
`);
const s2 = ev('e2');
t('слой 2: валидная конфигурация — ловушка найдена (цель = мимик, дистанция достижима)', s2.valid);
t('слой 2: оружие ловушки — баллистика ИИ (radius > 0, без отскока/раннера/молнии/авиа)', s2.wiValid);
t('гейт: враг ДАЛЕКО от ящика — ловушки нет', s2.foeFar);
t('гейт: бот САМ близко (< AI_MIMIC_SAFE) — ловушки нет', s2.botNear);
t('гейт: союзник близко (< AI_MIMIC_SAFE) — ловушки нет', s2.allyNear);
t('гейт: шанс не прошёл (Math.random >= AI_MIMIC_TRAP_CHANCE) — ловушки нет', s2.chanceMiss);
t('гейт: стена между ботом и ящиком — выстрел недостижим, ловушки нет', s2.wall);
t('гейт: только молния в пуле — ящик не наводится, ловушки нет', s2.zapOnly);
t('гейт: только молоко в пуле — ловушки нет', s2.milkOnly);
t('гейт: ящик НЕ мимик — ловушки нет', s2.plainCrate);
t('гейт: ящик в полёте (не приземлился) — ловушки нет', s2.airborne);

/* =====================================================================
   3. aiShoot: ловушка — выстрел по ящику, отход ПРОТИВ ящика
   ===================================================================== */
ev(`
  globalThis.__r3 = Math.random;
  Math.random = () => 0.0;
  globalThis.e3 = (function () {
    // HEAD без фичи: ловушка не выстреливает — все проверки FAIL, без краша
    if (typeof Game.prototype._aiMimicTrap !== 'function') {
      return { fired: false, kind: null, vx: 0, ammo: 99, goal: 9999, retreatOpen: false, phase: '', shots: 99 };
    }
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, POT_WI);   // горшок: заряды конечны — трата видна
    mkRoster(g, [
      [1, 0, 600, 585, 100],       // бот (400 px от ящика)
      [0, 0, 1045, 585, 100],      // враг — 45 px от ящика
    ]);
    g.crates = [{ x: 1000, y: 585, landed: true, mimic: true }];
    g.aiPlanTurn();
    g.aiShoot();
    const p = g.projectiles[0];
    return {
      fired: g.projectiles.length === 1,
      kind: p ? p.kind : null,
      vx: p ? p.vx : 0,             // >0 — выстрел ВПРАВО (к ящику)
      ammo: g.teamAmmo[1][POT_WI],  // 5 → 4
      goal: g.aiGoalX,              // отход УЛЕВО (против ящика на 1000)
      retreatOpen: g.retreatT > 0,
      phase: g.phase,
      shots: g.stats.shots[1],
    };
  })();
  Math.random = globalThis.__r3;
`);
const s3 = ev('e3');
t('aiShoot: ловушка — выстрел состоялся (горшок вправо, к ящику)', s3.fired && s3.kind === 'pot' && s3.vx > 0);
t('aiShoot: заряд потрачен (5 → 4)', s3.ammo === 4);
t('aiShoot: фаза flight + окно отхода открыто', s3.phase === 'flight' && s3.retreatOpen);
t('aiShoot: отход ПРОТИВ ящика (цель УЛЕВО от бота)', s3.goal <= 600 - ev('AI_RETREAT_MIN'));
t('aiShoot: stats.shots +1', s3.shots === 1);

/* =====================================================================
   4. Интеграция: выстрел по мимику детонирует ящик и бьёт по врагу
      (точные параметры ловушки — без шума; физика честная: подшаги,
       прямое попадание dist < 26 → crateBoom → содержимое взрывается
       НА МЕСТЕ ящика)
   ===================================================================== */
ev(`
  globalThis.__r4 = Math.random;
  Math.random = () => 0.0;
  globalThis.e4 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, POT_WI);
    mkRoster(g, [
      [1, 0, 600, 585, 100],
      [0, 0, 1045, 585, 100],      // враг — 45 px от ящика (в радиусе горшка 105)
    ]);
    g.crates = [{ x: 1000, y: 585, landed: true, mimic: true }];
    // HEAD без фичи: метода нет — trap null, проверки упавшие (без краша)
    const trap = typeof g._aiMimicTrap === 'function' ? g._aiMimicTrap(g.catAt(1, 0)) : null;
    if (!trap) return { err: 'trap is null' };
    g.tryFire(1, trap.a * Math.PI / 180, trap.p, trap.wi);
    const hp0 = g.catAt(0, 0).hp;
    let err = null;
    try {
      for (let i = 0; i < 240 && g.crates.length > 0; i++) g.update(1 / 60);
    } catch (e) { err = String(e); }
    return { err, crates: g.crates.length, hp: g.catAt(0, 0).hp, hp0 };
  })();
  Math.random = globalThis.__r4;
`);
const s4 = ev('e4');
t('интеграция: ящик-мимик подорван выстрелом (crates пусты)', s4.err === null && s4.crates === 0);
t('интеграция: враг рядом получил урон содержимым (hp < 100)', s4.err === null && s4.hp < s4.hp0);

/* =====================================================================
   5. Регрессия: без мимика — обычная схема выстрела по врагу
   ===================================================================== */
ev(`
  globalThis.__r5 = Math.random;
  Math.random = () => 0.99;   // молния НЕ выбирается (0.99 >= 0.5), ветка «перемещение»
  globalThis.e5 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [
      [1, 0, 1000, 585, 100],
      [0, 0, 1600, 585, 100],      // враг СПРАВА
    ]);
    g.crates = [{ x: 1200, y: 585, landed: true }];  // обычный ящик — не ловушка
    g.aiPlanTurn();
    g.aiShoot();
    return {
      fired: g.projectiles.length === 1,
      kind: g.projectiles[0] ? g.projectiles[0].kind : null,
      vx: g.projectiles[0] ? g.projectiles[0].vx : 0,  // >0 — вправо, к врагу
    };
  })();
  Math.random = globalThis.__r5;
`);
const s5 = ev('e5');
t('регрессия: без мимика — обычный выстрел по врагу (рыба вправо)', s5.fired && s5.kind === 'fish' && s5.vx > 0);

/* =====================================================================
   6. Смоук: 10 секунд матча с мимиком на карте — без исключений
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [
      [1, 0, 600, 585, 100],
      [0, 0, 1045, 585, 100],
      [0, 1, 2000, 585, 100],
    ]);
    g.crates = [{ x: 1000, y: 585, landed: true, mimic: true }];
    g.aiPlanTurn();
    g.aiT = 0.01;                  // выстрел на первом же кадре
    let err = null;
    try {
      for (let i = 0; i < 600; i++) g.update(1 / 60);
    } catch (e) { err = String(e); }
    return { err, shots: g.stats.shots[1] };
  })();
`);
const s6 = ev('e6');
t('смоук: 10 с матча с мимиком — без исключений, выстрел бота состоялся', s6.err === null && s6.shots >= 1);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
