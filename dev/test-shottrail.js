/* Headless-проверка «памяти выстрела» (идея №84 бэклога): затухающий
   точечный шлейф последних выстрелов — классическая «view last shot» из
   Worms. Точки щупаются из позиций ЛЕТЯЩИХ снарядов в общем блоке update()
   (период SHOT_TRAIL_DT, жизнь SHOT_TRAIL_T, потолок SHOT_TRAIL_MAX), у
   ВСЕХ ролей (симулятор и наблюдатель MP — из своих же снарядов); пули/
   пиксели струи (burst/shotgun/flame), лежащие мины, бегуны, поля и осы
   НЕ щупаются; жук в режимном полёте (st=2) — щупается. Рисует
   render.drawShotTrail: редкие белые точки, альфа/радиус гаснут к хвосту.
   Проверки:
   - структура: константы SHOT_TRAIL_* в game.js, поле shotPath в
     конструкторе, сбросы в startMatch/endMatch/backToMenu, вызов
     _updateShotTrail из update() рядом с _spawnCometTrails, вызов
     drawShotTrail из render() между котами и снарядами;
   - выборка: точка каждые SHOT_TRAIL_DT полёта, позиции следуют за
     снарядом; исключения (пули/дробь/огонь/мины/бегуны/поля/осы) и
     включения (жук st=2, бомбы самолета);
   - старение: t тикает, по истечении SHOT_TRAIL_T точка удалена; на паузе
     замирает (конвенция «Атмосфера 5»); потолок — старые вытесняются;
   - наблюдатель MP: шлейф накапливается из своих снарядов по проводу
     buildSnapshot → JSON → applySnapshot (позиции снапшот + экстраполяция);
   - отрисовка: белые точки, альфа гаснет квадратично (порог 0.03), радиус
     уменьшается, отсечение за окном камеры, детерминизм (this.time не
     читается);
   - протокол НЕ тронут: массив кота — 9 полей, снаряд — 9 полей, в
     снапшоте нет ни shotPath ни _stp;
   - смоук: 300 кадров матча с полётом снаряда — без ошибок, точки рождаются
     и полностью исчезают после отстарения.
   На HEAD без фичи метода нет — no-op заглушки, проверки падают без крахов
   (прецедент test-hpghost.js / test-hitmarker.js).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец
   test-hitmarker.js + test-hpghost.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond, detail) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name + (detail ? ' — ' + detail : '')); }
}

/* ---- записывающий ctx (как в test-hitmarker): вызовы уходят в calls ---- */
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
/* сетевой стаб: net.js в харнесс не грузится (как в test-hpghost), а
   updateSim читает Net.connected в режимах host/guest */
vm.runInContext(`globalThis.Net = { connected: false, send: function () {} };`, ctx);
const ev = (expr) => vm.runInContext(expr, ctx);

/* Достоверность: на HEAD без фичи методов нет — no-op заглушки, чтобы тест
   падал ПРОВЕРКАМИ (FAIL), а не крашем (прецедент test-hpghost.js) */
vm.runInContext(`
  if (typeof Game.prototype._updateShotTrail !== 'function') {
    Game.prototype._updateShotTrail = function () {};
  }
  if (typeof Game.prototype.drawShotTrail !== 'function') {
    Game.prototype.drawShotTrail = function () {};
  }
  /* константы на HEAD без фичи отсутствуют — фолбэки, чтобы проверки падали
     чисто, а не ReferenceError (прецедент capMax в test-hitmarker.js) */
  if (typeof SHOT_TRAIL_DT === 'undefined') globalThis.SHOT_TRAIL_DT = 0.05;
  if (typeof SHOT_TRAIL_T === 'undefined') globalThis.SHOT_TRAIL_T = 6.0;
  if (typeof SHOT_TRAIL_MAX === 'undefined') globalThis.SHOT_TRAIL_MAX = 240;
`, ctx);

