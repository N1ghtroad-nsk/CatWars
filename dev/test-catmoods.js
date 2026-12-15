/* Headless-проверка «настроения» котов (чистый визуал):
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js + render.js в vm (DOM-заглушки) и проверяет:
   - поля настроения в конструкторе Cat (hiss/fluffT/startleT/hissCdT/idleT/
     idleAnim/_mvX/_mvY);
   - шипение: враг на одной высоте ближе CAT_HISS_R → hiss растёт до 1,
     «ц-с-с» ОДИН раз на заход (кулдаун), враг ушёл — hiss тает; НЕ шипит:
     свой/мёртвый/высоко/спящий/в панике/подбитый/далеко;
   - испуг у взрыва: catStartle — поворот к грохоту, распушенный хвост, «!»;
     спящий не реагирует; подальше — без реакции; всё тает само;
   - интеграция: explode (симулятор) зовёт catStartle + пушит op;
     applySnapshot (наблюдатель) — из ops взрыва, мелкая косяка (op[3]) — НЕТ;
   - простая: стоя смирно чешет за ухом/зевает; идёт/сидит с оружием/враг
     рядом — нет; враг рядом прерывает начатую;
   - рендер-смоук: drawCats во всех позах без ошибок;
   - протокол: снапшот не тронут (массив кота — те же 9 полей, настроение
     по сети не едет). */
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
  __fakeCtx: fakeCtx,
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

// ---- глушим звук и считаем вызовы «ц-с-с» ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { hisses: [] };
  Sfx.hiss = function (dur, vol) { __rec.hisses.push([dur, vol]); };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.mkCat = (team, idx, x, y) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, null);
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
  /* пара котов на одной земле (groundY 600, r=15 → y=584) + мёртвые заглушки
     в слоты (catAt ПОЗИЦИОННАЯ: cats[team*CATS_PER_TEAM+idx]) */
  globalThis.mkPair = function (g, x0, x1) {
    const a = mkCat(0, 0, x0, 584);
    const b = mkCat(1, 0, x1, 584);
    const cats = [];
    for (let i = 0; i < 2 * CATS_PER_TEAM; i++) {
      const dummy = mkCat(i < CATS_PER_TEAM ? 0 : 1, i % CATS_PER_TEAM, -9999, -9999);
      dummy.alive = false;
      cats.push(dummy);
    }
    cats[0] = a; cats[CATS_PER_TEAM] = b;
    g.cats = cats;
    return { a, b };
  };
  globalThis.tick = (g, n) => { for (let i = 0; i < n; i++) g.updateCatMoods(1 / 60); };
