/* Headless-проверка «оружие в лапах ВРАГА» (продолжение фичи «оружие в
   лапах», commit b17e408): раньше оружие держал только активный кот СВОЕЙ
   команды (локальный визуал, протокол не трогали). Теперь враг тоже виден
   с оружием и целится:
   - поле game.foeAim {wi, a, p} — оружие, угол и заряд АКТИВНОГО КОТА ЧУЖОЙ
     команды. MP: едет снапшотом (опциональные верхнеуровневые поля sw/aa/ap —
     старый клиент лишнее игнорирует, новый со старым хостом полей не получит:
     guard в applySnapshot оставляет foeAim null — враг без оружия, как
     раньше); режим ИИ: фиксирует блокировка выстрела aiLockAim (ai.js,
     AI_AIM_T = 1.0 с до выстрела: кот перестаёт блуждать, садится и поднимает
     ствол на цель — план выстрела вынесен в _aiPlanShot, aiShoot стреляет
     заблокированным планом);
   - _holdWeapon обобщён: активный кот своей команды (selectedWeapon + aim)
     ИЛИ враг (foeAim); живёт в game.js (чистый запрос состояния — _updateHold
     гейсит им sitT у всех ролей, headless-стенды грузят game.js без
     render.js); _holdAimAngle(c, angle) параметризован (угол — аргумент,
     не this.aim);
   - бросковый жест для наблюдателя: событие 'shot' расширено полем tw
     (сила запомненного замаха метательного, −1 — не метательное);
     наблюдатель ставит throwT/throwW коту-стрелку;
   - сбросы foeAim/aiAim во ВСЕХ четырёх точках (конструктор/startMatch/
     endMatch/backToMenu) + aiPlanTurn.
   Проверки (33): структура (источники) → поведение _holdWeapon/_holdAimAngle
   → посадка врага через _updateHold → провод buildSnapshot → JSON →
   applySnapshot (включая совместимость со СТАРЫМ снапшотом без sw) →
   событие tw → блокировка ИИ → протокол (массивы 9 полей) → смоук.
   ДОСТОВЕРНОСТЬ: на HEAD 655d5b1 (без фичи) падают ровно 25 проверок;
   остальные 8 проходят на обеих сторонах (гейты совместимости/регрессии:
   враг без foeAim — null, wi вне таблицы — null, конец матча — null,
   вставание после ходьбы, старый снапшот — враг без оружия, отход без
   повторной блокировки, arrays 9 полей, смоук).
   Грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-hold.js. */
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
// безопасное чтение на HEAD без фичи: ReferenceError → дефолт (FAIL, не краш)
const evOr = (expr, dflt) => { try { return ev(expr); } catch (e) { return dflt; } };

