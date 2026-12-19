/* Headless-проверка двустволки (обреза): грузит js/util.js + weapons.js +
   terrain.js + game.js (+ расширения) в vm (DOM-заглушки) и проверяет:
   - таблица: запись shotgun (конфиг, заряды 2, без взрыва, без флага ai),
     JSON round-trip, арсеналы (std 1 / min 0 / rich 2 / unlim ∞), пул ящиков;
   - ПЕРВЫЙ выстрел: ход НЕ завершается (фаза обратно в aim), отход НЕ
     открыт, выбор зафиксирован (dblLock), таймер тикает, кот полноценно
     ходит, другое оружие закрыто (tryFire отказывает, заряд не тратит);
   - дробь: 8 пуль kind 'bullet' с авторством, урон касанию + атрибуция,
     по грунт — мелкие косяки (op [x,y,7,1]);
   - ВТОРОЙ выстрел: отход открывается (flight + retreatT), заряд НЕ тратится
     (1 заряд на ИСПОЛЬЗОВАНИЕ — списан первым выстрелом),
     settle → passTurn → новый ход со сброшенным dblLock;
   - сухой случай: последний заряд — первый ствол его списывает, но второй
     всё равно бесплатен (отход только после второго);
   - сеть: поле db снапшота, dblLock из снапшота, kind дроби 'bullet' у
     наблюдателя, старый снапшот без db → false;
   - регрессия: мяу-пулемёт (общая ветка пуль burst || shotgun) не сломан.
   selectWeapon/док (main.js) и превью (render.js) — browser-only, в vm не
   грузятся. Каждый многооперационный eval — в IIFE: top-level const в vm
   разделяет глобальную лексическую область между вызовами. */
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

// ---- глушим звук (конвенция отладки), но записываем тосты ----
vm.runInContext(`
  Sfx.ensure = function () { return false; };
  globalThis.__rec = { toasts: [] };
`, ctx);

// ---- хелперы в контексте ----
vm.runInContext(`
  globalThis.SG = WEAPONS.findIndex(w => w.key === 'shotgun');
  globalThis.MG = WEAPONS.findIndex(w => w.key === 'mg');
  globalThis.BAZ = WEAPONS.findIndex(w => w.key === 'bazooka');
  globalThis.mkCat = (team, idx, x, y, ammo) => new Cat(team, idx, x, y, 'Кот' + team + '.' + idx, ammo);
  globalThis.mkGame = function () {
    const g = new Game();
    g.state = 'playing'; g.phase = 'aim'; g.mode = 'hotseat';
    g.turnTeam = 0; g.turnIdx = 0;
    /* грунт включается флагом __solid: isSolid — всё ниже 600, groundY — 600;
       explode — заглушка, КОТОЯЩИЕ косяки пули пишутся в __chips */
    g.__solid = false;
    g.__chips = [];
    g.terrain = {
      isSolid: (x, y) => g.__solid && y >= 600,
      groundY: (x, y0, win) => (g.__solid ? 600 : null),
      surfaceY: () => 600,
      explode: (x, y, r) => { g.__chips.push([x | 0, y | 0, r]); return { removed: 0, floods: [] }; },
      lavaProfile: () => ({ hw: 10, heights: new Array(21).fill(4) }),
    };
    g.onToast = (m) => __rec.toasts.push(m);
    g.teamAmmo = [WEAPONS.map(w => w.ammo), WEAPONS.map(w => w.ammo)];
    g.turnCount = 0; g.crateWait = 999; // детерминизм passTurn (развозка не включается)
    return g;
  };
  /* стрелок 0.0 на 500 + враг на заданной позиции; остальные слоты — мёртвые
     dummy (раскладка cats позиционная: catAt(team, idx) = cats[team*CPT+idx]).
     onGround у живых — true: settle-блок ждёт и котов в полёте (_airCats) */
  globalThis.mkScene = function (g, ex) {
    const shooter = mkCat(0, 0, 500, 584, g.teamAmmo[0]);
    shooter.onGround = true;
    const enemy = mkCat(1, 0, ex === undefined ? 3200 : ex, 584, g.teamAmmo[1]);
    enemy.onGround = true;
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
`, ctx);

