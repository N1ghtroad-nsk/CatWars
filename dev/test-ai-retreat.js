/* Headless-проверка отхода бота после выстрела (идея бэклога №29):
   после УСПЕШНОГО выстрела цель перемещения aiGoalX разворачивается ПРОТИВ
   точки угрозы (баллистика/молоко — цель прицела; молния/авиаудар/лавовый
   удар — БЛИЖАЙШИЙ враг, его сам берёт tryFire), а в окне отхода (фаза
   flight + retreatT > 0) aiThink НЕ гоняется за ящиками припасов.
   Без этого бот в окно отхода продолжает идти НАВСТРЕЧУ врагу и заходит в
   урон собственным выстрелом: мята/чёрная дыра тянут всех к центру поля
   (fieldR 200–240) и взрываются, мина срабатывает на ЛЮБОГО кота
   (triggerR 84), бомбы авиаудара падают на цель, молния оставляет лужу
   лавы на месте удара.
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
// worldFromScreen живёт в render.js (стенд его не грузит): заглушка для
// updateCamera трактует aim.screen как мировые координаты (как в test-mg.js)
vm.runInContext(`Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.FISH_WI = WEAPONS.findIndex(w => w.key === 'fish');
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
  /* РОВНАЯ земля (грунт 600) — с explode/surfaceY/lavaProfile для смоука
     полного цикла update (рыба взрывается о грунт) */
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
const AI_RETREAT_MIN = ev('AI_RETREAT_MIN');
const AI_RETREAT_MAX = ev('AI_RETREAT_MAX');
t('структура: AI_RETREAT_MIN < AI_RETREAT_MAX', AI_RETREAT_MIN < AI_RETREAT_MAX);
t('структура: _aiRetreat — метод Game.prototype', ev('typeof Game.prototype._aiRetreat') === 'function');

/* =====================================================================
   1. _aiRetreat: цель разворачивается ПРОТИВ точки угрозы
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [[1, 0, 1000, 585]]);
    const me = g.catAt(1, 0);
    // угроза СПРАВА (1400) — цель УЛЕВО, в диапазоне [1000-MAX, 1000-MIN]
    g._aiRetreat(me, 1400);
    const right = { goal: g.aiGoalX };
    // угроза СЛЕВА (600) — цель ВПРАВО
    g._aiRetreat(me, 600);
    const left = { goal: g.aiGoalX };
    // край мира: бот у левой границы (x=80), угроза справа — кламп к 60,
    // НЕ разворот к угрозе
    const edge = mkGame(mkFlat());
    mkRoster(edge, [[1, 0, 80, 585]]);
    edge._aiRetreat(edge.catAt(1, 0), 1400);
    const edgeGoal = edge.aiGoalX;
    // таймеры блуждания/тупика/застревания сбрасываются
    g._aiRetreat(me, 1400);
    g.aiWanderT = 5; g.aiBlockedT = 5; g.aiStuckT = 5;
    g._aiRetreat(me, 1400);
    const timers = { w: g.aiWanderT, b: g.aiBlockedT, s: g.aiStuckT };
    return { right, left, edgeGoal, timers };
  })();
`);
const s1 = ev('e1');
t('_aiRetreat: угроза справа — цель УЛЕВО от бота (дистанция MIN..MAX)',
  s1.right.goal <= 1000 - AI_RETREAT_MIN && s1.right.goal >= 1000 - AI_RETREAT_MAX);
t('_aiRetreat: угроза слева — цель ВПРАВО от бота (дистанция MIN..MAX)',
  s1.left.goal >= 1000 + AI_RETREAT_MIN && s1.left.goal <= 1000 + AI_RETREAT_MAX);
t('_aiRetreat: у края мира цель клампится (не разворачивается к угрозе)',
  s1.edgeGoal === 60);
t('_aiRetreat: таймеры блуждания/тупика/застревания сброшены',
  s1.timers.w === 0 && s1.timers.b === 0 && s1.timers.s === 0);

/* =====================================================================
   2. aiShoot (баллистика): выстрел ИЛИ отход — только при успехе;
      угроза = цель прицела
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);        // пул бота = только рыба (баллистика, ∞)
    mkRoster(g, [
      [1, 0, 1000, 585, 100],       // бот
      [0, 0, 1600, 585, 100],       // враг СПРАВА
    ]);
    g.aiPlanTurn();
    g.aiShoot();
    const p = g.projectiles[0];
    return {
      fired: g.projectiles.length === 1,
      kind: p ? p.kind : null,
      vx: p ? p.vx : 0,             // >0 — выстрел ВПРАВО (к врагу)
      goal: g.aiGoalX,              // отход УЛЕВО (против врага)
      retreatOpen: g.retreatT > 0,  // окно отхода открыто выстрелом
      phase: g.phase,
    };
  })();
`);
const s2 = ev('e2');
t('aiShoot: выстрел баллистикой (рыба вправо, к врагу)', s2.fired && s2.kind === 'fish' && s2.vx > 0);
t('aiShoot: после выстрела цель перемещения — ПРОТИВ врага (отход УЛЕВО)',
  s2.goal <= 1000 - AI_RETREAT_MIN && s2.goal >= 1000 - AI_RETREAT_MAX);
t('aiShoot: окно отхода открыто (retreatT > 0, фаза flight)', s2.retreatOpen && s2.phase === 'flight');

/* =====================================================================
   3. aiShoot (молния): угроза = БЛИЖАЙШИЙ враг (его берёт tryFire),
      а не закоммиченная цель прицела
   ===================================================================== */
