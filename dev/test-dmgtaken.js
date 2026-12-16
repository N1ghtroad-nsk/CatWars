/* Headless-проверка «полученного урона» по коту (Cat.dmgTaken, 🛡):
   счётчик полученного урона копится симулятором в damageCat (кламп по
   реальному списанию hp — перебор не раздувает) и в утоплении (остаток hp),
   наблюдатель выводит его из ПАДЕНИЯ hp в applySnapshot (конвенция hurtT —
   протокол не тронут: hp и так едет 5-м полем массива кота). Проверки:
   - конструктор: новый кот — dmgTaken 0;
   - damageCat: обычный урон копится; перебор НЕ раздувает (кламп по hp);
     урон без автора (среда: жёсткое приземление) считается, stats не тронут;
     тихий тик яда считается; лечение (молоко) счёт не меняет;
   - утопление: остаток hp списан и посчитан (симметрично наблюдателю);
     падение за карту: hp не менялся — счёт не растёт (симметрично);
   - наблюдатель (applySnapshot): падение hp копится (несколько снапшотов),
     лечение — нет, добитие — да, повторный снапшот мёртвого — нет;
     старый хост (снапшот без 9-го поля a[8]) — счётчик работает (независим);
   - ПАРITET host↔guest (главное): цепочка событий (урон → перебор → лечение
     → утопление → падение) — после каждого события buildSnapshot → JSON
     round-trip → applySnapshot; dmgTaken/hp/alive всех котов равны на обеих
     сторонах (иначе 🛡 в ростере расходился бы между машинами);
   - протокол: массив кота снапшота — те же 9 полей (добавок нет);
   - смоук: чередование damageCat/updateCats/провод/updateGuest — без ошибок;
   - структура: main.js — rosterHtml и тултип чипа читают dmgTaken.
   грузит js/util.js + weapons.js + terrain.js + game.js + fx.js + ai.js +
   crates.js + combat.js в vm (DOM-заглушки) — образец test-crate-owner.js. */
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
  globalThis.MILK_WI = WEAPONS.findIndex(w => w.heal);
  globalThis.mkGame = function (mode) {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = mode || 'ai';
    g.turnTeam = 0; g.turnIdx = 0;
    g.onToast = () => {};
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.wind = 0;
    g.crateWait = 999; g.turnCount = 0;
    return g;
  };
  /* ростер ПОЗИЦИОННЫЙ (как в test-crate-owner); list: [team, idx, x, y, hp] */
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
  /* РОВНАЯ земля (грунт 600) — как в test-crate-owner */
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
  /* провод host→наблюдатель: снапшот через JSON round-trip (конвенция протокола) */
  globalThis.wire = function (host, guest) {
    guest.applySnapshot(JSON.parse(JSON.stringify(host.buildSnapshot())));
  };
  /* снимок счётчиков для сравнения сторон */
  globalThis.snapTaken = function (g) {
    return g.cats.map(c => [c.team, c.idx, c.dmgTaken, c.hp, c.alive ? 1 : 0, Math.round(c.dmg)]);
  };
`, ctx);

/* =====================================================================
   1. Конструктор и базовое накопление
   ===================================================================== */
ev(`
  globalThis.e1 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    const fresh = c.dmgTaken;
    g.damageCat(c, 30, 0, undefined, 0);
    const afterHit = { taken: c.dmgTaken, hp: c.hp };
    g.damageCat(c, 20, 0, undefined, 0);
    return { fresh, afterHit, afterTwo: c.dmgTaken };
  })();
`);
const s1 = ev('e1');
t('конструктор: у нового кота dmgTaken === 0', s1.fresh === 0);
t('damageCat: урон 30 копится (hp 100 → 70)', s1.afterHit.taken === 30 && s1.afterHit.hp === 70);
t('damageCat: повторный урон накапливается (итого 50)', s1.afterTwo === 50);

/* =====================================================================
   2. Перебор не раздувает счёт; урон без автора (среда) считается
   ===================================================================== */
ev(`
  globalThis.e2 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 10], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 50, 0, undefined, 0); // hp 10, урон 50 — перебор
    const over = { taken: c.dmgTaken, hp: c.hp, alive: c.alive };
    const c2 = g.catAt(1, 0);
    const stBefore = g.stats.dmg.slice();
    g.damageCat(c2, 12, undefined, 'fall'); // жёсткое приземление — без автора
    return { over, env: { taken: c2.dmgTaken, hp: c2.hp }, stBefore, stAfter: g.stats.dmg.slice() };
  })();
