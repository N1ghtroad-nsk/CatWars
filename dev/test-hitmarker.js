/* Headless-проверка хит-маркера «твоё попадание зашло» (идея №38 бэклога):
   когда ЛОКАЛЬНАЯ команда попадает по ВРАГУ, в позиции врага вспыхивает
   белое «✕» (расходится и тает за HITMARK_T с) — обратная связь, не
   зависящая от флоатера «-N» (он может быть вне кадра или потеряться в дыму).
   Проверки:
   - структура: константы HITMARK_T/HITMARK_MAX в game.js, поле в
     конструкторе, сбросы в startMatch/endMatch/backToMenu, спавн в
     damageCat, тик в update(), вызов drawHitmarks из render() между
     частицами и флоатерами;
   - гейты спавна: ИИ-режим (свои по врагу — маркер; чужие по своим — нет),
     френдлифаер — нет, СРЕДА (byTeam -1/undefined: мины, ящики, жёсткое
     приземление) — нет, хот-сит (localTeam следует за turnTeam), гость
     (локальная команда 1), смертельный удар помечается, тихий тик яда
     помечается (DoT-обратная связь), потолок HITMARK_MAX (пачка дробей
     не заваливает экран, старые маркеры вытесняются);
   - старение: update() тикает маркеры, по истечении HITMARK_T убирает,
     на паузе замирает (конвенция «Атмосфера 5»);
   - отрисовка: два прохода (тёмная подложка + белое ядро — конвенция
     обводки), координаты вокруг позиции маркера, радиус расходится,
     альфа гаснет, картинка — чистая функция (x, y, t): this.time не
     читается (детерминизм);
   - протокол НЕ тронут: массив кота снапшота — по-прежнему 9 полей;
   - смоук: матч из хелперов + 120 кадров update() с попаданием — без ошибок,
     маркеры отжили и исчезли.
   На HEAD без фичи drawHitmarks/hitmarkers нет — проверки падают без
   крахов (безопасные хелперы hm()/typeof-гейты).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-dmgfloat-stack.js + test-offscreen-arrow.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---- записывающий ctx (как в test-offscreen-arrow): вызовы уходят в calls ---- */
function mkRecCtx(calls) {
  const target = {};
  return new Proxy(target, {
    get(tg, p) {
      if (p in tg) return tg[p];
      if (p === 'createRadialGradient' || p === 'createLinearGradient')
        return () => ({ addColorStop() {} });
      return (...args) => { calls.push({ op: p, args }); };
    },
    set(tg, p, v) { tg[p] = v; calls.push({ op: 'set:' + p, value: v }); return true; },
  });
}
const calls = [];
const recCtx = mkRecCtx(calls);
/* no-op ctx для смоука (полный render() не зовём — как в test-offscreen-arrow) */
const fakeCtx = new Proxy({}, {
  get(tg, p) {
    if (p === 'createRadialGradient' || p === 'createLinearGradient')
      return () => ({ addColorStop() {} });
    if (typeof p === 'string' && !(p in tg)) return () => {};
    return tg[p];
  },
  set(tg, p, v) { tg[p] = v; return true; },
});
const fakeCanvas = { width: 1280, height: 720, getContext: () => fakeCtx, style: {} };