ev(`
  globalThis.__origRandom = Math.random;
  Math.random = () => 0.0;          // молния выбирается детерминированно (0 < 0.5)
  globalThis.e3 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, ZAP_WI);
    mkRoster(g, [
      [1, 0, 1000, 585, 100],       // бот
      [0, 0, 700, 585, 100],        // БЛИЖАЙШИЙ враг (слева, d=300)
      [0, 1, 1600, 585, 100],       // дальний враг (справа, d=600) — ЦЕЛЬ прицела
    ]);
    g.aiTarget = g.catAt(0, 1);     // закоммитим дальнюю цель
    g.aiShoot();
    const p = g.projectiles[0];
    return {
      zapCharged: g.zapPending !== null,   // выстрел молнии случился
      proj: p ? p.kind : null,
      goal: g.aiGoalX,              // отход ВПРАВО (против БЛИЖАЙШЕГО слева)
      retreatOpen: g.retreatT > 0,
    };
  })();
  Math.random = globalThis.__origRandom;
`);
const s3 = ev('e3');
t('aiShoot: молния — выстрел случился (zapPending)', s3.zapCharged === true);
t('aiShoot: молния — отход ПРОТИВ БЛИЖАЙШЕГО врага (вправо), а не дальней цели',
  s3.goal >= 1000 + AI_RETREAT_MIN && s3.goal <= 1000 + AI_RETREAT_MAX);

/* =====================================================================
   4. aiShoot (молоко): выстрел ИЛИ отход; угроза = цель прицела
   ===================================================================== */
ev(`
  globalThis.__origRandom2 = Math.random;
  Math.random = () => 0.0;          // ветка молока детерминированна (0 < 0.5)
  globalThis.e4 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, MILK_WI2);
    mkRoster(g, [
      [1, 0, 1000, 585, 30],        // бот ранен (< 45 — ситуативное молоко)
      [0, 0, 1600, 585, 100],       // враг СПРАВА
    ]);
    g.aiPlanTurn();
    g.aiShoot();
    const p = g.projectiles[0];
    return {
      kind: p ? p.kind : null,
      goal: g.aiGoalX,              // отход УЛЕВО (против врага)
      fired: g.projectiles.length === 1,
    };
  })();
  Math.random = globalThis.__origRandom2;
`);
const s4 = ev('e4');
t('aiShoot: раненый бот выливает молоко И отходит от врага',
  s4.fired && s4.kind === 'milk' && s4.goal <= 1000 - AI_RETREAT_MIN);

