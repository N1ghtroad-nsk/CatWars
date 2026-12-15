/* Headless-проверка огнемёта («Огнемёт»): грузит js/util.js + weapons.js +
   terrain.js + game.js + fx.js + ai.js + crates.js + combat.js в vm
   (DOM-заглушки) и проверяет:
   - таблицу: flame-конфиг (струя, ожог, поджог), JSON round-trip, арсеналы,
     отсутствие флага ai;
   - tryFire: очередь-струя с авторством, фаза flight, отход, заряд, событие
     shot с snd 'f';
   - ПРИЖАТИЕ: во время струи кот не ходит (canMoveLocal закрыт), после — ходит;
   - updateSprays: пиксены kind 'flame' (st=0, fuse — жизнь), очередь кончается;
   - физика пикселя: короткая дальность (drag), гибель по fuse/скорости;
   - ОЖОГ кота: урон с авторством, куладун на кота, событие flameHit, смерть
     с причиной 'fire';
   - ПОДЖОГ земли: пятно fire=1, turns 3, на groundY; дедуп рядом; selfGuard
     под лапами; пропасть и вода — без пятна;
   - updateLavas: огонь жжёт burnDmg с причиной 'fire' и тостом «Огонь»,
     лава — прежние 26 и «Лава» (регрессия);
   - impactProjectile (ящик): вспышка без explode;
   - протокол: lb 5-е поле fire; наблюдатель пересобирает lavas (мягкая
     вспышка без тряски) и пиксены (kind 'flame'); событие flameHit;
   - сторож рева Sfx.flameRoar; сеттл хода (струя держит ход, затем passTurn). */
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

// ---- глушим звук (конвенция отладки), но записываем вызовы ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { toasts: [], roar: [] };
  Sfx.flameRoar = (on) => __rec.roar.push(!!on);
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.FI = WEAPONS.findIndex(w => w.key === 'flamer');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    /* грунт включается флагом __solid: isSolid — всё ниже 600, groundY — 600
       (огонь должен находить поверхность тем же окном, что и лава) */
    g.__solid = false;
    g.terrain = {
      isSolid: (x, y) => g.__solid && y >= 600,
      groundY: (x, y0, win) => (g.__solid ? 600 : null),
      surfaceY: () => 600,
      lavaProfile: () => ({ hw: 10, heights: new Array(21).fill(4) }),
    };
    g.__explodes = 0;
    const _ex = g.explode.bind(g);
    g.explode = function () { g.__explodes++; return _ex.apply(null, arguments); };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    return g;
  };
  /* стрелок 0.0 на 500 + враг на заданной позиции; остальные слоты — мёртвые
     dummy (раскладка cats позиционная: catAt(team, idx) = cats[team*CPT+idx]) */
  globalThis.mkScene = function (g, ex) {
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    const enemy = mkCat(1, 0, ex === undefined ? 3200 : ex, 584, g.teamAmmo[1]);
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
  /* шаг «очередь + физика снарядов» — без полного update (ходы и камера
       в юнитах не нужны) */
  globalThis.stepBoth = function (g, frames) {
    for (let i = 0; i < frames; i++) { g.updateSprays(1 / 60); g.updateProjectiles(1 / 60); }
  };
`, ctx);

const FI = ev('FI');
const FW = vm.runInContext('WEAPONS[FI]', ctx);

/* =====================================================================
   1. Таблица оружия и арсеналы
   ===================================================================== */
t('огнемёт в таблице (key/name/icon)', FW && FW.key === 'flamer' && FW.name === 'Огнемёт' && FW.icon === '🔥');
t('flame: струя (count/rate/turn) и дальность reach', FW.flame.count === 34 && FW.flame.rate === 0.05 && FW.flame.turn === 3.2 && FW.flame.reach === 170);
t('flame: горение земли burn = 3 хода', FW.flame.burn === 3);
t('нет взрыва и кратера (radius/dmg = 0, minV/maxV = 0)', FW.radius === 0 && FW.dmg === 0 && FW.minV === 0 && FW.maxV === 0);
t('flame пережил JSON round-trip (таблица гостю)',
  ev(`JSON.parse(JSON.stringify(WEAPONS[FI].flame)).burn === 3`));
t('ИИ не использует огнемёт (нет флага ai)', !FW.ai);
t('заряды: rich 2 (ammo из таблицы)', FW.ammo === 2);
t('арсеналы: std 1, min 1', ev(`ARSENALS.std.flamer === 1 && ARSENALS.min.flamer === 1`));
t('огнемёт в пуле ящиков (конечное, не build/secret)',
  ev(`(function(){ const w = WEAPONS[FI]; return w.ammo !== Infinity && !w.build && !w.secret; })()`));

/* =====================================================================
   2. tryFire: струя-очередь с авторством, фаза, отход, заряд
   ===================================================================== */
ev(`
  globalThis.f1 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const ok = g.tryFire(0, 0, 50, FI);
    const s = g.sprays[0];
    return { ok, n: g.sprays.length, owner: s.owner, ownerIdx: s.ownerIdx,
             left: s.left, phase: g.phase, retreat: g.retreatT,
             ammo: g.teamAmmo[0][FI], x: s.x, y: s.y,
             snd: g.net.pendingEvents.find(e => e.k === 'shot').snd,
             shots: g.stats.shots[0] };
  })();
