/* Headless-проверка hp кота числом над головой (render.js drawCats, бэклог №47):
   - метка «Имя · N»: к имени дописано КОНКРЕТНОЕ hp кота — продолжение той же
     строки (bold 11px, заливка — цвет команды MM_CAT_COL, тёмная обводка —
     тот же стиль), ОДИН fillText+strokeText на кота (маркеры не дублируют);
   - Эмодзи в метке НЕТ (❤️ на canvas — пустой квадрат на части систем,
     прецедент жука): голое число;
   - число = РЕАЛЬНЫЙ hp (не призрак полоски hpGhost): обновляется при уроне
     (damageCat — путь симулятора) и лечении (milkSplash), округляется
     (87.4 → 87, 62.6 → 63), клампится нулём (защита);
   - мёртвый кот не подписан (цикл drawCats его пропускает — у павших нет
     ни имени, ни числа); кот с пустым именем — guard (даже голого « · N» нет);
   - наблюдатель MP: hp едет 5-м полем массива кота снапшота (ПРОТОКОЛ НЕ
     ТРОНУТ — массив по-прежнему 9 полей): провод buildSnapshot → JSON →
     applySnapshot → drawCats наблюдателя показывает hp симулятора;
   - смоук: 30 кадров drawCats с циклом урон/лечение — без ошибок.
   Достоверность: на HEAD без фичи метка — голое имя, проверки числа падают
   ПРОВЕРКАМИ (FAIL), а не крашем (новый метод не вводится — заглушки не нужны).
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец test-catnames.js. */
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

const calls = [];
const recCtx = mkRecCtx(calls);
const fakeCanvas = { width: 1280, height: 720, getContext: () => recCtx, style: {} };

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

/* ---- хелперы в контексте (образец test-catnames.js / test-hpghost.js) ---- */
vm.runInContext(`
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; g.turnCount = 0;
    return g;
  };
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
  /* ростер: CATS_PER_TEAM на команду, все живые; hp из списка [team,idx,hp] */
  globalThis.mkRoster = function (g, list) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const idx = i % CATS_PER_TEAM;
      const c = new Cat(team, idx, 400 + idx * 160, 584, 'Кот' + team + '.' + idx, g.teamAmmo[team]);
      cats.push(c);
    }
    for (const [team, idx, hp] of (list || [])) {
      const c = cats[team * CATS_PER_TEAM + idx];
      if (hp !== undefined) c.hp = hp;
    }
    g.cats = cats;
    return cats;
  };
  /* метка кота ровно так, как её строит drawCats */
  globalThis.labelOf = function (c) {
    return c.name + ' \u00b7 ' + Math.max(0, Math.round(c.hp));
  };
  globalThis.findCall = function (calls, op, pred) {
    return calls.find(c => c.op === op && (!pred || pred(c.args)));
  };
  globalThis.propOf = function (calls, call, prop) {
    for (let i = calls.indexOf(call) - 1; i >= 0; i--)
      if (calls[i].op === 'set:' + prop) return calls[i].value;
    return null;
  };
  globalThis.allCalls = function (calls, op) {
    return calls.filter(c => c.op === op);
  };
`, ctx);

/* =====================================================================
   1. Структура (исходники)
   ===================================================================== */
const srcRender = fs.readFileSync(path.join(root, 'js', 'render.js'), 'utf8');
const srcGame = fs.readFileSync(path.join(root, 'js', 'game.js'), 'utf8');
t('render.js: drawCats строит метку «Имя · hp» (Math.max(0, Math.round(c.hp)))',
  /const label = c\.name \+ ' \u00b7 ' \+ Math\.max\(0, Math\.round\(c\.hp\)\);/.test(srcRender));
t('render.js: и strokeText, и fillText рисуют ОДНУ метку (label), в самой строке метки эмодзи нет',
  (() => {
    const i = srcRender.indexOf('Game.prototype.drawCats');
    const j = srcRender.indexOf('Game.prototype.drawCat =');
    const seg = srcRender.slice(i, j);
    return seg.includes("ctx.strokeText(label, c.x, c.y - 62);") &&
      seg.includes("ctx.fillText(label, c.x, c.y - 62);") &&
      !/const label[^\n]*\u2764/.test(seg);
  })());
t('протокол: buildSnapshot не добавлял полей ради числа (hp уже 5-е поле массива кота)',
  srcGame.includes('c: this.cats.map(c => [c.team, c.idx, Math.round(c.x), Math.round(c.y), c.hp,'));

