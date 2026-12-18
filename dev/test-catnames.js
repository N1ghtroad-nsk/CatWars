/* Headless-проверка меток котов над головами (render.js drawCats; бэклог №47 —
   метка «Имя · hp», голое число без эмодзи):
   - каждый ЖИВОЙ кот подписан: fillText(label, c.x, …), label = «Имя · hp» —
     текст ВНЕ зеркального трансформата (прецедент Zzz), по центру (textAlign 'center'),
     НАД всем верхним стеком кота (y ≤ c.y − 60: hp-полоска и золотая стрелка
     активного кота из drawCatOverhead, Zzz/«!»/«ш-ш-ш!» — не перекрещиваются);
   - цвет — цвет команды (MM_CAT_COL, как точки миникарты) + ТЁМНАЯ обводка
     (strokeText тёмным strokeStyle — читаем и на небе, и в пещере;
     прецедент: бейдж фьюза мины);
   - мёртвые коты и коты с пустым именем (защитный guard) — не подписываются;
   - сосуществование с маркерами: Zzz ('sleeping') и '!' (startleT) рисуются
     ВМЕСТЕ с именем, без исключений и без дублей имени;
   - клички детерминированы от seed матча (mulberry32): обе MP-стороны при
     одинаковом seed получают те же клички (раньше Math.random — стороны
     расходились бы: тосты и имя над головой);
   - смоук: drawCats на полном ростере (окрасы, шляпы, оба face, состояния) —
     без ошибок;
   - протокол НЕ тронут: имена локальны у обеих сторон (start-сообщение),
     в снапшоте новых полей нет.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) — образец test-minimap.js. */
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
  calls,       // рекордер виден и в vm (ev(...) его читает)
  __recCtx: recCtx, // сам записывающий ctx — аргумент drawCats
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
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    g.terrain = { isSolid: () => false, groundY: () => 600, surfaceY: () => 600,
                  explode: () => ({ removed: 0, floods: [] }),
                  slipProfile: () => null };
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  /* полный ростер: CATS_PER_TEAM на команду, все живые, с именами;
     catAt ПОЗИЦИОННАЯ (cats[team*CATS_PER_TEAM+idx]) — как в бою */
  globalThis.mkRoster = function (g, names) {
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const team = i < CATS_PER_TEAM ? 0 : 1;
      const idx = i % CATS_PER_TEAM;
      const c = new Cat(team, idx, 400 + idx * 160, 584,
        (names && names[team]) ? names[team] + '.' + idx : 'Кот' + team + '.' + idx,
        g.teamAmmo[team]);
      cats.push(c);
    }
    g.cats = cats;
    return cats;
  };
  /* метка кота ровно так, как её строит drawCats (бэклог №47: имя + ' · ' + hp) */
  globalThis.labelOf = function (c) {
    return c.name + ' · ' + Math.max(0, Math.round(c.hp));
  };
  globalThis.findCall = function (calls, op, pred) {
    return calls.find(c => c.op === op && (!pred || pred(c.args)));
  };
  /* значение свойства, актуальное для данной записи (ближайший set:prop слева) */
  globalThis.propOf = function (calls, call, prop) {
    for (let i = calls.indexOf(call) - 1; i >= 0; i--)
      if (calls[i].op === 'set:' + prop) return calls[i].value;
    return null;
  };
  /* все записи данного op в порядке рисования */
  globalThis.allCalls = function (calls, op) {
    return calls.filter(c => c.op === op);
  };
  /* тёмная ли заливка/обводка: max(R,G,B) ≤ 80 (rgba или #rrggbb) */
  globalThis.isDark = function (col) {
    if (typeof col !== 'string') return false;
    let m = col.match(/rgba?\\(\\s*(\\d+)[,\\s]+(\\d+)[,\\s]+(\\d+)/);
    if (m) return Math.max(+m[1], +m[2], +m[3]) <= 80;
    m = col.match(/^#([0-9a-f]{6})$/i);
    if (m) {
      const n = parseInt(m[1], 16);
      return Math.max((n >> 16) & 255, (n >> 8) & 255, n & 255) <= 80;
    }
    return false;
  };
`, ctx);

/* =====================================================================
   1. Имена рисуются: точные строки, по центру, выше головы
   ===================================================================== */
ev(`
  globalThis.g1 = mkGame();
  globalThis.r1 = mkRoster(globalThis.g1, ['Мурча', 'Пельмень']);
  calls.length = 0;
  globalThis.g1.drawCats(globalThis.__recCtx);
`);
const texts1 = ev(`allCalls(calls, 'fillText').map(c => c.args)`);
const lab0 = ev(`labelOf(r1[0])`), lab1 = ev(`labelOf(r1[CATS_PER_TEAM])`);
const y0 = ev(`r1[0].y`), x0 = ev(`r1[0].x`);

const ft0 = texts1.find(a => a[0] === lab0);
const ft1 = texts1.find(a => a[0] === lab1);
t('метки обоих отрядов нарисованы (точное совпадение с «Имя · hp»)', !!ft0 && !!ft1);
t('имя — по центру (textAlign center) и НАД верхним стеком кота (y ≤ c.y − 60: hp-полоска и золотая стрелка активного — drawCatOverhead)',
  !!ft0 && ft0[1] === x0 && ft0[2] <= y0 - 60 &&
  ev(`propOf(calls, allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[0])), 'textAlign')`) === 'center');
t('каждому живому коту — ровно одна метка (без дублей)',
  texts1.filter(a => a[0] === lab0).length === 1 &&
  texts1.filter(a => a[0] === lab1).length === 1);

/* =====================================================================
   2. Цвет — цвет команды + тёмная обводка
   ===================================================================== */
const col0 = ev(`(function () {
  const ft = allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[0]));
  return propOf(calls, ft, 'fillStyle');
})()`);
const col1 = ev(`(function () {
  const ft = allCalls(calls, 'fillText').find(c => c.args[0] === labelOf(r1[CATS_PER_TEAM]));
  return propOf(calls, ft, 'fillStyle');
})()`);
t('цвет метки — цвет команды (MM_CAT_COL: красный/синий)',
  col0 === ev(`MM_CAT_COL[0]`) && col1 === ev(`MM_CAT_COL[1]`));
const stroke = ev(`(function () {
  const st = allCalls(calls, 'strokeText').find(c => c.args[0] === labelOf(r1[0]));
  return st ? propOf(calls, st, 'strokeStyle') : null;
})()`);
t('тёмная обводка под меткой (strokeText тем же текстом, тёмный strokeStyle)',
  !!stroke && ev(`isDark(${JSON.stringify(stroke)})`) === true);

/* =====================================================================
   3. Мёртвые и безымённые — не подписываются
   ===================================================================== */
ev(`
  globalThis.g2 = mkGame();
  globalThis.r2 = mkRoster(globalThis.g2, null);
  r2[1].alive = false;          // мёртвый
  r2[CATS_PER_TEAM + 1].name = ''; // пустое имя (защитный guard)
  r2[CATS_PER_TEAM + 2].name = 'Живой';
  calls.length = 0;
  globalThis.g2.drawCats(globalThis.__recCtx);