/* ---- хелперы в контексте (образец test-hitmarker.js) ---- */
vm.runInContext(`
  globalThis.WI = function (key) { return WEAPONS.findIndex(w => w.key === key); };
  /* шлейф игры, безопасно для HEAD без фичи */
  globalThis.sp = function (g) { return g.shotPath || []; };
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
  /* ростер ПОЗИЦИОННЫЙ: list [team, idx, x, y, hp] */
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
  /* снаряд-баллистика для тестов выборки */
  globalThis.mkShot = function (g, key, x, y, vx, vy, st) {
    const p = {
      w: WI(key), kind: key, x: x, y: y, vx: vx || 0, vy: vy || 0,
      t: 0, st: st || 0, fuse: 0, owner: 0, ownerIdx: 0,
    };
    g.projectiles.push(p);
    return p;
  };
  /* нарисовать шлейф в рекордер; false — метода нет (HEAD без фичи) */
  globalThis.tryDraw = function (g) {
    calls.length = 0;
    if (typeof g.drawShotTrail !== 'function') return false;
    try { g.drawShotTrail(globalThis.__recCtx); return true; }
    catch (e) { globalThis.__drawErr = e; return false; }
  };
  globalThis.allCalls = function (op) { return calls.filter(c => c.op === op); };
  globalThis.rgbaA = function (s) {
    const m = String(s).match(/rgba\\([^)]*,\\s*([\\d.]+)\\)/);
    return m ? parseFloat(m[1]) : null;
  };
  globalThis.wire = function (host, guest) {
    guest.applySnapshot(JSON.parse(JSON.stringify(host.buildSnapshot())));
  };
`, ctx);

/* =====================================================================
   0. Структура: константы, поле, сбросы, вызовы
   ===================================================================== */
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
const srcRender = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const srcMain = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
t('структура: в game.js есть константы SHOT_TRAIL_DT / SHOT_TRAIL_T / SHOT_TRAIL_MAX',
  srcGame.includes('const SHOT_TRAIL_DT') && srcGame.includes('const SHOT_TRAIL_T') && srcGame.includes('const SHOT_TRAIL_MAX'));
t('структура: поле shotPath инициализируется в конструкторе',
  srcGame.includes('this.shotPath = [];'));
t('структура: сброс в startMatch и endMatch (кроме конструктора ≥ 3 вхождений)',
  (srcGame.match(/this\.shotPath = \[\];/g) || []).length >= 3);
t('структура: backToMenu (main.js) сбрасывает shotPath',
  srcMain.includes('game.shotPath = [];'));
const iComet = srcGame.indexOf('this._spawnCometTrails(dt);');
const iTick = srcGame.indexOf('this._updateShotTrail(dt);');
t('структура: update() зовёт _updateShotTrail рядом с _spawnCometTrails (общий блок, все роли)',
  iComet >= 0 && iTick > iComet);
t('структура: Game.prototype._updateShotTrail определён',
  srcGame.includes('_updateShotTrail(dt) {'));
t('структура: Game.prototype.drawShotTrail определён',
  srcRender.includes('Game.prototype.drawShotTrail = function'));
const iCats = srcRender.indexOf('this.drawCats(ctx);');
const iTrail = srcRender.indexOf('this.drawShotTrail(ctx);');
const iProj = srcRender.indexOf('this.drawProjectiles(ctx);');
t('структура: render() вызывает drawShotTrail между котами и снарядами (прошлое под настоящим)',
  iCats >= 0 && iTrail > iCats && iProj > iTrail);

/* =====================================================================
   1. Выборка точек: период, позиции, исключения/включения
   ===================================================================== */