const SG = ev('SG');
const SW = vm.runInContext('WEAPONS[SG]', ctx);

/* =====================================================================
   1. Таблица оружия и арсеналы
   ===================================================================== */
t('двустволка в таблице (key/name/icon)', SW && SW.key === 'shotgun' && SW.name === 'Двустволка' && SW.icon === '🔫');
t('shotgun: веер дроби (pellets 8, spread, life 0.55) и урон пуль (dmg 7, grav 0.3)',
  SW.shotgun.pellets === 8 && SW.shotgun.spread > 0 && SW.shotgun.life === 0.55 && SW.shotgun.dmg === 7 && SW.shotgun.grav > 0);
t('нет взрыва и кратера (radius/dmg = 0), баллистика дроби (minV 700 / maxV 1200)',
  SW.radius === 0 && SW.dmg === 0 && SW.minV === 700 && SW.maxV === 1200);
t('shotgun пережил JSON round-trip (таблица гостю)',
  ev(`JSON.parse(JSON.stringify(WEAPONS[SG].shotgun)).pellets === 8`));
t('ИИ не использует двустволку (нет флага ai)', !SW.ai);
t('заряды: 2 (ammo из таблицы; 1 заряд тратится на ИСПОЛЬЗОВАНИЕ — пару стволов)', SW.ammo === 2);
t('арсеналы: std 1, min 0, rich — 2 (ammo из таблицы, в карты не включён)',
  ev(`ARSENALS.std.shotgun === 1 && ARSENALS.min.shotgun === 0 && ARSENALS.rich.shotgun === undefined`));
t('unlim: двустволка автоматически ∞ (флаг all)', ev(`arsenalAmmo('unlim')[SG] === Infinity`));
t('rich: старт 2 (как в таблице)', ev(`arsenalAmmo('rich')[SG] === 2`));
t('двустволка в пуле ящиков (конечное, не build/secret) — выпадает при прокрутке пула',
  ev(`(function () {
    const w = WEAPONS[SG];
    if (w.ammo === Infinity || w.build || w.secret) return false;
    const g = new Game();
    let seen = 0;
    for (let i = 0; i < 400; i++) if (g._rollCrateWeapon() === SG) seen++;
    return seen > 0;
  })()`));
t('weaponHoldKind: двустволка — «gun» (ствол в лапах, не метательное)',
  ev(`weaponHoldKind(WEAPONS[SG]) === 'gun'`));
t('fixedPow: сила не регулируется, дробь всегда летит с maxV',
  SW.fixedPow === 1 && ev(`(() => {
    const oldRandom = Math.random;
    Math.random = () => 0.5; // убрать случайный разброс: сравниваем только силу
    const a = mkGame(); mkScene(a); a.tryFire(0, 0, 15, SG);
    const b = mkGame(); mkScene(b); b.tryFire(0, 0, 100, SG);
    Math.random = oldRandom;
    const pa = a.projectiles[0], pb = b.projectiles[0];
    return !!pa && !!pb && pa.vx === pb.vx && pa.vy === pb.vy &&
      Math.abs(Math.hypot(pa.vx, pa.vy) - WEAPONS[SG].maxV) < 0.001;
  })()`));

/* =====================================================================
   2. ПЕРВЫЙ выстрел: ход НЕ завершён
   ===================================================================== */