`);
const deadLabel = ev(`labelOf(r2[1])`);
const texts2 = ev(`allCalls(calls, 'fillText').map(c => c.args)`);
t('мёртвый кот не подписан', !texts2.some(a => a[0] === deadLabel));
t('кот с пустым именем не подписан (guard) и не уронил рисование',
  !texts2.some(a => typeof a[0] === 'string' && a[0].startsWith(' · ')) &&
  texts2.some(a => a[0] === ev(`labelOf(r2[CATS_PER_TEAM + 2])`)));

/* =====================================================================
   4. Сосуществование с маркерами: Zzz и '!' + имя — всё рисуется
   ===================================================================== */
ev(`
  globalThis.g3 = mkGame();
  globalThis.r3 = mkRoster(globalThis.g3, ['Хост', 'Гость']);
  r3[0].sleeping = true;             // Zzz
  r3[CATS_PER_TEAM].startleT = 0.4;  // '!'
  r3[1].hiss = 0.8;                  // «ш-ш-ш!»
  calls.length = 0;
  globalThis.g3.drawCats(globalThis.__recCtx);
`);
const texts3 = ev(`allCalls(calls, 'fillText').map(c => c.args)`);
t('спящий/испуганный/шипящий коты: метка + маркер нарисованы вместе',
  texts3.some(a => a[0] === ev(`labelOf(r3[0])`)) && texts3.some(a => a[0] === 'Zzz') &&
  texts3.some(a => a[0] === '!') && texts3.some(a => a[0] === ev(`labelOf(r3[CATS_PER_TEAM])`)) &&
  texts3.some(a => a[0] === 'ш-ш-ш!'));
t('метка спящего — ровно одна (маркеры её не дублируют)',
  texts3.filter(a => a[0] === ev(`labelOf(r3[0])`)).length === 1);

/* =====================================================================
   5. Смоук: полный ростер, окрасы/шляпы/face/состояния — без ошибок
   ===================================================================== */
let smokeErr = null;
try {
  ev(`
    globalThis.g4 = mkGame();
    globalThis.r4 = mkRoster(globalThis.g4, ['Бегемот', 'Матроскин']);
    for (let i = 0; i < r4.length; i++) {
      const c = r4[i];
      c.skin = i % 3;                 // 0/1/2 — все окрасы «Имена-легенды»
      c.hat = i % 12;                 // все шляпы
      c.face = i % 2 ? 1 : -1;
      c.hurtT = 0.2;                  // мигание
      c.slipT = 0.3; c.onGround = true;
      if (i % 4 === 0) c.sleeping = true;
      if (i % 5 === 0) { c.startleT = 0.3; c.fluffT = 1; }
      if (i % 6 === 0) c.hiss = 0.7;
      if (i % 7 === 0) c.idleAnim = { kind: 'scratch', t: 0.4, dur: 1.5 };
      if (i % 8 === 0) c.idleAnim = { kind: 'yawn', t: 0.5, dur: 1.8 };
    }
    for (let k = 0; k < 30; k++) { g4.time += 1 / 60; g4.drawCats(globalThis.__recCtx); }
  `);
} catch (e) { smokeErr = e; }
t('смоук: 30 кадров drawCats (окрасы/шляпы/состояния) без ошибок', smokeErr === null);
if (smokeErr) console.log('      ' + smokeErr.message);

/* =====================================================================
   6. Протокол не тронут: соншот кота — по-прежнему 9 полей (имя не едет)
   ===================================================================== */
ev(`
  globalThis.g5 = mkGame();
  mkRoster(globalThis.g5, ['А', 'Б']);
  globalThis.snap = globalThis.g5.buildSnapshot();
