'use strict';
/* Частицы, флоатеры, тосты и прочий визуал — расширение Game (Game.prototype).
   Грузится ПОСЛЕ game.js (порядок — в index.html). Граница кластера: методы этого файла
   НЕ трогают состояние котов/ландшафта/снарядов — только particles/floaters/chestFx/
   birds/beams/shake. milkSplash/gasSplash остались в game.js: они меняют hp/sleeping
   (разрешение оружия, не визуал). Тела методов перенесены дословно. */

Object.assign(Game.prototype, {
  /* ---------- частицы и всплывашки ---------- */

  /* colors — необязательная палитра (pick из массива); без неё — дефолт по типу */
  spawnParticles(kind, x, y, n, colors) {
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break;
      const a = rand(TAU), sp = rand(30, 160);
      this.particles.push({
        kind, x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(20, 90),
        life: 0, max: rand(0.5, 1.1), size: rand(2, 5),
        color: colors ? pick(colors) : (kind === 'fur' ? pick(['#e8a24c', '#d98f3e', '#f2b968', '#c9c9c9', '#eeeeee']) : '#9a7b5a'),
      });
    }
  },

  spawnExplosionFx(x, y, r) {
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: 0.18, size: r * 1.15, color: '#fff3c0' });
    // ударная волна: расходящееся кольцо (визуал, по земле не бьёт)
    this.particles.push({ kind: 'ring', x, y, vx: 0, vy: 0, life: 0, max: 0.35, size: r, color: '#ffffff' });
    for (let i = 0; i < 20; i++) {
      const a = rand(TAU), sp = rand(60, 340) * (r / 60);
      this.particles.push({
        kind: 'fire', x: x + Math.cos(a) * rand(r * 0.3), y: y + Math.sin(a) * rand(r * 0.3),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0, max: rand(0.3, 0.7), size: rand(4, 11),
        color: pick(['#ffd25c', '#ff9d3c', '#ff6b35', '#ffe9a0']),
      });
    }
    for (let i = 0; i < 10; i++) {
      this.particles.push({
        kind: 'smoke', x: x + rand(-r * 0.5, r * 0.5), y: y + rand(-r * 0.5, r * 0.5),
        vx: rand(-30, 30), vy: rand(-70, -20),
        life: 0, max: rand(0.8, 1.6), size: rand(10, 22), color: '#5a5a66',
      });
    }
    for (let i = 0; i < 12; i++) {
      const a = rand(-Math.PI, 0), sp = rand(120, 380);
      this.particles.push({
        kind: 'dirt', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.6, 1.3), size: rand(3, 7), color: pick(['#8a5a33', '#6e4527', '#a2703f']),
      });
    }
  },

  spawnMilkFx(x, y) {
    for (let i = 0; i < 16; i++) {
      const a = rand(-Math.PI, 0), sp = rand(60, 260);
      this.particles.push({
        kind: 'drop', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.5, 1.0), size: rand(3, 7), color: pick(['#ffffff', '#eef4ff', '#dce8ff']),
      });
    }
  },

  spawnDeathFx(cat, cause) {
    this.spawnParticles('fur', cat.x, cat.y, 14);
    this.particles.push({ kind: 'soul', x: cat.x, y: cat.y - 10, vx: 0, vy: -55, life: 0, max: 1.6, size: 22, color: '#ffffff' });
    // причина смерти в скобках — чем закончился кот, видно на месте, а не только на финальном экране
    const word = cause && DEATH_CAUSE_WORD[cause];
    this.addFloater(cat.x, cat.y - 52, cat.name + ' — в котский раж!' + (word ? ' (' + word + ')' : ''), '#ffb0b0');
  },

  /* конфетти победы: сыплется сверху по всему кадру (локально, у победившей
     стороны — endMatch решает, кому показывать). gold=true — золотой залп
     «MVP матча» для финального экрана (та же физика порхания, только палитра
     золотая и кусков побольше); зовётся из main.js, когда оверлей финального
     экрана появляется строкой «🏆 MVP матча». Вызовы со старыми тремя
     аргументами (endMatch) не изменились — палитра по умолчанию */
  spawnConfetti(x0, x1, yTop, gold) {
    const pal = gold
      ? ['#ffd479', '#ffb35c', '#fff3c4', '#ffe9b0', '#ffffff', '#f6c453']
      : ['#ff6b6b', '#ffd479', '#6fdc6f', '#7db4ff', '#e88ec7', '#ffffff', '#ffb35c'];
    const n = gold ? 130 : 90;
    for (let i = 0; i < n; i++) {
      this.particles.push({
        // спавним чуть выше кадра и роняем быстро — иначе успевают
        // истлеть, не попадя в экран
        kind: 'confetti', x: rand(x0, x1), y: yTop - rand(10, 220),
        vx: rand(-40, 40), vy: rand(150, 300),
        life: 0, max: rand(2.4, 3.8), size: rand(4, 7),
        color: pick(pal),
      });
    }
  },

  /* кот утонул: брызги у поверхности и светлая душа */
  spawnDrownFx(cat) {
    this.spawnWaterSplashFx(cat.x, OCEAN_Y + 4, 20);
    this.particles.push({ kind: 'soul', x: cat.x, y: OCEAN_Y - 14, vx: 0, vy: -55, life: 0, max: 1.6, size: 22, color: '#ffffff' });
    this.addFloater(cat.x, OCEAN_Y - 56, cat.name + ' — утонул!', '#9fd8ff');
  },

  /* Приземление кота: облачко пыли из-под лап + глухой удар о землю.
     vy — скорость касания: чем тяжелее падение, тем гуще пыль и громче звук;
     падение с уроном (порог 820, как в updateCats) ещё и коротко трясёт кадр.
     Вызывается симулятором сразу (updateCats) и наблюдателем по событию
     'land' (applySnapshot) — эффект видят обе стороны мультиплеера. */
  spawnLandFx(c, vy) {
    const hard = clamp((vy - LAND_FX_VY) / 600, 0, 1); // 0 — мягкий спуск, 1 — падение с неба
    const n = 3 + Math.round(hard * 5);
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
      const side = i % 2 === 0 ? -1 : 1; // пыль разлетается в обе стороны от лап
      this.particles.push({
        kind: 'puff', x: c.x + side * rand(3, 11), y: c.y + c.r - 2,
        vx: side * rand(24, 80) * (0.6 + hard), vy: rand(-38, -10) * (0.7 + hard * 0.6),
        life: 0, max: rand(0.35, 0.6), size: rand(3, 5) + hard * 2, color: '#c9b28c',
      });
    }
    if (vy > 700) this.spawnParticles('dirt', c.x, c.y + c.r - 4, 5); // тяжёлое падение — горстка земли
    Sfx.thud(0.25 + hard * 0.75);
    if (vy > 820) this.shake = Math.min(20, this.shake + 5);
  },

  /* Вспышка выстрела у дула: конус искр из ствола + тёплая вспышка + дымок.
     heavy — тяжёлое оружие (базука/тяжёлый корм/клубок/мина): ярче и крупнее,
     дыма гуще, и кадр коротко толкает (отдача читается периферийным зрением).
     Вызывается симулятором сразу (tryFire) и наблюдателем по событию 'shot'
     (applySnapshot) — картинка одинакова у обеих сторон мультиплеера. */
  spawnMuzzleFx(x, y, ang, heavy) {
    const n = heavy ? 7 : 4;
    for (let i = 0; i < n; i++) {
      if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
      const a = ang + rand(-0.5, 0.5);
      const sp = rand(heavy ? 130 : 80, heavy ? 330 : 210);
      this.particles.push({
        kind: 'spark', x, y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.12, 0.28), size: rand(2, heavy ? 4.5 : 3.5),
        color: pick(['#ffd25c', '#ff9d3c', '#ffe9a0']),
      });
    }
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: heavy ? 0.2 : 0.14, size: heavy ? 26 : 15, color: '#fff3c0' });
    /* Дымок из ствола: тонкие клубы тянутся по направлению выстрела и взмывают
       (тип 'smoke' — подъём и рост в updateParticles); у тяжёлого гуще и живёт
       дольше. Светло-серый — читается и на небе, и в тьме пещеры. */
    const ns = heavy ? 3 : 2;
    for (let i = 0; i < ns; i++) {
      if (this.particles.length > 420) break; // тот же потолок
      const a = ang + rand(-0.3, 0.3);
      const sp = rand(heavy ? 40 : 26, heavy ? 88 : 58);
      this.particles.push({
        kind: 'smoke',
        x: x + Math.cos(a) * rand(2, 9), y: y + Math.sin(a) * rand(2, 9),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(8, 20),
        life: 0, max: rand(heavy ? 0.7 : 0.55, heavy ? 1.15 : 0.85),
        size: rand(heavy ? 4 : 3, heavy ? 6.5 : 4.5),
        color: pick(['#9aa0ab', '#b3b8c1']),
      });
    }
    // короткий толчок кадра под тяжёлый выстрел (затухает за ~0.1 с)
    if (heavy) this.shake = Math.min(20, this.shake + 3);
  },

  /* Искры с торцов балки при установке: визуальное продолжение стального
     «шшш-звинга» (Sfx.beamSet) — из обоих торцов балки вылетают искры,
     а кадр коротко толкает (±2 px): установка чувствуется даже
     периферийным зрением. Вызывается симулятором сразу (placeBeam) и наблюдателем по
     операции 'beam' (applySnapshot) — картинка одинакова у обеих сторон
     мультиплеера, протокол не тронут. */
  spawnBeamFx(x, y, ang) {
    const cos = Math.cos(ang), sin = Math.sin(ang);
    for (const s of [-1, 1]) { // оба торца балки
      const ex = x + cos * s * BEAM_LEN / 2;
      const ey = y + sin * s * BEAM_LEN / 2;
      for (let i = 0; i < 4; i++) {
        if (this.particles.length > 420) break; // тот же потолок, что у spawnParticles
        // искры сыплются наружу от торца: вдоль продолжения балки + разлёт,
        // с лёгким подбросом вверх — осыпаются с гравитацией (ветка spark)
        const a = ang + (s > 0 ? 0 : Math.PI) + rand(-0.9, 0.9);
        const sp = rand(90, 260);
        this.particles.push({
          kind: 'spark', x: ex, y: ey,
          vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - rand(20, 90),
          life: 0, max: rand(0.18, 0.4), size: rand(1.5, 3.5),
          color: pick(['#ffe9a0', '#ffd25c', '#fff7d6', '#ff9d3c']),
        });
      }
    }
    // лёгкий толчок кадра: тяжёлую балку забивали в грунт (затухает за ~0.06 с)
    this.shake = Math.min(20, this.shake + 2);
  },

  /* всплеск в воде (снаряд тонул или кот падал) */
  spawnWaterSplashFx(x, y, n) {
    n = n || 10;
    for (let i = 0; i < n; i++) {
      const a = rand(-Math.PI, 0), sp = rand(80, 320);
      this.particles.push({
        kind: 'drop', x: x + rand(-6, 6), y,
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 0, max: rand(0.5, 1.0), size: rand(3, 7),
        color: pick(['#bfe3ff', '#8ec9f5', '#ffffff']),
      });
    }
  },

  /* искры и вспышка в месте удара молнии: вызывает симулятор при выстреле
     и гость из события {k:'zap'} — картинка у обеих сторон одинаковая */
  spawnZapFx(x, y) {
    for (let i = 0; i < 18; i++) {
      const a = rand(TAU), sp = rand(80, 380);
      this.particles.push({
        kind: 'spark', x: x + rand(-8, 8), y: y + rand(-8, 8),
        vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - 60,
        life: 0, max: rand(0.25, 0.6), size: rand(2, 4),
        color: pick(['#dff2ff', '#9fd0ff', '#ffffff', '#cfe6ff']),
      });
    }
    this.particles.push({ kind: 'flash', x, y, vx: 0, vy: 0, life: 0, max: 0.22, size: 70, color: '#dff0ff' });
  },

  /* Визуал выстрела рейлгана: сам луч (this.beams — тает за RAIL_BEAM_T),
     синие искры у дула и в каждой точке попадания, короткий толчок кадра.
     Звук отдельный (Sfx.railgun — играет вызывающая сторона: симулятор в
     tryFire, наблюдатель из события 'rail'). Вызывается симулятором и
     наблюдателем — картинка одинакова на обеих сторонах, протокол не тронут */
  _railFx(sx, sy, ang, w, hitCats) {
    const dx = Math.cos(ang), dy = Math.sin(ang);
    const len = railgunRayLen(sx, sy, dx, dy, w.railgun.dist);
    this.beams.push({ x: sx, y: sy, ang, ex: sx + dx * len, ey: sy + dy * len, t: 0 });
    this.spawnParticles('spark', sx + dx * 22, sy + dy * 22, 6, RAIL_SPARK); // вспышка у дула
    for (const c of hitCats) this.spawnParticles('spark', c.x, c.y, 4, RAIL_SPARK);
    this.shake = Math.min(20, this.shake + 4); // короткий толчок кадра (как у балки, громче)
  },

  /* Пролом в море: взрыв соединил полость с океаном — брызги у места
     пролома и вдоль верха затапливаемой пещеры + всплеск. Сам уровень
     растёт в terrain.updateFloods (тикает из update — обе стороны MP
     детектят затопление локально из тех же операций, протокол не тронут);
     кот в затапливаемой пещере тонет по мере прихода воды (маска) */
  _floodFx(fl, x, y) {
    /* вызывающие передают то результат terrain.explode/beamHole ({removed, floods}),
       то массив областей затопления напрямую — нормализуем (иначе объект
       проваливался бы по !fl.length и всплеск не играл) */
    const regs = fl && fl.floods ? fl.floods : fl;
    if (!regs || !regs.length) return;
    Sfx.splash();
    this.spawnWaterSplashFx(x, Math.max(y, OCEAN_Y + 4), 12);
    for (const f of regs) {
      const n = clamp(((f.x1 - f.x0) / 70) | 0, 2, 7);
      for (let i = 0; i < n; i++) {
        this.spawnWaterSplashFx(rand(f.x0 + 6, f.x1 - 6), f.yTop + 8, 3);
      }
    }
  },

  /* Опциональный 5-й аргумент tag — метка-владелец (например, кот, по которому
     прошёл урон): damageCat считает по ней живые флоатеры того же кота и
     складывает новые столбиком (см. DMG_STACK_DY в game.js). У остальных
     вызовов аргумент не передаётся — поведение как раньше */
  addFloater(x, y, text, color, tag) {
    const f = { x, y, text, color, life: 0, max: 1.3 };
    if (tag !== undefined) f.tag = tag;
    this.floaters.push(f);
    return f;
  },

  updateParticles(dt) {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life += dt;
      if (p.life >= p.max) { this.particles.splice(i, 1); continue; }
      if (p.kind === 'fire') { p.vy += 300 * dt; p.vx *= 1 - 1.5 * dt; }
      else if (p.kind === 'smoke') { p.vy -= 20 * dt; p.size += 14 * dt; }
      else if (p.kind === 'trail') { p.vx *= 1 - 3 * dt; p.vy *= 1 - 3 * dt; } // точка хвоста тормозит, не улетает с траектории
      else if (p.kind === 'spark') { p.vy += 500 * dt; p.vx *= 1 - 2 * dt; }
      else if (p.kind === 'confetti') {
        p.vy = Math.min(240, p.vy + 160 * dt);
        p.x += Math.sin(p.life * 5 + p.size * 3) * 36 * dt; // конфетти порхает
      }
      else if (p.kind === 'dirt' || p.kind === 'drop' || p.kind === 'fur') {
        p.vy += 800 * dt;
        if (this.terrain && this.terrain.isSolid(p.x, p.y + p.size)) {
          p.vy = -p.vy * 0.35; p.vx *= 0.7; p.y -= 2;
          if (Math.abs(p.vy) < 30) p.vy = 0;
        }
      } else if (p.kind === 'soul') {
        p.x += Math.sin(p.life * 6) * 22 * dt;
      }
      p.x += p.vx * dt;
      p.y += p.vy * dt;
    }
    for (let i = this.floaters.length - 1; i >= 0; i--) {
      const f = this.floaters[i];
      f.life += dt;
      f.y -= 42 * dt;
      if (f.life >= f.max) this.floaters.splice(i, 1);
    }
  },

  /* анимации смерти сундуков — чисто визуальные, крутятся у обеих сторон:
     open — крышка открывается и сундук тает; bite — зубастая крышка хлопает
     как челюсть (звук «хрум» и щепки в момент захлопывания) */
  updateChestFx(dt) {
    for (let i = this.chestFx.length - 1; i >= 0; i--) {
      const fx = this.chestFx[i];
      const prev = fx.t;
      fx.t += dt;
      if (fx.kind === 'bite' && prev < 0.55 && fx.t >= 0.55) {
        this.spawnParticles('dirt', fx.x, fx.y - 6, 4);
        Sfx.meow(1.5, 0.1, 0.12); // «хрум»
      }
      if (fx.t >= (fx.kind === 'bite' ? 1.0 : 0.8)) this.chestFx.splice(i, 1);
    }
  },

  /* птичьи стайки — фоновый колорит неба: летят поперёк ЭКРАНА (дальний
     план, от прокрутки карты не зависят); чисто визуальные, по сети не едут */
  updateBirds(dt) {
    this.birdT -= dt;
    if (this.birdT <= 0) {
      this.birdT = rand(12, 26);
      const dir = Math.random() < 0.5 ? 1 : -1;
      this.birds.push({
        x: dir > 0 ? -160 : VIEW_W + 160,
        y: rand(60, 300), v: dir * rand(55, 105),
        n: 3 + ((Math.random() * 4) | 0), ph: rand(TAU),
      });
    }
    for (let i = this.birds.length - 1; i >= 0; i--) {
      const b = this.birds[i];
      b.x += b.v * dt;
      if (b.x < -320 || b.x > VIEW_W + 320) this.birds.splice(i, 1);
    }
  },

  /* тост «<кот> уходит(ят) под воду…» — общий для симулятора и наблюдателя
     (наблюдателю его «озвучивает» событие die с water:true). Настоящее
     время вместо прошедшего: имена коты могут быть любыми, а рода у
     имён нет — «утоп/утонула» честно не выбрать */
  _drownToastText(cats) {
    return cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' уходят под воду…' : ' уходит под воду…');
  },

  /* тост «Молоко: <кот> +N, …» — общий для симулятора и наблюдателя */
  _milkToastText(nm, cs) {
    const parts = [];
    for (const h of cs) {
      const c = this.catAt(h[0], h[1]);
      parts.push((c ? c.name : 'Кот') + ' +' + h[2]);
    }
    return (nm || 'Молоко') + ': ' + parts.join(', ');
  },

  /* тост «Валерьяновый дым: <кот> клюёт носом!» — общий для симулятора и
     наблюдателя; имя оружия — из таблицы (в MP гость получает таблицу
     хоста), формулировка без глаголов прошедшего времени: имена коты
     могут быть любыми, а рода у имён нет */
  _gasToastText(cats) {
    const w = WEAPONS.find(x => x.key === 'valerian');
    const nm = (w && w.name) ? w.name : 'Валерьяновый дым';
    return nm + ': ' + cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' клюют носом!' : ' клюёт носом!');
  },

  /* тост «Лава: <кот> горит(ят)!» — общий для симулятора и наблюдателя.
     nm — имя источника огня («Лава» / «Огонь» огнемёта): механика горения
     общая, а понять, кто именно жжёт кота, игрок должен сразу */
  _burnToastText(cats, nm) {
    return (nm || 'Лава') + ': ' + cats.map(c => c.name).join(', ') + (cats.length > 1 ? ' горят!' : ' горит!');
  }
});
