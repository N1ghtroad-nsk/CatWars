/* Headless-проверка «Коктейля Мурзикова» (molotov): грузит js/util.js +
   weapons.js + terrain.js + game.js + fx.js + ai.js + crates.js + combat.js
   в vm (DOM-заглушки) и проверяет:
   - таблицу и арсеналы (запись в хвосте таблицы — индексы не сдвинуты;
     заряды: rich 3 из таблицы, std/min — 1; конфиг пережил JSON
     round-trip; не секрет/не билд — пул ящиков открыт);
   - tryFire: заряд, фаза flight, отход, снаряд kind 'molotov', событие
     shot со звуком взмаха (snd 'w');
   - molotovBurst: главная кучка СРАЗУ в точке удара, три доп. — КАПЕЛЬКАМИ
     (molotovDrops: цели на поверхности, дуги molotovDropArc, флаги lava/
     turns); по прилёту кучки зажигаются; БЕЗ взрыва (кратера нет), событие
     molotovPop с целями разлёта (поле t), звук;
   - пропуски: кучка в воде / без грунта (пропасть) не летит и не вспыхивает;
   - кучка жжёт кота: урон из конфигурации лавового удара (13), причина
     'lava', откидка, событие burn;
   - ящики: коктейль в пуле _rollCrateWeapon; детонация ящика — всплеск на
     месте ящика без взрыва;
   - наблюдателя (applySnapshot): lb-кучки пересобраны, molotovPop — «дзинь»,
     осколки и ВИЗУАЛЬНЫЕ капельки по целям t (кучки НЕ зажигает — они
     приедут lb); траектории капелек симулятора и наблюдателя совпадают
     (разлёт видят обе стороны MP); старый симулятор (без lb/событий) не падает;
   - интеграция: бросок → полёт → удар о грунт → капельки → 4 кучки.
   Рендер (drawMolotov/drawMolotovDrop) в стенд не грузится (конвенция
   dev-стендов) — проверяется в браузере. */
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

