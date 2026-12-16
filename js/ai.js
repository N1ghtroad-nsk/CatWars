'use strict';
/* ИИ команды «Дворовые» (mode 'ai', команда 1) — расширение Game (Game.prototype)
   плюс top-level хелпер взвешенного выбора оружия. Грузится ПОСЛЕ game.js
   (порядок — в index.html). Граница кластера: пишет только ai-поля и aiDeadCrates,
   зовёт общие методы хода (tryFire/skipTurn/activeCat/fallbackAirTarget);
   состояние котов, снарядов и ландшафта не трогает. Тела перенесены дословно. */

/* взвешенный случайный выбор (пул оружия ИИ: конечное тяжелее бесконечного) */
function aiWeightedPick(items, wts) {
  let sum = 0;
  for (const wt of wts) sum += wt;
  let r = Math.random() * sum;
  for (let i = 0; i < items.length; i++) { r -= wts[i]; if (r <= 0) return items[i]; }
  return items[items.length - 1];
}

/* дистанция отхода после выстрела (px): взрыв/мина/поле ложатся ВОЗЛЕ ЦЕЛИ,
   и бот должен убежать из-под урона за окно отхода (RETREAT_T 3 с ×
   WALK_SPEED 150 ≈ 450 px пути). Диапазон перекрывает основные радиусы
   опасности (горшок 105, мина triggerR 84, мята/чёрная дыра 90–95 + слабое
   тянущее поле); кламп к краям мира — как у aiPlanTurn */
const AI_RETREAT_MIN = 220;
const AI_RETREAT_MAX = 380;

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

  /* враг у кромки: обрыв или вода рядом — откидка сместит его вниз или в море.
     пробы как в aiThink: грунт на уровне лап и вода по бокам от кота */
  _aiEdgeNear(c) {
    const t = this.terrain;
    for (const s of [-1, 1]) {
      const px = c.x + s * 40;
      if (!t.isSolid(px, c.y + 30) || this._inWater(px, c.y + 6)) return true;
    }
    return false;
  },

  /* оценка цели атаки (больше — лучше): раненого выгодно добить, ближнего
     легче достать, у кромки откидка доделывает за нас; джитер — бот не робот */
  _aiScoreTarget(me, e) {
    const d = dist(me.x, me.y, e.x, e.y);
    let s = (1 - e.hp / 100) * 2.2;   // раненый — добить (0..2.2)
    if (e.hp <= 35) s += 1.2;          // почти мёртв — фраг почти гарантирован
    s -= d / 900;                      // дальше — труднее дотянуться и попасть
    if (this._aiEdgeNear(e)) s += 1.4; // у кромки — сместим откидкой
    return s + rand(-0.35, 0.35);
  },

  /* самая выгодная цель из живых врагов (null — врагов нет) */
  _aiPickTarget(me) {
    let best = null, bs = -1e9;
    for (const e of this.cats) {
      if (!e.alive || e.team === me.team) continue;
      const s = this._aiScoreTarget(me, e);
      if (s > bs) { bs = s; best = e; }
    }
    return best;
  },

  /* отход после выстрела: взрыв/мина/поле ложатся ВОЗЛЕ ЦЕЛИ, и бот, продолжая
     идти на цель, заходит в урон СОБСТВЕННОГО выстрела (мята/чёрная дыра тянут
     всех к центру поля — включая стрелявшего, мина срабатывает на ЛЮБОГО кота,
     бомбы авиаудара падают на цель, молния оставляет лужу лавы на месте удара).
     Поэтому цель перемещения разворачивается ПРОТИВОПОЛОЖНО от точки угрозы;
     в окне отхода aiThink не гоняется за ящиками (цель «бежать» важнее
     «ящик важнее плана»). Точка угрозы: для молнии/авиаудара/лавого удара —
     БЛИЖАЙШИЙ ВРАГ (tryFire сам берёт его целью: airTarget в ход бота пуст —
     человек не целится в ход бота), для баллистики и молока — цель прицела
     бота. Вызывается только при УСПЕШНОМ tryFire */
  _aiRetreat(me, threatX) {
    const dir = threatX >= me.x ? -1 : 1; // ПРОТИВ от точки угрозы
    this.aiGoalX = clamp(me.x + dir * rand(AI_RETREAT_MIN, AI_RETREAT_MAX), 60, WORLD_W - 60);
    this.aiWanderT = 0; this.aiBlockedT = 0; this.aiStuckT = 0;
  },

  /* начало хода ИИ: время на раздумья, цель атаки и цель перемещения —
     ящик припасов > сблизиться с выбранной целью > случайное перемещение */
  aiPlanTurn() {
    this.aiT = rand(1.6, 3.0);
    this.aiDir = 0; this.aiJump = false; this.aiStuckT = 0; this.aiBlockedT = 0;
    this.aiNoCrate = false; this.aiChaseT = 0; this.aiWanderT = 0;
    const me = this.activeCat();
    if (!me) return;
    this.aiTarget = this._aiPickTarget(me); // цель на ход: добить раненого / ближнего / у кромки
    const cr = this._aiCrate(me);
    if (cr && Math.abs(cr.x - me.x) < 1200) this.aiGoalX = cr.x;                    // ящик — забрать
    else if (this.aiTarget && Math.random() < 0.6) this.aiGoalX = clamp(this.aiTarget.x + rand(-280, 280), 60, WORLD_W - 60);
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
    /* отход после выстрела (фаза flight + открытое окно): НЕ гоняемся за
       ящиками — цель теперь «бежать» (aiGoalX развернут в aiShoot ПРОТИВ от
       точки угрозы); погоня за ящиком на стороне взрыва вытащила бы бота
       обратно в зону собственного взрыва (мята/мина/бомбы) */
    const retreating = this.phase === 'flight' && this.retreatT > 0;
    let gx = this.aiGoalX;
    const cr = retreating ? null : this._aiCrate(me);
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
    if (!me || !me.alive) return;
    /* цель на ход: закоммичена в aiPlanTurn (бот не метается между выстрелами);
       если она погибла (или хода не было) — выбираем заново по той же оценке */
    let target = this.aiTarget;
    if (!target || !target.alive) target = this._aiPickTarget(me);
    this.aiTarget = target;
    if (!target) return;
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
    const w = WEAPONS[wi];
    /* точка угрозы (откуда разлетится урон): для молнии/авиаудара/лавого удара
       tryFire сам берёт БЛИЖАЙШИМ врагом (airTarget в ход бота пуст — человек
       не целится в ход бота), для баллистики и молока бот целится в aiTarget */
    const threatX = (w.zap || w.plane || w.lava) ? this.fallbackAirTarget(1, me).x : target.x;
    if (wi === MILK_WI) { // вылить молоко себе под лапы (и отойти от врага)
      if (this.tryFire(1, -Math.PI / 2 + rand(-0.25, 0.25), rand(18, 32), MILK_WI)) this._aiRetreat(me, threatX);
      return;
    }
    if (w.zap) { // молния: угол не важен — целью станет ближайший враг
      if (this.tryFire(1, rand(-Math.PI, -0.2), 50, wi)) this._aiRetreat(me, threatX);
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
    if (this.tryFire(1, a, pw, wi)) this._aiRetreat(me, threatX);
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