`);
const f1 = ev('f1');
t('tryFire открыл струю (1 очередь, count пикселей)', f1.ok && f1.n === 1 && f1.left === 34);
t('струя помнит автора (owner/ownerIdx)', f1.owner === 0 && f1.ownerIdx === 0);
t('фаза flight + окно отхода открыто', f1.phase === 'flight' && f1.retreat === 3.0);
t('заряд списан (2 → 1), выстрел засчитан', f1.ammo === 1 && f1.shots === 1);
t('событие shot с snd "f" (наблюдатель: «вжух», не «мяу»)', f1.snd === 'f');
t('точка вылета — у кота (x, y−6)', f1.x === 500 && f1.y === 578);

/* =====================================================================
   3. Прижатие: во время струи кот не ходит, ствол живёт
   ===================================================================== */
ev(`
  globalThis.f2 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, FI);
    g.keyDir = 1; g.keyJump = true;
    g.applyCatControl(1 / 60);
    const pinnedVx = shooter.vx;
    const canMoveDuring = g.canMoveLocal();
    // струя кончилась, отход ещё живёт (3.0 > 34·0.05) — ходить можно
    g.sprays.length = 0;
    const canMoveAfter = g.canMoveLocal();
    g.applyCatControl(1 / 60);
    return { pinnedVx, canMoveDuring, canMoveAfter, walked: shooter.vx > 0 };
  })();
`);
const f2 = ev('f2');
t('во время струи applyCatControl не даёт идти (vx 0)', f2.pinnedVx === 0);
t('во время струи canMoveLocal закрыт', f2.canMoveDuring === false);
t('после струи (отход жив) — ход открыт', f2.canMoveAfter === true && f2.walked);

/* =====================================================================
   4. updateSprays: пиксели огня рождаются, очередь кончается
   ===================================================================== */
ev(`
  globalThis.f3 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, FI);
    g.updateSprays(1 / 60);          // ровно один кадр рождения — fuse ещё полный
    const p = g.projectiles[g.projectiles.length - 1];
    const mid = { kind: p.kind, st: p.st, owner: p.owner, ownerIdx: p.ownerIdx,
                  fuse: p.fuse, w: p.w, x: p.x, y: p.y, sp: Math.hypot(p.vx, p.vy) };
    stepBoth(g, 330);                // вся очередь (1.7 с) + хвост
    return { mid, n0: g.projectiles.length, sprays: g.sprays.length };
  })();
`);
const f3 = ev('f3');
t('пиксель: kind flame, st 0, автор, fuse = жизнь',
  f3.mid.kind === 'flame' && f3.mid.st === 0 && f3.mid.owner === 0 && f3.mid.ownerIdx === 0 && Math.abs(f3.mid.fuse - 0.8) < 1e-6 && f3.mid.w === FI);
t('пиксель стартует с ~flame.speed', f3.mid.sp > 330 && f3.mid.sp < 530);
t('очередь израсходована и убрана', f3.sprays === 0);
t('в пустом воздухе все пиксели в итоге догорают', f3.n0 === 0);

/* =====================================================================
   5. Физика пикселя: КОРОТКАЯ дальность (drag), гибель по fuse/скорости
   ===================================================================== */
ev(`
  globalThis.f4 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, FI);
    g.sprays[0].left = 1;                 // ровно один пиксель, горизонтально
    g.sprays[0].angle = 0;
    g.projectiles.length = 0;
    g.updateSprays(1 / 60);               // родить пиксель
    let frames = 0, maxReach = 0;
    while (g.projectiles.length && frames < 200) {
      g.updateProjectiles(1 / 60); frames++;
      if (g.projectiles.length) maxReach = Math.max(maxReach, g.projectiles[0].x - 500);
    }
    return { gone: g.projectiles.length === 0, frames, maxReach };
  })();