// ---- глушим звук (конвенция отладки) ----
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
// worldFromScreen живёт в render.js… он загружен, но updateCamera не зовём;
// заглушка на всякий случай (прецедент test-ai-mimic.js)
vm.runInContext(`Game.prototype.worldFromScreen = function (s) { return s ? { x: s.x, y: s.y } : null; };`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.WI = {};
  for (const w of WEAPONS) WI[w.key] = WEAPONS.indexOf(w);
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  /* РОВНАЯ земля (грунт 600) — как в test-ai-mimic: tryFire/explode/
     simShotDistance работают честно */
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
  /* базовая игра: кот 0.0 (x 500) и кот 1.0 (x 3200) живы, остальные —
     мёртвые dummy; режим/ход настраивает тест */
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = mkFlat();
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999;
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
  /* ограничить пул бота одним оружием (индекс wi) */
  globalThis.onlyAmmo = function (g, team, wi) {
    const a = g.teamAmmo[team];
    for (let i = 0; i < a.length; i++) a[i] = 0;
    a[wi] = WEAPONS[wi].ammo === Infinity ? Infinity : 5;
  };
`, ctx);

/* =====================================================================
   0. Структура: источники (на HEAD без фичи всё нижего отсутствует)
   ===================================================================== */
const gameSrc = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
const renderSrc = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const aiSrc = fs.readFileSync(path.join(root, 'js', 'ai.js'), 'utf8');
const mainSrc = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');

t('структура: _holdWeapon — метод Game в game.js (render.js больше не определяет)',
  /_holdWeapon\(\) \{/.test(gameSrc) && !/Game\.prototype\._holdWeapon/.test(renderSrc));
t('структура: foeAim инициализирован в конструкторе и сброшен в startMatch/endMatch (≥3 в game.js)',
  (gameSrc.match(/this\.foeAim = null/g) || []).length >= 3);
t('структура: backToMenu сбрасывает foeAim (main.js)',
  /game\.foeAim = null/.test(mainSrc));
t('структура: ai.js — константа AI_AIM_T и методы aiLockAim/_aiPlanShot',
  /const AI_AIM_T = /.test(aiSrc) && /aiLockAim\(\) \{/.test(aiSrc) && /_aiPlanShot\(me\) \{/.test(aiSrc));
t('структура: aiThink зовёт блокировку, aiPlanTurn сбрасывает aiAim/foeAim',
  /this\.aiLockAim\(\);/.test(aiSrc) && /this\.aiAim = null; this\.foeAim = null;/.test(aiSrc));
t('структура: снапшот несёт sw/aa/ap (выбор, угол, заряд симулятора)',
  /sw: this\.selectedWeapon/.test(gameSrc) &&
  /aa: \+this\.aim\.angle\.toFixed\(2\)/.test(gameSrc) &&
  /ap: this\.aim\.charging \? Math\.round\(this\.aim\.power\) : -1/.test(gameSrc));
t('структура: applySnapshot — guard «старый хост не шлёт sw» (foeAim остаётся null)',
  /if \(m\.sw !== undefined\) this\.foeAim/.test(gameSrc));
t('структура: событие shot несёт tw (замах метательного для наблюдателя)',
  /tw: weaponHoldKind\(w\) === 'throw' \? Math\.round\(pw\) : -1/.test(gameSrc));

/* =====================================================================
   1. _holdWeapon: враг из foeAim, свой выбор — как было
   ===================================================================== */
ev(`
  globalThis.b1 = (function () {
    const g = mkGame('host');            // localTeam 0; ход команды 1 — враг
    g.turnTeam = 1; g.turnIdx = 0;       // активный — враг (кот 1.0)
    // враг без foeAim (старый хост / ИИ ещё не залочил) — оружия нет
    const noAim = g._holdWeapon();
    // защитa: wi вне таблицы (расхождение арсеналов) — тоже null
    g.foeAim = { wi: 999, a: -0.9, p: -1 };
    const badWi = g._holdWeapon();
    // конец матча — все встают
    g.foeAim = null; g.state = 'over';
    const over = g._holdWeapon();
    return { noAim: noAim === null, badWi: badWi === null, over: over === null };
  })();
`);
const b1 = ev('b1');
t('_holdWeapon: враг без foeAim — null (старый хост, как раньше)', b1.noAim);
t('_holdWeapon: wi вне таблицы — null (защита)', b1.badWi);
t('_holdWeapon: конец матча — null (регрессия)', b1.over);

ev(`
  globalThis.b2 = (function () {
    const g = mkGame('host');
    g.turnTeam = 1; g.turnIdx = 0;
    g.foeAim = { wi: WI.bazooka, a: -0.9, p: -1 };
    const h = g._holdWeapon();
    return h ? { isEnemy: h.c === g.enemy, kind: h.kind, angle: h.angle, chg: h.charging, pw: h.power } : null;
  })();
`);
const b2 = ev('b2');
t('_holdWeapon: враг с foeAim — {кот врага, труба, угол foeAim, без зарядки}',
  !!b2 && b2.isEnemy && b2.kind === 'tube' && b2.angle === -0.9 && b2.chg === false && b2.pw === 0);

ev(`
  globalThis.b3 = (function () {
    const g = mkGame('host');
    g.turnTeam = 1; g.turnIdx = 0;
    g.foeAim = { wi: WI.bazooka, a: -0.9, p: 63 };
    const h = g._holdWeapon();
    return h ? { chg: h.charging, pw: h.power } : null;
  })();
`);
const b3 = ev('b3');
t('_holdWeapon: зарядка врага (p ≥ 0) — charging/power из foeAim',
  !!b3 && b3.chg === true && b3.pw === 63);

ev(`
  globalThis.b5 = (function () {
    const g = mkGame('host');            // ход команды 0 — СВОЙ
    g.selectedWeapon = WI.bazooka;
    g.aim.angle = -0.7;
    const h = g._holdWeapon();
    return h ? { isShooter: h.c === g.shooter, kind: h.kind, angle: h.angle } : null;
  })();
`);
const b5 = ev('b5');
t('_holdWeapon: свой активный кот — выбор + угол this.aim (поле angle есть)',
  !!b5 && b5.isShooter && b5.kind === 'tube' && b5.angle === -0.7);

/* =====================================================================
   2. _holdAimAngle(c, angle): угол — АРГУМЕНТ (прицел врага), не this.aim
   ===================================================================== */
ev(`
  globalThis.a1 = (function () {
    const g = mkGame('host');
    g.aim.angle = 0.5;                   // этот угол игнорируется
    return {
      face1: g._holdAimAngle(g.shooter, -0.7),
      // face = -1: π − (−0.7) = 3.84 → нормализация −2.44 → кламп вниз
      faceM1: g._holdAimAngle(g.enemy, -0.7),
    };
  })();
`);
const a1 = ev('a1');
const HOLD_AIM_MIN = evOr('HOLD_AIM_MIN', -1.35);
t('_holdAimAngle: берёт переданный угол (face 1: −0.7), а не this.aim',
  Math.abs(a1.face1 - (-0.7)) < 1e-9);
t('_holdAimAngle: зеркало face −1 от переданного угла (кламп до HOLD_AIM_MIN)',
  Math.abs(a1.faceM1 - HOLD_AIM_MIN) < 1e-9);

/* =====================================================================
   3. _updateHold: враг садится и встаёт (тот же гейт, что у своего)
   ===================================================================== */
ev(`
  globalThis.u1 = (function () {
    const g = mkGame('host');
    g.turnTeam = 1; g.turnIdx = 0;
    g.foeAim = { wi: WI.bazooka, a: -0.9, p: -1 };
    for (let i = 0; i < 30; i++) g._updateHold(1 / 60);   // 0.5 с на месте
    const enemySit = g.enemy.sitT, ownSit = g.shooter.sitT;
    // враг пошёл: +3 px за кадр = 180 px/с > HOLD_SPD
    for (let i = 0; i < 30; i++) { g.enemy.x += 3; g._updateHold(1 / 60); }
    const enemyStand = g.enemy.sitT;
    return { enemySit, ownSit, enemyStand };
  })();
`);
const u1 = ev('u1');
t('_updateHold: враг на месте — сел (sitT → 1), свой стоит (0)',
  Math.abs(u1.enemySit - 1) < 1e-6 && u1.ownSit === 0);
t('_updateHold: враг пошёл — встал (sitT → 0)', u1.enemyStand === 0);

/* =====================================================================
   4. Провод: buildSnapshot → JSON → applySnapshot (наблюдатель)
   ===================================================================== */
ev(`
  globalThis.w1 = (function () {
    const sim = mkGame('host');          // симулятор: свой ход, целится
    sim.selectedWeapon = WI.bazooka;
    sim.aim.angle = -1.137;
    sim.aim.charging = true; sim.aim.power = 70;
    const snap = JSON.parse(JSON.stringify(sim.buildSnapshot()));
    const obs = mkGame('guest');         // наблюдатель: localTeam 1
    obs.applySnapshot(snap);
    const fa = obs.foeAim;
    const h = obs._holdWeapon();         // ход симулятора (tt 0) — для гостя
                                         // команда 0 ЧУЖАЯ: держит активный
                                         // кот catAt(0, 0) = obs.shooter
    return {
      fa: fa ? { wi: fa.wi, a: fa.a, p: fa.p } : null,
      hold: h ? { kind: h.kind, chg: h.charging, pw: h.power, isFoe: h.c === obs.shooter } : null,
    };
  })();
`);
const w1 = ev('w1');
t('провод: снапшот несёт выбор/угол/заряд — наблюдатель ставит foeAim (aa −1.137 → −1.14)',
  !!w1.fa && w1.fa.wi === ev('WI.bazooka') && Math.abs(w1.fa.a - (-1.14)) < 1e-9 && w1.fa.p === 70);
t('провод: _holdWeapon наблюдателя — труба ЧУЖОГО кота с зарядкой из снапшота',
  !!w1.hold && w1.hold.isFoe && w1.hold.kind === 'tube' && w1.hold.chg === true && w1.hold.pw === 70);

ev(`
  globalThis.w2 = (function () {
    const sim = mkGame('host');
    sim.selectedWeapon = WI.fish;
    sim.aim.charging = false;
    const snap = JSON.parse(JSON.stringify(sim.buildSnapshot()));
    const obs = mkGame('guest');
    obs.applySnapshot(snap);
    return obs.foeAim ? { p: obs.foeAim.p } : null;
  })();
`);
const w2 = ev('w2');
t('провод: не заряжает — ap −1 (зарядки у наблюдателя нет)', !!w2 && w2.p === -1);

ev(`
  globalThis.w3 = (function () {
    const sim = mkGame('host');
    const snap = JSON.parse(JSON.stringify(sim.buildSnapshot()));
    delete snap.sw; delete snap.aa; delete snap.ap;   // СТАРЫЙ хост
    const obs = mkGame('guest');
    obs.applySnapshot(snap);
    return { fa: obs.foeAim == null, hold: obs._holdWeapon() === null };
  })();
`);
const w3 = ev('w3');
t('совместимость: старый снапшот без sw — foeAim null, враг без оружия (как раньше)',
  w3.fa && w3.hold);

/* =====================================================================
   5. Событие shot: бросковый жест (tw) для наблюдателя
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const g = mkGame('host');
    onlyAmmo(g, 0, WI.fish);
    g.tryFire(0, -0.8, 60, WI.fish);
    const shot = g.net.pendingEvents.find(e => e.k === 'shot');
    return shot ? { tw: shot.tw } : null;
  })();
`);
const e1 = ev('e1');
t('событие shot: метательное (рыба) — tw = сила выстрела (60)', !!e1 && e1.tw === 60);

