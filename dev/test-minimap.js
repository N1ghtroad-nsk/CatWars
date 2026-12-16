/* Headless-проверка миникарты (render.js drawMinimap/_buildMinimap):
   - кэш ландшафта: вода из маски (run-заливка строк ниже ватерлинии),
     даунскейл канваса ландшафта, перестройка по таймеру игрового времени
     и на НОВОМ ландшафте (новая партия), а не каждый кадр;
   - оверлей: рамка камеры, точки ящиков (золото), точки котов (цвет
     команды), белое кольцо активного кота, мёртвые пропускаются;
   - координаты мир→миникарта линейны (WORLD_W/WORLD_H → width/height);
   - в меню (state !== 'playing') миникарта не рисуется;
   - структура: канвас #minimap есть в index.html, стили в style.css,
     render() зовёт drawMinimap.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец test-ai-target.js. */
'use strict';
const fs = require('fs');
const vm = require('vm');
const path = require('path');

let pass = 0, fail = 0;
function t(name, cond) {
  if (cond) { pass++; console.log('PASS  ' + name); }
  else { fail++; console.log('FAIL  ' + name); }
}

/* ---- записывающий ctx: все методы уходят в calls, сетки полей — тоже ---- */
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

/* канвас миникарты (как в index.html: 248×72) и кэш-канвас — отдельные заглушки */
const mmCalls = [];   // рисунок на экранном канвасе миникарты
const cacheCalls = []; // перестройка кэша
const mmCanvas = { width: 248, height: 72, getContext: () => mmCtx, style: {} };
const mmCtx = mkRecCtx(mmCalls);
const fakeCanvas = { width: 1280, height: 720, getContext: () => mkRecCtx([]), style: {} };

const ctx = vm.createContext({
  console,
  mmCalls, cacheCalls, // рекордеры видны и в vm (ev(...) их читает)
  document: {
    getElementById: (id) => (id === 'minimap' ? mmCanvas : fakeCanvas),
    createElement: () => ({ width: 0, height: 0, getContext: () => mkRecCtx(cacheCalls), style: {} }),
    addEventListener: () => {},
    body: { appendChild() {}, style: {} },
  },
  window: { addEventListener: () => {}, devicePixelRatio: 1 },
  localStorage: { getItem: () => null, setItem: () => {} },
  performance: { now: () => 0 },
  location: { search: '' },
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
  /* базовая игра с миникартой: состояние playing, заданный ландшафт */
  globalThis.mkGame = function (terrain) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = terrain;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  globalThis.mkRoster = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const dummy = new Cat(team, i % CATS_PER_TEAM, -9999, -9999, 'dummy', g.teamAmmo[team]);
      dummy.alive = false;
      cats.push(dummy);
    }
    for (const [team, idx, x, y] of list) {
      const c = new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, g.teamAmmo[team]);
      cats[team * CATS_PER_TEAM + idx] = c;
    }
    g.cats = cats;
    return cats;
  };
  /* ландшафт с морем: вода (маска) везде ниже OCEAN_Y, канвас-заглушка */
  globalThis.mkSea = function () {
    const w = 5200, h = 1500;
    const mask = new Uint8Array(w * h);
    for (let y = OCEAN_Y; y < h; y++) for (let x = 0; x < w; x++) mask[y * w + x] = 1;
    return { w, h, waterMask: mask, canvas: { width: w, height: h },
      isSolid: () => false, groundY: () => null, explode: () => ({ removed: 0, floods: [] }) };
  };
  /* поиск записей по op/аргументам (с допуском для координат) */
  globalThis.findCall = function (calls, op, pred) {
    return calls.find(c => c.op === op && (!pred || pred(c.args)));
  };
  globalThis.near = function (a, b, eps) { return Math.abs(a - b) <= (eps === undefined ? 0.51 : eps); };
`, ctx);

/* =====================================================================
   0. Структура: канвас в index.html, стили в style.css, хук в render()
   ===================================================================== */
const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
const hudBlock = html.slice(html.indexOf('<div id="hud"'), html.indexOf('<div id="menu"'));
t('index.html: канвас #minimap 248×72 внутри #hud',
  /<canvas id="minimap" width="248" height="72"><\/canvas>/.test(hudBlock));
const css = fs.readFileSync(path.join(root, 'css', 'style.css'), 'utf8');
t('style.css: правило #minimap с pointer-events: none',
  /#minimap\s*\{[^}]*pointer-events:\s*none/.test(css));
const renderSrc = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
t('render.js: render() зовёт drawMinimap', /this\.drawMinimap\(\);/.test(renderSrc));

/* =====================================================================
   1. Кэш ландшафта: вода из маски, даунскейл, перестройка
   ===================================================================== */
ev(`
  globalThis.g1 = mkGame(mkSea());
  mkRoster(globalThis.g1, []);
  globalThis.g1.crates = [];
  globalThis.g1.drawMinimap();