`);
const f4 = ev('f4');
t('пиксель долетает недалеко (~reach 170, не дальше 260)', f4.maxReach > 60 && f4.maxReach < 260);
t('пиксель гаснет сам (fuse/скорость), висяков нет', f4.gone && f4.frames < 130);

/* =====================================================================
   6. ОЖОГ кота: урон с авторством, куладун, событие, смерть 'fire'
   ===================================================================== */
ev(`
  globalThis.f5 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 600);    // враг в 100 px справа — в струе
    g.tryFire(0, 0, 50, FI);
    stepBoth(g, 240);                     // вся струя + хвост
    const hits = g.net.pendingEvents.filter(e => e.k === 'flameHit').length;
    return { hp: enemy.hp, cd: enemy.flameCd, hits,
             dmg0: g.stats.dmg[0], dmg1: g.stats.dmg[1] };
  })();
`);
const f5 = ev('f5');
t('враг в струе обжигается (hp < 100)', f5.hp < 100);
t('куладун на кота спасает от мгновенного сгорания (hp > 40)', f5.hp > 40);
t('урон атрибутирован стрелявшей команде', f5.dmg0 > 0 && f5.dmg1 === 0);
t('событие flameHit ушло наблюдателю', f5.hits > 0);

ev(`
  globalThis.f6 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 600);
    enemy.hp = 5;
    g.tryFire(0, 0, 50, FI);
    stepBoth(g, 240);
    const die = g.net.pendingEvents.find(e => e.k === 'die');
    return { dead: !enemy.alive, cause: enemy.deathCause, c: die && die.c,
             stat: g.stats.causes.fire, kills: g.stats.kills[0] };
  })();
`);
const f6 = ev('f6');
t('смерть от огня: причина fire у кота и в статистике', f6.dead && f6.cause === 'fire' && f6.stat === 1);
t('die-событие несёт причину (наблюдатель посчитает сам)', f6.c === 'fire');
t('фраг засчитан стрелявшей команде', f6.kills === 1);

/* =====================================================================
   7. Поджог земли: пятно fire, turns 3, дедуп, selfGuard, вода/пропасть
   ===================================================================== */
ev(`
  globalThis.f7 = (function () {
    const g = mkGame();
    mkScene(g);
    g.__solid = true;                     // грунт от 600
    g.tryFire(0, 0.18, 50, FI);           // чуть вниз — струя чиркает по земле
    stepBoth(g, 200);
    const ls = g.lavas;
    let close = 0;
    for (let i = 0; i < ls.length; i++)
      for (let j = i + 1; j < ls.length; j++)
        if (Math.abs(ls[i].x - ls[j].x) < 20 && Math.abs(ls[i].y - ls[j].y) < 20) close++;
    return { n: ls.length, fire: ls.every(l => l.fire === 1),
             turns: ls.every(l => l.turns === 3), y: ls.every(l => l.y === 600),
             close, right: ls.some(l => l.x > 520) };
  })();
`);
const f7 = ev('f7');
t('струя поджигает землю (пятна есть, справа от кота)', f7.n > 0 && f7.right);
t('пятна — ОГОНЬ (fire 1), горят 3 хода, на поверхности', f7.fire && f7.turns && f7.y);
t('дедуп: рядом не плодятся дубли пятен', f7.close === 0);

ev(`
  globalThis.f8 = (function () {
    const g = mkGame();
    mkScene(g);
    g.__solid = true;
    g.aim.angle = Math.PI / 2;              // ствол прижат ВНИЗ (курсор у лап)
    g.tryFire(0, Math.PI / 2, 50, FI);
    stepBoth(g, 200);
    return { n: g.lavas.length };
  })();
`);
t('selfGuard: под лапами стрелка огонь не разводится', ev('f8').n === 0);

ev(`
  globalThis.f9 = (function () {
    const g = mkGame();
    mkScene(g);
    g.__solid = true;
    g.terrain.groundY = () => OCEAN_Y + 50;   // «грунт» под водой
    g.tryFire(0, 0.18, 50, FI);
    stepBoth(g, 200);
    return { n: g.lavas.length };
  })();
