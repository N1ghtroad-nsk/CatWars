'use strict';
/* Развозка припасов и ящики — расширение Game (Game.prototype). Грузится ПОСЛЕ
   game.js (порядок — в index.html). Граница кластера: фаза 'supply' (самолёт
   развозки — spawnSupplyPlane; общий updatePlanes остался в game.js, он же
   обслуживает бомбардировщик) и жизнь ящиков: точка сброса, падение, подбор
   (+1 заряд общему пулу), мимик, детонация содержимого, пулы содержимого
   (обычный/золотой/секрет). Тела перенесены дословно. */

Object.assign(Game.prototype, {
  /* ---------- развозка припасов: фаза между ходами ---------- */

  _rollCrateWait() { return 1 + ((Math.random() * 3) | 0); }, // раз в 1-3 хода

  /* содержимое ящика: случайное конечное оружие (балка-стройка исключена —
     у неё нет урона; секретное оружие — только из золотого ящика, в обычный
     пул не входит). Определяется при сбросе; игроку скрыто до подбора
     или подрыва: подбор даёт +1 этот заряд, детонация бьёт этим же оружием */
  _rollCrateWeapon() {
    const pool = [];
    for (let i = 0; i < WEAPONS.length; i++) if (WEAPONS[i].ammo !== Infinity && !WEAPONS[i].build && !WEAPONS[i].secret) pool.push(i);
    return pool.length ? pool[(Math.random() * pool.length) | 0] : 0;
  },

  /* Золотой ящик: СЛУЧАЙНЫЙ секрет из таблицы (всё оружие с флагом secret —
     сейчас котаклизм и артобстрел). В обычном пуле (_rollCrateWeapon)
     секреты исключены — золотой ящик их единственный источник */
  _pickSecretWeapon() {
    const pool = [];
    for (let i = 0; i < WEAPONS.length; i++) if (WEAPONS[i].secret) pool.push(i);
    return pool.length ? pool[(Math.random() * pool.length) | 0] : this._rollCrateWeapon();
  },

  /* Содержимое ящика ГАРАНТИРОВАНО: индекс кидается при сбросе, но снапшот
     (поле sc) индекс НЕ везёт (содержимое скрыто от гостя) — после пересборки
     ящика на другой стороне жетона cr.w потерян. Без этого подобранный после
     передачи жетона ящик говорил «пусто», а подбитый молча исчезал бы (в
     crateBoom ветки не срабатывали). Здесь кидается заново (золотому —
     один из секретов); результат уезжает сопернику дельтой боезапаса/событиями
     симулятора, поэтому рассинхрона нет. Протокол не тронут */
  _crateWeapon(cr) {
    const wi = cr.w;
    if (wi !== undefined && WEAPONS[wi] && WEAPONS[wi].ammo !== Infinity) return wi;
    const r = cr.golden ? this._pickSecretWeapon() : this._rollCrateWeapon();
    cr.w = r; // пишем обратно: тот же объект может понадобиться до удаления из массива
    return r;
  },

  spawnSupplyPlane() {
    const dir = Math.random() < 0.5 ? 1 : -1;
    const dropX = this.pickSupplyDropX();
    /* самолёт рождается в SUPPLY_FLY_T секундах полёта от точки сброса
       (скорость SUPPLY_PLANE_V): до ящика камера успевает показать весь полёт.
       У края карты рождение может уйти за край — самолёт просто влетит в кадр */
    this.planes.push({
      kind: 'supply', w: -1, dir,
      x: dropX - dir * SUPPLY_PLANE_V * SUPPLY_FLY_T,
      y: rand(130, 230), vx: dir * SUPPLY_PLANE_V, t: 0, done: 0,
      drops: [dropX],
    });
    Sfx.planeHum(true);
    this.toast('Самолёт припасов в пути — сейчас сбросит ящик');
    this.pushEvent({ k: 'supply' }); // гостю тоже сказать
  },

  /* точка сброса: сухая земля (верх колонки над водой) и НЕ под живым котом —
     в фазе развозки коты не ходят, значит позиции на момент выбора и есть
     место приземления. Не нашли за попытки — ослабляем проверку на котов,
     крайний случай — любой x (ящик в море утонет, как и раньше) */
  pickSupplyDropX() {
    const sy = this.terrain.surfaceY;   // есть только у сгенерированной карты (хост генерит всегда)
    const dry = x => !!(sy && sy.length && sy[x] !== undefined && sy[x] < OCEAN_Y - 30);
    const clear = x => {
      for (const c of this.cats) if (c.alive && Math.abs(c.x - x) < SUPPLY_CAT_GAP) return false;
      return true;
    };
    for (let k = 0; k < 40; k++) {
      const x = rand(200, WORLD_W - 200) | 0;
      if (dry(x) && clear(x)) return x;
    }
    for (let k = 0; k < 40; k++) {
      const x = rand(200, WORLD_W - 200) | 0;
      if (dry(x)) return x;
    }
    return rand(200, WORLD_W - 200) | 0;
  },

  /* ящик с патронами: падает, ложится на землю, подобран котом касанием */
  updateCrates(dt) {
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const cr = this.crates[i];
      cr.t += dt;
      if (!cr.landed) {
        cr.vy += GRAV * dt;
        // подшаги: быстрый ящик иначе продыравится через тонкие мостки моста
        const steps = clamp(Math.ceil(Math.abs(cr.vy) * dt / 7), 1, 26);
        const sdt = dt / steps;
        for (let s = 0; s < steps; s++) {
          cr.y += cr.vy * sdt;
          if (this._inWater(cr.x, cr.y + 12)) { // в открытую воду — утонул
            this.spawnWaterSplashFx(cr.x, OCEAN_Y + 4, 6);
            Sfx.splash();
            this.crates.splice(i, 1);
            cr.gone = true;
            if (this.phase === 'supply') this.supplyEndT = 1.0;
            break;
          }
          if (this.terrain.isSolid(cr.x, cr.y + 12) || this.terrain.isSolid(cr.x, cr.y + 6)) {
            cr.landed = true; cr.vy = 0;
            this.crateCamT = 1.0; // камеру ещё секунду держит на ящике — игроки его находят
            this.spawnParticles('dirt', cr.x, cr.y + 10, 4);
            Sfx.bounce();
            // золотой ящик приземляется с интригой — что внутри, узнают из тоста подбора
            this.toast(cr.golden ? 'Приземлился ЗОЛОТОЙ ящик — что внутри?' : 'Ящик с патронами приземлился!');
            this.pushEvent({ k: 'crateLand', g: cr.golden ? 1 : 0 });
            if (this.phase === 'supply') this.supplyEndT = 1.0; // секунда показа — и ход котам
            break;
          }
        }
        if (cr.gone) continue;
        if (cr.y > WORLD_H + 200) {
          this.crates.splice(i, 1);
          if (this.phase === 'supply') this.supplyEndT = 1.0;
        }
        continue;
      }
      // подбор: любой живой кот, дотронувшийся до ящика
      let taken = null;
      for (const c of this.cats) {
        if (c.alive && dist(c.x, c.y, cr.x, cr.y) < 40) { taken = c; break; }
      }
      if (taken) {
        if (cr.mimic) this.mimicBite(taken, cr); // мимик: укус вместо подбора
        else this.takeCrate(taken, cr);
        this.crates.splice(i, 1);
      }
    }
  },

  /* припасы: +1 заряд оружию из ящика (содержимое определено при сбросе;
     балка-стройка в ящики не попадает). За фазу припасов падает не больше
     одного ящика. Золотой ящик даёт секретное оружие (SECRET_WI) и тост-
     открытие; событие/анимация сундука несут флаг gold — гость повторяет.
     Содержимое ЕСТЬ ВСЕГДА: _crateWeapon кидает заново, если индекс
     потерялся при пересборке снапшота («пустых» ящиков больше нет) */
  takeCrate(cat, cr, byName) {
    const wi = this._crateWeapon(cr);
    const got = [wi];
    cat.ammo[wi] = (cat.ammo[wi] | 0) + 1;
    this.net.pendingAmmo.push([cat.team * CATS_PER_TEAM + cat.idx, wi, cat.ammo[wi]]);
    const who = byName || cat.name; // мышь «подбирает» — тост от её имени
    if (cr.golden) this.toast(who + ': ЗОЛОТОЙ ящик! Секретное оружие — ' + WEAPONS[wi].name + ' +1');
    else this.toast(who + ': ящик! ' + WEAPONS[wi].name + ' +1');
    this.spawnParticles('puff', cr.x, cr.y, 8);
    Sfx.win();
    this.pushEvent({ k: 'crate', x: cr.x | 0, y: cr.y | 0, nm: who, got, gold: cr.golden ? 1 : 0 });
    this.chestFx.push({ kind: 'open', x: cr.x, y: cr.y, t: 0, gold: cr.golden ? 1 : 0 });
    if (this.phase === 'supply') this.supplyEndT = 0.9; // кот подобрал — ход можно начинать
  },

  /* ящик-мимик: кот потянулся за зубастым «призом» — укус на 25 и исчезновение
     (ящик убирает вызвавший). Гостю летит событие для тоста и эффектов; hp
     кота синхронизируется снапшотом как обычно. Укус будит спящего (damageCat) */
  mimicBite(cat, cr) {
    this.damageCat(cat, 25, undefined, 'mimic'); // причина смерти — мимик (статистика)
    this.toast('Ящик-мимик! ' + cat.name + ' пойман за зуб: -25');
    this.spawnParticles('fur', cr.x, cr.y, 6);
    this.pushEvent({ k: 'mimicBite', x: cr.x | 0, y: cr.y | 0, team: cat.team, idx: cat.idx });
    this.chestFx.push({ kind: 'bite', x: cr.x, y: cr.y, t: 0 });
    if (this.phase === 'supply') this.supplyEndT = 0.9; // ящика больше нет — ход можно начинать
  },

  /* мышь дотронулась до ящика по дороге: привозит его хозяину (если
     хозяин не дожил — ближайшему живому своей команды) */
  mouseTakeCrate(p, cr) {
    let cat = p.ownerIdx !== undefined ? this.catAt(p.owner, p.ownerIdx) : null;
    if (!cat || !cat.alive) cat = this.cats.find(c => c.team === p.owner && c.alive);
    const nm = WEAPONS[p.w].bug ? 'Супер-жук' : 'Заводная мышь';
    if (cat) this.takeCrate(cat, cr, nm);
    else this.spawnParticles('puff', cr.x, cr.y, 8);
  },

  /* ящик подбит — содержимое детонирует с его типом урона и силой:
     обычное оружие бьёт как выстрел, поле (мята/пузырь) заводит поле, молоко
     лечит, валерьяна усыпляет, кластер дробится; пулемёт вместо взрыва
     стреляет очередью в случайном направлении. Вызывается из столкновений
     со снарядми и из взрывов (цепная реакция). Содержимое ЕСТЬ ВСЕГДА:
     _crateWeapon кидает заново потерянный индекс (пересборка снапшота) */
  crateBoom(i) {
    const cr = this.crates[i];
    this.crates.splice(i, 1); // сначала убираем — от цепных срабатываний
    const wi = this._crateWeapon(cr);
    const w = WEAPONS[wi];
    this.spawnParticles('dirt', cr.x, cr.y, 6);
    if (w && w.burst) {
      this.sprays.push({ left: w.burst.count, t: 0, w: wi, x: cr.x, y: cr.y - 6, angle: rand(0, TAU) });
      Sfx.mgShot();
    } else if (w && w.field) {
      /* поле из ящика (мята/пузырь/чёрная дыра): owner -1 — ящик это СРЕДА,
         и взрыв в конце поля (мята 48 / чёрная дыра 36) НЕ атрибутируется
         ни одной команде (stats.dmg/kills, MVP) — та же конвенция, что у
         общей ветки ниже (impactProjectile получает owner: -1) */
      const fp = { kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, fuse: 0, owner: -1, t: 0, st: 0 };
      this.projectiles.push(fp);
      this.armField(fp, w);
    } else if (w && w.lava) { // лава из ящика: горящее пятно на месте
      const lw = w;
      this.lavas.push({ x: cr.x, y: cr.y, seed: (Math.random() * 1e9) | 0, turns: lw.drops.turns, t: 0 });
      this.spawnParticles('fire', cr.x, cr.y - 4, 6);
      Sfx.boom(0.6);
    } else if (w && w.cuke) { // огурец из ящика: ложится страшилкой на землю (owner -1 — среда, как всё содержимое ящика)
      const fp = { kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, owner: -1, t: 0, st: 2, fuse: 5, grace: 0.4 };
      const gy = this.terrain.groundY(cr.x, cr.y, 30);
      if (gy !== null) fp.y = gy - 4;
      this.projectiles.push(fp);
      this.spawnParticles('dirt', cr.x, cr.y + 4, 5);
      Sfx.bounce();
    } else if (w) {
      this.impactProjectile({ kind: w.key, w: wi, x: cr.x, y: cr.y, vx: 0, vy: 0, fuse: 0, owner: -1, t: 0, st: 0 }, null);
    }
    if (this.phase === 'supply') this.supplyEndT = this.supplyEndT > 0 ? Math.min(this.supplyEndT, 0.9) : 0.9;
  }
});