ev(`
  globalThis.s1 = (function () {
    const g = mkGame();
    const { shooter } = mkScene(g);
    const ok = g.tryFire(0, 0, 50, SG);
    const ps = g.projectiles;
    return { ok, n: ps.length, kind: ps[0] && ps[0].kind, w: ps[0] && ps[0].w,
             owner: ps[0] && ps[0].owner, ownerIdx: ps[0] && ps[0].ownerIdx,
             life: ps[0] && ps[0].life, st: ps[0] && ps[0].st,
             phase: g.phase, retreat: g.retreatT, lock: g.dblLock,
             ammo: g.teamAmmo[0][SG], shots: g.stats.shots[0],
             snd: (g.net.pendingEvents.find(e => e.k === 'shot') || {}).snd,
             hv: (g.net.pendingEvents.find(e => e.k === 'shot') || {}).hv,
             toasts: __rec.toasts.slice(), timer: g.timer };
  })();
`);
const s1 = ev('s1');
t('первый выстрел: tryFire успешен, фаза ОБРАТНО в aim (ход не завершён)', s1.ok && s1.phase === 'aim');
t('родился веер из 8 пуль (kind bullet, оружие двустволки, st 0, жизнь из конфига)',
  s1.n === 8 && s1.kind === 'bullet' && s1.w === SG && s1.st === 0 && Math.abs(s1.life - 0.55) < 1e-9);
t('пули несут автора (owner/ownerIdx) — урон атрибутируется', s1.owner === 0 && s1.ownerIdx === 0);
t('«отход» НЕ открыт (retreatT 0) — кот свободен', s1.retreat === 0);
t('выбор зафиксирован (dblLock true)', s1.lock === true);
t('заряд списан (2 → 1), выстрел засчитан', s1.ammo === 1 && s1.shots === 1);
t('событие shot с snd "g" (наблюдатель: гаубичный хлопок) и hv 1 (вспышка у дула)', s1.snd === 'g' && s1.hv === 1);
t('тост «Второй ствол! Ход продолжается»', s1.toasts.some(m => m.indexOf('Второй ствол') >= 0));
t('таймер хода тикает (фаза aim — updateSim уменьшает timer)', ev(`(() => {
  const g = mkGame(); mkScene(g);
  g.tryFire(0, 0, 50, SG);
  const t0 = g.timer;
  g.updateSim(0.25);
  return g.timer < t0 && g.phase === 'aim';
})()`));
t('кот полноценно ходит при фиксации (canMoveLocal + applyCatControl двигает)', ev(`(() => {
  const g = mkGame();
  const { shooter } = mkScene(g);
  g.tryFire(0, 0, 50, SG);
  const canMove = g.canMoveLocal();
  g.keyDir = 1;
  g.applyCatControl(1 / 60);
  const walked = shooter.vx > 0;
  return canMove && walked;
})()`));

/* =====================================================================
   3. Фиксация: другое оружие закрыто
   ===================================================================== */
ev(`
  globalThis.s2 = (function () {
    const g = mkGame();
    mkScene(g);
    g.tryFire(0, 0, 50, SG);           // первый ствол — фиксация
    __rec.toasts.length = 0;
    const ammoBefore = g.teamAmmo[0][BAZ];
    const ok = g.tryFire(0, 0, 50, BAZ); // попытка стрелять базукой
    return { ok, ammoSame: g.teamAmmo[0][BAZ] === ammoBefore,
             toasts: __rec.toasts.slice(), lock: g.dblLock, phase: g.phase };
  })();
`);
const s2 = ev('s2');
t('выстрел из другого оружия при фиксации отклонён (tryFire false, заряд не тронут)',
  s2.ok === false && s2.ammoSame && s2.lock && s2.phase === 'aim');
t('отказ озвучен тостом «сначала второй ствол»', s2.toasts.some(m => m.indexOf('второй ствол') >= 0));

/* =====================================================================
   4. Дробь: урон касанию, атрибуция, косяк по грунту
   ===================================================================== */