`);
const s2 = ev('e2');
t('перебор: урон 50 по коту с hp 10 засчитывается как 10 (не раздувает)',
  s2.over.taken === 10 && s2.over.hp === 0 && s2.over.alive === false);
t('урон без автора (среда, cause fall) копится, stats.dmg не растёт',
  s2.env.taken === 12 && s2.env.hp === 88 &&
  s2.stAfter[0] === s2.stBefore[0] && s2.stAfter[1] === s2.stBefore[1]);

/* =====================================================================
   3. Тихий тик яда считается; лечение счёт не меняет
   ===================================================================== */
ev(`
  globalThis.e3 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = g.catAt(0, 0);
    g.damageCat(c, 2, 1, 'poison', 0, true); // тихий тик осы
    const afterPoison = c.dmgTaken;
    g.damageCat(c, 30, 1, undefined, 0);     // hp 68
    const beforeHeal = c.dmgTaken;
    g.milkSplash(c.x, c.y, WEAPONS[MILK_WI]); // лечение +heal (hp < 100)
    return { afterPoison, beforeHeal, afterHeal: c.dmgTaken, hp: c.hp };
  })();
`);
const s3 = ev('e3');
t('тихий тик яда (quiet) копится в dmgTaken', s3.afterPoison === 2);
t('лечение (молоко) hp поднимает, dmgTaken НЕ меняет',
  s3.hp > 68 && s3.afterHeal === s3.beforeHeal);

/* =====================================================================
   4. Утопление: остаток hp списан и посчитан; падение за карту — нет
   ===================================================================== */
ev(`
  globalThis.e4 = (function () {
    const g = mkGame(); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100], [0, 1, 700, 584, 100], [1, 0, 3200, 584, 62]]);
    const victim = g.catAt(1, 0);
    const hpBefore = victim.hp;
    g._inWater = (x, y) => x === victim.x; // тонет только жертва
    g.updateCats(1 / 60);
    const drowned = { taken: victim.dmgTaken, hp: victim.hp, alive: victim.alive, hpBefore };
    const faller = g.catAt(0, 0);
    faller.y = WORLD_H + 100;
    g.updateCats(1 / 60);
    return { drowned, fall: { taken: faller.dmgTaken, hp: faller.hp, alive: faller.alive, cause: faller.deathCause } };
  })();