`, ctx);

/* =====================================================================
   1. Конструктор Cat: поля настроения
   ===================================================================== */
const c0 = ev(`(function () { const c = mkCat(0, 0, 100, 200);
  return { hiss: c.hiss, fluffT: c.fluffT, startleT: c.startleT, hissCdT: c.hissCdT,
           idleAnim: c.idleAnim, idleT: c.idleT, mvx: c._mvX, mvy: c._mvY }; })()`);
t('Cat: настроение нулевое на старте', c0.hiss === 0 && c0.fluffT === 0 && c0.startleT === 0 && c0.hissCdT === 0);
t('Cat: idleAnim null, idleT в диапазоне 2.5..7', c0.idleAnim === null && c0.idleT >= 2.5 && c0.idleT <= 7);
t('Cat: _mvX/_mvY — прошлая позиция', c0.mvx === 100 && c0.mvy === 200);

/* =====================================================================
   2. Шипение: враг рядом
   (в подсчёте звука враг a спящий — спящие не шипят, так что все вызовы
    «ц-с-с» в recorder принадлежат kotу a)
   ===================================================================== */
const hs = ev(`(function () {
  const g = mkGame();
  const { a, b } = mkPair(g, 500, 590); // 90 px — ближе CAT_HISS_R
  b.sleeping = true;
  __rec.hisses.length = 0;
  tick(g, 120); // 2 с рядом
  const near = { hiss: a.hiss, hisses: __rec.hisses.length, cd: a.hissCdT,
                 dur: __rec.hisses[0] && __rec.hisses[0][0], vol: __rec.hisses[0] && __rec.hisses[0][1] };
  b.x = 3200; tick(g, 90); // враг ушёл — 1.5 с
  const far = { hiss: a.hiss, hisses: __rec.hisses.length };
  b.x = 590; a.hissCdT = 0; tick(g, 60); // снова рядом, кулдаун снят
  return { near, far, again: { hiss: a.hiss, hisses: __rec.hisses.length } };
})()`);
t('шипение: hiss растёт до 1 у врага рядом', hs.near.hiss > 0.99);
t('шипение: «ц-с-с» ОДИН раз за заход (0.55 с, громкость 0.08)', hs.near.hisses === 1 && hs.near.dur === 0.55 && hs.near.vol === 0.08);
t('шипение: кулдаун звука взведён', hs.near.cd > 1);
t('шипение: враг ушёл — hiss тает до 0, без повторов', hs.far.hiss === 0 && hs.far.hisses === 1);
t('шипение: повторный заход — второй «ц-с-с»', hs.again.hisses === 2 && hs.again.hiss > 0.99);

const hs2 = ev(`(function () {
  const g = mkGame();
  const { a, b } = mkPair(g, 500, 590);
  tick(g, 30);
  return { a: a.hiss, b: b.hiss };
})()`);
t('шипение: шипят ОБЕ стороны (враг рядом у каждой)', hs2.a > 0.99 && hs2.b > 0.99);

const hn = ev(`(function () {
  const out = {};
  // свой кот рядом — не шипит
  let g = mkGame(); let { a } = mkPair(g, 500, 3200);
  const mate = mkCat(0, 1, 560, 584); g.cats[1] = mate;
  tick(g, 60); out.mate = a.hiss;
  // мёртвый враг — не шипит
  g = mkGame(); ({ a } = mkPair(g, 500, 590)); g.cats[CATS_PER_TEAM].alive = false;
  tick(g, 60); out.dead = a.hiss;
  // враг высоко (dy > CAT_HISS_DY) — не шипит
  g = mkGame(); ({ a } = mkPair(g, 500, 590)); g.cats[CATS_PER_TEAM].y = 400;
  tick(g, 60); out.high = a.hiss;
  // спящий — не шипит (даже если враг рядом)
  g = mkGame(); ({ a } = mkPair(g, 500, 590)); a.sleeping = true;
  tick(g, 60); out.sleep = a.hiss;
  // паника — не шипит (бежит)
  g = mkGame(); ({ a } = mkPair(g, 500, 590)); a.panic = { dir: 1, left: 100, t: 1, spd: 240 };
  tick(g, 60); out.panic = a.hiss;
  // подбитый (hurtT) — не шипит
  g = mkGame(); ({ a } = mkPair(g, 500, 590)); a.hurtT = 0.3;
  tick(g, 60); out.hurt = a.hiss;
  // далеко (dx > CAT_HISS_R) — не шипит
  g = mkGame(); ({ a } = mkPair(g, 500, 700));
  tick(g, 60); out.far = a.hiss;
  return out;
})()`);
t('не шипит: свой/мёртвый/высоко/спящий/паника/подбитый/далеко',
  hn.mate === 0 && hn.dead === 0 && hn.high === 0 && hn.sleep === 0 && hn.panic === 0 && hn.hurt === 0 && hn.far === 0);

/* =====================================================================
   3. Испуг у взрыва: catStartle
   ===================================================================== */
const st = ev(`(function () {
  const g = mkGame();
  const { a, b } = mkPair(g, 500, 590);
  a.face = -1; a.idleAnim = { kind: 'scratch', t: 1, dur: 1.5 };
  g.catStartle(700, 584, 60); // грохот справа от обоих (a: 200 px, b: 110 px — в радиусе 210)
  return {
    face: a.face, fluff: a.fluffT, startle: a.startleT, idle: a.idleAnim,
    bFluff: b.fluffT, bFace: b.face,
  };
})()`);
t('испуг: поворот к грохоту (взрыв справа → face 1)', st.face === 1);
t('испуг: хвост распушен (CAT_FLUFF_T) и «!» (CAT_STARTLE_T)', st.fluff === ev('CAT_FLUFF_T') && st.startle === ev('CAT_STARTLE_T'));
t('испуг: простая прерывается', st.idle === null);
t('испуг: второй кот тоже вздрогнул и повернулся к грохоту', st.bFluff > 0 && st.bFace === 1);

const st2 = ev(`(function () {
  const g = mkGame();
  const { a, b } = mkPair(g, 500, 3200);
  const before = { face: a.face, fluff: a.fluffT };
  g.catStartle(1500, 584, 60); // далеко от обоих (1000 px > 210)
  a.sleeping = true;
  g.catStartle(500, 584, 60); // спящий НЕ реагирует
  return { before, after: { face: a.face, fluff: a.fluffT }, bFluff: b.fluffT };
})()`);
t('испуг: подальше от взрыва — без реакции', st2.after.face === st2.before.face && st2.after.fluff === 0 && st2.bFluff === 0);
t('испуг: спящий не реагирует', st2.after.fluff === 0);

const st3 = ev(`(function () {
  const g = mkGame();
  const { a } = mkPair(g, 500, 3200);
  g.catStartle(560, 584, 60);
  tick(g, 60 * 3); // 3 с — дольше CAT_FLUFF_T/CAT_STARTLE_T
  return { fluff: a.fluffT, startle: a.startleT };
})()`);
t('испуг: хвост и «!» тают сами', st3.fluff === 0 && st3.startle === 0);

/* =====================================================================
   4. Интеграция: explode (симулятор) и applySnapshot (наблюдатель)
   ===================================================================== */
const ex = ev(`(function () {
  const g = mkGame();
  const { a } = mkPair(g, 550, 3200);
  a.face = 1;
  g.explode(500, 584, { radius: 60, dmg: 0 }); // грохот слева от кота
  return { face: a.face, fluff: a.fluffT, startle: a.startleT,
           ops: g.net.pendingOps.slice() };
})()`);
t('explode: кот у взрыва вздрогнул (поворот к грохоту)', ex.face === -1 && ex.fluff > 0 && ex.startle > 0);
t('explode: операция ушла в снапшот', ex.ops.length === 1 && ex.ops[0][0] === 500 && ex.ops[0][2] === 60);

const sn = ev(`(function () {
  const g = mkGame();
  g.mode = 'guest'; g.guestHasToken = false; g.turnTeam = 1; g.turnIdx = 0;
  const { a } = mkPair(g, 550, 3200);
  a.face = 1;
  // снапшот наблюдателя: op взрыва рядом с котом a
  const m = { w: 0, ph: 'aim', tt: 1, ti: 0, tl: 10, po: -1,
    c: [[0, 0, 550, 584, 100, 1, 1, 0, 0], [1, 0, 3200, 584, 100, 1, -1, 0, 0]],
    p: [], pl: [], sc: [], lb: [], vb: [], sl: [], pt: null,
    o: [[500, 584, 60]], e: [], am: [] };
  g.applySnapshot(m);
  const first = { face: a.face, fluff: a.fluffT, startle: a.startleT };
  // мелкая косяка пули (op[3] = 1) — испуга НЕТ
  a.fluffT = 0; a.startleT = 0; a.face = 1;
  const m2 = Object.assign({}, m, { o: [[500, 584, 4, 1]] });
  g.applySnapshot(m2);
  return { first, bullet: { face: a.face, fluff: a.fluffT } };
})()`);
t('applySnapshot: взрыв в ops — кот наблюдателя вздрогнул', sn.first.face === -1 && sn.first.fluff > 0 && sn.first.startle > 0);
t('applySnapshot: мелкая косяка (op[3]) — без испуга', sn.bullet.face === 1 && sn.bullet.fluff === 0);

/* =====================================================================
   5. Простая анимация: чес/зевок
   ===================================================================== */
const id = ev(`(function () {
  const g = mkGame();
  const { a } = mkPair(g, 500, 3200); // враг далеко — покои
  a.idleT = 0;
  tick(g, 1);
  const first = a.idleAnim ? { kind: a.idleAnim.kind, t: a.idleAnim.t, dur: a.idleAnim.dur } : null;
  // доигрываем до конца — новая простая не раньше rand(4,9)
  tick(g, 60 * 2);
  const cleared = a.idleAnim === null;
  // идёт (spd > 30) — не чешется
  const b = mkGame(); const { a: a2 } = mkPair(b, 500, 3200);
  a2.idleT = 0;
  for (let i = 0; i < 30; i++) { a2.x += 5; b.updateCatMoods(1 / 60); } // 300 px/с
  const moving = a2.idleAnim;
  // сидит с оружием (sitT > 0.05) — не чешется
  const c3 = mkGame(); const { a: a3 } = mkPair(c3, 500, 3200);
  a3.idleT = 0; a3.sitT = 1;
  tick(c3, 30);
  const sitting = a3.idleAnim;
  // враг рядом — не начинается
  const d = mkGame(); const { a: a4 } = mkPair(d, 500, 590);
  a4.idleT = 0;
  tick(d, 1);
  const blocked = a4.idleAnim;
  // враг ушёл — может начаться; вернулся — прерывается
  a4.idleAnim = { kind: 'yawn', t: 1, dur: 1.8 };
  d.cats[CATS_PER_TEAM].x = 3200;
  tick(d, 1);
  const allowed = a4.idleAnim !== null;
  d.cats[CATS_PER_TEAM].x = 590;
  tick(d, 1);
  const cancelled = a4.idleAnim === null;
  return { first, cleared, moving, sitting, blocked, allowed, cancelled };
})()`);
t('простая: стоя смирно — чес или зевок (kind/t/dur)', id.first && (id.first.kind === 'scratch' || id.first.kind === 'yawn') && id.first.t > 0 && id.first.dur > 0);
t('простая: доигрывает и гаснет', id.cleared);
t('простая: идёт — не чешется', id.moving === null);
t('простая: сидит с оружием — не чешется', id.sitting === null);
t('простая: враг рядом — не начинается', id.blocked === null);
t('простая: враг ушёл — не прерывается зря', id.allowed);
t('простая: враг вернулся — прерывается', id.cancelled);

/* =====================================================================
   5b. Звуки простого: «шурх» на каждый штрих чеса, протяжный мяв на
   зевок. Вид простого фиксируется подменой Math.random (<0.55 — чес,
   ≥0.55 — зевок); звуки считаются заглушками Sfx
   ===================================================================== */
const snd = ev(`(function () {
  __rec.scr = 0; __rec.yawn = 0;
  Sfx.scratch = function () { __rec.scr++; };
  Sfx.yawnMeow = function () { __rec.yawn++; };
  const mr = Math.random;
  const g = mkGame();
  /* враг далеко — покои; СПЯЩИЙ, чтобы его собственный idleT не запускал
     чужой зевок/чес в счётчике (idleT у b от реального рандома конструктора) */
  const { a, b } = mkPair(g, 500, 3200);
  b.sleeping = true;
  // чес: за 1.5 с ровно ЧЕТЫРЕ штриха
  Math.random = function () { return 0.5; };
  a.idleT = 0;
  tick(g, 60 * 2);
  const scr = __rec.scr;
  // зевок: ОДИН мяв на анимацию
  Math.random = function () { return 0.9; };
  a.idleAnim = null; a.idleT = 0;
  tick(g, 60 * 3);
  const yawn = __rec.yawn;
  Math.random = mr;
  return { scr, yawn };
})()`);
t('звук: «шурх» на каждый из четырёх штрихов чеса (и не больше)', snd.scr === 4);
t('звук: протяжный мяв ОДИН раз на зевок', snd.yawn === 1);

/* =====================================================================
   5c. Звуки — ТОЛЬКО от котов в кадре (catOnScreen: cam локален у каждой
   стороны — каждая сторона слышит видимых ЕЙ котов). Анимация и счётчик
   штрихов k при этом идут как обычно (детерминизм) — гейт только звука
   ===================================================================== */
const scr2 = ev(`(function () {
  __rec.scr = 0; __rec.yawn = 0;
  const mr = Math.random;
  const g = mkGame();
  const { a, b } = mkPair(g, 500, 3200); // кот a на x=500
  b.sleeping = true;
  g.cam.x = 4000; // кот a ЗА кадром (окно [3960, 5320])
  // чес за кадром: анимация идёт, звука НЕТ
  Math.random = function () { return 0.5; };
  a.idleT = 0;
  tick(g, 60 * 2);
  const offScr = __rec.scr;
  // зевок за кадром: мява НЕТ
  Math.random = function () { return 0.9; };
  a.idleAnim = null; a.idleT = 0;
  tick(g, 60 * 3);
  const offYawn = __rec.yawn;
  // кот ВЕРНУЛСЯ в кадр (cam.x=0: окно [-40, 1320]) — звук снова жив
  g.cam.x = 0;
  a.idleAnim = null; a.idleT = 0;
  Math.random = function () { return 0.5; };
  tick(g, 60 * 2);
  const onScr = __rec.scr - offScr;
  Math.random = mr;
  return { offScr, offYawn, onScr };
})()`);
t('звук: кот ЗА кадром молчит (ни шурха, ни мява)', scr2.offScr === 0 && scr2.offYawn === 0);
t('звук: кот В кадре — звук вернулся (4 штриха)', scr2.onScr === 4);

/* =====================================================================
   6. Рендер-смоук: все позы рисуются без ошибок
   ===================================================================== */
const rs = ev(`(function () {
  const g = mkGame();
  const poses = [
    {},                                                   // обычный
    { hiss: 1, face: -1 },                                // шипит (зеркально)
    { fluffT: 2.4, startleT: 0.5 },                       // распушен + «!»
    { idleAnim: { kind: 'scratch', t: 0.75, dur: 1.5 } },// чешет за ухом
    { idleAnim: { kind: 'yawn', t: 0.9, dur: 1.8 } },    // зевает
    { sleeping: true, hiss: 1 },                          // спит (Zzz; шипение не рисуется)
    { skin: 1, hiss: 1 },                                 // «Бегемот» шипит
    { skin: 2, fluffT: 2 },                               // «Матроскин» распушен
    { sitT: 1, hiss: 0.5 },                               // сидит + шипит
  ];
  let err = null;
  try {
    for (const p of poses) {
      const c = mkCat(0, 0, 500, 584);
      Object.assign(c, p);
      g.cats = [c];
      g.time = 1.234;
      g.drawCats(__fakeCtx);
    }
  } catch (e) { err = String((e && e.stack) || e); }
  return { err };
})()`);
t('рендер: все позы (шипение/испуг/чес/зевок/окрасы/сон) рисуются без ошибок', rs.err === null);
if (rs.err) console.log(rs.err);

/* =====================================================================
   7. Протокол: снапшот не тронут
   ===================================================================== */
const pr = ev(`(function () {
  const g = mkGame();
  mkPair(g, 500, 590);
  g.cats[0].hiss = 1; g.cats[0].fluffT = 2; g.cats[0].startleT = 0.5;
  g.cats[0].idleAnim = { kind: 'yawn', t: 1, dur: 1.8 };
  const snap = g.buildSnapshot();
  return { len: snap.c[0].length, json: JSON.stringify(snap.c[0]) };
})()`);
t('протокол: массив кота в снапшоте — те же 9 полей (настроение не едет)', pr.len === 9 && !/hiss|fluff|startle|idle/i.test(pr.json));

console.log('\n' + pass + ' passed, ' + fail + ' failed');
process.exit(fail ? 1 : 0);