ev(`
  globalThis.e2 = (function () {
    const g = mkGame('host');
    g.tryFire(0, -0.8, 60, WI.bazooka);
    const shot = g.net.pendingEvents.find(e => e.k === 'shot');
    return shot ? { tw: shot.tw } : null;
  })();
`);
const e2 = ev('e2');
t('событие shot: не метательное (базука) — tw −1', !!e2 && e2.tw === -1);

ev(`
  globalThis.e3 = (function () {
    const sim = mkGame('host');
    onlyAmmo(sim, 0, WI.fish);
    sim.tryFire(0, -0.8, 60, WI.fish);          // событие копит sim
    const snap = JSON.parse(JSON.stringify(sim.buildSnapshot()));
    const obs = mkGame('guest');
    obs.applySnapshot(snap);
    const c = obs.catAt(0, 0);
    return { throwT: c.throwT, throwW: c.throwW };
  })();
`);
const e3 = ev('e3');
t('провод: наблюдатель — бросковый жест стрелка (throwT > 0, throwW ≈ 0.6)',
  e3.throwT > 0 && Math.abs(e3.throwW - 0.6) < 1e-9);

/* =====================================================================
   6. ИИ: блокировка выстрела (видимый прицел + стояние на месте)
   ===================================================================== */
ev(`
  globalThis.ai1 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;       // активный — бот (кот 1.0, x 3200)
    onlyAmmo(g, 1, WI.pot);
    g.aiPlanTurn();
    g.aiT = 0.5;                         // ≤ AI_AIM_T — блокировка
    g.aiThink(1 / 60);
    const locked = g.aiAim;
    return {
      hasMethod: typeof g.aiLockAim === 'function',
      locked: !!locked,
      foe: g.foeAim ? { wi: g.foeAim.wi, p: g.foeAim.p } : null,
      dir: g.aiDir,
    };
  })();
`);
const ai1 = ev('ai1');
t('ИИ: за AI_AIM_T выстрел залочен — aiAim есть, foeAim (без зарядки) поставлен',
  ai1.hasMethod && ai1.locked && !!ai1.foe && ai1.foe.wi === ev('WI.pot') && ai1.foe.p === -1);