`);
t('снапшот: массив кота — 9 полей (имя локально, новых полей нет)',
  ev(`Array.isArray(snap.c) && snap.c.every(a => Array.isArray(a) && a.length === 9)`));

/* =====================================================================
   7. Клички совпадают у обеих сторон MP: spawnCats детерминирован от seed
      (в снапшоте имён нет — обе стороны катает их локально; Math.random
      разошёлся бы: тосты и имя над головой показали бы разные клички)
   ===================================================================== */
ev(`
  globalThis.gA = mkGame(); gA.seed = 424242; gA.spawnCats();
  globalThis.gB = mkGame(); gB.seed = 424242; gB.spawnCats();
  globalThis.gC = mkGame(); gC.seed = 999;    gC.spawnCats();
`);
const det = ev(`(function () {
  const same = gA.cats.length === gB.cats.length &&
    gA.cats.every((c, i) => c.name === gB.cats[i].name);
  const diff = gA.cats.some((c, i) => c.name !== gC.cats[i].name);
  const nonEmpty = gA.cats.every(c => typeof c.name === 'string' && c.name.length > 0);
  const uniqueInTeam = [0, 1].every(t => {
    const ns = gA.cats.filter(c => c.team === t).map(c => c.name);
    return new Set(ns).size === ns.length;
  });
  const t0 = gA.cats.filter(c => c.team === 0).map(c => c.name);
  const t1 = gA.cats.filter(c => c.team === 1).map(c => c.name);
  const distinctTeams = t0.every(n => !t1.includes(n));
  return { same, diff, nonEmpty, uniqueInTeam, distinctTeams };
})()`);
t('клички: тот же seed — одинаковы у обеих сторон (host/guest spawnCats совпали)', det.same);
t('клички: другой seed — другие (не захардкожены)', det.diff);
t('клички: непустые, уникальные в команде и без повторов между командами',
  det.nonEmpty && det.uniqueInTeam && det.distinctTeams);

console.log('---');
console.log('PASS: ' + pass + '  FAIL: ' + fail);
process.exit(fail ? 1 : 0);