// ---- глушим звук (конвенция отладки) + счётчики «дзинь» и взрывов ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { toasts: [], glass: 0, booms: 0 };
  Sfx.glassBreak = function () { __rec.glass++; };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.MI = WEAPONS.findIndex(w => w.key === 'molotov');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  /* плоская земля y=600: isSolid ниже 600, groundY честно ищет вниз;
     lavaProfile — как у настоящего terrain (окно updateLavas);
     explode — под счётчиком: коктейль взрываться НЕ должен */
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = {
      isSolid: (x, y) => y >= 600,
      groundY: (x, fromY, maxDrop) => (600 >= fromY && 600 <= fromY + (maxDrop === undefined ? 500 : maxDrop)) ? 600 : null,
      surfaceY: () => 600,
      lavaProfile: (seed) => ({ hw: 12, heights: new Array(25).fill(3) }),
    };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    const orig = g.explode;
    g.explode = function (x, y, ww, ka, o, oi) { __rec.booms++; return orig.call(this, x, y, ww, ka, o, oi); };
    return g;
  };
  /* пара «стрелок + враг»: коты на земле (groundY 600, r=15 → посадка y=584).
     Раскладка массива cats ПОЗИЦИОННАЯ (catAt(team, idx) = cats[team*3+idx]):
     пустые слоты — мёртвые dummy (физика и updateLavas их пропускают) */
  globalThis.mkScene = function (g, enemyX) {
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    const enemy = mkCat(1, 0, enemyX === undefined ? 3200 : enemyX, 584, g.teamAmmo[1]);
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
  /* фальшивый снаряд коктейля (как его рождает tryFire) */
  globalThis.mkP = (x, y) => ({ kind: 'molotov', w: MI, x: x, y: y, vx: 120, vy: 240, fuse: 0, owner: 0, ownerIdx: 0, t: 0, st: 0 });
  /* минимальный снапшот наблюдателя */
  globalThis.mkSnap = (over) => Object.assign({
    w: 0, ph: 'flight', tt: 0, ti: 0, tl: 15, po: -1, hd: 0, cf: 0, rt: 0,
    c: [], p: [], pl: [], sc: [], lb: [], vb: [], sl: [], pt: null, o: [], e: [], am: [],
  }, over || {});
`, ctx);

const MI = ev('MI');

/* =====================================================================
   1. Таблица и арсеналы
   ===================================================================== */
const MW = vm.runInContext('WEAPONS[MI]', ctx);
t('коктейль в таблице (key/name/icon)', MW && MW.key === 'molotov' && MW.name === 'Коктейль Мурзикова' && MW.icon === '🍾');
t('запись в хвосте таблицы (индексы существующих не сдвинуты): рейлган < коктейль < огнемёт', ev(`
  WEAPONS.findIndex(w => w.key === 'railgun') < WEAPONS.findIndex(w => w.key === 'molotov') &&
  WEAPONS.findIndex(w => w.key === 'molotov') < WEAPONS.findIndex(w => w.key === 'flamer')
`));
t('конфиг molotov {n:3, turns:3} пережил normalizeWeapons', MW.molotov && MW.molotov.n === 3 && MW.molotov.turns === 3 && MW.molotov.spreadMin === 36 && MW.molotov.spreadMax === 88);
t('без взрыва и кратера (radius/dmg нулевые), ИИ не использует (нет ai)', MW.radius === 0 && MW.dmg === 0 && !MW.ai);
t('эффективные заряды 1-1-3: min/std — 1 (карты), rich — 3 (из таблицы)', ev(`
  ['min', 'std', 'rich'].map(k => {
    const ov = ARSENALS[k];
    return (ov && ov.molotov !== undefined) ? ov.molotov : WEAPONS[MI].ammo;
  }).join(',') === '1,1,3'
`));
t('конфиг пережил JSON round-trip (таблица хоста → гость)', ev(`(() => {
  const rt = JSON.parse(JSON.stringify(WEAPONS[MI]));
  return rt.molotov.n === 3 && rt.molotov.turns === 3 && rt.molotov.spreadMax === 88 && rt.ammo === 3;
})()`));
t('не секрет и не билд — пул ящиков открыт', !MW.secret && !MW.build && MW.ammo !== Infinity);

/* =====================================================================
   2. tryFire: бросок
   ===================================================================== */
ev(`
  globalThis.G1 = mkGame(); globalThis.S1 = mkScene(G1);
  globalThis.fire1 = G1.tryFire(0, -Math.PI / 4, 60, MI);
`);
t('tryFire: бросок разрешён, заряд 3→2', ev(`fire1 === true && S1.shooter.ammo[MI] === 2`));
t('фаза flight, «отход» открыт, снаряд kind molotov (st=0)', ev(`(() => {
  const p = G1.projectiles[G1.projectiles.length - 1];
  return G1.phase === 'flight' && G1.retreatT > 0 && p && p.kind === 'molotov' && p.st === 0 && p.w === MI && p.owner === 0;
})()`));
t('событие shot со звуком взмаха метаемого (snd w)', ev(`G1.net.pendingEvents.some(e => e.k === 'shot' && e.snd === 'w')`));

/* =====================================================================
   3. molotovBurst: главная кучка сразу + доп. капельками
   ===================================================================== */
ev(`
  globalThis.G2 = mkGame(); globalThis.S2 = mkScene(G2);
  G2.impactProjectile(mkP(500, 590), null);
`);
t('взрыв НЕ вызван (кратера нет), «дзинь» стекла прозвучал', ev(`__rec.booms === 0 && __rec.glass === 1`));
t('главная кучка возникла СРАЗУ; три доп. — капельки в полёте (кучек ещё нет)', ev(`G2.lavas.length === 1 && G2.molotovDrops.length === 3`));
t('главная кучка — в точке удара (x=500, y=600), turns=3 из конфига', ev(`G2.lavas[0].x === 500 && G2.lavas[0].y === 600 && G2.lavas[0].turns === 3 && G2.lavas[0].seed > 0 && G2.lavas[0].t === 0`));
t('цели капелек: на поверхности (ty=600), в пределах разлёта (≤88 px), lava/turns', ev(`G2.molotovDrops.every(d => d.ty === 600 && d.lava === true && d.turns === 3 && Math.abs(d.tx - 500) <= 88.001)`));
t('капельки стартуют из точки разбития (500, 584) и летят дугой ВВЕРХ', ev(`G2.molotovDrops.every(d => d.x0 === 500 && d.y0 === 584 && d.vy0 < -100 && d.T > 0.28 && d.T < 0.55)`));
t('по прилёту кучки зажигаются: шаги update → 4 кучки на поверхности, без взрыва', ev(`(() => {
  for (let i = 0; i < 90 && G2.molotovDrops.length; i++) G2.update(1 / 60);
  return G2.molotovDrops.length === 0 && G2.lavas.length === 4 &&
    G2.lavas.every(l => l.y === 600 && l.turns === 3 && l.seed > 0) && __rec.booms === 0;
})()`));
t('наблюдателю — событие molotovPop с ЦЕЛЯМИ разлёта (wire: целые координаты)', ev(`(() => {
  const e = G2.net.pendingEvents.find(e => e.k === 'molotovPop');
  return !!e && e.x === 500 && e.y === 590 && Array.isArray(e.t) && e.t.length === 3 &&
    e.t.every(p => p[0] === (p[0] | 0) && p[1] === 600 && Math.abs(p[0] - 500) <= 88.001);
})()`));

/* ---- пропуски: вода и пропасть ---- */
t('вода: капельки не летят и кучки не вспыхивают (море огонь не берёт)', ev(`(() => {
  const g = mkGame(); mkScene(g);
  const g0 = __rec.glass;
  g._inWater = () => true;
  g.impactProjectile(mkP(500, 590), null);
  const e = g.net.pendingEvents.find(e => e.k === 'molotovPop');
  return g.lavas.length === 0 && g.molotovDrops.length === 0 && e && e.t.length === 0 && __rec.glass === g0 + 1;
})()`));
t('пропасть: грунта нет — ни капелек, ни кучек (но «дзинь» и событие есть)', ev(`(() => {
  const g = mkGame(); mkScene(g);
  const g0 = __rec.glass;
  g.terrain.groundY = () => null;
  g.impactProjectile(mkP(500, 590), null);
  const e = g.net.pendingEvents.find(e => e.k === 'molotovPop');
  return g.lavas.length === 0 && g.molotovDrops.length === 0 && e && e.t.length === 0 && __rec.glass === g0 + 1;
})()`));

/* =====================================================================
   4. Кучка жжёт кота (updateLavas — общий код лавы)
   ===================================================================== */
ev(`
  globalThis.G3 = mkGame(); globalThis.S3 = mkScene(G3, 700);
  G3.lavas.push({ x: 700, y: 600, seed: 42, turns: 3, t: 0 });
  G3.updateLavas(0.016);
`);
t('кот в кучке горит: урон 13 (конфиг лавового удара), откидка вверх', ev(`(() => {
  const e = S3.enemy;
  return e.hp === 87 && e.vy < -100 && e.onGround === false && e.lavaCd > 0 && e.alive;
})()`));
t('урон без автора (среда) и событие burn наблюдателю', ev(`G3.net.pendingEvents.some(e => e.k === 'burn' && e.team === 1 && e.idx === 0)`));

/* =====================================================================
   5. Ящики припасов
   ===================================================================== */
t('коктейль в пуле ящиков (400 бросков: выпадает, утечек секрета/билда нет)', ev(`(() => {
  const g = mkGame();
  let seen = 0, leak = 0;
  for (let i = 0; i < 400; i++) {
    const wi = g._rollCrateWeapon();
    if (wi === MI) seen++;
    if (WEAPONS[wi].secret || WEAPONS[wi].build || WEAPONS[wi].ammo === Infinity) leak++;
  }
  return seen > 0 && leak === 0;
})()`));
t('подрыв ящика с коктейлем: главная кучка на месте ящика + 3 капельки, без взрыва', ev(`(() => {
  const g = mkGame(); mkScene(g);
  const b0 = __rec.booms;
  g.crates.push({ x: 500, y: 584, vy: 0, t: 0, landed: true, tx: 500, ty: 584, w: MI, mimic: false });
  g.crateBoom(0);
  if (!(g.crates.length === 0 && g.lavas.length === 1 && g.lavas[0].x === 500 && g.lavas[0].y === 600 && g.molotovDrops.length === 3 && __rec.booms === b0)) return false;
  for (let i = 0; i < 90 && g.molotovDrops.length; i++) g.update(1 / 60);
  return g.molotovDrops.length === 0 && g.lavas.length === 4 && g.lavas.every(l => l.y === 600 && l.turns === 3);
})()`));

/* =====================================================================
   6. Наблюдатель (applySnapshot)
   ===================================================================== */
t('снапшот: lb-кучки пересобраны, molotovPop — «дзинь», осколки и капельки по целям t', ev(`(() => {
  const g = new Game();
  g.state = 'playing'; g.mode = 'guest';
  g.terrain = { slipProfile: (seed, spread) => ({ hw: 10, heights: [] }), isSolid: () => false, groundY: () => 600 };
  g.onToast = () => {};
  const g0 = __rec.glass;
  g.applySnapshot(mkSnap({
    lb: [[700, 600, 3, 111], [760, 600, 3, 222]],
    e: [{ k: 'molotovPop', x: 700, y: 600, t: [[760, 600], [680, 600], [730, 600]] }],
  }));
  return g.lavas.length === 2 && g.lavas[0].turns === 3 && g.lavas[1].seed === 222 &&
    g.molotovDrops.length === 3 && g.molotovDrops.every(d => !d.lava && d.ty === 600) &&
    g.molotovDrops[2].tx === 730 && __rec.glass === g0 + 1;
})()`));
t('MP: разлёт у наблюдателя и симулятора ОДИН И ТОТ ЖЕ (траектории капелек совпадают)', ev(`(() => {
  const g = mkGame(); mkScene(g);
  g.impactProjectile(mkP(500, 590), null);
  const e0 = g.net.pendingEvents.find(e => e.k === 'molotovPop');
  const gv = new Game();
  gv.state = 'playing'; gv.mode = 'guest';
  gv.terrain = { slipProfile: (seed, spread) => ({ hw: 10, heights: [] }), isSolid: () => false, groundY: () => 600 };
  gv.onToast = () => {};
  gv.applySnapshot(mkSnap({ e: [{ k: 'molotovPop', x: e0.x, y: e0.y, t: e0.t }] }));
  if (gv.molotovDrops.length !== g.molotovDrops.length || !g.molotovDrops.length) return false;
  // шаг через update() у обеих сторон (капельки тикают в общем блоке):
  // позиции при тех же t совпадают с точностью округления wire-целых (≤0.6 px)
  for (let i = 0; i < 12; i++) { g.update(1 / 60); gv.update(1 / 60); }
  return g.molotovDrops.every((d, i) => {
    const e = gv.molotovDrops[i];
    return e && Math.abs(d.T - e.T) < 0.01 && Math.abs(d.x - e.x) < 0.6 && Math.abs(d.y - e.y) < 0.6;
  });
})()`));
t('капельки наблюдателя гаснут сами и кучки НЕ зажигают (кучки приедут lb)', ev(`(() => {
  const g = new Game();
  g.state = 'playing'; g.mode = 'guest';
  g.terrain = { slipProfile: (seed, spread) => ({ hw: 10, heights: [] }), isSolid: () => false, groundY: () => 600 };
  g.onToast = () => {};
  g.applySnapshot(mkSnap({ e: [{ k: 'molotovPop', x: 700, y: 600, t: [[760, 600], [680, 600]] }] }));
  for (let i = 0; i < 60 && g.molotovDrops.length; i++) g.update(1 / 60);
  return g.molotovDrops.length === 0 && g.lavas.length === 0;
})()`));
t('старый симулятор (без lb и событий) — наблюдатель не падает', ev(`(() => {
  const g = new Game();
  g.state = 'playing'; g.mode = 'guest';
  g.terrain = { slipProfile: (seed, spread) => ({ hw: 10, heights: [] }), isSolid: () => false, groundY: () => 600 };
  g.onToast = () => {};
  g.applySnapshot(mkSnap({}));
  return g.lavas.length === 0 && g.molotovDrops.length === 0;
})()`));

/* =====================================================================
   7. Интеграция: бросок → полёт → удар → капельки → кучки
   ===================================================================== */
t('интеграция: бросок → полёт → удар о землю → капельки → 4 кучки, без взрыва', ev(`(() => {
  const g = mkGame(); const s = mkScene(g);
  const b0 = __rec.booms;
  g.tryFire(0, -Math.PI / 3, 55, MI);
  for (let i = 0; i < 240 && g.projectiles.length; i++) g.update(1 / 60);
  if (!(g.projectiles.length === 0 && g.lavas.length === 1 && g.molotovDrops.length === 3)) return false;
  for (let i = 0; i < 90 && g.molotovDrops.length; i++) g.update(1 / 60);
  return g.molotovDrops.length === 0 && g.lavas.length === 4 && g.lavas.every(l => l.y === 600 && l.turns === 3) && __rec.booms === b0;
})()`));

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