t('ИИ: залоченный кот стоит на месте (aiDir 0 — не блуждает)', ai1.dir === 0);

ev(`
  globalThis.ai2 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;
    onlyAmmo(g, 1, WI.pot);
    g.aiPlanTurn();
    g.aiGoalX = 1000;                    // цель ВЛЕВО от бота (3200) — но
                                         // блокировка держит кота на месте
    g.aiT = 0.5;
    g.aiThink(1 / 60);
    return { dir: g.aiDir, locked: !!g.aiAim };
  })();
`);
const ai2 = ev('ai2');
t('ИИ: блокировка важнее движения к aiGoalX (кот не уходит с цели)',
  ai2.locked && ai2.dir === 0);

ev(`
  globalThis.ai3 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;
    onlyAmmo(g, 1, WI.pot);
    g.aiPlanTurn();
    g.aiT = 0.5;
    g.aiThink(1 / 60);
    const locked = g.aiAim;
    if (!locked) return { locked: false };
    let cap = null;
    const realFire = g.tryFire.bind(g);
    g.tryFire = function (team, a, pw, wi) { cap = { team, a, pw, wi }; return true; };
    g.aiT = -0.01;
    g.aiShoot();
    g.tryFire = realFire;
    return {
      locked: true,
      same: !!cap && cap.a === locked.a && cap.pw === locked.pw && cap.wi === locked.wi && cap.team === 1,
      cleared: g.aiAim === null,
    };
  })();
`);
const ai3 = ev('ai3');
t('ИИ: aiShoot стреляет ЗАЛОКИРОВАННЫМ планом (тот же угол/сила/оружие) и снимает блокировку',
  ai3.locked && ai3.same && ai3.cleared);