const s1 = ev(`
  globalThis.e1 = (function () {
    const out = {};
    /* летящая рыба: 60 кадров × 1/60 с — точка каждые 0.05 с ⇒ ~20 точек;
       точки рождаются В позиции снаряда (физика не трогается — снаряд статичен) */
    {
      const g = mkGame('ai');
      const p = mkShot(g, 'fish', 500, 300, 200, 0);
      for (let i = 0; i < 60; i++) g._updateShotTrail(1 / 60);
      out.n = sp(g).length;
      out.first = sp(g).length ? { x: sp(g)[0].x, y: sp(g)[0].y } : null;
      out.allAt = sp(g).every(q => q.x === 500 && q.y === 300);
    }
    /* позиции следуют за снарядом: точка = позиция в момент выборки */
    {
      const g = mkGame('ai');
      const p = mkShot(g, 'fish', 100, 100, 0, 0);
      g._updateShotTrail(0.01);            /* первая выборка сразу (период накопится) */
      p.x = 150; p.y = 120;
      for (let i = 0; i < 6; i++) g._updateShotTrail(0.01); /* 0.06 > 0.05 — вторая точка */
      out.track = sp(g).map(q => q.x + ',' + q.y);
    }
    /* период: dt = SHOT_TRAIL_DT ровно — по одной точке за тик */
    {
      const g = mkGame('ai');
      mkShot(g, 'fish', 100, 100, 100, 0);
      g._updateShotTrail(SHOT_TRAIL_DT);
      const n1 = sp(g).length;
      g._updateShotTrail(SHOT_TRAIL_DT);
      out.period = { n1, n2: sp(g).length };
    }
    /* НЕ щупаются: пули пулемёта, дробь двустволки, пиксели огнемёта,
       лежащая мина (st=2), бегун мышь (st=1), поле (st=3), осы (st=4) */
    {
      const g = mkGame('ai');
      mkShot(g, 'mg', 500, 300, 300, 0);        /* пули kind 'bullet', st=0 */
      mkShot(g, 'shotgun', 500, 300, 300, 0);   /* дробь, st=0 */
      mkShot(g, 'flamer', 500, 300, 300, 0);    /* пиксели струи, st=0 */
      mkShot(g, 'mine', 500, 590, 0, 0, 2);     /* лежащая мина */
      mkShot(g, 'mouse', 500, 590, 100, 0, 1);  /* бегун */
      mkShot(g, 'mint', 500, 300, 0, 0, 3);     /* поле */
      mkShot(g, 'nest', 500, 300, 100, 0, 4);   /* оса (родительский ключ — hive) */
      for (let i = 0; i < 30; i++) g._updateShotTrail(1 / 60);
      out.excluded = sp(g).length;
    }
    /* Щупаются: жук в режимном полёте (st=2 + bug), бомба самолёта (st=0),
       гнездо в полёте (st=0) */
    {
      const g = mkGame('ai');
      mkShot(g, 'bug', 500, 300, 520, 0, 2);
      mkShot(g, 'air', 700, 200, 0, 120);
      mkShot(g, 'nest', 900, 300, 100, -50);
      for (let i = 0; i < 20; i++) g._updateShotTrail(1 / 60);
      out.included = sp(g).length;
    }
    /* _stp не сериализуется: у снаряда наблюдателя _stp undefined —
       первый тик даёт точку сразу (конвенция grace/ret) */
    {
      const g = mkGame('ai');
      const p = mkShot(g, 'fish', 100, 100, 100, 0);
      p._stp = 0.04; /* начало цикла: до следующей выборки ещё 0.01 с */
      g._updateShotTrail(1 / 60);
      out.stpHold = sp(g).length; /* 0.04 − 0.0167 = 0.023 > 0 — точки НЕТ */
      g._updateShotTrail(1 / 60); /* 0.0067 > 0 — всё ещё нет */
      out.stpHold2 = sp(g).length;
      g._updateShotTrail(1 / 60); /* −0.01 ≤ 0 — точка есть */
      out.stpFire = sp(g).length;
    }
    return out;
  })();
`);
t('выборка: 60 кадров полёта рыбы — ~20 точек (каждые 0.05 с)',
  s1.n >= 19 && s1.n <= 21, 'n=' + s1.n);
t('выборка: первая точка — в позиции снаряда на первом тике',
  s1.first !== null && s1.first.x === 500 && s1.first.y === 300);
t('выборка: все точки — в позиции снаряда (копируют координаты, не свои)',
  s1.allAt === true);
t('выборка: позиции точек следуют за перемещённым снарядом (100,100 → 150,120)',
  JSON.stringify(s1.track) === JSON.stringify(['100,100', '150,120']),
  JSON.stringify(s1.track));
t('выборка: период SHOT_TRAIL_DT — по одной точке за тик',
  s1.period.n1 === 1 && s1.period.n2 === 2);
t('исключения: пули/дробь/огонь/мины/бегуны/поля/осы — ни одной точки',
  s1.excluded === 0, 'n=' + s1.excluded);
t('включения: жук (st=2), бомба самолёта и гнездо в полёте — точки есть',
  s1.included >= 3 * 6, 'n=' + s1.included); /* 3 снаряда × ~6 выборок за 1/3 с */