const ctx = vm.createContext({
  console,
  calls,
  __recCtx: recCtx,
  document: {
    getElementById: () => fakeCanvas,
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx([]), style: {} }),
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

/* глушим звук (конвенция отладки) */
vm.runInContext(`Sfx.ensure = function () { return false; };`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* ---- хелперы в контексте ---- */
vm.runInContext(`
  /* маркеры игры, безопасно для HEAD без фичи */
  globalThis.hm = function (g) { return g.hitmarkers || []; };
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = {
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
      surfaceY: () => 600,
    };
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; g.turnCount = 0;
    return g;
  };
  /* ростер ПОЗИЦИОННЫЙ (как в test-dmgfloat-stack): list [team, idx, x, y, hp] */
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
  /* нарисовать маркеры в рекордер; false — метода нет (HEAD без фичи) */
  globalThis.tryDraw = function (g) {
    calls.length = 0;
    if (typeof g.drawHitmarks !== 'function') return false;
    try { g.drawHitmarks(globalThis.__recCtx); return true; }
    catch (e) { globalThis.__drawErr = e; return false; }
  };
  globalThis.allCalls = function (op) { return calls.filter(c => c.op === op); };
  /* rgba-альфа из strokeStyle */
  globalThis.rgbaA = function (s) {
    const m = String(s).match(/rgba\\([^)]*,\\s*([\\d.]+)\\)/);
    return m ? parseFloat(m[1]) : null;
  };
  /* тёмный ли цвет (max RGB ≤ 80) */
  globalThis.isDark = function (col) {
    const m = String(col).match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/);
    return m ? Math.max(+m[1], +m[2], +m[3]) <= 80 : false;
  };
`, ctx);

/* =====================================================================
   0. Структура: константы, поле, сбросы, спавн, тик, вызов из render()
   ===================================================================== */
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
const srcRender = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const srcMain = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
t('структура: в game.js есть константы HITMARK_T и HITMARK_MAX',
  srcGame.includes('const HITMARK_T') && srcGame.includes('const HITMARK_MAX'));
t('структура: поле hitmarkers инициализируется в конструкторе',
  srcGame.includes('this.hitmarkers = [];'));
t('структура: сброс в startMatch и endMatch (кроме конструктора ≥ 3 вхождений)',
  (srcGame.match(/this\.hitmarkers = \[\];/g) || []).length >= 3);
t('структура: backToMenu (main.js) сбрасывает hitmarkers',
  srcMain.includes('game.hitmarkers = [];'));
t('структура: damageCat спавнит маркер (push с t: 0)',
  /this\.hitmarkers\.push\(\{ x: c\.x, y: c\.y - 6, t: 0 \}\)/.test(srcGame));
t('структура: update() тикает и убирает маркеры по истечении',
  srcGame.includes('this.hitmarkers[i].t += dt') && srcGame.includes('this.hitmarkers.splice(i, 1);'));
const iPart = srcRender.indexOf('this.drawParticles(ctx);');
const iMark = srcRender.indexOf('this.drawHitmarks(ctx);');
const iFloat = srcRender.indexOf('this.drawFloaters(ctx);');
t('структура: render() вызывает drawHitmarks между частицами и флоатерами',
  iPart >= 0 && iMark > iPart && iFloat > iMark);
t('структура: Game.prototype.drawHitmarks определён',
  srcRender.includes('Game.prototype.drawHitmarks = function'));

/* =====================================================================
   1. Гейты спавна: кто и кого помечает
   ===================================================================== */
const s1 = ev(`
  globalThis.e1 = (function () {
    const out = {};
    /* ИИ-режим (localTeam 0): своя команда попала по врагу — маркер в позиции врага */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      const foe = g.catAt(1, 0);
      g.damageCat(foe, 10, 0, 'boom', 0);
      out.own = { n: hm(g).length, x: hm(g)[0] ? hm(g)[0].x : null, y: hm(g)[0] ? hm(g)[0].y : null, t: hm(g)[0] ? hm(g)[0].t : null };
    }
    /* ИИ-режим: чужая команда попала по своим — маркера НЕТ (это не наше попадание) */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 0), 10, 1, 'boom', 0);
      out.enemyHit = hm(g).length;
    }
    /* френдлифаер: своя по своим — НЕТ */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [0, 1, 700, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 1), 10, 0, 'boom', 0);
      out.ff = hm(g).length;
    }
    /* СРЕДА: byTeam -1 (мина/ящик) и undefined (жёсткое приземление) — НЕТ */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(1, 0), 10, -1, 'boom');
      g.damageCat(g.catAt(1, 0), 10, undefined, 'fall');
      out.env = hm(g).length;
    }
    /* хот-сит: localTeam следует за turnTeam — ход команды 1, она попала по команде 0 — маркер ЕСТЬ;
       ход команды 0, POPALkom… попала команда 1 (урон в чужом ходу) — НЕТ */
    {
      const g = mkGame('hotseat'); g.turnTeam = 1;
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 0), 10, 1, 'boom', 0);
      out.hs1 = hm(g).length;
      const g2 = mkGame('hotseat'); g2.turnTeam = 0;
      mkRoster(g2, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g2.damageCat(g2.catAt(1, 0), 10, 1, 'boom', 0); /* чужой урон в свой ход (мина врага) — не наш */
      out.hs2 = hm(g2).length;
    }
    /* гость: localTeam 1 — её попадание по команде 0 помечается, урон команды 0 по её коту — нет
       (меряем ДЁЛЬТУ: первый маркер ещё жив, когда бьёт команда 0 */
    {
      const g = mkGame('guest');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(0, 0), 10, 1, 'boom', 0);
      out.guest1 = hm(g).length;
      const before = hm(g).length;
      g.damageCat(g.catAt(1, 0), 10, 0, 'boom', 0); /* чужой урон по своей — маркер НЕ добавляется */
      out.guest2 = hm(g).length - before;
    }
    /* смертельный удар помечается (кот мёртв, маркер есть) */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 30]]);
      g.damageCat(g.catAt(1, 0), 999, 0, 'boom', 0);
      out.kill = { n: hm(g).length, dead: !g.catAt(1, 0).alive };
    }
    /* тихий тик яда помечается (DoT — обратная связь «яд работает») */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      g.damageCat(g.catAt(1, 0), 2, 0, 'poison', 0, true);
      out.quiet = hm(g).length;
    }
    /* потолок HITMARK_MAX: 15 попаданий подряд — не больше MAX, вытеснены СТАРЫЕ
       (последний маркер — у последнего попавшего кота) */
    {
      const capMax = (typeof HITMARK_MAX !== 'undefined') ? HITMARK_MAX : 12;
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 10000]]);
      for (let i = 0; i < 15; i++) {
        const foe = new Cat(1, i % CATS_PER_TEAM, 2000 + i * 50, 584, 'Враг' + i, g.teamAmmo[1]);
        g.cats[CATS_PER_TEAM + (i % CATS_PER_TEAM)] = foe;
        g.damageCat(foe, 1, 0, 'boom', 0);
      }
      const list = hm(g);
      out.cap = { n: list.length, max: capMax, lastX: list.length ? list[list.length - 1].x : null, expX: 2000 + 14 * 50 };
    }
    return out;
  })();
`);
t('ИИ: своё попадание по врагу — маркер в позиции врага (c.x, c.y−6, t=0)',
  s1.own.n === 1 && s1.own.x === 3200 && s1.own.y === 584 - 6 && s1.own.t === 0);
t('ИИ: чужое попадание по своим — маркера нет', s1.enemyHit === 0);
t('френдлифаер (своя по своим) — маркера нет', s1.ff === 0);
t('СРЕДА (byTeam −1 и undefined: мина/приземление) — маркера нет', s1.env === 0);
t('хот-сит: ход команды 1, её попадание по команде 0 — маркер есть', s1.hs1 === 1);
t('хот-сит: урон команды 1 в ход команды 0 (среда врага) — маркера нет', s1.hs2 === 0);
t('гость: её попадание (команда 1 по команде 0) — маркер есть', s1.guest1 === 1);
t('гость: урон команды 0 по её коту — маркер не добавляется', s1.guest2 === 0);
t('смертельный удар помечается (кот мёртв + маркер)', s1.kill.n === 1 && s1.kill.dead === true);
t('тихий тик яда помечается (DoT-обратная связь)', s1.quiet === 1);
t('потолок HITMARK_MAX: 15 попаданий — не больше MAX, старые вытеснены',
  s1.cap.n === s1.cap.max && s1.cap.lastX === s1.cap.expX);

/* =====================================================================
   2. Старение: update() тикает, по истечении убирает, на паузе замирает
   ===================================================================== */
const s2 = ev(`
  globalThis.e2 = (function () {
    const out = {};
    const g = mkGame('ai');
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    g.hitmarkers = [{ x: 3200, y: 578, t: 0 }];
    g.update(0.1);
    out.aged = g.hitmarkers.length === 1 ? g.hitmarkers[0].t : null;
    g.update(0.25); /* суммарно 0.35 > HITMARK_T */
    out.gone = g.hitmarkers.length;
    /* пауза: update с ранним возвратом — маркер замирает (конвенция «Атмосфера 5») */
    const g2 = mkGame('ai');
    g2.hitmarkers = [{ x: 100, y: 100, t: 0.05 }];
    g2.paused = true;
    g2.update(0.5);
    out.paused = g2.hitmarkers.length === 1 ? g2.hitmarkers[0].t : null;
    return out;
  })();
`);
t('update() тикает маркер (t вырос на dt)', s2.aged !== null && Math.abs(s2.aged - 0.1) < 1e-6);
t('по истечении HITMARK_T маркер удалён', s2.gone === 0);
t('на паузе маркер замирает (t не изменился)', s2.paused !== null && s2.paused === 0.05);

/* =====================================================================
   3. Отрисовка: два прохода, геометрия ✕, расходится, гаснет, детерминизм
   ===================================================================== */
const s3 = ev(`
  globalThis.e3 = (function () {
    const out = {};
    const g = mkGame('ai');
    /* маркер в центре рекордера */
    g.hitmarkers = [{ x: 640, y: 360, t: 0 }];
    if (!tryDraw(g)) return { err: 'no method' };
    const strokes = allCalls('stroke');
    out.strokeN = strokes.length;
    const styles = calls.filter(c => c.op === 'set:strokeStyle').map(c => c.value);
    out.dark = styles.some(isDark);            // тёмная подложка есть
    out.white = styles.some(s => String(s).indexOf('255,255,255') >= 0); // белое ядро есть
    /* геометрия: все точки в окрестности (640, 360) на расстоянии [0, r1+1] */
    const pts = [].concat(allCalls('moveTo'), allCalls('lineTo'));
    out.ptN = pts.length;
    let maxD = 0, inside = true;
    for (const c of pts) {
      const dx = Math.abs(c.args[0] - 640), dy = Math.abs(c.args[1] - 360);
      const d = Math.hypot(dx, dy);
      maxD = Math.max(maxD, d);
      if (d > 12) inside = false; /* при t=0 r1 = 9 + запас */
    }
    out.maxD0 = maxD; out.inside0 = inside;
    /* радиус расходится: при t = 0.9·HITMARK_T точки дальше */
    g.hitmarkers = [{ x: 640, y: 360, t: 0.9 * HITMARK_T }];
    tryDraw(g);
    const pts2 = [].concat(allCalls('moveTo'), allCalls('lineTo'));
    let maxD2 = 0;
    for (const c of pts2) maxD2 = Math.max(maxD2, Math.hypot(c.args[0] - 640, c.args[1] - 360));
    out.maxD1 = maxD2;
    /* альфа гаснет: белое ядро при t=0 почти непрозрачно, на середине — вдвое тише */
    g.hitmarkers = [{ x: 640, y: 360, t: 0 }];
    tryDraw(g);
    const a0 = Math.max(...calls.filter(c => c.op === 'set:strokeStyle' && String(c.value).indexOf('255,255,255') >= 0).map(c => rgbaA(c.value)));
    g.hitmarkers = [{ x: 640, y: 360, t: 0.5 * HITMARK_T }];
    tryDraw(g);
    const a1 = Math.max(...calls.filter(c => c.op === 'set:strokeStyle' && String(c.value).indexOf('255,255,255') >= 0).map(c => rgbaA(c.value)));
    out.a0 = a0; out.a1 = a1;
    /* детерминизм: this.time НЕ читается — одно и то же время отрисовки даёт
       одинаковый список вызовов при разных g.time */
    g.hitmarkers = [{ x: 640, y: 360, t: 0.1 }];
    g.time = 1.0; tryDraw(g); const snapA = JSON.stringify(calls);
    g.time = 999.0; tryDraw(g); const snapB = JSON.stringify(calls);
    out.det = snapA === snapB;
    /* пустой список — ни одного штриха */
    g.hitmarkers = [];
    out.empty = tryDraw(g) && allCalls('stroke').length === 0;
    return out;
  })();
`);
t('отрисовка: два штриха-прохода на маркер (подложка + ядро)', s3.strokeN === 2);
t('отрисовка: тёмная подложка + белое ядро (читается на небе и в пещере)',
  s3.dark === true && s3.white === true);
t('отрисовка: 16 точек (4 штриха × 2 точки × 2 прохода) в окрестности позиции, при t=0 в радиусе ≤ 12',
  s3.ptN === 16 && s3.inside0 === true);
t('отрисовка: радиус расходится со временем (t=0.9·HITMARK_T — точки дальше)',
  s3.maxD1 > s3.maxD0);
t('отрисовка: альфа гаснет (t=0 → ~1, середина жизни → ~0.5)',
  s3.a0 > 0.95 && Math.abs(s3.a1 - 0.5) < 0.01);
t('детерминизм: this.time не читается — вызовы одинаковы при любом времени',
  s3.det === true);
t('пустой список маркеров — ни одного штриха', s3.empty === true);

/* =====================================================================
   4. Протокол не тронут: массив кота снапшота — 9 полей
   ===================================================================== */
const s4 = ev(`
  globalThis.e4 = (function () {
    const g = mkGame('host');
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    g.damageCat(g.catAt(1, 0), 10, 0, 'boom', 0); /* маркер рождён */
    const snap = g.buildSnapshot();
    return { len: snap.c[0].length, hasField: Object.keys(snap).some(k => /hit|mark/i.test(k)) };
  })();
`);
t('протокол: массив кота снапшота — 9 полей (маркеры по сети не едут)', s4.len === 9);
t('протокол: в снапшоте нет поля маркеров', s4.hasField === false);

/* =====================================================================
   5. Смоук: матч из хелперов + 120 кадров с попаданием — без ошибок,
      маркеры отжили и исчезли (образец test-dmgfloat-stack: ровная земля,
      полная генерация ландшафта не нужна — она покрыта структурно)
   ===================================================================== */
let smokeErr = null, smokeRes = null;
try {
  smokeRes = ev(`
    (function () {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 1000], [1, 0, 3200, 584, 1000]]);
      const foe = g.catAt(1, 0);
      g.damageCat(foe, 10, 0, 'boom', 0);
      const born = hm(g).length;
      let err = null;
      try { for (let i = 0; i < 120; i++) g.update(1 / 60); } catch (e) { err = String(e); }
      return { born, left: hm(g).length, err };
    })()
  `);
} catch (e) { smokeErr = e; }
t('смоук: матч из хелперов + 120 кадров с попаданием — без ошибок',
  smokeErr === null && smokeRes !== null && smokeRes.err === null,
  smokeErr ? String(smokeErr.message) : (smokeRes ? smokeRes.err : 'нет результата'));
t('смоук: маркер рождён и отжили за 2 с (HITMARK_T = 0.3 с)',
  smokeRes !== null && smokeRes.born >= 1 && smokeRes.left === 0);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