/* =====================================================================
   5. aiThink В ОКНЕ ОТХОДА: не гоняется за ящиками (цель «бежать»)
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [[1, 0, 1000, 585]]);
    const me = g.catAt(1, 0);
    me.onGround = true;
    // ящик СПРАВА (1300) — на стороне врага/взрыва; цель отхода УЛЕВО (700)
    g.crates = [{ x: 1300, y: 585, landed: true }];
    g.aiGoalX = 700;
    g.phase = 'flight'; g.retreatT = 2.0;   // окно отхода открыто
    g.aiThink(0.1);
    const retreating = { dir: g.aiDir, chaseT: g.aiChaseT, noCrate: g.aiNoCrate, dead: g.aiDeadCrates.length };
    // РЕГРЕССИЯ: в фазе прицела ящик всё ещё важнее плана
    g.phase = 'aim'; g.retreatT = 0;
    g.aiChaseT = 0;
    g.aiThink(0.1);
    const aiming = { dir: g.aiDir, chaseT: g.aiChaseT };
    return { retreating, aiming };
  })();
`);
const s5 = ev('e5');
t('aiThink в отходе: НЕ гоняется за ящиком — идёт к цели отхода (влево)',
  s5.retreating.dir === -1);
t('aiThink в отходе: погоня за ящиком не стартует (chaseT 0, ящик не мёртвый)',
  s5.retreating.chaseT === 0 && s5.retreating.noCrate === false && s5.retreating.dead === 0);
t('aiThink в прицеле (регрессия): ящик по-прежнему важнее плана (вправо)',
  s5.aiming.dir === 1 && s5.aiming.chaseT > 0);

/* =====================================================================
   6. tryFire ОТКАЗАН (стан) — цель отхода НЕ меняется, выстрела нет
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [[1, 0, 1000, 585, 100], [0, 0, 1600, 585, 100]]);
    g.aiGoalX = 900;
    g.catAt(1, 0).lockT = 1.0;      // кот оглушён — tryFire вернёт false
    g.aiShoot();
    return {
      noShot: g.projectiles.length === 0,
      goalKept: g.aiGoalX === 900,
    };
  })();
`);
const s6 = ev('e6');
t('aiShoot при стане: выстрела нет — цель отхода не тронута', s6.noShot && s6.goalKept);

/* =====================================================================
   7. Смоук полного цикла: бот выстрелил и за кадры отхода УДАЛИЛСЯ
      от врага (минимум MIN px; блуждание после цели не важно — меряем
      максимальное удаление)
   ===================================================================== */
ev(`
  globalThis.e7 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [
      [1, 0, 1000, 585, 100],       // бот
      [0, 0, 1600, 585, 100],       // враг СПРАВА
    ]);
    g.aiPlanTurn();
    g.aiT = 0.01;                   // выстрел на первом же кадре
    const x0 = g.catAt(1, 0).x;
    let minX = x0, err = null;
    try {
      for (let i = 0; i < 300; i++) {  // 5 секунд: выстрел → отход → settle → passTurn
        g.update(1 / 60);
        const me = g.catAt(1, 0);
        if (me.x < minX) minX = me.x;
      }
    } catch (e) { err = String(e); }
    return {
      err,
      shots: g.stats.shots[1],
      minDist: x0 - minX,           // максимальное удаление от старта (влево)
      phase: g.phase,
    };
  })();
`);
const s7 = ev('e7');
t('смоук: выстрел случился (stats.shots[1] = 1)', s7.err === null && s7.shots === 1);
t('смоук: бот за окно отхода удалился от врага минимум на AI_RETREAT_MIN',
  s7.err === null && s7.minDist >= AI_RETREAT_MIN - 20);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