t('_stp: снаряд с начальным _stp=0.04 молчит 2 тика и стреляет на третьем',
  s1.stpHold === 0 && s1.stpHold2 === 0 && s1.stpFire === 1);

/* =====================================================================
   2. Старение, пауза, потолок, интеграция через update()
   ===================================================================== */
const s2 = ev(`
  globalThis.e2 = (function () {
    const out = {};
    /* старение: t тикает, по истечении SHOT_TRAIL_T точка удалена */
    {
      const g = mkGame('ai');
      g.shotPath = [{ x: 100, y: 100, t: 0 }];
      g._updateShotTrail(1.0);
      out.aged = g.shotPath.length === 1 ? g.shotPath[0].t : null;
      g._updateShotTrail(SHOT_TRAIL_T); /* суммарно > жизни */
      out.gone = g.shotPath.length;
    }
    /* пустой шлейф и пустые снаряды — no-op */
    {
      const g = mkGame('ai');
      g._updateShotTrail(0.5);
      out.empty = sp(g).length;
    }
    /* потолок: 300 точек — не больше MAX, старые вытеснены */
    {
      const g = mkGame('ai');
      g.shotPath = [];
      for (let i = 0; i < 300; i++) g.shotPath.push({ x: i, y: 0, t: 0 });
      g._updateShotTrail(0.01);
      out.cap = { n: g.shotPath.length, max: SHOT_TRAIL_MAX, firstX: g.shotPath[0].x };
    }
    /* интеграция: update() в state 'playing' щупает летящий снаряд */
    {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
      mkShot(g, 'fish', 500, 300, 200, 0);
      for (let i = 0; i < 12; i++) g.update(1 / 60);
      out.integration = sp(g).length;
    }
    /* пауза: update с ранним возвратом — шлейф замирает (конвенция «Атмосфера 5») */
    {
      const g = mkGame('ai');
      mkShot(g, 'fish', 500, 300, 200, 0);
      g.update(1 / 60); /* точка рождена */
      const t0 = sp(g).length ? sp(g)[0].t : null;
      const n0 = sp(g).length;
      g.paused = true;
      g.update(0.5);
      out.paused = { t: sp(g).length ? sp(g)[0].t : null, n: sp(g).length, t0, n0 };
    }
    /* вне 'playing' (меню) выборки нет */
    {
      const g = mkGame('ai');
      g.state = 'menu';
      mkShot(g, 'fish', 500, 300, 200, 0);
      g.update(1 / 60);
      g.update(1 / 60);
      out.menu = sp(g).length;
    }
    return out;
  })();
`);
t('старение: t точки тикает на dt', s2.aged !== null && Math.abs(s2.aged - 1.0) < 1e-9);
t('старение: по истечении SHOT_TRAIL_T точка удалена', s2.gone === 0);
t('пустой шлейф — no-op без ошибок', s2.empty === 0);
t('потолок SHOT_TRAIL_MAX: 300 точек ужимаются, старые вытеснены',
  s2.cap.n === s2.cap.max && s2.cap.firstX === 300 - s2.cap.max,
  JSON.stringify(s2.cap));
t('интеграция: update() в бою щупает летящий снаряд (12 кадров ≥ 3 точки)',
  s2.integration >= 3, 'n=' + s2.integration);
t('пауза: шлейф замирает (t и количество не изменились)',
  s2.paused.t === s2.paused.t0 && s2.paused.n === s2.paused.n0);
t('вне state playing (меню) выборки нет', s2.menu === 0);

/* =====================================================================
   3. Наблюдатель MP: шлейф из своих снарядов по проводу снапшота
   ===================================================================== */
const s3 = ev(`
  globalThis.e3 = (function () {
    const out = {};
    const host = mkGame('host');
    mkRoster(host, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const guest = mkGame('guest');
    mkRoster(guest, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const p = mkShot(host, 'fish', 800, 300, 300, -100);
    host.update(1 / 60); /* хост щупает первую точку */
    const hostN = sp(host).length;
    wire(host, guest); /* снапшот: снаряд приехал (kind пересобран из таблицы) */
    out.guestProj = guest.projectiles.length;
    out.guestKind = guest.projectiles[0] ? guest.projectiles[0].kind : null;
    out.guestStp = guest.projectiles[0] ? guest.projectiles[0]._stp : 'absent';
    for (let i = 0; i < 6; i++) guest.update(1 / 60); /* наблюдатель копит свой шлейф */
    out.guestN = sp(guest).length;
    out.guestFirst = sp(guest).length ? { x: sp(guest)[0].x, y: sp(guest)[0].y } : null;
    /* повторный снапшот: снаряд пересобран (_stp снова undefined) —
       шлейф продолжается, точки не пропадают */
    wire(host, guest);
    guest.update(1 / 60);
    out.afterWire = sp(guest).length;
    return { out, hostN };
  })();
`);
t('наблюдатель: снаряд приехал снапшотом (kind пересобран из таблицы)',
  s3.out.guestProj === 1 && s3.out.guestKind === 'fish');
