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

/* Блокировка выстрела («оружие в лапах» врага): оружие и угол фиксируются
   AI_AIM_T секунд ДО выстрела (aiLockAim) — кот перестаёт блуждать, садится
   и поднимает ствол на цель (render._holdWeapon рисует его из foeAim): враг
   виден как живой игрок, и заблокированная баллистика не устаревает от
   движения. aiShoot стреляет заблокированным планом */
const AI_AIM_T = 1.0;

/* Ловушка мимика (идея бэклога №32): ящик развозки — ловушка для котов
   (MIMIC_CHANCE 0.24, зуб под крышкой виден игроку). Бот НЕ гоняется за
   мимиком как за призом (_aiCrate его пропускает — укус стоил бы 25 hp),
   но приземлившийся мимик РЯДОМ с врагом — возможность: подорвать ящик
   выстрелом издалека, содержимое детонирует НА МЕСТЕ ящика (crateBoom) и
   бьёт по врагу. Содержимое скрыто — подальше держим ВСЕХ своих: самый
   большой взрыв в пуле ящиков — динамит 120, самый большой радиус поля —
   мята 240 (чёрная дыра 200), поэтому своя сторона не ближе AI_MIMIC_SAFE */
const AI_MIMIC_R = 120;             // «рядом с врагом»: жертва в этом радиусе от ящика
const AI_MIMIC_SAFE = 300;          // бот и его коты не ближе этого радиуса к ящику
const AI_MIMIC_HIT_D = 80;          // достижимость: лучшее сближение хуже — трата патронов (помеха)
const AI_MIMIC_TRAP_CHANCE = 0.65;  // бот не робот — иногда упускает возможность

