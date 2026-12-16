/* Headless-проверка «умного» выбора цели ботом «Дворовые»:
   вместо «первый живой враг из списка» бот оценивает ВСЕХ живых врагов:
   - раненого выгодно добить (низкий hp — приоритет);
   - ближнего легче достать и попасть;
   - у кромки (обрыв/вода) откидка доделывает врага за нас.
   Цель коммитится на ход (aiPlanTurn → aiTarget) и используется в aiShoot;
   если цель погибла — выбирается заново.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-dynfall.js. */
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
  globalThis.FISH_WI = WEAPONS.findIndex(w => w.key === 'fish');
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
  /* РОВНАЯ земля (грунт 600) */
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
  /* КРАЙ ОБРЫВА: платформа x < 520 (грунт 600), за краём — пропасть (грунт 900) */
  globalThis.mkCliff = function () {
    return {
      w: 5200, h: 1500,
      isSolid: (x, y) => (x < 520 ? y >= 600 : y >= 900),
      groundY: () => 600,
      explode: () => ({ removed: 0, floods: [] }),
    };
  };
  /* ПЛЯЖУН: грунт везде 1100, вода (маска) x >= 100 при y >= 1080 — кот у кромки воды */
  globalThis.mkShoal = function () {
    const w = 300, h = 1200;
    const mask = new Uint8Array(w * h);
    for (let y = 1080; y < h; y++) for (let x = 100; x < w; x++) mask[y * w + x] = 1;
    return {
      w, h, waterMask: mask,
      isSolid: (x, y) => y >= 1100,
      groundY: () => 1100,
      explode: () => ({ removed: 0, floods: [] }),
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
   0. Конструктор инициализирует aiTarget = null
   ===================================================================== */
t('конструктор: aiTarget = null (цель не переезжает между партиями)',
  ev('new Game().aiTarget') === null);

/* =====================================================================
   1. _aiEdgeNear: ровно / обрыв / кромка воды
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const flat = mkGame(mkFlat());
    mkRoster(flat, [[1, 0, 500, 585]]);
    const mid = flat.cats[CATS_PER_TEAM];           // бот в центре ровной земли
    const cliff = mkGame(mkCliff());
    mkRoster(cliff, [[1, 0, 480, 585]]);
    const atEdge = cliff.catAt(1, 0);
    const cliff2 = mkGame(mkCliff());
    mkRoster(cliff2, [[1, 0, 300, 585]]);
    const midPlateau = cliff2.catAt(1, 0);
    const shoal = mkGame(mkShoal());
    mkRoster(shoal, [[1, 0, 60, 1085]]);            // кот у самой кромки воды
    const atWater = shoal.catAt(1, 0);
    return {
      mid: flat._aiEdgeNear(mid),
      atEdge: cliff._aiEdgeNear(atEdge),
      midPlateau: cliff2._aiEdgeNear(midPlateau),
      atWater: shoal._aiEdgeNear(atWater),
    };
  })();
`);
const s1 = ev('e1');
t('_aiEdgeNear: ровная земля вдали от кромки — false', s1.mid === false);
t('_aiEdgeNear: кот у края обрыва — true', s1.atEdge === true);
t('_aiEdgeNear: кот в середине платформы — false', s1.midPlateau === false);
t('_aiEdgeNear: кот у кромки воды — true', s1.atWater === true);

/* =====================================================================
   2. _aiScoreTarget / _aiPickTarget: раненый > здоровый, ближний > дальнего,
      кромка даёт бонус; мёртвых и своих игнорирует; нет врагов — null
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 1000, 585],            // бот
      [0, 0, 1400, 585, 10],        // раненый W (близко)
      [0, 1, 1420, 585, 100],       // здоровый H (чуть дальше)
      [0, 2, 2500, 585, 100],       // здоровый дальний D
    ]);
    const bot = g.catAt(1, 0);
    const W = g.catAt(0, 0), H = g.catAt(0, 1), D = g.catAt(0, 2);
    const pick = g._aiPickTarget(bot);
    // ближний > дальнего при равном hp: сравним W(ближний раненый) и D(дальний здоровый)
    const near = g.catAt(0, 0);
    return {
      pickIsW: pick === W,
      pickIsNear: pick === near,
      scoreW: g._aiScoreTarget(bot, W),
      scoreH: g._aiScoreTarget(bot, H),
      // нет живых врагов
      noneGame: (function () {
        const g2 = mkGame(mkFlat());
        mkRoster(g2, [[1, 0, 1000, 585], [0, 0, 1400, 585]]);
        g2.catAt(0, 0).alive = false;
        return g2._aiPickTarget(g2.catAt(1, 0)) === null;
      })(),
      // мёртвых и своих игнорирует: живой только враг
      skipGame: (function () {
        const g3 = mkGame(mkFlat());
        mkRoster(g3, [[1, 0, 1000, 585], [1, 1, 1100, 585], [0, 0, 1400, 585], [0, 1, 1500, 585]]);
        g3.catAt(0, 1).alive = false;      // один враг мёртв
        const p = g3._aiPickTarget(g3.catAt(1, 0));
        return p === g3.catAt(0, 0);        // свой (team1) не выбран, мёртвый пропущен
      })(),
    };
  })();
`);
const s2 = ev('e2');
t('_aiPickTarget: выбирает раненого, а не первого в списке', s2.pickIsW === true);
t('_aiScoreTarget: раненый оценивается выше здорового', s2.scoreW > s2.scoreH);
t('_aiPickTarget: нет живых врагов — null', s2.noneGame === true);
t('_aiPickTarget: игнорирует мёртвых и своих котов', s2.skipGame === true);

/* ближний > дальнего при равном hp (изолируем дистанцию) */
ev(`
  globalThis.e2b = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 1000, 585],
      [0, 0, 1150, 585, 100],       // ближний, здоровый
      [0, 1, 2500, 585, 100],       // дальний, здоровый
    ]);
    const bot = g.catAt(1, 0);
    return { pickIsNear: g._aiPickTarget(bot) === g.catAt(0, 0) };
  })();
`);
t('_aiPickTarget: при равном hp выбирает ближнего', ev('e2b').pickIsNear === true);

/* кромка даёт бонус: враг у обрыва выбран, хотя другой ближе (но в тылу) */
ev(`
  globalThis.e2c = (function () {
    const g = mkGame(mkCliff());
    mkRoster(g, [
      [1, 0, 50, 585],              // бот в начале платформы
      [0, 0, 250, 585, 100],        // ближний, НЕ у кромки (серединка платформы)
      [0, 1, 500, 585, 100],        // у кромки обрыва (x=500, край 520)
    ]);
    const bot = g.catAt(1, 0);
    return {
      edgeNear: g._aiEdgeNear(g.catAt(0, 1)),
      pickIsEdge: g._aiPickTarget(bot) === g.catAt(0, 1),
    };
  })();
`);
const s2c = ev('e2c');
t('_aiPickTarget: враг у кромки приоритетнее ближнего «в тылу»', s2c.edgeNear === true && s2c.pickIsEdge === true);

/* =====================================================================
   3. aiPlanTurn коммитит цель на ход и ведёт к ней
   ===================================================================== */
ev(`
  globalThis.__origRandom = Math.random;
  Math.random = () => 0.5;          // детерминированно: ветка «сблизиться», jitter=0
  globalThis.e3 = (function () {
    const g = mkGame(mkFlat());
    mkRoster(g, [
      [1, 0, 1000, 585],
      [0, 0, 2000, 585, 100],       // первый в списке, здоровый
      [0, 1, 1400, 585, 25],        // раненый — должен быть целью
    ]);
    g.aiPlanTurn();
    return {
      targetIsWounded: g.aiTarget === g.catAt(0, 1),
      goalNearTarget: Math.abs(g.aiGoalX - 1400) < 300,
      aiT: g.aiT,
    };
  })();
`);
const s3 = ev('e3');
t('aiPlanTurn: коммитит раненого как цель хода (aiTarget)', s3.targetIsWounded === true);
t('aiPlanTurn: цель перемещения — к выбранному врагу', s3.goalNearTarget === true);
t('aiPlanTurn: таймер раздумья задан', s3.aiT > 0);

/* =====================================================================
   4. aiShoot: стреляет в выбранную цель, а не в первого врага списка
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);        // пул бота = только рыба (баллистика, ∞)
    mkRoster(g, [
      [1, 0, 1000, 585, 100],       // бот
      [0, 0, 400, 585, 100],        // ПЕРВЫЙ в списке, здоровый, слева
      [0, 1, 1600, 585, 15],        // раненый, справа — должен стать целью
    ]);
    g.aiTarget = null;
    g.aiShoot();
    const p = g.projectiles[0];
    return {
      targetIsWounded: g.aiTarget === g.catAt(0, 1),
      fired: g.projectiles.length === 1,
      vx: p ? p.vx : 0,             // >0 — выстрел ВПРАВО (к раненому)
      kind: p ? p.kind : null,
    };
  })();
`);
const s4 = ev('e4');
t('aiShoot: цель — раненый враг, а не первый в списке', s4.targetIsWounded === true);
t('aiShoot: снаряд выпущен (рыба)', s4.fired && s4.kind === 'fish');
t('aiShoot: выстрел направлен к выбранной цели (вправо, vx > 0)', s4.vx > 0);

/* aiShoot использует закоммиченную цель (не метается) */
ev(`
  globalThis.e5 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [
      [1, 0, 1000, 585, 100],
      [0, 0, 400, 585, 100],        // закоммитим стрелять СЮДА (слева)
      [0, 1, 1600, 585, 15],        // раненый справа — НО цель уже закоммичена
    ]);
    g.aiTarget = g.catAt(0, 0);     // план хода уже выбрал левую цель
    g.aiShoot();
    const p = g.projectiles[0];
    return { vx: p ? p.vx : 0, kept: g.aiTarget === g.catAt(0, 0) };
  })();
`);
const s5 = ev('e5');
t('aiShoot: держится закоммиченной цели (не перенормляется на «лучшую»)', s5.kept === true && s5.vx < 0);

/* цель погибла — aiShoot выбирает заново */
ev(`
  globalThis.e6 = (function () {
    const g = mkGame(mkFlat());
    onlyAmmo(g, 1, FISH_WI);
    mkRoster(g, [
      [1, 0, 1000, 585, 100],
      [0, 0, 400, 585, 100],        // закоммиченная цель...
      [0, 1, 1600, 585, 15],        // ...а рядом живой раненый
    ]);
    g.aiTarget = g.catAt(0, 0);
    g.catAt(0, 0).alive = false;    // цель погибла
    g.aiShoot();
    const p = g.projectiles[0];
    return { repicked: g.aiTarget === g.catAt(0, 1), vx: p ? p.vx : 0 };
  })();
`);
const s6 = ev('e6');
t('aiShoot: погибшая цель — выбирается заново (раненый справа)', s6.repicked === true && s6.vx > 0);

/* =====================================================================
   5. Регрессия: aiPlanTurn + aiThink не падают (как смоук test-split)
   ===================================================================== */
ev(`
  Math.random = globalThis.__origRandom;   // вернуть настоящую случайность
  globalThis.e7 = (function () {
    const g = mkGame({ isSolid: () => true, groundY: () => 600, surfaceY: () => 600, floods: [] });
    mkRoster(g, [[1, 0, 300, 500], [0, 0, 500, 500], [0, 1, 700, 500]]);
    g.catAt(1, 0).onGround = false;
    let err = null;
    try {
      g.aiPlanTurn();
      g.aiThink(0.1);
      g.aiThink(0.6);          // застревание → прыжок и новая цель
      g.aiThink(0.1);
    } catch (e) { err = String(e); }
    return { err, goalX: g.aiGoalX, dir: g.aiDir };
  })();
`);
const s7 = ev('e7');
t('регрессия: aiPlanTurn + aiThink не падают' + (s7.err ? ' — ' + s7.err : ''),
  s7.err === null && isFinite(s7.goalX) && typeof s7.dir === 'number');

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);