t('наблюдатель: _stp по сети не едет (поле отсутствует у пересобранного снаряда)',
  s3.out.guestStp === 'absent' || s3.out.guestStp === undefined);
t('наблюдатель: шлейф накапливается из своих снарядов (6 кадров ≥ 1 точка)',
  s3.out.guestN >= 1, 'n=' + s3.out.guestN);
t('наблюдатель: первая точка — у позиции снаряда из снапшота (± экстраполяция)',
  s3.out.guestFirst !== null && Math.abs(s3.out.guestFirst.x - 800) < 12 && Math.abs(s3.out.guestFirst.y - 300) < 12,
  JSON.stringify(s3.out.guestFirst));
t('наблюдатель: после повторного снапшота шлейф продолжается',
  s3.out.afterWire >= s3.out.guestN);

/* =====================================================================
   4. Протокол не тронут: снапшот без шлейфа, массивы те же
   ===================================================================== */
const s4 = ev(`
  globalThis.e4 = (function () {
    const g = mkGame('host');
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const p = mkShot(g, 'fish', 800, 300, 300, -100);
    p._stp = 0.03; /* служебное поле выборки — в снапшот не должно уехать */
    g.shotPath = [{ x: 1, y: 2, t: 0 }];
    const snap = g.buildSnapshot();
    const keys = Object.keys(snap).filter(k => /shot|trail|stp/i.test(k));
    return {
      catLen: snap.c[0].length,
      projLen: snap.p[0] ? snap.p[0].length : -1,
      keys,
      hasStp: JSON.stringify(snap).indexOf('_stp') >= 0,
      hasPath: JSON.stringify(snap).indexOf('shotPath') >= 0,
    };
  })();
`);
t('протокол: массив кота снапшота — по-прежнему 9 полей', s4.catLen === 9);
t('протокол: массив снаряда — 9 базовых полей + ownerIdx (_stp не едет)', s4.projLen === 10);
t('протокол: в снапшоте нет полей шлейфа (shot/trail/stp)', s4.keys.length === 0 && !s4.hasStp && !s4.hasPath);

/* =====================================================================
   5. Отрисовка: белые точки, затухание, отсечение, детерминизм
   ===================================================================== */