`);
const s4 = ev('e4');
t('утопление: остаток hp (62) посчитан в dmgTaken, hp обнулён',
  s4.drowned.taken === s4.drowned.hpBefore && s4.drowned.hp === 0 && s4.drowned.alive === false);
t('падение за карту: hp не менялся — dmgTaken не растёт (симметрично наблюдателю)',
  s4.fall.taken === 0 && s4.fall.alive === false && s4.fall.cause === 'fall');

/* =====================================================================
   5. Наблюдатель (applySnapshot): накопление из падения hp
   ===================================================================== */
ev(`
  globalThis.e5 = (function () {
    const host = mkGame('host'); host.terrain = mkFlat();
    mkRoster(host, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const guest = mkGame('guest'); guest.terrain = mkFlat();
    mkRoster(guest, [[0, 0, 500, 584, 100], [1, 0, 3200, 584, 100]]);
    const c = guest.catAt(0, 0);
    /* РЕАЛЬНЫЙ снапшот хоста с подправленным hp кота t0i0 (все остальные поля
       wires настоящие); alive подправляется вместе с hp */
    const snap = (hp, alive) => {
      const s = JSON.parse(JSON.stringify(host.buildSnapshot()));
      s.c[0][4] = hp; s.c[0][5] = alive ? 1 : 0;
      return s;
    };
    guest.applySnapshot(snap(70, 1));  // падение 100 → 70
    const d1 = c.dmgTaken;
    guest.applySnapshot(snap(40, 1));  // ещё −30
    const d2 = c.dmgTaken;
    guest.applySnapshot(snap(90, 1));  // лечение +50 — не считается
    const d3 = c.dmgTaken;
    guest.applySnapshot(snap(0, 0));   // добитие — считается
    const d4 = c.dmgTaken;
    guest.applySnapshot(snap(0, 0));   // мёртвый повторно — не считается
    const d5 = c.dmgTaken;
    /* старый хост: снапшот БЕЗ 9-го поля a[8] у всех котов — счётчик
       независим от поля dmg (падает hp t1i0: 100 → 50; t1i0 — это
       cats[CATS_PER_TEAM], ростер позиционный) */
    const old = JSON.parse(JSON.stringify(host.buildSnapshot()));
    old.c = old.c.map(a => a.slice(0, 8));
    old.c[CATS_PER_TEAM][4] = 50;
    guest.applySnapshot(old);
    return { d1, d2, d3, d4, d5, old: guest.catAt(1, 0).dmgTaken, hurt: c.hurtT > 0 };
  })();
`);
const s5 = ev('e5');
t('наблюдатель: падение hp 100→70 копится (30)', s5.d1 === 30);
t('наблюдатель: второе падение 70→40 накапливается (итого 60)', s5.d2 === 60);
t('наблюдатель: лечение (hp растёт) счёт НЕ увеличивает', s5.d3 === 60);
t('наблюдатель: добитие 90→0 считается (итого 150)', s5.d4 === 150);
t('наблюдатель: повторный снапшот мёртвого (0→0) — без накопления', s5.d5 === 150);
t('наблюдатель: старый хост (снапшот без a[8]) — счётчик работает', s5.old === 50 && s5.hurt === true);

/* =====================================================================
   6. ПАРITET host↔guest: цепочка событий — счётчики сторон равны
   ===================================================================== */
ev(`
  globalThis.e6 = (function () {
    const host = mkGame('host'); host.terrain = mkFlat();
    const guest = mkGame('guest'); guest.terrain = mkFlat();
    const roster = [[0, 0, 500, 584, 100], [0, 1, 700, 584, 100], [1, 0, 3200, 584, 100], [1, 1, 3400, 584, 100]];
    mkRoster(host, roster); mkRoster(guest, roster);
    const steps = [];
    const cmp = (label) => {
      wire(host, guest);
      const a = JSON.stringify(snapTaken(host)), b = JSON.stringify(snapTaken(guest));
      steps.push({ label, equal: a === b, host: a, guest: b });
    };
    cmp('старт');
    const h10 = host.catAt(1, 0);
    host.damageCat(h10, 30, 0, undefined, 0); cmp('урон 30');
    host.damageCat(h10, 500, 0, undefined, 0); cmp('перебор (смерть)');
    const h01 = host.catAt(0, 1);
    host.damageCat(h01, 20, 1, undefined, 0); cmp('урон перед лечением');
    host.milkSplash(h01.x, h01.y, WEAPONS[MILK_WI]); cmp('лечение');
    host._inWater = (x, y) => x === host.catAt(1, 1).x; // тонет только t1i1
    host.updateCats(1 / 60); cmp('утопление');
    const h00 = host.catAt(0, 0);
    h00.y = WORLD_H + 100;
    host.updateCats(1 / 60); cmp('падение за карту');
    /* смоук: ещё кадры физики на обеих сторонах */
    let err = null;
    try {
      for (let f = 0; f < 60; f++) { host.updateCats(1 / 60); guest.updateGuest(1 / 60); }
      wire(host, guest);
    } catch (e) { err = String(e); }
    const a = JSON.stringify(snapTaken(host)), b = JSON.stringify(snapTaken(guest));
    return { steps, err, finalEqual: a === b, host: a, guest: b };
  })();
`);
const s6 = ev('e6');
for (const st of s6.steps) {
  t('паритет host↔guest после «' + st.label + '»: dmgTaken/hp/alive/dmg равны',
    st.equal === true, st.equal ? '' : '\n  хост:  ' + st.host + '\n  гость: ' + st.guest);
}
t('паритет: смоук 60 кадров updateCats/updateGuest + провод — без ошибок и расходится',
  s6.err === null && s6.finalEqual === true, s6.err === null ? '' : '— ' + s6.err);

/* =====================================================================
   7. Протокол: массив кота — те же 9 полей (добавок нет)
   ===================================================================== */
ev(`
  globalThis.e7 = (function () {
    const g = mkGame('host'); g.terrain = mkFlat();
    mkRoster(g, [[0, 0, 500, 584, 100]]);
    g.damageCat(g.catAt(0, 0), 10, 1, undefined, 0);
    const snap = g.buildSnapshot();
    return { len: snap.c[0].length, ninth: snap.c[0][8] };
  })();
`);
const s7 = ev('e7');
t('протокол: массив кота снапшота — 9 полей (dmgTaken по сети НЕ едет)', s7.len === 9);
t('протокол: 9-е поле — по-прежнему личный урон (dmg), не полученный', s7.ninth === 0);

/* =====================================================================
   8. Структура: main.js показывает 🛡 (ростер + тултип чипа)
   ===================================================================== */
const srcMain = fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8');
const rStart = srcMain.indexOf('function rosterHtml');
const rEnd = srcMain.indexOf('game.onOver', rStart);
t('main.js: rosterHtml добавляет 🛡 из dmgTaken',
  rStart >= 0 && rEnd > rStart && srcMain.slice(rStart, rEnd).includes('c.dmgTaken'));
t('main.js: тултип HUD-чипа содержит 🛡 (dmgTaken)', srcMain.includes('c.dmgTaken || 0'));

console.log('\n' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