`);
t('кэш построен (document.createElement → канвас)', ev('!!g1._mmCache'));
t('кэш: даунскейл канваса ландшафта (drawImage t.canvas → 248×72)',
  ev(`!!findCall(cacheCalls, 'drawImage', a => a[0] === g1.terrain.canvas && a[3] === 248 && a[4] === 72)`));
/* подложка: непрозрачная тьма (иначе мир за HUD просвечивал бы в пустотах) */
t('кэш: непрозрачная подложка MM_BG (fillRect 0,0,248,72)',
  ev(`!!findCall(cacheCalls, 'fillRect', a => a[0] === 0 && a[1] === 0 && a[2] === 248 && a[3] === 72) &&
      cacheCalls.some(c => c.op === 'set:fillStyle' && c.value === MM_BG)`));
/* строка my ↔ мир ((my+0.5)*1500/72)|0: вода при wy >= OCEAN_Y (1080).
   my=52 → 1093 (вода), my=51 → 1072 (сухо) */
t('кэш: вода — run-заливка строки ниже ватерлинии (fillRect 0,52,248,1)',
  ev(`!!findCall(cacheCalls, 'fillRect', a => a[0] === 0 && a[1] === 52 && a[2] === 248 && a[3] === 1)`));
t('кэш: выше ватерлинии нет водных runs (fillRect h=1, y<52)',
  ev(`!cacheCalls.some(c => c.op === 'fillRect' && c.args[3] === 1 && c.args[1] < 52)`));
t('кэш: цвет воды — MM_WATER_COL', ev(`cacheCalls.some(c => c.op === 'set:fillStyle' && c.value === MM_WATER_COL)`));

/* перестройка по таймеру игрового времени */
ev(`cacheCalls.length = 0; g1.time += 0.2; g1.drawMinimap();`);
t('кэш НЕ перестраивается раньше MM_REBUILD_T (0.2с < 0.5с)',
  ev(`!cacheCalls.some(c => c.op === 'drawImage')`));
ev(`g1.time += 0.6; g1.drawMinimap();`);
t('кэш перестраивается по истечении MM_REBUILD_T',
  ev(`!!findCall(cacheCalls, 'drawImage', a => a[0] === g1.terrain.canvas)`));

/* перестройка на НОВОМ ландшафте (новая партия) без ожидания таймера */
ev(`
  cacheCalls.length = 0;
  g1.terrain = mkSea();          // другой объект — как после startMatch
  g1.drawMinimap();
`);
t('кэш перестраивается на новом ландшафте (смена terrain)',
  ev(`!!findCall(cacheCalls, 'drawImage', a => a[0] === g1.terrain.canvas)`));

/* =====================================================================
   2. Оверлей: камера, ящики, коты, активное кольцо
   ===================================================================== */
ev(`
  mmCalls.length = 0; cacheCalls.length = 0;
  const g = globalThis.g2 = mkGame(mkSea());
  const cats = mkRoster(g, [[0, 0, 2600, 750], [1, 0, 1300, 400], [0, 1, 4000, 900], [1, 1, 300, 200]]);
  cats[CATS_PER_TEAM + 1].alive = false;      // [1,1] в (300,200) — мёртвый, не рисуем
  g.crates = [{ x: 1300, y: 600, landed: true }];
  g.cam = { x: 1040, y: 300 };
  g.turnTeam = 0; g.turnIdx = 0;               // активный — кот [0,0] в (2600,750)
  g.drawMinimap();