Object.assign(Game.prototype, {
  /* ящик, за которым ИИ пойдёт: ближайший приземлившийся, который не
     «мёртвый» — бот уже упирался в воду/обрыв по его пути (aiDeadCrates),
     чтобы не тратить ходы на недостижимые бонусы. Мимик НЕ приз, а ловушка
     (укус 25): за мимиком не ходим — вместо этого может быть подорван
     выстрелом издалека, если рядом враг (_aiMimicTrap) */
  _aiCrate(me) {
    let best = null, bd = 1e9;
    for (const c of this.crates) {
      if (!c.landed || c.mimic || this.aiDeadCrates.some(dx => Math.abs(dx - c.x) < 40)) continue;
      const d = Math.abs(c.x - me.x);
      if (d < bd) { bd = d; best = c; }
    }
    return best;
  },

  /* мимик РЯДОМ с врагом — подорвать ящик выстрелом издалека: содержимое
     детонирует НА МЕСТЕ ящика (crateBoom), враг в AI_MIMIC_R получает
     сполна. Пул — баллистика, взрывающаяся при ударе (w.ai, radius > 0,
     без отскока/раннера/молнии/авиаудара — ящик они не наводят): прямое
     попадание детонирует ящик, промах рядом — цепная детонация взрывом
     снаряда (radius + 16). Своя сторона (бот и его коты) держится дальше
     AI_MIMIC_SAFE — содержимое скрыто, поля тянут к центру на 200–240.
     null — возможности нет (условия не складываются или выстрел недостижим) */
  _aiMimicTrap(me) {
    if (Math.random() >= AI_MIMIC_TRAP_CHANCE) return null;
    let trap = null, bestD = 1e9;
    for (const cr of this.crates) {
      if (!cr.landed || !cr.mimic) continue;
      if (dist(me.x, me.y, cr.x, cr.y) < AI_MIMIC_SAFE) continue; // бот близко — подорвётся сам
      let ownNear = false, foeNear = false;
      for (const c of this.cats) {
        if (!c.alive || c === me) continue;
        const d = dist(c.x, c.y, cr.x, cr.y);
        if (c.team === me.team) { if (d < AI_MIMIC_SAFE) { ownNear = true; break; } }
        else if (d <= AI_MIMIC_R) foeNear = true;
      }
      if (ownNear || !foeNear) continue; // свои в зоне взрыва или жертвы нет
      for (let i = 0; i < WEAPONS.length; i++) {
        const w = WEAPONS[i];
        if (!w.ai || i === MILK_WI || !(me.ammo[i] > 0)) continue;
        if (w.zap || w.plane || w.lava || w.runner) continue; // ящик не наводится / сбежит
        if (!(w.radius > 0) || w.bounce > 0) continue;        // взрывом при ударе, без отскока
        for (let angDeg = -176; angDeg <= -6; angDeg += 4) {
          for (let pw = 22; pw <= 100; pw += 8) {
            const d = this.simShotDistance(me, cr, angDeg * Math.PI / 180, pw, w);
            if (d < bestD) { bestD = d; trap = { cr, wi: i, a: angDeg, p: pw, d }; }
            if (bestD < 8) break; // точное попадание — лучше не бывает
          }
          if (bestD < 8) break;
        }
      }
      if (bestD < 8) break; // этот ящик уже взят с точностью — остальные не нужны
    }
    if (!trap || bestD >= AI_MIMIC_HIT_D) return null; // помеха/недостижим — трата патронов
    return trap;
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
    this.aiAim = null; this.foeAim = null; // блокировка выстрела прошлого хода не переезжает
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
    /* Блокировка выстрела: за AI_AIM_T с до выстрела фиксируем оружие и угол —
       кот стоит на месте и целится (не блуждает и не прыгает): «оружие в
       лапах» видно, а заблокированная баллистика не устаревает от движения.
       ТОЛЬКО фаза aim: в отходе (flight) aiThink ведёт кота к цели побега —
       повторная блокировка там остановила бы его посреди отхода */
    if (this.phase === 'aim') {
      if (this.aiT <= AI_AIM_T && !this.aiAim) this.aiLockAim();
      if (this.aiAim) { this.aiDir = 0; this.aiJump = false; return; }
    }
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

  /* Блокировка выстрела («оружие в лапах» врага): за AI_AIM_T с до выстрела
     фиксируем оружие и угол — кот перестаёт блуждать, садится и поднимает
     ствол на цель (render._holdWeapon рисует его из foeAim): враг виден как
     живой игрок, и заблокированная баллистика не устаревает от движения.
     Нет цели/оружия — блокировать нечего: aiShoot пересчитает на месте */
  aiLockAim() {
    const me = this.activeCat();
    if (!me || !me.alive) return;
    const plan = this._aiPlanShot(me);
    if (!plan || plan.skip) return;
    this.aiAim = plan;
    this.foeAim = { wi: plan.wi, a: plan.a, p: -1 };
  },

  /* План выстрела: оружие + угол + сила + точка угрозы — вынесен из aiShoot
     (логика выбора дословно): aiLockAim считает его за AI_AIM_T с до
     выстрела (блокировка), aiShoot стреляет. Возврат: {wi, a, pw, threatX,
     target} — стреляем; {skip: true} — оружия нет (ход пропускаем);
     null — цели нет (не стреляем) */
  _aiPlanShot(me) {
    /* тактическая ловушка (идея №32): приземлившийся мимик РЯДОМ с врагом —
       подрываем ящик выстрелом издалека: содержимое бьёт по врагу НА МЕСТЕ
       ящика, а бот и его коты держатся дальше AI_MIMIC_SAFE. Обычный выстрел
       подождёт (ловушка выгоднее: враг получает урон, не отвечая). Нет
       возможности — обычная схема ниже (цель → ситуативные ветки → пул) */
    const trap = this._aiMimicTrap(me);
    if (trap) {
      const noise = trap.d < 70 ? 2.5 : 6; // та же модель точности, что у выстрела по коту
      const a = (trap.a + rand(-noise, noise)) * Math.PI / 180;
      const pw = clamp(trap.p + rand(-6, 6), 15, 100);
      return { wi: trap.wi, a: a, pw: pw, threatX: trap.cr.x, target: null };
    }
    /* цель на ход: закоммичена в aiPlanTurn (бот не метается между выстрелами);
       если она погибла (или хода не было) — выбираем заново по той же оценке */
    let target = this.aiTarget;
    if (!target || !target.alive) target = this._aiPickTarget(me);
    this.aiTarget = target;
    if (!target) return null;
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
    if (wi < 0) return { skip: true };
    const w = WEAPONS[wi];
    /* точка угрозы (откуда разлетится урон): для молнии/авиаудара/лавого удара
       tryFire сам берёт БЛИЖАЙШИМ врагом (airTarget в ход бота пуст — человек
       не целится в ход бота), для баллистики и молока бот целится в aiTarget */
    const threatX = (w.zap || w.plane || w.lava) ? this.fallbackAirTarget(1, me).x : target.x;
    if (wi === MILK_WI) // вылить молоко себе под лапы (и отойти от врага)
      return { wi: wi, a: -Math.PI / 2 + rand(-0.25, 0.25), pw: rand(18, 32), threatX: threatX, target: target };
    if (w.zap) // молния: угол не важен — целью станет ближайший враг
      return { wi: wi, a: rand(-Math.PI, -0.2), pw: 50, threatX: threatX, target: target };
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
    const pw = w.fixedPow ? 100 : clamp(best.p + rand(-6, 6), 15, 100);
    return { wi: wi, a: a, pw: pw, threatX: threatX, target: target };
  },

  aiShoot() {
    const me = this.activeCat();
    if (!me || !me.alive) return;
    /* стреляем заблокированным планом (aiLockAim); если блокировки не было
       (или цель успела погибнуть) — пересчитываем на месте, как до блокировки */
    let plan = this.aiAim;
    if (plan && plan.target && !plan.target.alive) plan = null;
    if (!plan) plan = this._aiPlanShot(me);
    this.aiAim = null;
    if (!plan) return;
    if (plan.skip) { this.skipTurn(); return; }
    this.aiDir = 0; this.aiJump = false; // стреляем на месте
    this.aiLastW = plan.wi;
    if (this.tryFire(1, plan.a, plan.pw, plan.wi)) this._aiRetreat(me, plan.threatX);
  },

  simShotDistance(cat, target, angle, power, w) {
    const v = w.fixedPow ? w.maxV : lerp(w.minV, w.maxV, power / 100);
    let x = cat.x + Math.cos(angle) * 24, y = cat.y - 4 + Math.sin(angle) * 24;
    let vx = Math.cos(angle) * v, vy = Math.sin(angle) * v;
    const dt = 1 / 30;
    /* у травмата пуля гаснет через traumat.life: ИИ не должен выбирать
       цель, до которой резиновая пуля просто не долетит */
    const life = w.traumat ? (w.traumat.life || 0.75) : Infinity;
    let elapsed = 0;
    let best = dist(x, y, target.x, target.y);
    for (let i = 0; i < 240; i++) {
      if (elapsed >= life) break;
      vx += this.wind * 30 * w.wind * dt;
      vy += GRAV * w.grav * dt;
      x += vx * dt; y += vy * dt;
      elapsed += dt;
      const d = dist(x, y, target.x, target.y);
      if (d < best) best = d;
      if (best < 8) return best;
      if (this.terrain.isSolid(x, y)) return best;
      if (y > WORLD_H + 100 || x < -200 || x > WORLD_W + 200) return best;
    }
    return best;
  }
});