ev(`
  globalThis.ai4 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;
    onlyAmmo(g, 1, WI.pot);
    g.aiPlanTurn();
    // ПОСЛЕ выстрела: фаза flight, окно отхода — aiThink ведёт к цели побега,
    // повторная блокировка остановила бы кота посреди отхода
    g.phase = 'flight'; g.retreatT = 2;
    g.aiAim = null; g.aiT = -1;
    g.aiGoalX = 100;                     // убегать ВЛЕВО (бот на 3200)
    g.aiThink(1 / 60);
    return { dir: g.aiDir, aim: g.aiAim == null };
  })();
`);
const ai4 = ev('ai4');
t('регрессия: в отходе (flight) блокировка НЕ ставится — кот бежит',
  ai4.aim && ai4.dir !== 0);

ev(`
  globalThis.ai5 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;
    g.aiAim = { junk: true }; g.foeAim = { junk: true };
    g.aiPlanTurn();
    return { aim: g.aiAim == null, foe: g.foeAim == null };
  })();
`);
const ai5 = ev('ai5');
t('ИИ: aiPlanTurn сбрасывает блокировку прошлого хода (aiAim/foeAim null)',
  ai5.aim && ai5.foe);

/* =====================================================================
   7. Протокол: массивы кота/снаряда — по-прежнему 9 полей
   ===================================================================== */
ev(`
  globalThis.p1 = (function () {
    const g = mkGame('host');
    onlyAmmo(g, 0, WI.fish);
    g.tryFire(0, -0.8, 60, WI.fish);
    const snap = g.buildSnapshot();
    return { c: snap.c[0].length, p: snap.p.length ? snap.p[0].length : -1 };
  })();
`);
const p1 = ev('p1');
t('протокол: кот — 9 полей, снаряд — 9 полей (sw/aa/ap верхнеуровневые, массивы не тронуты)',
  p1.c === 9 && p1.p === 9);

/* =====================================================================
   8. Смоук: 5 с матча ИИ — без исключений, выстрел бота состоялся
   ===================================================================== */
ev(`
  globalThis.p3 = (function () {
    const g = mkGame('ai');
    g.turnTeam = 1; g.turnIdx = 0;
    onlyAmmo(g, 1, WI.pot);
    // бот (кот 1.0) ближе к врагу (кот 0.0, x 500) — цель найдётся наверняка
    g.enemy.x = 900;
    let err = null;
    try {
      g.aiPlanTurn();
      for (let i = 0; i < 300; i++) g.update(1 / 60);
    } catch (e) { err = String(e); }
    return { err, shots: g.stats.shots[1] };
  })();
`);
const p3 = ev('p3');
t('смоук: 5 с матча ИИ — без исключений, выстрел бота состоялся',
  p3.err === null && p3.shots >= 1);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