ev(`
  globalThis.s3 = (function () {
    const g = mkGame();
    const { shooter, enemy } = mkScene(g, 580); // враг в 60 px впереди
    g.tryFire(0, 0, 50, SG);
    for (let i = 0; i < 30 && g.projectiles.length; i++) g.updateProjectiles(1 / 60);
    return { hp: enemy.hp, dmg: shooter.dmg, teamDmg: g.stats.dmg[0],
             left: g.projectiles.length, hurt: enemy.hurtT > 0 };
  })();
`);
const s3 = ev('s3');
t('дробь бьёт касанием: враг впереди теряет hp (несколько пуль из веера)', s3.hp < 100 && s3.hp >= 100 - 8 * 7);
t('урон атрибутирован: личный dmg стрелка и dmg команды растут (MVP)', s3.dmg > 0 && s3.teamDmg > 0);
t('подбитый враг моргает (hurtT — периферийная свечка)', s3.hurt);
t('пули после Hits/жизни рассеяны (в полёте не висят)', s3.left === 0);
t('пуля о грунт — мелкие косяки (op [x,y,7,1] в pendingOps)', ev(`(() => {
  const g = mkGame();
  g.__solid = true; // грунт ниже 600
  mkScene(g);
  g.tryFire(0, 0.6, 50, SG); // вниз-вправо: дробь врежется в грунт
  for (let i = 0; i < 30 && g.projectiles.length; i++) g.updateProjectiles(1 / 60);
  // оп косяка пули — [x, y, 7, 1] (радиус 7, тип 1)
  const ops = g.net.pendingOps.filter(o => o.length === 4 && o[2] === 7 && o[3] === 1);
  return g.__chips.length > 0 && ops.length > 0 && g.projectiles.length === 0;
})()`));

/* =====================================================================
   5. ВТОРОЙ выстрел: отход и завершение хода
   ===================================================================== */
ev(`
  globalThis.s4 = (function () {
    const g = mkGame();
    mkScene(g);
    g.tryFire(0, 0, 50, SG);           // первый ствол
    const afterFirst = { phase: g.phase, retreat: g.retreatT };
    const ok = g.tryFire(0, 0, 50, SG); // второй ствол
    const afterSecond = { ok, phase: g.phase, retreat: g.retreatT, lock: g.dblLock,
                          ammo: g.teamAmmo[0][SG], n: g.projectiles.length };
    // отход истёк (как через RETREAT_T), дробь расселась — settle ведёт к passTurn
    g.retreatT = 0;
    let turns = 0;
    for (let i = 0; i < 200 && g.turnTeam === 0; i++) { g.updateProjectiles(1 / 60); turns++; }
    return { afterFirst, afterSecond, team: g.turnTeam, phase: g.phase, lock: g.dblLock, frames: turns };
  })();
`);
const s4 = ev('s4');
t('после первого: aim и без отхода', s4.afterFirst.phase === 'aim' && s4.afterFirst.retreat === 0);
t('второй выстрел: отход ОТКРЫТ (flight + retreatT > 0)', s4.afterSecond.ok && s4.afterSecond.phase === 'flight' && s4.afterSecond.retreat > 0);
t('второй выстрел: заряд НЕ списан (1 заряд на использование), веер дописан (всего 16 пуль), фиксация жива',
  s4.afterSecond.ammo === 1 && s4.afterSecond.n === 16 && s4.afterSecond.lock === true);
t('settle → passTurn: ход перешёл, фаза aim, фиксация сброшена',
  s4.team === 1 && s4.phase === 'aim' && s4.lock === false);

/* =====================================================================
   6. Сухой случай: последний заряд — второй ствол всё равно бесплатен
   ===================================================================== */