`);
t('вода не горит: на морском дне пятно не ставится', ev('f9').n === 0);

ev(`
  globalThis.f10 = (function () {
    const g = mkGame();
    mkScene(g);                            // __solid false — пропасть
    g.tryFire(0, 0.18, 50, FI);
    stepBoth(g, 200);
    return { n: g.lavas.length };
  })();
`);
t('пропасть: без грунта пятна нет (пиксель гасает)', ev('f10').n === 0);

/* =====================================================================
   8. updateLavas: огонь жжёт по-своему, лава — как раньше (регрессия)
   ===================================================================== */
ev(`
  globalThis.f11 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 800);
    g.lavas.push({ x: 800, y: 600, seed: 12345, turns: 3, t: 0, fire: 1 });
    __rec.toasts.length = 0;
    g.updateLavas(1 / 60);
    const burn = g.net.pendingEvents.find(e => e.k === 'burn');
    return { hp: enemy.hp, toast: __rec.toasts.join('|'), f: burn && burn.f,
             knocked: !enemy.onGround, cd: enemy.lavaCd };
  })();
`);
const f11 = ev('f11');
t('огонь жжёт burnDmg 11 (мягче лавы)', f11.hp === 89);
t('тост «Огонь: … горит!»', /Огонь: .*горит!/.test(f11.toast));
t('событие burn с флагом f (огонь, не лава)', f11.f === 1);
t('кот выбрасывается из огня', f11.knocked === true);

ev(`
  globalThis.f12 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 800);
    g.lavas.push({ x: 800, y: 600, seed: 12345, turns: 3, t: 0 });   // лава
    __rec.toasts.length = 0;
    g.updateLavas(1 / 60);
    const lw = WEAPONS.find(x => x.lava);
    return { hp: enemy.hp, want: 100 - lw.drops.dmg, toast: __rec.toasts.join('|') };
  })();
`);
const f12 = ev('f12');
t('регрессия: лава жжёт по-прежнему (drops.dmg) и подписана «Лава»', f12.hp === f12.want && /Лава: .*горит!/.test(f12.toast));

ev(`
  globalThis.f13 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 800);
    enemy.hp = 8;
    g.lavas.push({ x: 800, y: 600, seed: 12345, turns: 3, t: 0, fire: 1 });
    g.updateLavas(1 / 60);
    return { dead: !enemy.alive, cause: enemy.deathCause, stat: g.stats.causes.fire };
  })();
`);
const f13 = ev('f13');
t('смерть от горящей земли — тоже причина «огонь»', f13.dead && f13.cause === 'fire' && f13.stat === 1);

/* =====================================================================
   9. Ящик с огнемётом: вспышка БЕЗ взрыва (impactProjectile)
   ===================================================================== */
ev(`
  globalThis.f14 = (function () {
    const g = mkGame();
    mkScene(g);
    g.__solid = true;
    g.impactProjectile({ w: FI, x: 900, y: 595, vx: 10, vy: 10 });
    return { n: g.lavas.length, fire: g.lavas.length && g.lavas[0].fire,
             ex: g.__explodes };
  })();
`);
const f14 = ev('f14');
t('содержимое ящика: земля вспыхивает на месте', f14.n === 1 && f14.fire === 1);
t('взрыва и кратера НЕТ', f14.ex === 0);

/* =====================================================================
   10. Протокол: lb 5-е поле, наблюдатель, flameHit-событие
   ===================================================================== */
ev(`
  globalThis.f15 = (function () {
    const g = mkGame();
    mkScene(g, 600);
    g.__solid = true;
    g.aim.angle = 0.12;                      // ствол держим (без доворота к курсору)
    g.tryFire(0, 0.12, 50, FI);
    stepBoth(g, 90);                         // пиксели в воздухе + первые пятна
    const snap = JSON.parse(JSON.stringify(g.buildSnapshot()));
    globalThis.SNAP = snap;
    return { lb: snap.lb, pHas: snap.p.some(a => a[0] === FI) };
  })();