const s5 = ev(`
  globalThis.e5 = (function () {
    const out = {};
    const g = mkGame('ai');
    g.cam.x = 0; g.cam.y = 0;
    /* две точки: молодая (t=0) и середина жизни (t=3 = SHOT_TRAIL_T/2) */
    g.shotPath = [{ x: 640, y: 360, t: 0 }, { x: 700, y: 360, t: SHOT_TRAIL_T / 2 }];
    if (!tryDraw(g)) return { err: 'no method' };
    const arcs = allCalls('arc');
    out.arcN = arcs.length;
    out.a0 = arcs[0] ? 0.55 * (1 - 0) * (1 - 0) : null; /* ожидаемая альфа t=0 */
    const styles = calls.filter(c => c.op === 'set:fillStyle').map(c => c.value);
    out.white = styles.every(s => String(s).indexOf('255,255,255') >= 0);
    out.alphas = styles.map(rgbaA);
    out.r0 = arcs[0] ? arcs[0].args[2] : null;
    out.r1 = arcs[1] ? arcs[1].args[2] : null;
    out.pos = arcs.map(a => [a.args[0], a.args[1]]);
    /* почти протухшая точка (альфа < 0.03) — пропуск */
    g.shotPath = [{ x: 640, y: 360, t: SHOT_TRAIL_T - 0.5 }];
    tryDraw(g);
    out.faded = allCalls('arc').length;
    /* отсечение за окном камеры ±20 px */
    g.shotPath = [{ x: -100, y: 360, t: 0 }, { x: VIEW_W + 100, y: 360, t: 0 }, { x: 640, y: 360, t: 0 }];
    tryDraw(g);
    out.cull = allCalls('arc').length;
    /* детерминизм: this.time НЕ читается — вызовы одинаковы при любом времени */
    g.shotPath = [{ x: 640, y: 360, t: 0.1 }];
    g.time = 1.0; tryDraw(g); const snapA = JSON.stringify(calls);
    g.time = 999.0; tryDraw(g); const snapB = JSON.stringify(calls);
    out.det = snapA === snapB;
    /* пустой список — ни одной точки; shotPath отсутствует (старый объект) — без падений */
    g.shotPath = [];
    out.empty = tryDraw(g) && allCalls('arc').length === 0;
    delete g.shotPath;
    out.noField = tryDraw(g) && allCalls('arc').length === 0;
    return out;
  })();
`);
t('отрисовка: по одной точке (arc) на видимую точку шлейфа', s5.arcN === 2, 'arcN=' + s5.arcN);
t('отрисовка: все точки белые (rgba(255,255,255,…))', s5.white === true);
t('отрисовка: альфа гаснет квадратично (t=0 → 0.55, середина жизни → ~0.14)',
  s5.alphas[0] > 0.54 && s5.alphas[0] < 0.56 && Math.abs(s5.alphas[1] - 0.1375) < 0.001,
  JSON.stringify(s5.alphas));
t('отрисовка: радиус уменьшается к хвосту (2.6 → ~1.95)',
  Math.abs(s5.r0 - 2.6) < 1e-9 && Math.abs(s5.r1 - 1.95) < 1e-9,
  'r0=' + s5.r0 + ' r1=' + s5.r1);
t('отрисовка: точки на своих позициях (640,360) и (700,360)',
  JSON.stringify(s5.pos) === JSON.stringify([[640, 360], [700, 360]]));
t('отрисовка: протухшая точка (альфа < 0.03) пропущена', s5.faded === 0);
t('отрисовка: точки за окном камеры отсечены (осталась одна центральная)', s5.cull === 1);
t('детерминизм: this.time не читается — вызовы одинаковы при любом времени', s5.det === true);
t('пустой шлейф — ни одной точки', s5.empty === true);
t('shotPath отсутствует (старый объект) — отрисовка без падений', s5.noField === true);

/* =====================================================================
   6. Смоук: 300 кадров матча с полётом снаряда — без ошибок; точки
      рождаются и полностью исчезают после отстарения
   ===================================================================== */
let smokeErr = null, smokeRes = null;
try {
  smokeRes = ev(`
    (function () {
      const g = mkGame('ai');
      mkRoster(g, [[0, 0, 500, 584, 1000], [1, 0, 3200, 584, 1000]]);
      mkShot(g, 'fish', 500, 300, 260, -180);
      const b = mkShot(g, 'bug', 700, 250, 400, -60, 2); /* два одновременных полёта */
      b.ang = -0.3; b.fuse = 20; /* жук в режимном полёте живёт по курсу ang */
      let err = null;
      try { for (let i = 0; i < 300; i++) g.update(1 / 60); } catch (e) { err = String(e); }
      const born = sp(g).length;
      /* добиваем старение: новых выстрелов нет — следующий тик очистит шлейф */
      g.projectiles.length = 0;
      for (const pt of sp(g)) pt.t = SHOT_TRAIL_T + 0.1;
      try { g.update(1 / 60); } catch (e) { err = (err || '') + ' / ' + String(e); }
      return { born, left: sp(g).length, err };
    })()
  `);
} catch (e) { smokeErr = e; }
t('смоук: 300 кадров матча с двумя полётами — без ошибок',
  smokeErr === null && smokeRes !== null && smokeRes.err === null,
  smokeErr ? String(smokeErr.message) : (smokeRes ? smokeRes.err : 'нет результата'));
t('смоук: точки рождены (шлейф копился в бою)', smokeRes !== null && smokeRes.born >= 5,
  smokeRes ? 'born=' + smokeRes.born : '');
t('смоук: после отстарения шлейф пуст', smokeRes !== null && smokeRes.left === 0);

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);