`);
/* координаты мир→карта: kx = 248/5200, ky = 72/1500 */
t('оверлей: рамка камеры (strokeRect в координатах миникарты)',
  ev(`!!findCall(mmCalls, 'strokeRect', a => near(a[0], 1040 * 248 / 5200) && near(a[1], 300 * 72 / 1500) &&
      near(a[2], 1280 * 248 / 5200) && near(a[3], 720 * 72 / 1500))`));
t('оверлей: ящик — золотая точка (arc в координатах миникарты)',
  ev(`!!findCall(mmCalls, 'arc', a => near(a[0], 1300 * 248 / 5200) && near(a[1], 600 * 72 / 1500) && a[2] === 2)`));
t('оверлей: кот команды 0 — точка цветом команды',
  ev(`mmCalls.some(c => c.op === 'set:fillStyle' && c.value === '#e05555') &&
      !!findCall(mmCalls, 'arc', a => near(a[0], 2600 * 248 / 5200) && near(a[1], 750 * 72 / 1500) && a[2] === 2.5)`));
t('оверлей: кот команды 1 — точка своим цветом',
  ev(`mmCalls.some(c => c.op === 'set:fillStyle' && c.value === '#4d8fe0') &&
      !!findCall(mmCalls, 'arc', a => near(a[0], 1300 * 248 / 5200) && near(a[1], 400 * 72 / 1500) && a[2] === 2.5)`));
t('оверлей: активный кот — белое кольцо (arc r=4.5 + stroke)',
  ev(`!!findCall(mmCalls, 'arc', a => near(a[0], 2600 * 248 / 5200) && near(a[1], 750 * 72 / 1500) && a[2] === 4.5) &&
      !!findCall(mmCalls, 'stroke')`));
t('оверлей: мёртвые коты не рисуются (3 точки r=2.5 из 4)',
  ev(`mmCalls.filter(c => c.op === 'arc' && c.args[2] === 2.5).length === 3`));
t('оверлей: у мёртвого кота (300,200) точки нет',
  ev(`!mmCalls.some(c => c.op === 'arc' && c.args[2] === 2.5 &&
      near(c.args[0], 300 * 248 / 5200, 3) && near(c.args[1], 200 * 72 / 1500, 3))`));
t('оверлей: кэш на экран — drawImage(this._mmCache)',
  ev(`!!findCall(mmCalls, 'drawImage', a => a[0] === g2._mmCache)`));

/* =====================================================================
   3. Состояния и крайности
   ===================================================================== */
ev(`mmCalls.length = 0; g2.state = 'menu'; g2.drawMinimap();`);
t('меню (state !== playing): миникарта не рисуется', ev(`mmCalls.length === 0`));

ev(`
  mmCalls.length = 0;
  globalThis.g3err = null;
  try {
    const g3 = globalThis.g3 = mkGame(null);   // матч без ландшафта — не должен падать
    g3.drawMinimap();
  } catch (e) { globalThis.g3err = String(e); }
`);
t('landscape null: без падения, кэш для него не строится',
  ev(`g3err === null && g3._mmTerrain === undefined`));

ev(`
  mmCalls.length = 0;
  const g4 = globalThis.g4 = mkGame(mkSea());
  mkRoster(g4, [[0, 0, 0, 0]]);              // кот в углу мира
  g4.crates = [];
  g4.cam = { x: 0, y: 0 };
  g4.drawMinimap();
`);
t('кот в (0,0): точка в углу миникарты',
  ev(`!!findCall(mmCalls, 'arc', a => near(a[0], 0) && near(a[1], 0))`));

/* =====================================================================
   4. Смоук: серия кадров с движением котов/камеры/ящиков — без исключений
   ===================================================================== */
ev(`
  const g5 = globalThis.g5 = mkGame(mkSea());
  mkRoster(g5, [[0, 0, 500, 700], [1, 0, 4700, 700]]);
  g5.crates = [{ x: 2600, y: 300, landed: false }];
  cacheCalls.length = 0;
  let frames = 0, err = null;
  try {
    for (let i = 0; i < 240; i++) {
      g5.time += 1 / 60;
      g5.cam.x = (g5.cam.x + 3) % 3900;      // камера едет через весь мир
      g5.cats[0].x += 1.5;                    // кот ползёт
      g5.crates[0].y += 4;                    // ящик падает
      g5.drawMinimap();
      frames++;
    }
  } catch (e) { err = String(e); }
  globalThis.smoke = { frames, err };
`);
t('смоук: 240 кадров (движение камеры/котов/ящика) без исключений',
  ev(`smoke.err === null && smoke.frames === 240`));
t('смоук: за 4 секунды кэш перестроился несколько раз (таймер тикает)',
  ev(`cacheCalls.filter(c => c.op === 'drawImage').length >= 5`));

console.log('---');
console.log(`Итого: ${pass} PASS, ${fail} FAIL`);
process.exit(fail ? 1 : 0);
