'use strict';
/* Снаряды и взрывы — расширение Game (Game.prototype). Грузится ПОСЛЕ
   crates.js (порядок — в index.html). Граница кластера: жизнь снаряда в полёте
   (баллистика, бегуны/мины/поля/жуки, хвост кометы), разрешение попаданий
   (impactProjectile), взрывы и кратеры (explode), площадные эффекты оружия
   (лава, мыло, очереди, осы, бумеранг, снег). Передача и завершение ходов
   (passTurn/nextTurn/skipTurn/endTurnAfterMine/endTurnOnSettle), контур урона
   (damageCat/_countDeath), milkSplash/gasSplash и updatePlanes (общий с
   бомбардировщиком) остались в game.js. Тела перенесены дословно. */

Object.assign(Game.prototype, {
  /* ---------- снаряды ---------- */

  /* «хвост кометы»: быстро летящие снаряды (бомбы авиаудара, ракеты базуки,
     рыба, кластерные рыбки — и брошенная, и осколки после дробления) тянут
     по траектории затухающие светящиеся точки; режимный полёт супер-жука
     (st=2) — зелёный: жук несётся 520 px/с и маневрирует, шлейф делает
     траекторию читаемой. Падающие сгустки лавы — огненный хвост: его виден
     только бросающему (падающие сгустки по сети не едут, у наблюдателя
     массив пуст — цикл просто ничего не делает).
     Точки — чисто локальный визуал: симулятор спавнит их из физики,
     наблюдатель — из экстраполированных снапшотом позиций; каждая сторона
     рисует свой хвост, по сети ничего не едет (протокол не тронут) */
  _spawnCometTrails(dt) {
    if (this.particles.length > 380) return; // запас под частицы взрывов
    for (const p of this.projectiles) {
      const w = WEAPONS[p.w];
      /* только летящие: брошенные (st=0) и режимный полёт жука (st=2);
         лежащие мины/огурцы, поля, бегуны и пули — мимо */
      if (p.kind === 'bullet' || (p.st && !(p.st === 2 && w.bug))) continue;
      // кластерные — и родитель, и осколки: флаг small в снапшот не едет,
      // поэтому условие по оружию — хвост одинаков у обеих сторон MP;
      // метеорит «Котаклизма» тянет огненный хвост (виден обеим сторонам:
      // kind пересобирается наблюдателем из таблицы)
      const isTrail = p.kind === 'bomb' || w.bazooka || w.key === 'fish' || w.cluster || w.meteor || w.boomerang || (p.st === 2 && w.bug);
      if (!isTrail) continue;
      if (Math.hypot(p.vx, p.vy) < TRAIL_SPEED) continue;
      // вероятностный спавн без состояния: массив снарядов наблюдатель
      // пересобирает снапшотом, свой счётчик в объекте снаряда хранить нельзя
      if (Math.random() >= dt * TRAIL_RATE) continue;
      const color = p.kind === 'bomb' ? '#cdd3de' : (w.bazooka ? '#ffb054' : (w.boomerang ? '#ffcf6e' : (w.bug ? '#7fdd66' : (w.cluster ? '#4fe8c5' : (w.meteor ? '#ff9d3c' : (w.hive ? '#ffd76a' : '#9fd4ff'))))));
      this.particles.push({
        kind: 'trail', x: p.x + rand(-2, 2), y: p.y + rand(-2, 2),
        vx: p.vx * 0.1 + rand(-9, 9), vy: p.vy * 0.1 + rand(-9, 9),
        life: 0, max: rand(0.26, 0.44), size: rand(2.2, 4.2), color,
      });
    }
    for (const b of this.lavaBlobs) { // огненный хвост падающего сгустка лавы
      if (b.vy < TRAIL_SPEED) continue; // только когда сгусток реально летит
      if (Math.random() >= dt * TRAIL_RATE) continue;
      this.particles.push({
        kind: 'trail', x: b.x + rand(-3, 3), y: b.y + rand(-2, 2),
        vx: rand(-9, 9), vy: b.vy * 0.1 + rand(-9, 9),
        life: 0, max: rand(0.26, 0.44), size: rand(2.4, 4.4), color: '#ff7a33',
      });
    }
  },

  updateProjectiles(dt) {
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      const w = WEAPONS[p.w];
      p.t += dt;
      let dead = false, stop = false;

      /* мышь бежит по земле: обходит выступы, разворачивается у стен,
         взрывается от таймера или касания кота */
      if (w.runner && p.st === 1) {
        p.x += p.vx * dt;
        if (p.x < 10) { p.x = 10; p.face = 1; p.vx = 170; }          // дошёл до края — развернулся
        else if (p.x > WORLD_W - 10) { p.x = WORLD_W - 10; p.face = -1; p.vx = -170; }
        const ahead = p.x + p.face * 12;
        if (this.terrain.isSolid(ahead, p.y - 4)) {
          // ищем верх препятствия: ступенька забирается, стена — разворот
          let top = p.y - 4;
          while (top > p.y - 220 && this.terrain.isSolid(ahead, top)) top--;
          const step = top + 1;
          if (p.y - step <= 34) p.y = step - 5;             // забралась на ступеньку
          else { p.face = -p.face; p.vx = p.face * 170; }    // около-вертикальная стена — бежит назад
        }
        const gy2 = this.terrain.groundY(p.x, p.y - 4, 46);
        if (gy2 === null || gy2 - p.y > 44) p.st = 0; // свалилась с обрыва
        else p.y = gy2 - 5;
        // по дороге подбирает ящики припасов — везёт заряд хозяину
        // (жук таскает так же, как мышь); ящик-мимик детонирует бегуна
        let mimicTrap = false;
        for (let ci = this.crates.length - 1; ci >= 0; ci--) {
          const cr = this.crates[ci];
          if (cr.landed && dist(p.x, p.y, cr.x, cr.y) < 30) {
            this.crates.splice(ci, 1);
            if (cr.mimic) mimicTrap = true;
            else this.mouseTakeCrate(p, cr);
          }
        }
        let boom = false;
        for (const c of this.cats) {
          if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 10) { boom = true; break; }
        }
        p.fuse -= dt;
        if (p.fuse <= 0) boom = true;
        if (mimicTrap) {
          const nm = WEAPONS[p.w].bug ? 'супер-жук' : 'заводная мышь';
          this.toast('Ящик-мимик детонировал: ' + nm + '!');
          this.pushEvent({ k: 'mimicTrap', x: p.x | 0, y: p.y | 0, nm });
          boom = true;
        }
        if (boom) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); dead = true; }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* супер-жук в полёте: постоянная скорость по курсу, A/D поворачивают;
         взрывается о землю/воду или когда кончится фьюз (от броска) */
      if (w.bug && p.st === 2) {
        const fw = w.fly;
        let steer = 0;
        if (this.mode === 'host') steer = p.owner === 0 ? this.bugSteer : this.net.guestDir;
        else if (this.mode === 'ai') steer = p.owner === 0 ? this.bugSteer : 0;
        else steer = this.bugSteer; // hotseat: клавиши текущей стороны
        p.ang += steer * fw.turn * dt;
        p.vx = Math.cos(p.ang) * fw.speed;
        p.vy = Math.sin(p.ang) * fw.speed;
        const steps = clamp(Math.ceil(fw.speed * dt / 7), 1, 26);
        const sdt = dt / steps;
        let boom = false, oob = false, mimicTrap = false;
        for (let s = 0; s < steps && !boom && !oob; s++) {
          p.x += p.vx * sdt; p.y += p.vy * sdt;
          // летящий жук, как бегущий, подбирает ящики припасов по пути;
          // ящик-мимик детонирует жука
          for (let ci = this.crates.length - 1; ci >= 0; ci--) {
            const cr = this.crates[ci];
            if (cr.landed && dist(p.x, p.y, cr.x, cr.y) < 30) {
              this.crates.splice(ci, 1);
              if (cr.mimic) { mimicTrap = true; boom = true; } // взрыв прямо на месте касания
              else this.mouseTakeCrate(p, cr);
            }
          }
          if (this.terrain.isSolid(p.x, p.y)) boom = true;
          else if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) boom = true;
          else if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) oob = true;
        }
        p.fuse -= dt;
        if (p.fuse <= 0) boom = true;
        if (mimicTrap) {
          this.toast('Ящик-мимик детонировал: супер-жук!');
          this.pushEvent({ k: 'mimicTrap', x: p.x | 0, y: p.y | 0, nm: 'супер-жук' });
          boom = true;
        }
        if (boom) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); dead = true; }
        else if (oob) { // улетел за мир — пропал без взрыва
          this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 4);
          dead = true;
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* Динамит БЕЗ грунта под точкой установки (край обрыва/платформы):
         шашка рождается на уровне лап (st=0) и ПАДАЕТ ВЕРТИКАЛЬНО вниз
         (vx=0; гравитация базовая GRAV — само оружие не баллистическое,
         w.grav в таблице нулевой). Фитиль горит ВСЁ время падения (fuseT
         тикает — отсчёт идёт от установки, как у воткнутой шашки).
         Коснулась грунта — воткнулась (st=2, дальше тикает ветка ниже);
         в воду — утонула (всплеск без взрыва — мокрый динамит не горит,
         как все снаряды); за мир — пропала тихо. Котов и ящики игнорирует:
         падение короткое, урона касанием нет */
      if (w.dynamite && p.st === 0) {
        p.fuseT -= dt;
        if (p.fuseT <= 0) {
          /* фитиль догорел в полёте — взрыв на месте; шашку убираем из
             массива ДО взрыва (защита от цепей, как у ящиков) */
          this.projectiles.splice(i, 1);
          this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
          continue;
        }
        const steps = clamp(Math.ceil((Math.abs(p.vy) + GRAV * dt) * dt / 7), 1, 26);
        const sdt = dt / steps;
        let landed = false, splashed = false;
        for (let s = 0; s < steps && !landed && !splashed; s++) {
          p.vy += GRAV * sdt;
          p.y += p.vy * sdt;
          if (this.terrain.isSolid(p.x, p.y)) { landed = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splashed = true; break; }
        }
        if (landed) {
          p.st = 2; p.vy = 0;
          // привязка к поверхности — как в dynamiteSpot (центр на 7 px выше грунта)
          const gy = this.terrain.groundY(p.x, p.y - 16, 40);
          if (gy !== null) p.y = gy - 7;
          this.spawnParticles('dirt', p.x, p.y + 6, 5);
          Sfx.bounce(); // шашка воткнулась
        } else if (splashed) {
          this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
          Sfx.splash();
          this.pushEvent({ k: 'splash', x: p.x | 0 });
          this.projectiles.splice(i, 1);
        } else if (p.y > WORLD_H + 80) {
          this.projectiles.splice(i, 1); // упала за мир — пропала тихо
        }
        continue;
      }

      /* Динамит горит: отсчёт fuseT (цифры в десятых над шашкой — поле едет
         снапшотом, наблюдатель видит те же цифры), фитиль шипит и сгорает
         (визуал — render.drawDynamite); на нуле — ВЗРЫВ. Шашка держит ход
         (живой снаряд — в исключениях _liveShots её нет), чужой взрыв рядом
         детонирует её досрочно (цепная в explode). Волной НЕ откидывается
         (воткнута в землю) и не стареет в passTurn — взрывается всегда своим
         таймером */
      if (w.dynamite && p.st === 2) {
        p.fuseT -= dt;
        if (p.fuseT <= 0) {
          /* шашку убираем из массива ДО взрыва (защита от цепей — как у ящиков
             в explode): иначе цепная петля внутри explode найдёт ту же шашку
             и детонирует её второй раз */
          this.projectiles.splice(i, 1);
          this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
        }
        continue;
      }

      /* мина лежит и ждёт ЛЮБОГО кота рядом; вошедший в зону заводит
         замедлитель: случайный отсчёт MINE_FUSE_MIN..MAX секунд (пиканье +
         обратный отсчёт в десятых над миной), затем взрыв. Ход завершается
         ТОЛЬКО если взрыв задел активного кота — успел убежать целым, ход жив */
      if (w.mine && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        if (p.fuseT > 0) {
          p.fuseT -= dt;
          if (p.fuseT <= 0) {
            const act = this.activeCat();
            const hp0 = act ? act.hp : -1;
            this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
            dead = true;
            const act2 = this.activeCat();
            if (act2 && (act2.hp < hp0 || !act2.alive)) this.endTurnAfterMine();
          }
        } else if (!(p.grace > 0)) {
          /* !> вместо <=: grace в снапшоты НЕ едет — у мины, прилетевшей
             снапшотом, поля нет, и undefined <= 0 — false (мина была бы
             бездейственна на машине-получателе весь ход). Нет grace — значит,
             он истёк: передозащита коротка (0.4 с) и спасает бросившего
             только на его же машине — там grace и так на месте */
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.triggerR) { p.fuseT = rand(MINE_FUSE_MIN, MINE_FUSE_MAX); break; }
          }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* огурец лежит и пугает ЛЮБОГО кота в зоне: кот убегает в панике,
         огурец исчезает (fuse здесь же живёт как счётчик оставшихся ходов) */
      if (w.cuke && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        else {
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.zone) { this.scareCat(c, p, w); dead = true; break; }
          }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* пружина лежит и подбрасывает ЛЮБОГО кота, наступившего в зону:
         все коты зоны летят вверх и в сторону от центра, пружина исчезает
         (fuse здесь же живёт как счётчик оставшихся ходов — стареет
         в passTurn, как у огурца) */
      if (w.spring && p.st === 2) {
        if (p.grace > 0) p.grace -= dt;
        else {
          let hit = false;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < w.triggerR) { hit = true; break; }
          }
          if (hit) { this.triggerSpringAt(p.x, p.y, w); dead = true; }
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* поле: мятный шарик тянет, пузырь распихивает, чёрная дыра засасывает */
      if (w.field && p.st === 3) {
        for (const c of this.cats) {
          if (!c.alive) continue;
          const d = dist(p.x, p.y, c.x, c.y);
          if (d > w.fieldR) continue;
          const k = 1 - (d / w.fieldR) * 0.5;
          if (w.field === 'pull' || w.field === 'suck') {
            const a = Math.atan2(p.y - c.y, p.x - c.x);
            const s = w.field === 'suck' ? 2300 : 1500;
            c.vx += Math.cos(a) * s * k * dt;
            c.vy += Math.sin(a) * s * k * dt * (w.field === 'suck' ? 0.8 : 1);
            if (d > 26) c.onGround = false;
            // вихрь: с кота, которого тянет, слетаются фиолетовые искры
            if (w.field === 'suck' && Math.random() < dt * 12) {
              this.particles.push({
                kind: 'spark', x: c.x + rand(-8, 8), y: c.y + rand(-8, 8),
                vx: Math.cos(a) * rand(140, 300), vy: Math.sin(a) * rand(140, 300),
                life: 0, max: rand(0.2, 0.4), size: rand(1.5, 3),
                color: pick(['#b78cff', '#8a5cf0', '#e0ccff']),
              });
            }
          } else {
            /* пузырь: радиально расталкивает котов от центра, без урона.
               При активации — ударный импульс (вчеловечески: трение и
               лерп управления гасят одну лишь силу, кот «прилипает» к
               земле), дальше поле до распирает слабым толчком. В самом
               центре угол берём случайный */
            if (!p.kicked) {
              p.kicked = true;
              for (const c2 of this.cats) {
                if (!c2.alive) continue;
                const d2 = dist(p.x, p.y, c2.x, c2.y);
                if (d2 > w.fieldR) continue;
                const k2 = 1 - (d2 / w.fieldR) * 0.5;
                const a2 = d2 < 1 ? rand(TAU) : Math.atan2(c2.y - p.y, c2.x - p.x);
                c2.vx += Math.cos(a2) * 420 * k2;
                c2.vy += Math.sin(a2) * 300 * k2 - 240 * k2;
                c2.onGround = false;
              }
            }
            const a = d < 1 ? rand(TAU) : Math.atan2(c.y - p.y, c.x - p.x);
            c.vx += Math.cos(a) * 1400 * k * dt;
            c.vy += Math.sin(a) * 900 * k * dt - 130 * k * dt;
            if (d > 20) c.onGround = false;
          }
        }
        /* чёрная дыра тащит к центру и ящики припасов (считает только
           симулятор; гостю позиции едут снапшотом) */
        if (w.field === 'suck') {
          for (const cr of this.crates) {
            if (!cr.landed) continue;
            const d = dist(p.x, p.y, cr.x, cr.y);
            if (d > w.fieldR || d < 24) continue;
            const a = Math.atan2(p.y - cr.y, p.x - cr.x);
            cr.x += Math.cos(a) * 70 * dt;
            cr.y += Math.sin(a) * 70 * dt;
            cr.tx = cr.x; cr.ty = cr.y;
          }
        }
        if (((this.time * 20) | 0) % 3 === 0) this.spawnParticles('puff', p.x + rand(-24, 24), p.y + rand(-24, 24), 1);
        p.fuse -= dt;
        if (p.fuse <= 0) {
          Sfx.holeHum(false);
          if (w.dmg > 0) this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx);
          else { this.spawnParticles('puff', p.x, p.y, 12); Sfx.splash(); }
          dead = true;
        }
        if (dead) this.projectiles.splice(i, 1);
        continue;
      }

      /* оса из «Осиного гнезда» (st=4): самонаведение на ближайшего живого
         врага с ограниченной скоростью поворота — укрытия, стены и манёвр
         работают против осы; жалит при касании (урон + яд) и гибнет; о грунт
         врезается без взрыва, в воде тонет, по истечении жизни (fuse)
         рассыпается. Стадии снаряда: 0 — летит гнездо, 4 — оса. Наблюдатель
         различает осу по st в снапшоте (kind у обеих — тот же 'nest') */
      if (w.hive && p.st === 4) {
        const hv = w.hive;
        p.fuse -= dt;
        // цель — ближайший живой враг (owner -1 — ящик: любой живой кот)
        let tgt = null, bd = Infinity;
        for (const c of this.cats) {
          if (!c.alive || c.team === p.owner) continue;
          const d2 = dist(p.x, p.y, c.x, c.y);
          if (d2 < bd) { bd = d2; tgt = c; }
        }
        let ang = Math.atan2(p.vy || 0, p.vx || 1);
        if (tgt) {
          let da = Math.atan2(tgt.y - p.y, tgt.x - p.x) - ang;
          while (da > Math.PI) da -= TAU;
          while (da < -Math.PI) da += TAU;
          const mt = hv.turn * dt; // ограниченный поворот: цель обвести можно
          ang += clamp(da, -mt, mt);
        }
        p.vx = Math.cos(ang) * hv.speed;
        p.vy = Math.sin(ang) * hv.speed;
        const steps = clamp(Math.ceil(hv.speed * dt / 7), 1, 26);
        const sdt = dt / steps;
        let splashed = false;
        for (let s = 0; s < steps && !dead; s++) {
          p.x += p.vx * sdt; p.y += p.vy * sdt;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 5) {
              /* жало: урон с авторством на стрелявшего и его кота + яд
                 (обновляет длительность и авторство, если уже отравлен)
                 + лёгкий толчок по направлению полёта осы */
              this.damageCat(c, hv.dmg, p.owner, 'poison', p.ownerIdx);
              if (c.alive) {
                c.poisonT = Math.max(c.poisonT, hv.poisonT);
                c.poisonTick = 0;
                c.poisonBy = p.owner; c.poisonByIdx = p.ownerIdx;
                c.poisonIvl = hv.poisonTick; c.poisonDmg = hv.poisonDmg;
                const ka = Math.atan2(p.vy, p.vx);
                c.vx += Math.cos(ka) * 110;
                c.vy += Math.sin(ka) * 50 - 30;
              }
              dead = true; break;
            }
          }
          if (dead) break;
          if (this.terrain.isSolid(p.x, p.y)) { dead = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splashed = true; dead = true; break; }
        }
        if (dead || p.fuse <= 0 || p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) {
          if (splashed) { // утонула: всплеск виден обеим сторонам (как у снарядов)
            this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
            Sfx.splash();
            this.pushEvent({ k: 'splash', x: p.x | 0 });
          } else {
            this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 3);
          }
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      /* РЫБНЫЙ БОМЕРАНГ (st=0 — всё время полёта): плечо «туда» — обычная
         баллистика (ветер/гравитация из таблицы — подсказка прицела точна),
         в апогее (vy >= 0, но не раньше 0.25 с) разворачивается: плечо
         «обратно» — самонаведение на бросающего без гравитации (ускорение
         pull, скорость не выше speed). Попадание в кота — урон + откидка
         (boomerangHit: БЕЗ взрыва и кратера); о грунт — puff; в воду —
         всплеск; до лап бросающего — ЛОВЛЯ («Поймал!», бросивший цел:
         catchR больше хитбокса c.r + 8, и проверка ловли идёт раньше).
         Флаг фазы p.ret — локальный симулятора: после пересборки снапшотом
         (передача жетона/сторож хоста) фаза восстанавливается тем же
         условием, так что бумеранг развернётся и на машине-получателе.
         Ящики припасов игнорирует (как осы): бумеранг — не взрывчка */
      if (w.boomerang && p.st === 0) {
        const bw = w.boomerang;
        const th = this.catAt(p.owner, p.ownerIdx); // бросающий = цель обратного плеча
        if (!p.ret && p.t > 0.25 && p.vy >= 0) p.ret = true;
        const bsteps = clamp(Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7), 1, 26);
        const bdt = dt / bsteps;
        let gone = false, splash = false, caught = false, hitCat = false;
        for (let s = 0; s < bsteps && !gone; s++) {
          if (p.ret && th && th.alive) {
            // обратное плечо: доводим бросившего с ограниченной скоростью
            const d = dist(p.x, p.y, th.x, th.y);
            if (d < bw.catchR) { caught = true; break; }
            const a = Math.atan2(th.y - p.y, th.x - p.x);
            p.vx += Math.cos(a) * bw.pull * bdt;
            p.vy += Math.sin(a) * bw.pull * bdt;
            const sp = Math.hypot(p.vx, p.vy);
            if (sp > bw.speed) { p.vx *= bw.speed / sp; p.vy *= bw.speed / sp; }
          } else if (!p.ret) {
            // плечо «туда»: обычная баллистика (ветер + гравитация)
            p.vx += this.wind * 30 * w.wind * bdt;
            p.vy += GRAV * w.grav * bdt;
          }
          // else: бросающего уже нет — бумеранг летит прямо (сил нет)
          p.x += p.vx * bdt;
          p.y += p.vy * bdt;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 8) {
              this.boomerangHit(c, p, w);
              gone = true; hitCat = true;
              break;
            }
          }
          if (gone) break;
          if (this.terrain.isSolid(p.x, p.y)) { gone = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splash = true; gone = true; break; }
        }
        if (caught) {
          // пойман в лапы: puff, «Поймал!» и мягкий хлоп — бросивший цел
          this.spawnParticles('puff', p.x, p.y, 5);
          if (th) this.addFloater(th.x, th.y - 40, 'Поймал!', '#ffd76e');
          Sfx.boomerangCatch();
          this.pushEvent({ k: 'boomerang', x: p.x | 0, y: p.y | 0, team: p.owner, idx: p.ownerIdx });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (splash) {
          this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
          Sfx.splash();
          this.pushEvent({ k: 'splash', x: p.x | 0 });
          this.projectiles.splice(i, 1);
          continue;
        }
        // врезался в грунт (не в кота) — облачко пыли; за мир/по лимиту — тихо
        if (gone && !hitCat && p.x > -60 && p.x < WORLD_W + 60 && p.y > -260 && p.y < WORLD_H + 60) {
          this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 3);
        }
        if (gone || p.t > bw.life || p.x < -500 || p.x > WORLD_W + 500 || p.y > WORLD_H + 300 || p.y < -260) {
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      /* СНЕЖНЫЙ КОМ (st=0 — всё время живой снаряд): летит баллистикой
         (ветер/гравитация из таблицы — подсказка прицела точна), коснувшись
         земли — КАТИТСЯ: следует рельефу, с горы разгоняется (ускорение от
         перепада высот), на равнине тормозит трением, с обрыва срывается и
         снова летит. Чем дольше живёт (fuse тикает с броска), тем БОЛЬШЕ ком
         (snowRadius — из fuse: размер одинаков у обеих сторон MP без новых
         полей). Стена распыляет ком, в воду тает (всплеск), остановился —
         осыпается, fuse = 0 — тает («Растаял…»). Кот на пути — «шлепок»
         (snowHit: урон и откидка по размеру, БЕЗ взрыва и кратера); ком не
         разбирает — бьёт и своих. Ящики припасов игнорирует (как осы/
         бумеранг): ком — не взрывчка. Флаг катания p.rollT — локальный
         симулятора: после пересборки снапшотом (жетон/сторож хоста) ком
         лежит на земле, и проверка касания в подшаге сновакатывает его за
         один подшаг (размер от fuse не теряется) */
      if (w.snow && p.st === 0) {
        const sn = w.snow;
        p.fuse -= dt;
        if (p.rollT > 0) p.rollT += dt;
        const melted = p.fuse <= 0; // истёк срок — тает на месте (не катается)
        let r = snowRadius(p, sn);
        const ssteps = clamp(Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7), 1, 26);
        const sdt = dt / ssteps;
        let gone = false, splashed = false, hitC = null, oob = false;
        for (let s = 0; s < ssteps && !gone && !melted; s++) {
          r = snowRadius(p, sn);
          if (p.rollT > 0) {
            /* катание: ускорение с уклона + трение; бугор — заезжает,
               стена — распыляется. Уклон: перепад высот впереди/позади;
               знак с учётом направления (dir), иначе на левом склоне
               ком тормозил бы «в горку» */
            const dir = p.vx >= 0 ? 1 : -1;
            const gb = this.terrain.groundY(p.x - dir * 10, p.y - r - 14, 64);
            const ga = this.terrain.groundY(p.x + dir * 10, p.y - r - 14, 64);
            if (gb !== null && ga !== null) p.vx += ((ga - gb) / 20) * sn.acc * sdt * dir;
            const fr = sn.fric * sdt;
            if (Math.abs(p.vx) <= fr) p.vx = 0; else p.vx -= Math.sign(p.vx) * fr;
            if (p.vx > sn.max) p.vx = sn.max; else if (p.vx < -sn.max) p.vx = -sn.max;
            // стена впереди: невысокий бугор ком перекатывает, высокую стену — нет
            const ahead = p.x + dir * (r + 3);
            if (this.terrain.isSolid(ahead, p.y - 3)) {
              let top = p.y - 3;
              while (top > p.y - 3 - 220 && this.terrain.isSolid(ahead, top)) top--;
              const rise = (p.y - 3) - (top + 1);
              if (rise <= r + 12) p.y = top + 1 - r;  // заехал на бугор
              else { gone = true; break; }             // стена — ХЛОП!
            }
            p.x += p.vx * sdt;
            p.vy = 0;
            // прижать к земле или сорваться с обрыва
            const gy = this.terrain.groundY(p.x, p.y - r - 26, 96);
            if (gy === null || gy - p.y > 48) p.rollT = 0; // обрыв — снова летит
            else p.y = gy - r;
          } else {
            /* полёт: гравитация + ветер (общая баллистика) */
            p.vx += this.wind * 30 * w.wind * sdt;
            p.vy += GRAV * w.grav * sdt;
            p.x += p.vx * sdt;
            p.y += p.vy * sdt;
            if (this.terrain.isSolid(p.x, p.y)) { gone = true; break; } // врезался в стену
            if (this.terrain.isSolid(p.x, p.y + r * 0.7)) {
              // коснулся земли — покатился
              p.rollT = 0.001;
              const gy = this.terrain.groundY(p.x, p.y - r - 26, 96);
              if (gy !== null) p.y = gy - r;
              this.spawnParticles('puff', p.x, p.y + r * 0.5, 3, SNOW_FX);
              Sfx.bounce();
            }
          }
          // кот на пути — «шлепок» (и в полёте, и в катении)
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + r * 0.8) { hitC = c; break; }
          }
          if (hitC) break;
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { splashed = true; break; }
          if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) { oob = true; break; }
        }
        // раскатался и остановился — осыпается (не сразу: маленький люфт 0.35 с)
        if (!gone && !melted && p.rollT > 0.35 && Math.abs(p.vx) < 20) gone = true;
        const cx = clamp(p.x, 0, WORLD_W), cy = clamp(p.y, 0, WORLD_H);
        // попадание в кота ПЕРВЫМ: тающий ком (fuse ≤ 0 в этом же кадре)
        // всё равно шлёпнуть успевает — clamp в snowHit даст полный урон
        if (hitC) { this.snowHit(hitC, p, w); this.projectiles.splice(i, 1); continue; }
        if (melted) { // растаял: снежный пух, «Растаял…» и мягкий «пх»
          this.spawnParticles('puff', cx, cy, 6, SNOW_FX);
          this.addFloater(cx, cy - 26, 'Растаял…', '#cfe6ff');
          Sfx.snowSplat();
          this.pushEvent({ k: 'splat', x: cx | 0, y: cy | 0, r: Math.round(sn.r1), melt: 1 });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (splashed) { // в океане растаял без следа: всплеск виден обеим сторонам
          this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
          Sfx.splash();
          this.pushEvent({ k: 'splash', x: p.x | 0 });
          this.projectiles.splice(i, 1);
          continue;
        }
        if (oob) { this.projectiles.splice(i, 1); continue; } // улетел за мир — тихо
        if (gone) { // распылился о стену/остановился: белый пух и тихий «пх»
          this.spawnParticles('puff', cx, cy, 6, SNOW_FX);
          Sfx.snowSplat();
          this.pushEvent({ k: 'splat', x: cx | 0, y: cy | 0, r: Math.round(r) });
          this.projectiles.splice(i, 1);
          continue;
        }
        continue; // ещё катится/летит — ждём следующего кадра
      }

      /* ОГНЕМЁТ: пиксель огненной струи (st = 0 всё время — живой снаряд:
         ход и камеру держит общий код, наблюдатель экстраполирует общим
         кодом st=0). Летит КОРОТКО: струя тормозится (drag) и тяжелеет
         (grav) — дальность задаёт именно это, а не «слабая пушка»; по
         истечении fuse или когда скорость упала ниже minSpeed («догорел») —
         пиксель гаснет. Касание кота — ожог (flameBurn: урон с авторством,
         куладун на кота); касание грунта — земля ВСПЫХИВАЕТ (flameIgnite:
         горит burn ходов подобно лаве); в воде шипит и гаснет без следа.
         Взрыва и кратера НЕТ (radius/dmg у оружия нулевые) */
      if (w.flame && p.st === 0) {
        const fc = w.flame;
        p.fuse -= dt;
        const fsteps = clamp(Math.ceil(Math.hypot(p.vx, p.vy) * dt / 7), 1, 26);
        const fdt = dt / fsteps;
        let fLand = false, fSplash = false, fCat = null, fOut = false;
        for (let s = 0; s < fsteps; s++) {
          p.vx -= p.vx * fc.drag * fdt;
          p.vy -= p.vy * fc.drag * fdt;
          p.vy += GRAV * (fc.grav === undefined ? 1 : fc.grav) * fdt;
          p.x += p.vx * fdt;
          p.y += p.vy * fdt;
          for (const c of this.cats) {
            if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 6) { fCat = c; break; }
          }
          if (fCat) break;
          // грунт под пикселем (и на пару px ниже — иначе скользил по кромке)
          if (this.terrain.isSolid(p.x, p.y) || this.terrain.isSolid(p.x, p.y + 3)) { fLand = true; break; }
          if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) { fSplash = true; break; }
          if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) { fOut = true; break; }
        }
        if (fCat) { // обжёг кота — пиксель сгорел на нём
          this.flameBurn(fCat, p, w);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (fLand) { // долетел до земли — поджёг её
          this.flameIgnite(p.x, p.y, w, p.owner, p.ownerIdx);
          this.projectiles.splice(i, 1);
          continue;
        }
        if (fSplash) { // в воде зашипел и погас (море огонь не берёт)
          this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), OCEAN_Y, 2);
          this.projectiles.splice(i, 1);
          continue;
        }
        // догорел в воздухе (fuse кончился или скорость упала) или улетел за мир
        if (fOut || p.fuse <= 0 || Math.hypot(p.vx, p.vy) < (fc.minSpeed || 60)) {
          if (!fOut && p.x > -60 && p.x < WORLD_W + 60 && p.y > -260 && p.y < WORLD_H + 60) {
            this.spawnParticles('fire', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 1, LAVA_FIRE);
          }
          this.projectiles.splice(i, 1);
        }
        continue;
      }

      /* пуля пулемёта и дробь двустволки — тот же kind 'bullet'. Резиновая
         пуля травмата использует тот же kind, но отдельный подшаговый путь:
         она не косит землю и должна честно встречать ящики и воду. */
      if (p.kind === 'bullet') {
        if (w.traumat) {
          if (this.updateRubberBullet(p, w, dt)) this.projectiles.splice(i, 1);
          continue;
        }
        const bc = w.burst || w.shotgun;
        if (p.life === undefined) p.life = bc.life || (w.shotgun ? 0.55 : 0.8);
        p.vy += GRAV * bc.grav * dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.life -= dt;
        let hit = p.life <= 0;
        for (const c of this.cats) {
          if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 3) {
            this.damageCat(c, bc.dmg, p.owner, undefined, p.ownerIdx);
            c.vx += Math.sign(p.vx) * 130; c.vy -= 50;
            hit = true; break;
          }
        }
        if (!hit && this.terrain.isSolid(p.x, p.y)) {
          const fl = this.terrain.explode(p.x, p.y, 7);   // пули понемногу косят землю
          this._floodFx(fl, p.x, p.y);
          this.net.pendingOps.push([p.x | 0, p.y | 0, 7, 1]);
          this.spawnParticles('dirt', p.x, p.y, 3);
          hit = true;
        }
        if (hit) this.projectiles.splice(i, 1);
        continue;
      }

      /* общий фьюз (клубок) */
      if (w.fuse > 0 && p.fuse > 0) {
        p.fuse -= dt;
        if (p.fuse <= 0) { this.explode(p.x, p.y, w, undefined, p.owner, p.ownerIdx); this.projectiles.splice(i, 1); continue; }
      }

      /* передержка осколков кластерной рыбки (CLUSTER_GRACE): тикает только
         у баллистики (все st-ветки выше делают continue); у снарядов без
         grace поля нет — undefined > 0 false, поведение не меняется */
      if (p.grace > 0) p.grace -= dt;
      const canHitCat = !(p.grace > 0);

      const speed = Math.hypot(p.vx, p.vy);
      const steps = clamp(Math.ceil(speed * dt / 7), 1, 26);
      const sdt = dt / steps;
      for (let s = 0; s < steps && !dead && !stop; s++) {
        const isBomb = p.kind === 'bomb'; // бомбы падают, даже если у «оружия» grav=0
        p.vx += this.wind * 30 * (isBomb ? 0.3 : w.wind) * sdt;
        p.vy += GRAV * (isBomb ? 1 : w.grav) * sdt;
        const nx = p.x + p.vx * sdt;
        const ny = p.y + p.vy * sdt;
        // попадание в кота (осколок кластера в передержке — проходит сквозь
        // кота: иначе он детонирует об него в первый же кадр после дробления)
        for (const c of this.cats) {
          if (canHitCat && c.alive && dist(nx, ny, c.x, c.y) < c.r + 8) {
            if (w.field && !p.st) { this.armField(p, w); stop = true; }
            else if (w.cuke) { this.scareCat(c, p, w); dead = true; } // кот снёс огурец в полёте — тот же испуг
            else {
              /* прямое попадание: центр взрыва САНАП в центр кота. Иначе он
                 остаётся на хитбоксе и притом на прежней позиции подшага
                 (до обновления p.x/p.y) — на ~c.r+8..+7 px от центра, и с
                 резким falloff «прямое» попадание считалось бы как t≈0.4
                 (базука: 19 вместо 50) */
              p.x = c.x; p.y = c.y;
              this.impactProjectile(p, c);
              dead = true;
            }
            break;
          }
        }
        if (dead || stop) break;
        // ящик припасов: прямое попадание детонирует содержимое
        let crateHit = -1;
        for (let ci = 0; ci < this.crates.length; ci++) {
          if (dist(nx, ny, this.crates[ci].x, this.crates[ci].y) < 26) { crateHit = ci; break; }
        }
        if (crateHit >= 0) { this.crateBoom(crateHit); dead = true; break; }
        if (w.bounce > 0) {
          let bounced = false;
          if (this.terrain.isSolid(nx, p.y)) { p.x = nx; p.vx = -p.vx * w.bounce; p.vy *= 0.92; bounced = true; }
          else p.x = nx;
          if (this.terrain.isSolid(p.x, ny)) {
            p.y = ny; p.vy = -p.vy * w.bounce; p.vx *= 0.92;
            if (Math.abs(p.vy) < 80) p.vy = 0;
            bounced = true;
          } else p.y = ny;
          if (bounced && speed > 120) { Sfx.bounce(); this.spawnParticles('puff', p.x, p.y, 2); }
          if (p.vy === 0 && this.terrain.isSolid(p.x, p.y + 8)) p.vx *= Math.max(0, 1 - 2.2 * sdt);
          // отскакал(а) пару раз и затихло — мина (огурец или пружина) ложится на землю
          if ((w.mine || w.cuke || w.spring) && !p.st && p.vy === 0 && this.terrain.isSolid(p.x, p.y + 8) && Math.abs(p.vx) < 150) {
            this.armMine(p, w); stop = true;
          }
        } else {
          const hitGround = this.terrain.isSolid(nx, ny) || this.terrain.isSolid(nx, p.y) || this.terrain.isSolid(p.x, ny);
          if (hitGround) {
            if (w.runner && !p.st) { this.armRunner(p, w); stop = true; }
            else if (w.field && !p.st) { this.armField(p, w); stop = true; }
            else { this.impactProjectile(p, null); dead = true; }
          } else { p.x = nx; p.y = ny; }
        }
      }
      if (dead) { this.projectiles.splice(i, 1); continue; }
      // хлюп в океан: снаряд гибнет в воде (без взрыва) — море голодное
      if (p.y > OCEAN_Y + 6 && !stop && this._inWater(p.x, p.y)) {
        this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
        Sfx.splash();
        this.pushEvent({ k: 'splash', x: p.x | 0 });
        this.projectiles.splice(i, 1);
        continue;
      }
      if (p.y > WORLD_H + 300 || p.x < -500 || p.x > WORLD_W + 500 || p.t > 14) {
        this.projectiles.splice(i, 1);
      }
    }
    // лежащая мина не держит ход: передача после затихания её отскоков;
    // самолёт-развозка тоже не держит — он летит поперёк карты независимо от хода
    const liveShots = this._liveShots();
    /* ход держат только самолёты, которым ещё ЕСТЬ что сбрасывать: опустошённый
       бомбардировщик ход не держит — он улетит сам и исчезнет вне вида камеры
       (общая ветка удаления в updatePlanes); падающие сгустки лавы — НЕ снаряды
       (в _liveShots не попадают), их считают отдельно — раньше их держал сам
       самолёт, пока не улетит за карту */
    const busyPlanes = this.planes.some(pl => pl.kind !== 'supply' && pl.done < pl.drops.length);
    /* коты в полёте держат ход ТАК ЖЕ, как снаряды: взрыв подбрасывает кота
       высоко — если отдать ход по затиханию снарядов, пока кот ещё летит,
       ход уйдёт противнику «в воздух»: его активный кот падает и разбивается
       ещё до первого действия, а ход считается завершённым, хотя противник
       ничего не сделал. Ход завершён лишь когда завершилась физика — все
       коты приземлились (settle крутится только у симулятора, где onGround
       точен; наблюдателю фаза и ход приедут снапшотом) */
    if (this.phase === 'flight' && !liveShots && this.lavaBlobs.length === 0 &&
        this.sprays.length === 0 && !busyPlanes && this.pendingOver < 0 && !this.zapPending &&
        this._airCats().length === 0) {
      // всё затихло: камера замирает СРАЗУ на месте последнего удара
      // (иначе в окне settle она уезжала бы к коту); ход завершается, когда
      // всё затихло (0.85 с) И истёк «отход», открытый выстрелом (для
      // безвыстрельных путей — балка/мина/спящий — retreatT и так 0)
      this.camFree = true;
      this.waitT += dt;
      if (this.waitT > 0.85 && this.retreatT <= 0) this.passTurn();
    } else if (this.holdT > 0) {
      this.holdT = 0; // обстановка поменялась — камеру не морозим
    }
  },

  /* мышь приземлилась — заводится и бежит */
  armRunner(p, w) {
    p.st = 1;
    p.face = p.vx >= 0 ? 1 : -1;
    p.vx = p.face * 170; p.vy = 0;
    const gy = this.terrain.groundY(p.x, p.y, 30);
    if (gy !== null) p.y = gy - 5;
    // фьюз заводится один раз — при первом приземлении; если мышь сорвалась
    // с обрыва (st=0) и приземлилась снова, отсчёт НЕ сбрасывается (баг:
    // при сильных прыжках по рельефу таймер скакал обратно на w.fuse)
    if (!w.bug && !p.armed) { p.fuse = w.fuse; p.armed = true; }
    this.spawnParticles('puff', p.x, p.y, 3);
    Sfx.bounce();
  },

  /* супер-жук в полёте (для поворота A/D) */
  bugFlying() {
    return this.projectiles.some(p => WEAPONS[p.w].bug && p.st === 2);
  },

  /* управляющий бегущий жук для «второго клика» (фаза полёта снаряда) */
  bugRunner() {
    if (this.state !== 'playing' || this.phase !== 'flight') return null;
    const team = this.mode === 'guest' ? 1 : this.mode === 'host' ? 0 : this.turnTeam;
    return this.projectiles.find(p => WEAPONS[p.w].bug && p.st === 1 && p.owner === team) || null;
  },

  /* второй клик: жук взлетает — постоянная скорость под лёгким вверх
     углом; фьюз от броска продолжает тикать (20 с на всё дело) */
  launchBug(p) {
    const w = WEAPONS[p.w];
    p.st = 2;
    p.ang = p.face >= 0 ? -0.42 : Math.PI + 0.42;
    p.vx = Math.cos(p.ang) * w.fly.speed;
    p.vy = Math.sin(p.ang) * w.fly.speed;
    /* пока жук летит, управление ПОЛНОСТЬЮ жука: окно «отхода» закрыто —
       кот не ходит (canMoveLocal/applyCatControl), а камера-ветка отхода
       updateCamera не перехватывает его у жука (колбасило между котом и
       жуком: кот бежит — камера на коте, отпустил — на жуке) */
    this.retreatT = 0;
    this.spawnParticles('puff', p.x, p.y, 4);
    Sfx.fanfare(); // «ту-ту-ДУ!» — взлёт жука торжественный (наблюдатель слышит из события bugFly)
    this.toast('Супер-жук в полёте — поворот A/D или ◀▶');
    this.pushEvent({ k: 'bugFly' });
  },

  /* летящий «Флак» для повторного клика: только свой снаряд и только в фазе
     полёта. В guest без жетона запрос нужен и наблюдателю — он отправит хосту
     fallback, поэтому здесь нет гейта isSim(), а есть гейт локальной команды */
  flakRunner() {
    if (this.state !== 'playing' || this.phase !== 'flight') return null;
    const team = this.localTeam();
    if (this.turnTeam !== team) return null;
    return this.projectiles.find(p => {
      const w = WEAPONS[p.w];
      return w && w.flak && p.st === 0 && p.owner === team;
    }) || null;
  },

  /* повторный клик по «Флаку» в полёте: снаряд исчезает и вместо обычного
     взрыва рождается ДВОЙНОЙ веер дроби двустволки. Пули берут индекс и конфиг
     двустволки — урон, жизнь/дальность, гравитация и толчок касанием поэтому
     совпадают с одним её выстрелом по определению. Разлёт в 1,5 раза шире,
     центр веера — строго вниз; автоприцеливание по котам отключено.
     Наблюдатель не симулирует: пули приедут снапшотом, а звук/вспышка — событием */
  detonateFlak(p) {
    if (!this.isSim() || this.state !== 'playing' || this.phase !== 'flight' || !p) return false;
    const w = WEAPONS[p.w];
    if (!w || !w.flak || p.st !== 0 || p.owner !== this.turnTeam) return false;
    const at = this.projectiles.indexOf(p);
    const sgWi = WEAPONS.findIndex(q => q.shotgun);
    if (at < 0 || sgWi < 0) return false;
    const sg = WEAPONS[sgWi], sc = sg.shotgun;
    // Никакого автоприцеливания: веер всегда центрирован строго вниз.
    const baseAng = Math.PI / 2;
    const n = (sc.pellets || 8) * 2;
    const spread = (sc.spread || 0.11) * 1.5;
    this.projectiles.splice(at, 1);
    for (let i = 0; i < n; i++) {
      const sa = baseAng + (n > 1 ? (i / (n - 1) - 0.5) * 2 * spread : 0) + rand(-0.02, 0.02);
      const sp = sg.maxV * rand(0.94, 1.06);
      this.projectiles.push({
        kind: 'bullet', w: sgWi,
        x: p.x, y: p.y,
        vx: Math.cos(sa) * sp, vy: Math.sin(sa) * sp,
        fuse: 0, owner: p.owner, ownerIdx: p.ownerIdx, t: 0, st: 0,
        life: sc.life || 0.55,
      });
    }
    this.spawnExplosionFx(p.x, p.y, 18);
    Sfx.bang();
    this.pushEvent({ k: 'flak', x: p.x | 0, y: p.y | 0 });
    return true;
  },

  /* мина вонзилась в землю */
  armMine(p, w) {
    p.st = 2;
    p.vx = 0; p.vy = 0;
    const gy = this.terrain.groundY(p.x, p.y, 30);
    if (gy !== null) p.y = gy - 4;
    p.fuse = 0;
    p.t = 0; // счётчик жизни начинается заново: старая мина не исчезнет после откидывания
    p.fuseT = 0; // откинутая/заново легшая мина теряет заведённый замедлитель: нужен новый триггер
    p.grace = 0.4; // передозащита: не взрывается в ту же миллисекунду, как лёг
    if (w.cuke) p.fuse = 5; // огурец: fuse — счётчик оставшихся ходов (5)
    if (w.spring) p.fuse = 4; // пружина: fuse — счётчик оставшихся ходов (4)
    this.spawnParticles('dirt', p.x, p.y + 4, 5);
    Sfx.bounce();
  },

  /* падающие кучки лавы: до касания — свободное падение с подшагами;
     пиксель на земле — «горит» (пятно, оседает слоем после ходов),
     пиксель в воде — сразу слой земли */
  updateLavaBlobs(dt) {
    for (let i = this.lavaBlobs.length - 1; i >= 0; i--) {
      const b = this.lavaBlobs[i];
      const steps = clamp(Math.ceil(Math.abs(b.vy) * dt / 7), 1, 26);
      const sdt = dt / steps;
      let landed = false;
      for (let s = 0; s < steps && !landed; s++) {
        b.vy += GRAV * sdt;
        b.y += b.vy * sdt;
        const by = b.y + 6;
        if (this.terrain.isSolid(b.x, by) || this._inWater(b.x, by)) {
          landed = true;
          this.lavaTouch(b);
        }
      }
      if (!landed && (b.y > WORLD_H + 300 || b.x < -500 || b.x > WORLD_W + 500)) this.lavaBlobs.splice(i, 1);
    }
  },

  /* сгусток коснулся земли/воды: вода — слой сразу, суша — горящее пятно */
  lavaTouch(b) {
    const inWater = this._inWater(b.x, b.y + 6) || b.y > OCEAN_Y;
    if (inWater) {
      this.terrain.deposit(Math.round(b.x), Math.round(b.y), b.seed, true);
      this.net.pendingOps.push(['deposit', Math.round(b.x), Math.round(b.y), b.seed, 1]);
      this.spawnParticles('puff', b.x, OCEAN_Y, 6);
      Sfx.splash();
    } else {
      const lw = WEAPONS.find(x => x.lava);
      this.lavas.push({ x: b.x, y: b.y, seed: b.seed, turns: lw ? lw.drops.turns : 3, t: 0 });
      this.spawnParticles('fire', b.x, b.y - 4, 6);
      this.shake = Math.min(20, this.shake + 4);
      Sfx.boom(0.6);
    }
    const k = this.lavaBlobs.indexOf(b);
    if (k >= 0) this.lavaBlobs.splice(k, 1);
  },

  /* горящее пятно (ЛАВА или ОГОНЬ огнемёта): жжёт котов при касании (урон +
     прерывание их хода); отведённое число ходов оседает слоем земли.
     Урон/откидка/причина/имя в тосте — ПО ИСТОЧНИКУ пятна: лава берёт их из
     конфигурации лавового удара, огонь — из конфигурации огнемёта
     (burnDmg/burnKnock; в MP гость получает таблицу хоста — числа те же).
     Куладун ожога ОБЩИЙ с лавой (c.lavaCd): кот, стоящий на границе лужи и
     костра, не получает двойной «тик» */
  updateLavas(dt) {
    const burned = [];     // коты, укушенные ЛАВОЙ в этом кадре (тост «кто в огне»)
    const burnedFire = []; // то же от ОГНЯ огнемёта (тост называется иначе)
    const lw = WEAPONS.find(x => x.lava);
    const fw = WEAPONS.find(x => x.flame);
    for (const lv of this.lavas) {
      lv.t += dt;
      if (((lv.t * 20) | 0) % 6 === 0) this.spawnParticles('fire', lv.x + rand(-10, 10), lv.y - 4, 1);
      const prof = this.terrain.lavaProfile(lv.seed);
      const fire = !!lv.fire;
      const dmg = fire ? (fw ? (fw.flame.burnDmg === undefined ? 11 : fw.flame.burnDmg) : 11) : (lw ? lw.drops.dmg : 26);
      const knock = fire ? (fw ? (fw.flame.burnKnock === undefined ? 190 : fw.flame.burnKnock) : 190) : (lw && lw.drops.knock ? lw.drops.knock : 420);
      for (const c of this.cats) {
        if (!c.alive) continue;
        c.lavaCd = Math.max(0, (c.lavaCd || 0) - dt);
        if (c.lavaCd > 0) continue;
        if (Math.abs(c.x - lv.x) < prof.hw + c.r && c.y > lv.y - 20 - c.r && c.y < lv.y + 10 + c.r) {
          c.lavaCd = 0.9;
          this.damageCat(c, dmg, undefined, fire ? 'fire' : 'lava'); // причина — огонь или лава (статистика)
          /* наблюдателю тоже «кто в огне»: e.f — огонь (старый клиент флаг
             проигнорирует и подпишет «Лава» — деградация мягкая) */
          this.pushEvent({ k: 'burn', team: c.team, idx: c.idx, f: fire ? 1 : 0 });
          this.spawnParticles('fire', c.x, c.y - 8, 4, LAVA_FIRE); // искры в месте касания огня
          if (c.alive) (fire ? burnedFire : burned).push(c); // сгоревший кот не «горит» — у смерти свой сигнал (событие die)
          /* огонь ВЫБРАСЫВАЕТ кота: радиальный удар от центра + подброс — иначе
             кот стоит в огне и сгорает зря. Лава отшвыривает сильно, огонь
             огнемёта — заметно мягче (это ожог, а не взрыв метана) */
          const ang = Math.atan2(c.y - (lv.y - 6), c.x - lv.x);
          c.vx += Math.cos(ang) * knock;
          c.vy += Math.sin(ang) * knock * 0.6 - knock * 0.55;
          c.lockT = Math.max(c.lockT, 0.55);
          c.onGround = false;
          if (this.activeCat() === c) this.endTurnAfterMine(); // огонь прерывает ход
        }
      }
    }
    if (burned.length) this.toast(this._burnToastText(burned, 'Лава'));
    if (burnedFire.length) this.toast(this._burnToastText(burnedFire, 'Огонь'));
  },

  /* остывшая лава оседает слоем земли (операция гостю) */
  coolLava(lv) {
    this.terrain.deposit(Math.round(lv.x), Math.round(lv.y), lv.seed, false);
    this.net.pendingOps.push(['deposit', Math.round(lv.x), Math.round(lv.y), lv.seed, 0]);
    this.spawnParticles('dirt', lv.x, lv.y - 4, 5);
    Sfx.boom(0.5);
  },

  /* кот наткнулся на огурец: паника — бежит прочь, не пытаясь прыгать;
     упал в воду — так упал; сам огурец при срабатывании исчезает */
  scareCat(c, p, w) {
    c.panic = { dir: c.x >= p.x ? 1 : -1, left: w.panicDist, t: 2.5, spd: w.panicSpd };
    c.jumpBufT = 0;
    c.lockT = 0;
    c.sleeping = false; // испуганное просыпается
    this.addFloater(c.x, c.y - 34, 'Мя-а!?!', '#ff7a5e');
    this.spawnParticles('puff', p.x, p.y - 2, 5);
    Sfx.meow(2.3, 0.12, 0.12);
  },

  /* пружина сработала (кот наступил / детонация взрывом / содержимое ящика /
     прямое попадание): ВСЕХ котов зоны подбрасывает вверх и в сторону от
     центра — кто дальше от центра, того разворачивает сильнее; стоящий ровно
     на пружине взмывает чисто вертикально. Урона нет — опасность только
     окружение (океан, пропасть, жёсткое приземление), и свой кот может
     улететь вместе с чужим. Сама пружина исчезает: искры, пыль и
     комичное «пру-ужина!». Вызывается ТОЛЬКО симулятором (ветка st=2 в
     updateProjectiles, взрыв в explode, impactProjectile от ящика/прямого
     попадания); наблюдателю «пру-ужина» доигрывает событие 'spring' снапшота.
     Если сработала в фазе прицела — ход завершается (как у мины) */
  triggerSpringAt(x, y, w) {
    for (const c of this.cats) {
      if (!c.alive) continue;
      if (dist(x, y, c.x, c.y) >= w.triggerR) continue;
      /* боковая составляющая растёт с удалением от центра зоны: пружину
         можно ставить «под бок», чтобы скатить врага к пропасти */
      const side = clamp((c.x - x) / w.triggerR, -1, 1);
      c.vx = c.vx * 0.4 + side * w.launch * 0.42;
      c.vy = -w.launch;
      c.onGround = false;
      c.sleeping = false; // подброшенный кот просыпается
      c.panic = null;     // паника перезаписала бы vx — гасим
      c.jumpBufT = 0;
      c.lockT = Math.max(c.lockT, 0.3);
      this.addFloater(c.x, c.y - 34, 'Пру-ужина!', '#ffd76e');
    }
    this.spawnParticles('spark', x, y - 6, 8);
    this.spawnParticles('puff', x, y, 5);
    Sfx.springBoing();
    this.pushEvent({ k: 'spring', x: x | 0, y: y | 0 });
    this.endTurnAfterMine(); // если сработала в фазе прицела — ход уходит
  },

  /* кот наступил на скользкий пиксель мыльного слоя: сцепление потеряно.
     Свежее касание (slipT было 0): пена из-под лап, а если кулдаун вышел —
     комичный юз (инерция чуть усиливается лёгким случайным доводом),
     флоатер «Скользко!», скрипучий звук и событие 'slip' наблюдателю.
     Сон НЕ снимается (валерьянка будится только уроном). Пока кот стоит
     на плёнке, slipT обновляется каждый кадр (проверка под лапами в
     updateCats через slipAt); после схода ещё держится SLIP_T секунд —
     кот доезжает по инерции. Вызывается ТОЛЬКО симулятором (updateCats) */
  slipCat(c) {
    const fresh = c.slipT <= 0;
    c.slipT = Math.max(c.slipT, SLIP_T);
    if (!fresh) return;
    this.spawnParticles('puff', c.x, c.y + c.r - 3, 5, SOAP_FOAM);
    if (c.slipCdT > 0) return; // юз/звук — не чаще раза в SLIP_CD секунд
    c.slipCdT = SLIP_CD;
    c.vx = c.vx * 1.15 + rand(-45, 45); // сцепления нет: инерция несёт кота
    this.addFloater(c.x, c.y - 34, 'Скользко!', '#bfe9ff');
    Sfx.slip();
    this.pushEvent({ k: 'slip', team: c.team, idx: c.idx });
  },

  /* Прямое попадание рыбного бумеранга: урон атрибутирован стрелявшему
     и его коту (статистика и «MVP матча»), откидка по направлению полёта
     и короткий стан. БЕЗ взрыва и кратера (в таблице radius: 0): рыба
     просто отскакивает puff'ом. Своего бросившего бумеранг на обратном
     плече не бьёт: проверка ловли (catchR = 40) шире хитбокса (c.r + 8)
     и стоит в подшаге раньше — бумеранг ловится в лапы раньше, чем
     достаёт кота. Вызывается ТОЛЬКО симулятором (ветка st=0 в
     updateProjectiles); наблюдателю урон/откидка прилетают снапшотом */
  boomerangHit(c, p, w) {
    this.damageCat(c, w.dmg, p.owner, undefined, p.ownerIdx);
    if (c.alive) {
      const ka = Math.atan2(p.vy || 0.001, p.vx || 0.001);
      c.vx += Math.cos(ka) * 300;
      c.vy += Math.sin(ka) * 180 - 140;
      c.lockT = Math.max(c.lockT, 0.3);
      c.onGround = false;
    }
    this.spawnParticles('puff', p.x, p.y, 4);
    Sfx.bounce();
  },

  /* Снежный ком прихлопнул кота: урон и откидка зависят от РАЗМЕРА кома —
     чем дольше катился, тем он больше и тяжелеет (dmg0→dmg1, knock0→knock1
     линейно по «наросшенности» f = 1 − fuse/life). Атрибуция стрелявшему и
     его коту (статистика и «MVP матча»). Взрыва и кратера НЕТ (в таблице
     radius: 0): ком просто хлопает мягким «пх» и белым пухом. Не разбирает —
     свой кот на пути получит свою же снежинку (риск задеть своих). Паника
     гасится (перекрыла бы vx — как у пружины), сон снимается (урон и так
     будит). Вызывается ТОЛЬКО симулятором (ветка st=0 в updateProjectiles);
     урон/откидка доходят до наблюдателя снапшотом, звук и пух — событием
     'splat' */
  snowHit(c, p, w) {
    const sn = w.snow;
    const f = 1 - clamp(p.fuse / sn.life, 0, 1); // «наросшенность» кома 0..1
    const dmg = Math.round(lerp(sn.dmg0, sn.dmg1, f));
    this.damageCat(c, dmg, p.owner, undefined, p.ownerIdx);
    if (c.alive) {
      const dir = p.vx >= 0 ? 1 : -1;
      const k = lerp(sn.knock0, sn.knock1, f);
      c.vx += dir * k;
      c.vy -= k * 0.5;
      c.lockT = Math.max(c.lockT, 0.3);
      c.onGround = false;
      c.sleeping = false;
      c.panic = null;
      c.jumpBufT = 0;
    }
    this.spawnParticles('puff', p.x, p.y, 7, SNOW_FX);
    Sfx.snowSplat();
    this.pushEvent({ k: 'splat', x: p.x | 0, y: p.y | 0, r: Math.round(snowRadius(p, sn)), team: c.team, idx: c.idx });
  },

  /* мыло лопнуло о грунт/кота/ящик (impactProjectile): РАССЫПАЕТ тонкий
     скользкий слой пикселей по поверхности — широкую бледно-голубую плёнку
     по рельефу (форма из seed, как у лавы, но тоньше и шире). Скольжение
     наступает НЕ от радиуса: кот теряет сцепление, лишь наступив на
     скользкий пиксель (проверка под лапами в updateCats через slipAt).
     Слой живёт до конца матча и следует за местной поверхностью колонки;
     взрыв, выбравший грунт глубже полосы ±40 px, смывает его.
     Вызывается ТОЛЬКО симулятором; наблюдателю слой приходит полем sl
     снапшота, пена и «шлёп» — событием soapPop */
  soapScatter(x, y) {
    const seed = (Math.random() * 1e9) | 0;
    this.slips.push({ x: x | 0, y: y | 0, seed: seed, prof: this.terrain.slipProfile(seed, soapSpread()) });
    this.spawnParticles('puff', x, y - 2, 10, SOAP_FOAM);
    Sfx.splash();
    this.pushEvent({ k: 'soapPop', x: x | 0, y: y | 0 });
  },

  /* наступил ли кот на скользкий пиксель: есть ли под лапами грунт внутри
     рассыпанного слоя мыла. Плёнка ложится на МЕСТНУЮ поверхность колонки
     (та же проверка, что у отрисовки drawSlipPatch): взрыв выбрал грунт
     глубже полосы — слоя под котом уже нет. Вызывается ТОЛЬКО симулятором
     (updateCats) */
  slipAt(x, feetY) {
    for (const s of this.slips) {
      const prof = s.prof || this.terrain.slipProfile(s.seed, soapSpread());
      const dx = Math.round(x - s.x);
      if (dx < -prof.hw || dx > prof.hw) continue;
      const gy = this.terrain.groundY(x, s.y - 40, 80);
      if (gy !== null && Math.abs(gy - feetY) <= 4) return true; // пиксель под лапами — из слоя
    }
    return false;
  },

  /* Пиксель огненной струи коснулся грунта: ЗЕМЛЯ ВСПЫХИВАЕТ — горящее пятно
     на flame.burn (3) хода. Механика пятна целиком ЛАВОВАЯ (прецедент
     lavaTouch/molotovBurst): жжёт котов, остывает слоем земли (coolLava →
     deposit), стареет в passTurn, едет наблюдателю полем lb снапшота —
     протокол не тронут, кроме 5-го поля lb (флаг «это огонь»). Отличия
     ровно два: урон/откидка свои (огонь не выбрасывает кота из лужи, как
     лава) и причина смерти 'fire' — их updateLavas берёт из флага lv.fire.
     Пятно привязано к МЕСТНОЙ поверхности (groundY — то же окно, что у
     drawLavaPatch/molotovBurst): гореть должно там, где его видно. В пропасть
     и в воду огонь не ложится (море не горит). Уже горящее рядом пятно НЕ
     плодим — «дожигаем» его, поднимая ходы до полных: струя, водимая по
     одному месту, держит ОДИН большой костёр, а россыпь из десяти пятен
     грохотала бы вспышками и съедала весь бюджет частиц. Стрелок не поджигает
     землю себе под лапы (selfGuard): факел у ног — это самоубийство, а не
     тактика. Вызывается ТОЛЬКО симулятором (updateProjectiles: бросок,
     содержимое ящика припасов — там owner undefined, «среда») */
  flameIgnite(x, y, w, owner, ownerIdx) {
    const fc = w.flame || {};
    const burn = fc.burn === undefined ? 3 : fc.burn;
    const gy = this.terrain.groundY(x, y - 90, 180);
    if (gy === null || gy > OCEAN_Y || this._inWater(x, gy)) {
      this.spawnParticles('puff', x, y, 2); // пропасть/вода — пиксель погас без следа
      return false;
    }
    const dd = fc.dedupe === undefined ? 26 : fc.dedupe;
    for (const lv of this.lavas) {
      if (Math.abs(lv.x - x) > dd || Math.abs(lv.y - gy) > dd) continue;
      if (lv.turns < burn) lv.turns = burn; // дозаправка: огонь держим, пятно не плодим
      return false;
    }
    const sg = fc.selfGuard === undefined ? 34 : fc.selfGuard;
    const shooter = owner !== undefined && owner >= 0 ? this.catAt(owner, ownerIdx) : null;
    if (shooter && shooter.alive && Math.abs(shooter.x - x) < sg && Math.abs(shooter.y + shooter.r - gy) < sg + 8) return false;
    this.lavas.push({ x: x, y: gy, seed: (Math.random() * 1e9) | 0, turns: burn, t: 0, fire: 1 });
    this.spawnParticles('fire', x, gy - 4, 4, LAVA_FIRE);
    return true;
  },

  /* Пиксель струи коснулся кота: ОЖОГ — урон с авторством (команда + личный
     dmg автора для «MVP матча»), лёгкий толчок по курсу струи, БЕЗ взрыва,
     кратера и стана (кот ощутимо вздрагивает, но не превращается в кеглю).
     Куладун flame.cd НА КОТА: пикселей в струе десятки, без него кот сгорал
     бы за пол-кадра. Сон снимает сам damageCat (будит). Тоста нет на обеих
     сторонах (струя жжёт часто — текст заглушил бы бой); наблюдателю —
     событие flameHit (только язычки пламени, без тоста: симметрично) */
  flameBurn(c, p, w) {
    const fc = w.flame;
    if (c.flameCd > 0) return;
    c.flameCd = fc.cd === undefined ? 0.45 : fc.cd;
    const ang = (p.vx || p.vy) ? Math.atan2(p.vy, p.vx) : rand(TAU);
    const knock = fc.knock === undefined ? 130 : fc.knock;
    this.damageCat(c, fc.dmg === undefined ? 7 : fc.dmg, p.owner >= 0 ? p.owner : undefined, 'fire', p.ownerIdx);
    if (c.alive) {
      c.vx += Math.cos(ang) * knock;
      c.vy += Math.sin(ang) * knock * 0.35 - 40;
    }
    this.spawnParticles('fire', c.x, c.y - 8, 3, LAVA_FIRE);
    this.pushEvent({ k: 'flameHit', team: c.team, idx: c.idx });
  },

  /* коктейль Мурзикова разбился о грунт/кота/ящик: бутылка лопается — БЕЗ
     взрыва и кратера; зажигательная смесь вспыхивает: кучка лавы СРАЗУ в
     точке удара, а ещё cfg.n кучек разлетаются вокруг КАПЕЛЬКАМИ горючей
     смеси (как кластер-рыбка, но это не снаряды, а горящие капли, летящие
     по баллистическим дугам). Цели доп. кучек считаются СРАЗУ (зона
     поражения фиксирована моментом удара — «область поражения хорошая»),
     но зажигаются отложенно: капельки летят в общем блоке update() (их видят
     ОБЕ стороны MP — наблюдатель спавнит свои из поля t события molotovPop
     по тем же дугам molotovDropArc), а по прилёту симулятор зажигает кучку
     — обычные lavas (горят, жгут котов, оседают слоем земли, едут
     наблюдателю полем lb снапшота — протокол не тронут), turns из конфига
     коктейля (урон/откидка общие — их берёт updateLavas из конфигурации
     лавового удара). Каждая кучка привязана к МЕСТНОЙ поверхности (groundY
     — то же окно, что у drawLavaPatch): гореть она должна там, где её
     видно; нет грунта (пропасть) или вода — кучка НЕ летит и НЕ вспыхивает,
     море огонь не берёт. Вызывается ТОЛЬКО симулятором (impactProjectile:
     бросок, содержимое ящика припасов); эффект появления кучек наблюдателю
     доигрывает applySnapshot (огонь, тряска, «бах» на новый seed), «дзинь»
     стекла и осколки — событие molotovPop */
  molotovBurst(x, y, w) {
    const cfg = w.molotov || {};
    const turns = cfg.turns || 3;
    // главная кучка — сразу в точке удара (момент «дзинь» закрыт стеклом)
    const gy = this.terrain.groundY(x, y - 90, 180);
    if (gy !== null && gy <= OCEAN_Y && !this._inWater(x, gy)) {
      this.lavas.push({ x: x, y: gy, seed: (Math.random() * 1e9) | 0, turns: turns, t: 0 });
      this.spawnParticles('fire', x, gy - 4, 5);
    }
    // доп. кучки: позиции и дуги капелек считаем сразу, зажигание — по прилёту
    const targets = [];
    const n = cfg.n === undefined ? 3 : cfg.n;
    for (let k = 0; k < n; k++) {
      const a = rand(TAU);
      const d = rand(cfg.spreadMin || 36, cfg.spreadMax || 88);
      const sx = x + Math.cos(a) * d, sy = y + Math.sin(a) * d * 0.55; // по вертикали сплющено — «вокруг», а не «ввысь»
      const g2 = this.terrain.groundY(sx, sy - 90, 180);
      if (g2 === null || g2 > OCEAN_Y || this._inWater(sx, g2)) continue; // пропасть/вода — не горит и не летит
      targets.push([sx, g2]);
      const arc = molotovDropArc(x, y - 6, sx, g2);
      this.molotovDrops.push({
        x0: x, y0: y - 6, x: x, y: y - 6,
        vx: arc.vx, vy0: arc.vy0, vy: arc.vy0, T: arc.T, t: 0,
        tx: sx, ty: g2, turns: turns, lava: true,
      });
    }
    this.spawnParticles('spark', x, y - 4, 8, GLASS_SHARD); // осколки бутылки
    Sfx.glassBreak();
    // наблюдателю: «дзинь» + ЦЕЛИ разлёта (капельки он дорисует сам по тем же
    // дугам; сами кучки приедут lb, когда симулятор их зажигает по прилёту)
    this.pushEvent({ k: 'molotovPop', x: x | 0, y: y | 0, t: targets.map(p => [p[0] | 0, p[1] | 0]) });
  },

  /* мятный шарик / пузырь / чёрная дыра якорятся и включают поле */
  armField(p, w) {
    p.st = 3;
    p.vx = 0; p.vy = 0;
    p.fuse = w.fieldT;
    this.spawnParticles('puff', p.x, p.y, 5);
    /* чёрная дыра: ударный подсасывающий импульс (как у пузыря, но внутрь) —
       иначе одна лишь сила гасится трением и кота не сдвинуть с места */
    if (w.field === 'suck') {
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d > w.fieldR || d < 6) continue;
        const k = 1 - (d / w.fieldR) * 0.5;
        const a = Math.atan2(p.y - c.y, p.x - c.x);
        c.vx += Math.cos(a) * 300 * k;
        c.vy += Math.sin(a) * 220 * k - 120 * k;
        c.onGround = false;
      }
      Sfx.holeHum(true);
    }
  },

  updateSprays(dt) {
    for (let i = this.sprays.length - 1; i >= 0; i--) {
      const s = this.sprays[i];
      const w = WEAPONS[s.w];
      /* «Очередь» живёт у двух видов оружия: мяу-пулемёт (burst — пули) и
         ОГНЕМЁТ (flame — пиксели огня). Механика общая: очередь, открытая
         КОТОМ (owner/ownerIdx), ПРИЖИМАЕТ его к месту (applyCatControl) и
         МЕДЛЕННО доворачивает ствол за мышью (cfg.turn рад/с, по кратчайшей
         дуге) — наводиться можно, ходить нельзя; точка вылета едет за котом
         (физика могла его сдвинуть). Очередь из ящика (owner undefined) —
         среда: стоит намертво и кота не прижимает */
      const cfg = w.burst || w.flame;
      if (s.owner !== undefined && s.owner >= 0) {
        const c = this.catAt(s.owner, s.ownerIdx);
        if (c && c.alive) {
          s.x = c.x; s.y = c.y - 6;
          /* цель — курсор В МИРОВЫХ координатах (камера во время очереди едет
             за пулями — ствол всё равно держит курсор); worldFromScreen живёт
             в render.js, и не все headless-стенды его грузят — фолбэк: текущий
             угол прицела (его ведёт pointermove в main.js) */
          let tgt = null;
          if (this.aim.screen && typeof this.worldFromScreen === 'function') {
            const p = this.worldFromScreen(this.aim.screen);
            if (p) {
              const dx = p.x - s.x, dy = p.y - s.y;
              if (dx * dx + dy * dy > 36) tgt = Math.atan2(dy, dx); // мёртвая зона 6 px — как у прицела
            }
          }
          if (tgt === null) tgt = this.aim.angle;
          let d = tgt - s.angle;
          while (d > Math.PI) d -= TAU;
          while (d < -Math.PI) d += TAU;
          const mx = (cfg.turn || 2.6) * dt;
          s.angle += clamp(d, -mx, mx);
        }
      }
      s.t -= dt;
      while (s.t <= 0 && s.left > 0) {
        s.left--;
        s.t += cfg.rate;
        const a = s.angle + rand(-cfg.spread, cfg.spread);
        if (w.flame) {
          /* пиксель огненной струи: fuse — ОСТАТОК его жизни (едет снапшотом,
             поэтому долёт и «догорание» одинаковы у обеих сторон MP без новых
             полей протокола). Звука на пиксель НЕТ: рёв струи — луп
             Sfx.flameRoar, его сторож читает массив снарядов у обеих сторон */
          const sp = cfg.speed + rand(-50, 50);
          this.projectiles.push({
            kind: 'flame', w: s.w,
            x: s.x + Math.cos(a) * 22, y: s.y + Math.sin(a) * 22,
            vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
            fuse: cfg.life, owner: s.owner, ownerIdx: s.ownerIdx, t: 0, st: 0,
          });
          if (Math.random() < 0.6) this.spawnParticles('fire', s.x + Math.cos(a) * 26, s.y + Math.sin(a) * 26, 1, LAVA_FIRE);
          continue;
        }
        const sp = cfg.speed + rand(-60, 60);
        this.projectiles.push({
          kind: 'bullet', w: s.w,
          x: s.x + Math.cos(a) * 26, y: s.y + Math.sin(a) * 26,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
          fuse: 0, owner: s.owner, ownerIdx: s.ownerIdx, t: 0, life: 0.8, st: 0,
        });
        this.spawnParticles('puff', s.x + Math.cos(a) * 30, s.y + Math.sin(a) * 30, 1);
        Sfx.mgShot();
        this.pushEvent({ k: 'mg' }); // гость слышит очередь по событиям
      }
      if (s.left <= 0) this.sprays.splice(i, 1);
    }
  },

  /* Полёт резиновой пули травмата. Отдельный подшаговый путь нужен потому,
     что общая ветка пуль косит землю и не проверяет ящики/воду: пуля же
     только отскакивает puff'ом, а в открытой воде тонет без взрыва. Возврат
     true — снаряд нужно удалить из this.projectiles. */
  updateRubberBullet(p, w, dt) {
    const tc = w.traumat || {};
    if (p.fuse === undefined) p.fuse = p.life !== undefined ? p.life : (tc.life || 0.75);
    p.fuse -= dt;
    p.life = p.fuse; // локальная копия для старых вызовов/тестов
    if (p.fuse <= 0) return true;

    const speed = Math.hypot(p.vx, p.vy);
    const steps = clamp(Math.ceil(speed * dt / 7), 1, 26);
    const sdt = dt / steps;
    for (let s = 0; s < steps; s++) {
      p.vx += this.wind * 30 * w.wind * sdt;
      p.vy += GRAV * w.grav * sdt;
      const ox = p.x, oy = p.y;
      const nx = ox + p.vx * sdt, ny = oy + p.vy * sdt;
      p.x = nx; p.y = ny;

      for (const c of this.cats) {
        if (c.alive && dist(p.x, p.y, c.x, c.y) < c.r + 3) {
          this.rubberHit(c, p, w);
          return true;
        }
      }
      let crateHit = -1;
      for (let ci = 0; ci < this.crates.length; ci++) {
        if (dist(p.x, p.y, this.crates[ci].x, this.crates[ci].y) < 26) {
          crateHit = ci;
          break;
        }
      }
      if (crateHit >= 0) {
        this.crateBoom(crateHit); // содержимое детонирует, сама пуля погасла
        return true;
      }
      if (p.y > OCEAN_Y + 6 && this._inWater(p.x, p.y)) {
        this.spawnWaterSplashFx(p.x, OCEAN_Y + 4);
        Sfx.splash();
        this.pushEvent({ k: 'splash', x: p.x | 0 });
        return true;
      }
      if (this.terrain.isSolid(nx, ny) || this.terrain.isSolid(nx, oy) || this.terrain.isSolid(ox, ny)) {
        /* резиновая пуля не разбирает землю: только мягкий puff,
           без terrain.explode и сетевой операции о кратере */
        this.spawnParticles('puff', clamp(p.x, 0, WORLD_W), clamp(p.y, 0, WORLD_H), 4);
        Sfx.bounce();
        this.pushEvent({ k: 'rubber', x: p.x | 0, y: p.y | 0 });
        return true;
      }
      if (p.x < -60 || p.x > WORLD_W + 60 || p.y < -260 || p.y > WORLD_H + 60) return true;
    }
    return false;
  },

  /* Резиновая пуля: урон без взрыва, сильная откидка и мягкий puff.
     Вызывается из bullet-ветки и при детонации содержимого ящика. Авторство
     сохраняется (у ящика owner=-1 — среда, статистика не начисляется). */
  rubberHit(c, p, w) {
    const tc = w.traumat || {};
    this.damageCat(c, w.dmg, p.owner, undefined, p.ownerIdx);
    if (c.alive) {
      const dir = p.vx ? Math.sign(p.vx) : (c.x >= p.x ? 1 : -1);
      c.vx += dir * (tc.knock || 420);
      c.vy -= tc.lift || 180;
      c.onGround = false;
    }
    this.spawnParticles('puff', p.x, p.y, 4);
    this.pushEvent({ k: 'rubber', x: p.x | 0, y: p.y | 0 });
  },

  impactProjectile(p, hitCat) {
    const w = WEAPONS[p.w];
    // направление полёта — для откидки при попадании в центр кота (atan2(0,0))
    const knockAng = (p.vx || p.vy) ? Math.atan2(p.vy, p.vx) : undefined;
    if (w.key === 'milk') { this.milkSplash(p.x, p.y, w); return; }
    if (w.key === 'valerian') { this.gasSplash(p.x, p.y, w); return; }
    if (w.traumat) {
      /* Содержимое ящика с травматом детонирует как резиновая пуля, а не
         как взрыв radius=0: бьёт ближайшего кота вблизи ящика (или прямой
         хитбокс), урон 10 и сильная откидка, без кратера и атрибуции ящику. */
      let target = hitCat && hitCat.alive ? hitCat : null;
      if (!target) {
        let bd = 90;
        for (const c of this.cats) {
          if (!c.alive) continue;
          const d = dist(p.x, p.y, c.x, c.y);
          if (d < bd) { bd = d; target = c; }
        }
      }
      if (target) this.rubberHit(target, p, w);
      else {
        this.spawnParticles('puff', p.x, p.y, 5);
        Sfx.bounce();
        this.pushEvent({ k: 'rubber', x: p.x | 0, y: p.y | 0 });
      }
      return;
    }
    if (w.hive) { // «Осиное гнездо» лопается роем ос — без взрыва и кратера
      this.releaseHornets(p.x, p.y, p.w, p.owner, p.ownerIdx);
      return;
    }
    if (w.spring) { // пружина: ХЛОП — без взрыва и кратера, подбрасывает
      // котов вокруг (содержимое ящика припасов или прямое попадание в
      // летящую пружину; кот, сбивший пружину, улетает вместе с остальными)
      this.triggerSpringAt(p.x, p.y, w);
      return;
    }
    if (w.soap) { // мыло: ХЛОП — без взрыва и кратера; рассыпает тонкий
      // скользкий слой пикселей по поверхности (содержимое ящика припасов
      // или прямое попадание в кота)
      this.soapScatter(p.x, p.y);
      return;
    }
    if (w.flame) { // огнемёт (содержимое ящика припасов): ВЖУХ — без взрыва и
      // кратера; факел охватывает место ящика, земля под ним вспыхивает
      // (горение общее с лавой — авторства нет, ящик это среда)
      this.flameIgnite(p.x, p.y, w);
      this.spawnParticles('fire', p.x, p.y - 4, 12, LAVA_FIRE);
      Sfx.whoosh();
      return;
    }
    if (w.molotov) { // коктейль Мурзикова: ДЗИНЬ — без взрыва и кратера;
      // зажигательная смесь вспыхивает кучками лавы (в точке удара + вокруг)
      this.molotovBurst(p.x, p.y, w);
      return;
    }
    if (w.snow) { // снежный ком (содержимое ящика припасов): мягкий «пх» —
      // без взрыва и кратера; волна снега скалывает котов вокруг ящика
      // (осколки с ослабеванием к краю, вдвое слабее полного шлепка) и
      // расталкивает их — без автора (ящик — среда, как у прочих детонаций)
      const sn = w.snow;
      this.spawnParticles('puff', p.x, p.y, 8, SNOW_FX);
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d >= sn.splatR) continue;
        const k = 1 - d / sn.splatR;
        this.damageCat(c, Math.round(lerp(10, sn.dmg1 * 0.55, k)), -1, undefined, undefined);
        if (c.alive) {
          const a = d > 1 ? Math.atan2(c.y - p.y, c.x - p.x) : rand(TAU);
          c.vx += Math.cos(a) * 280 * k;
          c.vy += Math.sin(a) * 170 * k - 120 * k;
          c.onGround = false;
        }
      }
      Sfx.snowSplat();
      this.pushEvent({ k: 'splat', x: p.x | 0, y: p.y | 0, r: sn.splatR | 0 });
      return;
    }
    if (w.swap) { // квантовый котик (содержимое ящика припасов): менять
      // некого — котик испаряется безвредным puff (взрыва и кратера нет)
      this.spawnParticles('puff', p.x, p.y, 6);
      this.addFloater(p.x, p.y - 30, 'Котик растворился…', '#d9b8ff');
      Sfx.teleport();
      return;
    }
    if (w.boomerang) { // рыбный бумеранг (содержимое ящика припасов): БЕЗ
      // взрыва и кратера — рыба беспорядно хлопает хвостом и отпугивает
      // котов вокруг ящика (лёгкая откидка без урона — как у пузыря, но толчок)
      this.spawnParticles('puff', p.x, p.y, 6);
      for (const c of this.cats) {
        if (!c.alive) continue;
        const d = dist(p.x, p.y, c.x, c.y);
        if (d >= 100) continue;
        const a = d > 1 ? Math.atan2(c.y - p.y, c.x - p.x) : rand(TAU);
        const k = 1 - (d / 100) * 0.5;
        c.vx += Math.cos(a) * 300 * k;
        c.vy += Math.sin(a) * 200 * k - 120 * k;
        c.onGround = false;
      }
      Sfx.bounce();
      return;
    }
    if (w.plane) { // бомба самолёта
      this.explode(p.x, p.y, Object.assign({}, w, { radius: w.bombs.radius, dmg: w.bombs.dmg }), knockAng, p.owner, p.ownerIdx);
      return;
    }
    if (w.cluster && !p.small) { // носитель ВЗРЫВАЕТСЯ (свой radius/dmg) и делится на 3 мелких кластера
      const cn = w.cluster;
      for (let k = 0; k < cn.n; k++) {
        this.projectiles.push({
          kind: 'cluster', w: p.w, small: 1, x: p.x, y: p.y - 6,
          vx: rand(-cn.spread, cn.spread), vy: -rand(cn.up * 0.6, cn.up),
          grace: CLUSTER_GRACE, // передержка от кота: родитель дробится вплотную (см. canHitCat в updateProjectiles)
          fuse: 0, owner: p.owner, t: 0, st: 0,
        });
      }
      /* взрыв носителя — свой radius/dmg из таблицы (кластер/рыбомёт/артобстрел);
         FX, тряска, звук boom и событие уже внутри explode (пуф+«бум» не дублируем).
         Осколки рождены ДО взрыва, но explode их не трогает (st=0, не мина/пружина/
         динамит) — разлет по хитбоксам котов даёт им передержка grace */
      this.explode(p.x, p.y, w, knockAng, p.owner, p.ownerIdx);
      return;
    }
    if (w.meteor) { // КОТАКЛИЗМ: огненный залп поверх обычного взрыва (радиус 170)
      this.spawnParticles('fire', p.x, p.y - 6, 16, LAVA_FIRE);
      this.explode(p.x, p.y, w, knockAng, p.owner, p.ownerIdx);
      return;
    }
    this.explode(p.x, p.y, w, knockAng, p.owner, p.ownerIdx);
  },

  /* «Осиное гнездо» лопнуло: из него вылетают осы (st=4) — каждая
     самонаводится на ближайшего врага (ветка st=4 в updateProjectiles).
     Разлёт в случайные стороны с подбросом, чтобы рой «окунал» цель, а не
     летел одной толпой; живут hv.life секунд (fuse). Вызывается
     симулятором из impactProjectile — гнездо лопается о грунт/кота/ящик
     (у ящика owner -1: осы без автора и целятся в любого живого кота, как
     и взрыв содержимого ящика). Наблюдателю осы приходят снапшотом;
     звуковой акцент он доигрывает сам из счётчика новых ос (_waspSeen) */
  releaseHornets(x, y, wi, owner, ownerIdx) {
    const w = WEAPONS[wi];
    const hv = w.hive;
    for (let k = 0; k < hv.n; k++) {
      const a = rand(TAU);
      this.projectiles.push({
        kind: w.key, w: wi,
        x: x, y: y,
        vx: Math.cos(a) * rand(60, 150), vy: -rand(90, 210) + Math.sin(a) * 40,
        fuse: hv.life, owner: owner, ownerIdx: ownerIdx, t: 0, st: 4,
      });
    }
    this.spawnParticles('puff', x, y, 8);
    Sfx.hiveBurst();
  },

  /* взрыв: грызёт ландшафт, бьёт котов (урон атрибутируется команде owner —
     статистика; -1/undefined — без атрибуции: ящики, лава, обвалы;
     ownerIdx — idx кота-автора для «MVP матча», undefined — безличная) */
  explode(x, y, w, knockAng, owner, ownerIdx) {
    const fl = this.terrain.explode(x, y, w.radius);
    this._floodFx(fl, x, y);   // пролом в море — пещеру затапливает
    this.net.pendingOps.push([x | 0, y | 0, w.radius | 0]);
    this.catStartle(x, y, w.radius | 0); // коты у грохота: резкий поворот + распушенный хвост
    for (const c of this.cats) {
      if (!c.alive) continue;
      const d = dist(x, y, c.x, c.y);
      const reach = w.radius + c.r;
      if (d < reach) {
        /* спад урона: по умолчанию линейный (1 в центре → 0.45 к краю);
           у оружия с falloff: N — резкий спад (1−t)^N с нижним порогом 0.12:
           прямое попадание в центр больно, к краю области поражения урон
           обрывается (базука: 50 в центре, ~6 на краю) */
        const t = clamp(d / reach, 0, 1);
        const f = w.falloff ? Math.max(0.12, Math.pow(1 - t, w.falloff)) : 1 - t * 0.55;
        if (w.dmg > 0) this.damageCat(c, Math.round(w.dmg * f), owner, undefined, ownerIdx);
        /* откидка от центра взрыва; если центр САНАП в кот (прямое попадание),
           atan2(0,0) не определён — берём направление полёта снаряда */
        const ang = d > 1 ? Math.atan2(c.y - y, c.x - x) : (knockAng === undefined ? 0 : knockAng);
        /* «Флак» отталкивает сильнее обычного взрыва: свои импульсы в конфиге,
           остальное оружие использует прежние 560/200 без изменений */
        const kb = ((w.flak && w.flak.knock) || 560) * f;
        const lift = ((w.flak && w.flak.lift) || 200) * f;
        c.vx += Math.cos(ang) * kb;
        c.vy += Math.sin(ang) * kb - lift;
        c.lockT = Math.max(c.lockT, 0.55);
        c.onGround = false;
      }
    }
    /* лежащую мину (огурец) откидывает взрывной волной: брусок
       скользит прочь и снова ложится */
    for (const p of this.projectiles) {
      const pw = WEAPONS[p.w];
      if ((!pw.mine && !pw.cuke) || p.st !== 2) continue;
      const d = dist(x, y, p.x, p.y);
      const reach = w.radius + 60;
      if (d > reach) continue;
      const ang = Math.atan2(p.y - y, p.x - x);
      const f = 1 - clamp(d / reach, 0, 1) * 0.6;
      p.st = 0; p.grace = 0.5; p.t = 0;
      p.fuseT = 0; // откинутая мина теряет заведённый замедлитель (и писк в полёте)
      p.vx = Math.cos(ang) * 280 * f + rand(-40, 40);
      p.vy = Math.sin(ang) * 200 * f - 260 * f;
    }
    /* лежащая пружина от взрыва НЕ откидывается, а детонирует: подбрасывает
       котов вокруг себя — комбо «бросил пружину под врага и подорвал» */
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!WEAPONS[p.w].spring || p.st !== 2) continue;
      if (dist(x, y, p.x, p.y) > w.radius + 50) continue;
      this.triggerSpringAt(p.x, p.y, WEAPONS[p.w]);
      this.projectiles.splice(i, 1);
    }
    /* горящий динамит от чужого взрыва детонирует ДОСРОЧНО (цепная, как
       пружина, — но со своим огромным взрывом): и ПАДАЮЩАЯ (st=0), и уже
       воткнутая (st=2) — всё равно горит. Шашку убираем из массива ДО
       взрыва (защита от цепей, как у ящиков) — иначе её собственный отсчёт
       добил бы её второй раз */
    for (let i = this.projectiles.length - 1; i >= 0; i--) {
      const p = this.projectiles[i];
      if (!WEAPONS[p.w].dynamite || (p.st !== 2 && p.st !== 0)) continue;
      if (dist(x, y, p.x, p.y) > w.radius + DYN_CHAIN_R) continue;
      this.projectiles.splice(i, 1);
      this.explode(p.x, p.y, WEAPONS[p.w], undefined, p.owner, p.ownerIdx);
    }
    /* ящики в радиусе детонируют содержимым (цепная реакция) */
    for (let i = this.crates.length - 1; i >= 0; i--) {
      const cr = this.crates[i];
      if (dist(x, y, cr.x, cr.y) < w.radius + 16) this.crateBoom(i);
    }
    this.spawnExplosionFx(x, y, w.radius);
    this.shake = Math.min(20, 9 + w.radius * 0.09);
    Sfx.boom(w.radius > 60 ? 1.25 : 1);
    this.pushEvent({ k: 'boom', x: x | 0, y: y | 0, r: w.radius | 0 });
  }
});