ev(`
  globalThis.s5 = (function () {
    const g = mkGame();
    mkScene(g);
    g.teamAmmo[0][SG] = 1;              // последний заряд
    g.tryFire(0, 0, 50, SG);
    const afterFirst = { phase: g.phase, retreat: g.retreatT, lock: g.dblLock, ammo: g.teamAmmo[0][SG] };
    const ok = g.tryFire(0, 0, 50, SG); // второй ствол — бесплатно
    return { afterFirst, ok, phase: g.phase, retreat: g.retreatT,
             lock: g.dblLock, ammo: g.teamAmmo[0][SG] };
  })();
`);
const s5 = ev('s5');
t('последний заряд: первый ствол списывает его, но ход ПРОДОЛЖАЕТСЯ (aim, без отхода)',
  s5.afterFirst.phase === 'aim' && s5.afterFirst.retreat === 0 && s5.afterFirst.lock === true && s5.afterFirst.ammo === 0);
t('второй ствол при 0 зарядов выстреливает (бесплатен) — отход открывается',
  s5.ok === true && s5.phase === 'flight' && s5.retreat > 0 && s5.lock === true && s5.ammo === 0);

/* =====================================================================
   7. Сеть: поле db снапшота и наблюдатель
   ===================================================================== */
ev(`
  globalThis.s6 = (function () {
    const g = mkGame();
    mkScene(g);
    g.tryFire(0, 0, 50, SG);
    const snap = g.buildSnapshot();
    // новый наблюдатель применяет снапшот: фиксация и kind дроби
    const g2 = mkGame(); mkScene(g2);
    g2.applySnapshot(JSON.parse(JSON.stringify(snap)));
    const observed = { lock: g2.dblLock, n: g2.projectiles.length,
                       kinds: g2.projectiles.every(p => p.kind === 'bullet' && p.w === SG),
                       phase: g2.phase };
    // старый снапшот без db — фиксации нет (обратная совместимость)
    const snapOld = g.buildSnapshot();
    delete snapOld.db;
    const g3 = mkGame(); mkScene(g3);
    g3.dblLock = true;
    g3.applySnapshot(JSON.parse(JSON.stringify(snapOld)));
    const oldHost = { lock: g3.dblLock };
    // новый ход хоста: db снова 0
    const g4 = mkGame(); mkScene(g4);
    g4.tryFire(0, 0, 50, SG);
    g4.nextTurn(false);
    const afterTurn = { db: g4.buildSnapshot().db, lock: g4.dblLock };
    return { db: snap.db, observed, oldHost, afterTurn };
  })();
`);
const s6 = ev('s6');
t('после первого выстрела снапшот несёт db: 1', s6.db === 1);
t('наблюдатель: фиксация синхронизирована, дробь — kind bullet, фаза aim',
  s6.observed.lock === true && s6.observed.n === 8 && s6.observed.kinds && s6.observed.phase === 'aim');
t('старый хост без db: наблюдатель не «запирается» (dblLock false)', s6.oldHost.lock === false);
t('новый ход: nextTurn сбрасывает фиксацию, db снова 0', s6.afterTurn.db === 0 && s6.afterTurn.lock === false);

/* =====================================================================
   8. Регрессия: мяу-пулемёт (общая ветка пуль burst || shotgun)
   ===================================================================== */
ev(`
  globalThis.s7 = (function () {
    const g = mkGame();
    const { enemy } = mkScene(g, 700);
    const MG = WEAPONS.findIndex(w => w.key === 'mg');
    /* ствол очереди каждый кадр целится в aim.angle (в headless курсора нет —
       worldFromScreen не загружен); ставим горизонталь, иначе ствол уйдёт
       на дефолтный −π/4 и пули пролетят мимо врага */
    g.aim.angle = 0;
    g.tryFire(0, 0, 50, MG);
    for (let i = 0; i < 60; i++) { g.updateSprays(1 / 60); g.updateProjectiles(1 / 60); }
    return { hp: enemy.hp, sprays: g.sprays.length };
  })();
`);
const s7 = ev('s7');
t('мяу-пулемёт стреляет как раньше (пули бьют врага)', s7.hp < 100);

console.log('\nИтого: ' + pass + ' PASS, ' + fail + ' FAIL');
process.exit(fail ? 1 : 0);
