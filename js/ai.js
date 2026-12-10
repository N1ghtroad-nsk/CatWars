'use strict';
/* ИИ команды «Дворовые» (mode 'ai', команда 1) — расширение Game (Game.prototype)
   плюс top-level хелпер взвешенного выбора оружия. Грузится ПОСЛЕ game.js
   (порядок — в index.html). Граница кластера: пишет только ai-поля и aiDeadCrates,
   зовёт общие методы хода (tryFire/skipTurn/activeCat); состояние котов, снарядов
   и ландшафта не трогает. Тела перенесены дословно. */

/* взвешенный случайный выбор (пул оружия ИИ: конечное тяжелее бесконечного) */
function aiWeightedPick(items, wts) {
  let sum = 0;
  for (const wt of wts) sum += wt;
  let r = Math.random() * sum;
  for (let i = 0; i < items.length; i++) { r -= wts[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

Object.assign(Game.prototype, {
  /* ящик, за которым ИИ пойдёт: ближайший приземлившийся, который не
     «мёртвый» — бот уже упирался в воду/обрыв по его пути (aiDeadCrates),
     чтобы не тратить ходы на недостижимые бонусы */
  _aiCrate(me) {
    let best = null, bd = 1e9;
    for (const c of this.crates) {
      if (!c.landed || this.aiDeadCrates.some(dx => Math.abs(dx - c.x) < 40)) continue;
      const d = Math.abs(c.x - me.x);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  },

  /* начало хода ИИ: время на раздумья и цель перемещения —
     ящик припасов > сблизиться с врагом > случайное перемещение */
  aiPlanTurn() {
    this.aiT = rand(1.6, 3.0);
    this.aiDir = 0; this.aiJump = false; this.aiStuckT = 0; this.aiBlockedT = 0;
    this.aiNoCrate = false; this.aiChaseT = 0; this.aiWanderT = 0;
    const me = this.activeCat();
    if (!me) return;
    const cr = this._aiCrate(me);
    const enemy = this.cats.find(c => c.team === 0 && c.alive);
    if (cr && Math.abs(cr.x - me.x) < 1200) this.aiGoalX = cr.x;                    // ящик — забрать
    else if (enemy && Math.random() < 0.6) this.aiGoalX = clamp(enemy.x + rand(-280, 280), 60, WORLD_W - 60);
    else this.aiGoalX = clamp(me.x + rand(-450, 450), 60, WORLD_W - 60);            // перемещение
  },

  /* движение ИИ в свой ход: к цели, обходя воду, обрывы и лаву; упёрся —
     прыжок и смена цели; тупик у воды/обрыва — новая цель, а ящик за
     препятствием считается мёртвым (больше не тратим на него ходы).
     Дошёл и ждём таймера выстрела — блуждаем, чтобы не стоять столбом.
     aiDir читает applyCatControl */
  aiThink(dt) {
    const me = this.activeCat();
    if (!me || !me.alive) { this.aiDir = 0; return; }
    let gx = this.aiGoalX;
    const cr = this._aiCrate(me);
    let chasing = false;
    if (cr && !this.aiNoCrate && Math.abs(cr.x - me.x) < 1200) { // ящик важнее плана
      gx = cr.x; chasing = true;
      this.aiChaseT += dt;
      // дотянуться до ящика важнее таймера выстрела
      if (Math.abs(gx - me.x) > 60) this.aiT = Math.max(this.aiT, Math.min(4.0, Math.abs(gx - me.x) / WALK_SPEED));
      if (this.aiChaseT > 4.5) this.aiNoCrate = true; // долго не можем подбежать — бросаем ящик
    } else this.aiChaseT = 0;
    const dx = gx - me.x;
    let dir = Math.abs(dx) > 14 ? Math.sign(dx) : 0;
    let blocked = false;
    if (dir !== 0 && me.onGround) { // в воздухе не «блокируемся»: дуга прыжка уже задана
      const px = me.x + dir * 26;
      blocked = this._inWater(px, me.y + 6) ||          // вода — не идём
        !this.terrain.isSolid(px, me.y + 30) ||         // обрыв/крутой склон — не срываемся
        this.lavas.some(l => Math.abs(l.x - px) < 34 && Math.abs(l.y - me.y) < 46); // своя лава — обходим
      if (blocked) {
        dir = 0;
        if (chasing) { // ящик за водой/обрывом — в мёртовые, не трать на него ходы
          this.aiNoCrate = true;
          this.aiDeadCrates.push(cr.x);
        }
      }
    }
    this.aiDir = dir;
    // тупик: уперлись в воду/обрыв/лаву — ищем обход новой целью
    if (blocked) {
      this.aiBlockedT += dt;
      if (this.aiBlockedT > 0.5) {
        this.aiBlockedT = 0;
        this.aiGoalX = clamp(me.x + rand(-400, 400), 60, WORLD_W - 60);
      }
    } else this.aiBlockedT = 0;
    // дошли до цели, а выстрел ещё не время — блуждаем рядом, а не стоим
    if (dir === 0 && !blocked && !chasing) {
      this.aiWanderT += dt;
      if (this.aiWanderT > 0.4) {
        this.aiWanderT = 0;
        this.aiGoalX = clamp(me.x + rand(-380, 380), 60, WORLD_W - 60);
      }
    } else this.aiWanderT = 0;
    // упёрся в стену (хотим идти, но стоит): прыжок и новая цель
    if (dir !== 0 && Math.abs(me.vx) < 25) {
      this.aiStuckT += dt;
      if (this.aiStuckT > 0.5) {
        this.aiJump = true; this.aiStuckT = 0;
        this.aiGoalX = clamp(me.x + rand(-320, 320), 60, WORLD_W - 60);
      }
    } else this.aiStuckT = 0;
  },

  aiShoot() {
    const me = this.activeCat();
    const target = this.cats.find(c => c.team === 0 && c.alive);
    if (!me || !me.alive || !target) return;
    this.aiDir = 0; this.aiJump = false; // стреляем на месте
    const dTar = dist(me.x, me.y, target.x, target.y);
    /* ситуативно: молоко — когда ранен; валерьянка усыпляет близкого врага
       (его следующий ход сгорает); пузырь распихивает близкого врага.
       Остальное — взвешенный пул: конечное оружие предпочтительнее
       бесконечного, повтор прошлого выстрела штрафуется, авиаудар/лава —
       только вдаль (вблизи подорвали бы себя) */
    let wi = -1;
    if (me.hp < 45 && me.ammo[MILK_WI] > 0 && Math.random() < 0.5) wi = MILK_WI;
    if (wi < 0 && dTar < 260) {
      const val = WEAPONS.findIndex(w => w.key === 'valerian');
      const bal = WEAPONS.findIndex(w => w.field === 'push');
      if (val >= 0 && me.ammo[val] > 0 && !target.sleeping && Math.random() < 0.45) wi = val;
      else if (bal >= 0 && me.ammo[bal] > 0 && Math.random() < 0.3) wi = bal;
    }
    /* молния: баллистика не нужна — tryFire сам возьмёт ближайшего врага
       целью (fallbackAirTarget); берём с вероятностью, если заряд есть */
    if (wi < 0 && Math.random() < 0.5) {
      const zwi = WEAPONS.findIndex(w2 => w2.zap);
      if (zwi >= 0 && me.ammo[zwi] > 0) wi = zwi;
    }
    if (wi < 0) {
      const pool = [], wts = [];
      WEAPONS.forEach((w, i) => {
        if (!w.ai || i === MILK_WI || w.zap || !(me.ammo[i] > 0)) return;
        if ((w.plane || w.lava) && dTar < 320) return;
        let wt = w.ammo === Infinity ? 1 : 3;
        if (i === this.aiLastW) wt *= 0.3; // не одно и то же подряд
        pool.push(i); wts.push(wt);
      });
      if (pool.length) wi = aiWeightedPick(pool, wts);
    }
    if (wi < 0) { this.skipTurn(); return; }
    this.aiLastW = wi;
    if (wi === MILK_WI) { // вылить молоко себе под лапы
      this.tryFire(1, -Math.PI / 2 + rand(-0.25, 0.25), rand(18, 32), MILK_WI);
      return;
    }
    const w = WEAPONS[wi];
    if (w.zap) { // молния: угол не важен — целью станет ближайший враг
      this.tryFire(1, rand(-Math.PI, -0.2), 50, wi);
      return;
    }
    let best = null, bestD = 1e9;
    for (let angDeg = -176; angDeg <= -6; angDeg += 4) {
      for (let pw = 22; pw <= 100; pw += 8) {
        const d = this.simShotDistance(me, target, angDeg * Math.PI / 180, pw, w);
        if (d < bestD) { bestD = d; best = { a: angDeg, p: pw }; }
      }
    }
    if (!best) best = { a: -45, p: 60 };
    const noise = bestD < 70 ? 2.5 : 6;
    const a = (best.a + rand(-noise, noise)) * Math.PI / 180;
    const pw = clamp(best.p + rand(-6, 6), 15, 100);
    this.tryFire(1, a, pw, wi);
  },

  simShotDistance(cat, target, angle, power, w) {
    const v = lerp(w.minV, w.maxV, power / 100);
    let x = cat.x + Math.cos(angle) * 24, y = cat.y - 4 + Math.sin(angle) * 24;
    let vx = Math.cos(angle) * v, vy = Math.sin(angle) * v;
    const dt = 1 / 30;
    let best = dist(x, y, target.x, target.y);
    for (let i = 0; i < 240; i++) {
      vx += this.wind * 30 * w.wind * dt;
      vy += GRAV * w.grav * dt;
      x += vx * dt; y += vy * dt;
      const d = dist(x, y, target.x, target.y);
      if (d < best) best = d;
      if (best < 8) return best;
      if (this.terrain.isSolid(x, y)) return best;
      if (y > WORLD_H + 100 || x < -200 || x > WORLD_W + 200) return best;
    }
    return best;
  }
});