/* =====================================================================
   2. Метка: содержимое, позиция, стиль, один вызов на кота
   ===================================================================== */
ev(`
  globalThis.g1 = mkGame();
  globalThis.r1 = mkRoster(globalThis.g1, [[0, 0, 87], [0, 1, 42], [1, 0, 100], [1, 1, 7]]);
  calls.length = 0;
  globalThis.g1.drawCats(globalThis.__recCtx);
`);
const texts1 = ev(`allCalls(calls, 'fillText').map(c => c.args)`);
const strokes1 = ev(`allCalls(calls, 'strokeText').map(c => c.args)`);
const lab = i => ev(`labelOf(r1[${i}])`);
const CPT = ev('CATS_PER_TEAM'); // размер команды — из vm (на стороне Node его нет)
const labels = [lab(0), lab(1), lab(CPT), lab(CPT + 1)];
t('метрики всех четырёх котов нарисованы точно («Имя · hp»)',
  labels.every((L, i) => texts1.some(a => a[0] === L)));
t('формат: имя, « · », целое hp (без эмодзи и лишних символов)',
  labels.every(L => /^[^·]+ \u00b7 \d+$/.test(L)) && labels[0] === ev(`r1[0].name`) + ' \u00b7 87');
t('каждому живому коту — ровно ОДНА метка fillText и ОДНА strokeText (маркеры не дублируют)',
  labels.every(L => texts1.filter(a => a[0] === L).length === 1 &&
                       strokes1.filter(a => a[0] === L).length === 1));
const pos = ev(`(function () {
  const ft = allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[0]));
  return ft ? { x: ft.args[1], y: ft.args[2], align: propOf(calls, ft, 'textAlign'), font: propOf(calls, ft, 'font') } : null;
})()`);
t('метка — по центру над головой (x = c.x, y = c.y − 62, bold 11px — тот же стиль, что у имён)',
  !!pos && pos.x === ev(`r1[0].x`) && pos.y === ev(`r1[0].y`) - 62 &&
  pos.align === 'center' && pos.font === 'bold 11px sans-serif');
const cols = ev(`(function () {
  const f0 = allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[0]));
  const f2 = allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[${CPT}]));
  return [propOf(calls, f0, 'fillStyle'), propOf(calls, f2, 'fillStyle')];
})()`);
t('заливка метки — цвет команды (MM_CAT_COL)',
  cols[0] === ev(`MM_CAT_COL[0]`) && cols[1] === ev(`MM_CAT_COL[1]`));

/* =====================================================================
   3. Число = hp: обновляется, округляется, клампится нулём
   ===================================================================== */
ev(`
  globalThis.g2 = mkGame();
  globalThis.r2 = mkRoster(globalThis.g2, [[0, 0, 40]]);
`);
function drawLabel2(i) {
  ev(`calls.length = 0; g2.drawCats(globalThis.__recCtx);`);
  return ev(`(function () {
    const L = labelOf(r2[${i}]);
    const ft = allCalls(calls, 'fillText').find(c => c.args[0] === L);
    return ft ? L : '';   // пустая строка: на HEAD без фичи проверка падает FAIL, а не крахом
  })()`);
}
ev(`r2[0].hp = 62.6;`);
t('округление: hp 62.6 → метка «· 63»', drawLabel2(0).endsWith(' \u00b7 63'));
ev(`r2[0].hp = 87.4;`);
t('округление: hp 87.4 → метка «· 87»', drawLabel2(0).endsWith(' \u00b7 87'));
ev(`r2[0].hp = 70;`);
t('лечение видно мгновенно: hp 40 → 70 — метка «· 70» (число НЕ hpGhost)', drawLabel2(0).endsWith(' \u00b7 70'));
ev(`r2[0].hpGhost = 95; r2[0].hpGhostT = 0.4;`);
t('призрак полоски на число НЕ влияет (hp 70, призрак 95 — метка «· 70»)', drawLabel2(0).endsWith(' \u00b7 70'));
ev(`r2[0].hp = -5;`);
t('кламп защиты: hp −5 → метка «· 0» (безотрицательное)', drawLabel2(0).endsWith(' \u00b7 0'));

/* =====================================================================
   4. Путь симулятора: damageCat обновляет число; смертельный — метки нет
   ===================================================================== */