`);
const f15 = ev('f15');
t('снапшот: lb везёт 5-е поле fire = 1', f15.lb.length > 0 && f15.lb.every(a => a.length === 5 && a[4] === 1));
t('снапшот: пиксели струи едут обычным полем p', f15.pHas);

ev(`
  globalThis.f16 = (function () {
    const snap = globalThis.SNAP;
    const g2 = mkGame();                     // наблюдатель
    mkScene(g2, 600);
    g2.__solid = true;
    g2.mode = 'guest'; g2.guestHasToken = false;
    g2.shake = 0;
    g2.applySnapshot(snap);
    return { n: g2.lavas.length,
             fire: g2.lavas.length > 0 && g2.lavas.every(l => l.fire === 1),
             kind: g2.projectiles.filter(p => p.w === FI).every(p => p.kind === 'flame'),
             hasPx: g2.projectiles.some(p => p.w === FI),
             shake: g2.shake };
  })();
`);
const f16 = ev('f16');
t('наблюдатель пересобрал пятна как ОГОНЬ', f16.n > 0 && f16.fire);
t('наблюдатель пересобрал пиксели со kind flame', f16.hasPx && f16.kind);
t('мягкая вспышка: огонь не трясёт кадр наблюдателю', f16.shake === 0);

ev(`
  globalThis.f17 = (function () {
    const g = mkGame();
    mkScene(g, 600);
    g.mode = 'guest'; g.guestHasToken = false;
    g.applySnapshot({ s: 'f', c: [], p: [], o: [], e: [{ k: 'flameHit', team: 1, idx: 0 }] });
    return { ok: true, part: g.particles.length > 0 };
  })();
`);
const f17 = ev('f17');
t('наблюдатель на flameHit рисует язычки и не падает', f17.ok && f17.part);

/* =====================================================================
   11. Сторож рева (луп Sfx.flameRoar) — по массиву снарядов
   ===================================================================== */
ev(`
  globalThis.f18 = (function () {
    __rec.roar.length = 0;
    const g = mkGame();
    mkScene(g);
    g._updateFlameRoar();                       // пусто — тишина
    g.projectiles.push({ kind: 'flame', w: FI, x: 100, y: 100, vx: 0, vy: 0, fuse: 0.5, st: 0, owner: 0 });
    g._updateFlameRoar();                       // пиксель есть — рёв
    g._updateFlameRoar();                       // без изменений — повторного вызова нет
    g.projectiles.length = 0;
    g._updateFlameRoar();                       // догорел — тишина
    return __rec.roar.slice();
  })();
`);
const f18 = ev('f18');
t('рёв заводится пикселем и глохнет с ним (без повторов)',
  f18.length === 2 && f18[0] === true && f18[1] === false);

/* =====================================================================
   12. Сметтл: струя держит ход, затем передача (полный update)
   ===================================================================== */
ev(`
  globalThis.f19 = (function () {
    const g = mkGame();
    g.__solid = true;                     // грунт: коты стоят, а не падают в бездну
    const { shooter } = mkScene(g);
    g.tryFire(0, 0, 50, FI);
    g.crateWait = 999;                    // развозка не мешает смоку
    let err = null, frames = 0;
    try {
      while (frames < 600 && g.turnTeam === 0) { g.update(1 / 60); frames++; }
    } catch (e) { err = String(e); }
    return { err, frames, turn: g.turnTeam, phase: g.phase, hp: shooter.hp };
  })();
`);
const f19 = ev('f19');
t('смоук: струя → отход → settle → ход передан, без ошибок',
  f19.err === null && f19.turn === 1 && f19.phase === 'aim');
t('свой кот не пострадал от собственной струи', f19.hp === 100);
t('ход держался струёй ~отход+затихание (не мгновенно)', f19.frames > 180);

/* =====================================================================
   13. Мелочи интеграции
   ===================================================================== */
t('DEATH_CAUSE_WORD.fire = «огонь» (надпись на поле)', ev(`DEATH_CAUSE_WORD.fire === 'огонь'`));
t('main.js: голос «тетивы» исключает огнемёт (wS.flame)',
  fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8').includes('wS.flame'));
t('main.js: DEATH_CAUSES содержит [' + "'fire'" + ', 🔥, Огонь]',
  /'fire',\s*'🔥',\s*'Огонь'/.test(fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8')));
t('main.js: backToMenu глушит рёв (flameRoar(false))',
  fs.readFileSync(path.join(root, 'js', 'main.js'), 'utf8').includes('Sfx.flameRoar(false)'));

console.log('—'.repeat(40));
console.log('PASS ' + pass + '  FAIL ' + fail);
process.exit(fail ? 1 : 0);