ev(`
  globalThis.g3 = mkGame();
  globalThis.g3.terrain = mkFlat();
  globalThis.r3 = mkRoster(globalThis.g3, [[0, 0, 100], [1, 0, 100]]);
  globalThis.c3 = globalThis.r3[0];
  globalThis.g3.damageCat(globalThis.c3, 45, 1, 'boom', 0);   // 100 → 55
  calls.length = 0;
  globalThis.g3.drawCats(globalThis.__recCtx);
`);
t('damageCat (симулятор): урон 45 → метка «· 55»',
  ev(`allCalls(calls, 'fillText').some(c => c.args[0] === labelOf(c3))`) &&
  ev(`c3.hp`) === 55);
ev(`
  globalThis.g3.damageCat(globalThis.c3, 200, 1, 'boom', 0);  // добивание
  calls.length = 0;
  globalThis.g3.drawCats(globalThis.__recCtx);
`);
t('смертельный урон: кот мёртв — метки (ни имени, ни числа) нет',
  ev(`!c3.alive && c3.hp === 0`) &&
  ev(`!allCalls(calls, 'fillText').some(c => typeof c.args[0] === 'string' && c.args[0].indexOf(labelOf(c3)) === 0)`));

/* =====================================================================
   5. Путь лечения: milkSplash поднимает число
   ===================================================================== */
ev(`
  globalThis.g4 = mkGame();
  globalThis.g4.terrain = mkFlat();
  globalThis.r4 = mkRoster(globalThis.g4, [[0, 0, 40]]);
  globalThis.c4 = globalThis.r4[0];
  const milk = WEAPONS.find(w => w.heal);
  globalThis.g4.milkSplash(c4.x, c4.y, milk);                 // 40 + heal → 70
  calls.length = 0;
  globalThis.g4.drawCats(globalThis.__recCtx);
`);
t('milkSplash: лечение 30 → метка «· 70» (40 + 30)',
  ev(`c4.hp`) === 70 &&
  ev(`allCalls(calls, 'fillText').some(c => c.args[0] === labelOf(c4))`));

/* =====================================================================
   6. Наблюдатель MP: hp приехал снапшотом — число показало hp симулятора
   ===================================================================== */
ev(`
  globalThis.host = mkGame('host'); host.terrain = mkFlat();
  globalThis.guest = mkGame('guest'); guest.terrain = mkFlat();
  globalThis.hr = mkRoster(host, [[0, 0, 100], [1, 0, 100]]);
  globalThis.gr = mkRoster(guest, [[0, 0, 100], [1, 0, 100]]);
  host.damageCat(hr[0], 45, 1, 'boom', 0);                    // хост-симулятор: 100 → 55
  globalThis.snap = JSON.parse(JSON.stringify(host.buildSnapshot()));
  guest.applySnapshot(snap);
  calls.length = 0;
  guest.drawCats(globalThis.__recCtx);
`);
t('наблюдатель: метка гостя = «Имя · 55» (hp симулятора приехал 5-м полем)',
  ev(`gr[0].hp`) === 55 &&
  ev(`allCalls(calls, 'fillText').some(c => c.args[0] === labelOf(gr[0]))`));
t('протокол: массив кота снапшота — по-прежнему 9 полей (новых нет), hp — 5-е',
  ev(`Array.isArray(snap.c) && snap.c.every(a => a.length === 9) && snap.c[0][4] === 55`));
ev(`
  guest.applySnapshot(JSON.parse(JSON.stringify(host.buildSnapshot())));  // повторный снапшот
  calls.length = 0;
  guest.drawCats(globalThis.__recCtx);
`);
t('повторный снапшот без изменений: метка не дублируется и не сбивается',
  ev(`allCalls(calls, 'fillText').filter(c => c.args[0] === labelOf(gr[0])).length`) === 1);

/* =====================================================================
   7. Смоук: 30 кадров с циклом урон/лечение — без ошибок
   ===================================================================== */
let smokeErr = null;
try {
  ev(`
    globalThis.g5 = mkGame();
    globalThis.r5 = mkRoster(globalThis.g5, null);
    for (let k = 0; k < 30; k++) {
      for (const c of r5) {
        c.hp = Math.max(1, Math.min(100, c.hp + (k % 2 ? 7 : -11)));
        if (k % 7 === 0) { c.sleeping = !c.sleeping; }
        if (k % 5 === 0) { c.startleT = 0.3; c.hurtT = 0.2; }
      }
      g5.time += 1 / 60;
      g5.drawCats(globalThis.__recCtx);
    }
  `);
} catch (e) { smokeErr = e; }
t('смоук: 30 кадров drawCats (цикл урон/лечение/испуг/сон) без ошибок', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
