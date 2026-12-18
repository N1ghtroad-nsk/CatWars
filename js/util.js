'use strict';

/* ============================ Утилиты ============================ */

/* Версия игры (строка 'мажор.минор.патч'): уезжает в мультиплеере при
 * рукопожатии — гость несёт её в hello, хост отвечает ver и кладёт в start;
 * при несовпадении обеим сторонам «обновите версию» и бой не начинается
 * (проверка — Net.verOk в net.js). ИНКРЕМЕНТИРОВАТЬ ПЕРЕД КАЖДЫМ КОММИТОМ
 * (патч-разряд +1: 1.0.0 → 1.0.1 — см. AGENTS.md) */
const GAME_VERSION = '1.0.57';

const TAU = Math.PI * 2;
const clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
const lerp = (a, b, t) => a + (b - a) * t;
const rand = (a = 1, b) => (b === undefined ? Math.random() * a : a + Math.random() * (b - a));
const randInt = (a, b) => Math.floor(rand(a, b + 1));
const dist = (x1, y1, x2, y2) => Math.hypot(x2 - x1, y2 - y1);
const pick = arr => arr[(Math.random() * arr.length) | 0];

// Детерминированный ГПСЧ (mulberry32) — для генерации ландшафта по seed
function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/* ============================ Звук (WebAudio, всё синтезируется) ============================ */

/* Частоты lowpass-фильтра мастер-шины: открытая (обычный звук, невидимый
   потолок — не влияет на тембр) и приглушённая (пауза: весь бой слышен
   как «под водой»). Смена — плавно, через setTargetAtTime */
const SFX_F_OPEN = 18000;
const SFX_F_MUFFLE = 420;

/* «Дыхание» приглушения: на паузе к частоте muffle-фильтра добавляется
   медленный LFO (0.2 Гц, ±60 Гц — частота плавает 360..480) — приглушённый
   бой «дышит» как под водой, а не висит статичной массой. Глубина мягко
   нарастает при закрытии фильтра и так же плавно уходит в ноль при
   открытии; осциллятор после этого сам останавливается и отсоединяется
   (на параметре не висит, в следующий раз создаётся свежий) */
const SFX_MUFFLE_LFO_HZ = 0.2;
const SFX_MUFFLE_LFO_DEPTH = 60;

/* «Голосовой бюджет» разовых звуков: не больше SFX_BURST_MAX штук в окне
   SFX_BURST_WIN секунд (см. Sfx.ensure/_voiceOk). В обычном бою потолок
   недостижим (даже очередь пулемёта — ~2.6 звука на окно), зато при ускоренном
   прокруте симуляции (отладка, ручные шаги game.update) десятки звуков,
   «запланированных» в одну миллисекунду, не складываются в пронзительный писк */
const SFX_BURST_WIN = 0.12;
const SFX_BURST_MAX = 8;

const Sfx = {
  ctx: null,
  master: null,
  filter: null,
  muted: false,
  _noiseBuf: null,
  _muffOsc: null,   // LFO «дыхания» приглушения (null — не дышит)
  _muffDepth: null, // глубина LFO (gain перед фильтром)

  /* Готов ли звук? oneShot=true — для разовых звуков (проходят через
     «голосовой бюджет», см. _voiceOk). Контекст обязан быть RUNNING: браузер
     без жеста пользователя на странице создаёт AudioContext в suspended —
     пока он suspended, currentTime ЗАМИРАЕТ, и все «запланированные» в этот
     момент звуки выстреливают одновременно в секунду разблокировки звука:
     громкий пронзительный взрыв накопленного. В обычном бою этого не случится
     (первый клик/клавиша разблокируют звук раньше первого выстрела), а при
     управлении игрой из консоли (отладка, headless-проверки) — случается
     всегда: десятки звуков молча копятся и одним писком разражаются на первом
     же реальном клике. Поэтому пока не running — НИЧЕГО не планируем
     (пробуем resume() при каждом вызове), а бюджет не даст десяткам
     перекрывающихся разовых звуков сложиться в писк при быстром прокруте
     симуляции. Лупы (ветер/дождь/гулы/жужжание) бюджет не проходят: у них
     свои guard'ы, они не накапливаются */
  ensure(oneShot = false) {
    if (this.ctx) {
      if (this.ctx.state !== 'running') {
        try { this.ctx.resume(); } catch (e) { /* повторим при следующем вызове */ }
        return false;
      }
      if (oneShot && !this._voiceOk()) return false;
      return true;
    }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      /* гейн создаётся СОГЛАСНО флагу muted: мьют переживает перезагрузку
         страницы (catz-mute в localStorage, main.js читает при старте) — а
         лупы (ветер/дождь/гулы) флагом НЕ гейтятся и полагаются на нулевой
         гейн; без этого условия восстановленный мьют молчал бы лишь для
         разовых звуков, а луп ветра загоулил бы вполголоса поверх «🔇» */
      this.master.gain.value = this.muted ? 0 : 0.5;
      /* мастер-шина: сюда сходятся ВСЕ звуки (разовые и лупы). За ней —
         lowpass-фильтр: на паузе Sfx.muffle закрывает его (бой глухнет),
         «Продолжить»/выход в меню открывают обратно */
      this.filter = this.ctx.createBiquadFilter();
      this.filter.type = 'lowpass';
      this.filter.frequency.value = SFX_F_OPEN;
      this.filter.Q.value = 0.7;
      this.master.connect(this.filter);
      this.filter.connect(this.ctx.destination);
      // контекст, созданный без жеста пользователя, — suspended: в него
      // не планируем (иначе копящиеся звуки выстрелят разом при разблокировке)
      return this.ctx.state === 'running';
    } catch (e) { return false; }
  },

  /* «Голосовой бюджет»: скользящее окно SFX_BURST_WIN секунд, не больше
     SFX_BURST_MAX начатых разовых звуков — иначе звук просто пропускается.
     В нормальном бою порог недостижим; при ускоренном прокруте симуляции
     (отладка) вместо писка из десятков наложившихся звуков звучит связный
     залп из восьми */
  _voices: [],
  _voiceOk() {
    const t = this.ctx.currentTime;
    const v = this._voices;
    while (v.length && t - v[0] > SFX_BURST_WIN) v.shift();
    if (v.length >= SFX_BURST_MAX) return false;
    v.push(t);
    return true;
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
  },

  /* «Приглушение» на паузе: lowpass мастер-шины глушит ВСЕ звуки сразу —
     вой ветра, дождь, лупы (самолёт, жук, чёрная дыра) и разовые — и пауза
     становится слышна, а не только видимой. Снимается «Продолжить» или
     выходом в меню из паузы. Если контекст ещё не создан (звук ни разу не
     прозвучал) — приглушать нечему, no-op; фильтр создаст ensure() открытым.
     Вместе с фильтром запускается/останавливается «дыхание» (_muffleBreathe) */
  muffle(on) {
    if (!this.ctx || !this.filter) return;
    const t0 = this.ctx.currentTime;
    const f = this.filter.frequency;
    f.cancelScheduledValues(t0);
    f.setTargetAtTime(on ? SFX_F_MUFFLE : SFX_F_OPEN, t0, 0.12);
    this._muffleBreathe(on, t0);
  },

  /* LFO «дыхания» приглушения: синус 0.2 Гц через gain-глубину (±60 Гц)
     подключён к частоте мастер-фильтра — значение параметра суммируется с
     автоматикой setTargetAtTime, поэтому «дыхание» живёт поверх и закрытого,
     и открытого фильтра. Вкл — глубина нарастает (τ=0.5, дыхание входит
     плавно, а не щёлкает); выкл — глубина уходит в ноль (τ=0.15), затем
     осциллятор останавливается (+1.2 с) и в onended отсоединяется.
     Повторные вызовы безопасны: вкл-на-вкл — один осциллятор, выкл-без-LFO
     — no-op (дешёвый путь для backToMenu/resume вне паузы) */
  _muffleBreathe(on, t0) {
    if (on) {
      if (this._muffOsc) return; // уже дышит
      try {
        const osc = this.ctx.createOscillator();
        osc.type = 'sine';
        osc.frequency.value = SFX_MUFFLE_LFO_HZ;
        const depth = this.ctx.createGain();
        depth.gain.value = 0;
        osc.connect(depth);
        depth.connect(this.filter.frequency);
        depth.gain.setTargetAtTime(SFX_MUFFLE_LFO_DEPTH, t0, 0.5);
        osc.start(t0);
        this._muffOsc = osc;
        this._muffDepth = depth;
      } catch (e) { /* без дыхания — не страшно: само приглушение уже работает */ }
    } else {
      const osc = this._muffOsc, depth = this._muffDepth;
      if (!osc) return; // не дышит — глушить нечего
      this._muffOsc = null;
      this._muffDepth = null;
      depth.gain.cancelScheduledValues(t0);
      depth.gain.setTargetAtTime(0, t0, 0.15); // глубина плавно в ноль
      osc.stop(t0 + 1.2);                      // и осциллятор сам останавливается
      osc.onended = () => {
        try { osc.disconnect(); depth.disconnect(); } catch (e) {}
      };
    }
  },

  /* «Дыхание боя» — звуковой акцент паузы (парный приглушению, «Атмосфера
     6»): on=true (pauseGame) — долгий мягкий «выдох»: шум-дыхание, фильтр
     которого тонет от светлого к глухому, и тихий низкий тон снизу —
     «грудь» вздоха; on=false (resumeGame) — короткий «вдох»: шум с
     открывающимся вверх фильтром — бой просыпается. Оба идут через мастер-
     ШИНЫ (за muffle-фильтром), поэтому выдох тонет вместе с закрывающимся
     фильтром, а вдох светлеет вместе с открывающимся — звук синхронизирован
     со сменой состояния, а не спорит с ним. Зовутся из pauseGame/
     resumeGame — покрывают все входы/выходы паузы (Esc, кнопка ⏸,
     «Продолжить», автопауза по blur). Под мьютом и без AudioContext —
     no-op (те же guard'ы, что у разовых звуков). Протокол не тронут:
     пауза существует только в одиночных режимах */
  breath(on) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    if (on) {
      const dur = 0.75;
      // «выдох»: шум-дыхание, низкий фильтр тонет от светлого к глухому
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      src.playbackRate.value = 0.85; // ниже — томнее, «дыхательнее»
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(1400, t0);
      f.frequency.exponentialRampToValueAtTime(160, t0 + dur * 0.85);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.13, t0 + 0.06);  // мягкая атака
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur); // долгий выдох
      src.connect(f); f.connect(g); g.connect(this.master);
      // низкий тон снизу — «грудь» вздоха сползает на октаву вниз
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(196, t0);
      o.frequency.exponentialRampToValueAtTime(98, t0 + dur);
      const og = this.ctx.createGain();
      og.gain.setValueAtTime(0.0001, t0);
      og.gain.exponentialRampToValueAtTime(0.05, t0 + 0.09);
      og.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      o.connect(og); og.connect(this.master);
      src.start(t0); src.stop(t0 + dur + 0.05);
      o.start(t0); o.stop(t0 + dur + 0.05);
    } else {
      const dur = 0.45;
      // «вдох»: короткий шум, фильтр раскрывается вверх — звук просыпается
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass';
      f.frequency.setValueAtTime(220, t0);
      f.frequency.exponentialRampToValueAtTime(1600, t0 + dur * 0.7);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.05);
      g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0); src.stop(t0 + dur + 0.05);
    }
  },

  _noise() {
    if (!this._noiseBuf) {
      const len = this.ctx.sampleRate * 1;
      this._noiseBuf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = this._noiseBuf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    }
    return this._noiseBuf;
  },

  _env(node, t0, a, peak, dur) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), t0 + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    node.connect(g);
    g.connect(this.master);
    return g;
  },

  // «Мяу!» — двухступенчатая модуляция высоты
  meow(pitch = 1, dur = 0.42, vol = 0.30) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(420 * pitch, t0);
    o.frequency.exponentialRampToValueAtTime(760 * pitch, t0 + dur * 0.25);
    o.frequency.exponentialRampToValueAtTime(300 * pitch, t0 + dur);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1600; f.Q.value = 2;
    o.connect(f);
    this._env(f, t0, 0.04, vol, dur);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },

  /* «Муррр» — кошачье мурлыканье: низкое мурчание с тремоло ~24 Гц (тело
     мурча — шум через низкий фильтр с пониженной playbackRate, под ним
     глубокий тон «грудного» гула). Для пасхалки меню («Кото-шёпот»):
     отзывается на Мурку и святую шляпу. ~1.35 с, под мьютом — no-op */
  purr() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const dur = 1.35;
    // тело мурча: шум через lowpass (playbackRate ниже — раскатистее)
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = 0.45;
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 300; f.Q.value = 0.7;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.17, t0 + 0.12);
    g.gain.setValueAtTime(0.17, t0 + dur - 0.35);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    // тремоло ~24 Гц — само мурчание (суммируется с автоматикой огибающей)
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 24;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.10;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(this.master);
    // глубокий тон снизу — грудное урчание
    const o = this.ctx.createOscillator();
    o.type = 'sine'; o.frequency.value = 55;
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.09, t0 + 0.18);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    o.connect(og); og.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
    lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    o.start(t0); o.stop(t0 + dur + 0.05);
  },

  // «Ой!» — урон
  hurt() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(340, t0);
    o.frequency.exponentialRampToValueAtTime(140, t0 + 0.22);
    this._env(o, t0, 0.01, 0.16, 0.24);
    o.start(t0); o.stop(t0 + 0.3);
  },

  // Взрыв — шум + низкий бум
  boom(big = 1) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(900 * big, t0);
    f.frequency.exponentialRampToValueAtTime(90, t0 + 0.5 * big);
    src.connect(f);
    this._env(f, t0, 0.01, 0.55 * big, 0.55 * big);
    src.start(t0); src.stop(t0 + 0.7 * big);

    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(120, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.4);
    this._env(o, t0, 0.01, 0.5 * big, 0.45);
    o.start(t0); o.stop(t0 + 0.5);
  },

  bounce() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(240, t0);
    o.frequency.exponentialRampToValueAtTime(90, t0 + 0.09);
    this._env(o, t0, 0.005, 0.2, 0.1);
    o.start(t0); o.stop(t0 + 0.14);
  },

  // Писк замедлителя мины: один тик на десятую отсчёта (tick 15..1);
  // чем ближе к детонации — тем выше тон
  mineTick(tick) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const k = clamp(1 - (tick || 8) / 16, 0, 1);
    const o = this.ctx.createOscillator();
    o.type = 'square';
    o.frequency.setValueAtTime(720 + 640 * k, t0);
    this._env(o, t0, 0.004, 0.07, 0.06);
    o.start(t0); o.stop(t0 + 0.1);
  },

  /* Тик последних секунд хода: короткий тихий «деревянный» щелчок — тише
     писка мины, одно тиканье на смену целой секунды (сторож _updateTimerTick
     в game.js, идея №49; №11 — тик + краснение числа, но краснение уже живёт
     в HUD: класс .urgent у #turn-timer при ≤10 с). n — остаток секунд: тон
     чуть ползёт вверх к последней секунде (нарастание, прецедент mineTick).
     Двухслойный, как у mgShot: шумовой щелчок через полосовой + мягкий
     треугольник. Разовый: проходит голосовой бюджет oneShot; на паузе
     update заморожен — тиков нет (конвенция) */
  tick(n) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const k = clamp(1 - (n || 3) / 6, 0, 1); // 5 с — низко, 1 с — высоко
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = rand(0.95, 1.05);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1600 + 350 * k; f.Q.value = 1.2;
    src.connect(f);
    this._env(f, t0, 0.002, 0.04, 0.045);
    src.start(t0); src.stop(t0 + 0.06);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(560 + 200 * k, t0);
    o.frequency.exponentialRampToValueAtTime(420 + 140 * k, t0 + 0.045);
    this._env(o, t0, 0.003, 0.045, 0.055);
    o.start(t0); o.stop(t0 + 0.09);
  },

  /* Шипение: «цссс» — шум через полосовой фильтр (яркий «с»), с лёгким
     тремоло громкости и мягким затуханием хвоста. dur — длительность в
     секундах (по умолчанию 3 — фитиль динамита, dynFuse из таблицы оружия);
     vol — громкость (кот, шипящий врагу, шипит тише — updateCatMoods).
     Разовый: на паузе уходит за muffle-фильтр вместе со всем боем */
  hiss(dur = 3, vol = 0.17) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.loop = true; // буфер шума — секунда, фитиль длиннее
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 4200; f.Q.value = 0.6;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + 0.06);            // «ц-с-с» зажигания
    g.gain.setValueAtTime(vol, t0 + Math.max(0.1, dur - 0.4));
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);           // хвост мягко гаснет
    // тремоло громкости: синус 23 Гц через gain-глубину — складывается
    // с автоматикой параметра (прецедент LFO «дыхания» приглушения)
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 23;
    const lg = this.ctx.createGain(); lg.gain.value = 0.05;
    lfo.connect(lg); lg.connect(g.gain);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.05);
    lfo.start(t0); lfo.stop(t0 + dur + 0.05);
    lfo.onended = () => {
      try { src.disconnect(); f.disconnect(); g.disconnect(); lfo.disconnect(); lg.disconnect(); } catch (e) {}
    };
  },

  /* «Шурх» — шорох задней лапы за ухом: сухой шум через полосовой фильтр,
     сползающий 2400→1300 Гц (движение лапы вдоль тела), короткий (~0.11 с),
     playbackRate случайна — у каждого штриха свой «голос». По одному на
     штрих почёсывания (updateCatMoods считает переходы штрихов, 4 за 1.5 с).
     Разовый: под мьютом / без AudioContext — no-op */
  scratch() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const dur = 0.11;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = 0.9 + Math.random() * 0.35;
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 0.9;
    f.frequency.setValueAtTime(2400, t0);
    f.frequency.exponentialRampToValueAtTime(1300, t0 + dur);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.35, t0 + 0.012); // сухой вход (после
    // полосового шума остаётся ~0.07 пика — иначе шурх утонет в бою)
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + dur + 0.02);
  },

  /* «Мя-а-у» — протяжный мяв зевка: скелет «мяу», но длиннее (~0.95 с),
     подъём медленнее (рот раскрывается по зевку) и спуск мягче; сверху
     тихая шумовая примесь — дыхательность. Зовётся из updateCatMoods
     при НАЧАЛЕ зевка (однократно на анимацию) */
  yawnMeow() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const dur = 0.95;
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(340, t0);
    o.frequency.exponentialRampToValueAtTime(680, t0 + dur * 0.38); // тянется вверх
    o.frequency.exponentialRampToValueAtTime(230, t0 + dur);        // и тонет
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 1400; f.Q.value = 1.6;
    o.connect(f);
    this._env(f, t0, 0.09, 0.20, dur); // мягкая атака — зевок открывается плавно
    o.start(t0); o.stop(t0 + dur + 0.05);
    // дыхательность: тихий шум через полосовой вдоль всего мява
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const bf = this.ctx.createBiquadFilter();
    bf.type = 'bandpass'; bf.frequency.value = 1800; bf.Q.value = 0.8;
    this._env(bf, t0, 0.12, 0.045, dur * 0.9);
    src.connect(bf);
    src.start(t0); src.stop(t0 + dur);
  },

  // Приземление кота: глухой удар о землю + сухой шорох грунта.
  // strength 0..1 — сила удара: тихий шорох при сползании с камешка,
  // тяжёлый двойной удар (тело + грунт) при падении с высоты
  thud(strength = 1) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const v = 0.08 + 0.2 * clamp(strength, 0, 1);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(150, t0);
    o.frequency.exponentialRampToValueAtTime(46, t0 + 0.11);
    this._env(o, t0, 0.004, v, 0.13);
    o.start(t0); o.stop(t0 + 0.18);
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = rand(0.8, 1.1);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 620; f.Q.value = 0.7;
    src.connect(f);
    this._env(f, t0, 0.003, v * 0.55, 0.09);
    src.start(t0); src.stop(t0 + 0.12);
  },

  // Пшик молока
  splash() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1400; f.Q.value = 1.2;
    src.connect(f);
    this._env(f, t0, 0.01, 0.3, 0.3);
    src.start(t0); src.stop(t0 + 0.35);
    for (let i = 0; i < 3; i++) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      const st = t0 + 0.05 + i * 0.07;
      o.frequency.setValueAtTime(500 + i * 260, st);
      o.frequency.exponentialRampToValueAtTime(900 + i * 300, st + 0.05);
      this._env(o, st, 0.005, 0.12, 0.09);
      o.start(st); o.stop(st + 0.12);
    }
  },

  // Победная партия
  win() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const notes = [523, 659, 784, 1047];
    notes.forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = fr;
      const st = t0 + i * 0.14;
      this._env(o, st, 0.02, 0.25, 0.3);
      o.start(st); o.stop(st + 0.35);
    });
  },

  /* Золотая искра MVP: короткий светлый «блинго» — восходящее арпеджио
     высоких тонов. Звучит, когда на финальном экране появляется строка
     «🏆 MVP матча» вместе с золотым конфетти-залпом (main.js, onOver).
     Тише победной партии (win): искра не должна спорить с фанфарами —
     к этому моменту win() обычно уже дочиста прозвучала */
  gold() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const notes = [1047, 1319, 1568, 2093]; // C6-E6-G6-C7 — светлое мажорное арпеджио
    notes.forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = fr;
      const st = t0 + i * 0.08;
      this._env(o, st, 0.012, 0.13, 0.24);
      o.start(st); o.stop(st + 0.26);
    });
    // верхняя искра: тихий долгий высокий тон поверх — «блёстки» золотой пыли
    const o2 = this.ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.value = 2637; // E7
    const st2 = t0 + notes.length * 0.08;
    this._env(o2, st2, 0.03, 0.05, 0.55);
    o2.start(st2); o2.stop(st2 + 0.6);
  },

  /* Тихий акцент «берёт лид по урону»: лёгкая восходящая диада C6-G6 — короче
     и тише золотой искры (gold), чтобы не спорить с боевым шумом. Звучит,
     когда кот отъёмает лидерство по урону у напарника посреди боя (main.js,
     checkMvpLead); тот же золотой звук-язык MVP, но в малой дозе */
  lead() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const notes = [1047, 1568]; // C6-G6 — светлая восходящая диада
    notes.forEach((fr, i) => {
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      o.frequency.value = fr;
      const st = t0 + i * 0.07;
      this._env(o, st, 0.01, 0.08, 0.16);
      o.start(st); o.stop(st + 0.2);
    });
  },

  click() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(660, t0);
    o.frequency.exponentialRampToValueAtTime(880, t0 + 0.05);
    this._env(o, t0, 0.005, 0.15, 0.08);
    o.start(t0); o.stop(t0 + 0.1);
  },

  // Очередь пулемёта: сухой треск выстрела + низкий удар ствола
  mgShot() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = rand(0.9, 1.1);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = rand(1600, 2200); f.Q.value = 0.8;
    src.connect(f);
    this._env(f, t0, 0.002, 0.16, 0.07);
    src.start(t0); src.stop(t0 + 0.09);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(220, t0);
    o.frequency.exponentialRampToValueAtTime(70, t0 + 0.05);
    this._env(o, t0, 0.002, 0.12, 0.06);
    o.start(t0); o.stop(t0 + 0.08);
  },

  // Тяжёлый выстрел (базука/тяжёлый корм/клубок/мина): низкий гул ствола
  // поверх «п-фр!» — выстрел ощущается даже без прицела на противнике
  heavyShot() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(110, t0);
    o.frequency.exponentialRampToValueAtTime(38, t0 + 0.16);
    this._env(o, t0, 0.004, 0.3, 0.2);
    o.start(t0); o.stop(t0 + 0.24);
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(700, t0);
    f.frequency.exponentialRampToValueAtTime(120, t0 + 0.12);
    src.connect(f);
    this._env(f, t0, 0.003, 0.22, 0.14);
    src.start(t0); src.stop(t0 + 0.18);
  },

  /* Установка балки: короткий металлический «шшш-звинг» — шорох стали,
     вгрызающейся в грунт, и нисходящий звон (шум + тон по образцу
     heavyShot). Играет у обеих сторон MP: симулятор — из placeBeam,
     наблюдатель — из операции 'beam' в снапшоте */
  beamSet() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // «шшш»: шумовой шорох — балка врезается в землю
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = rand(0.9, 1.1);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = rand(1150, 1450); f.Q.value = 0.8;
    src.connect(f);
    this._env(f, t0, 0.004, 0.2, 0.15);
    src.start(t0); src.stop(t0 + 0.19);
    // «звинг»: нисходящий стальной тон
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(rand(840, 920), t0);
    o.frequency.exponentialRampToValueAtTime(215, t0 + 0.2);
    this._env(o, t0, 0.004, 0.15, 0.24);
    o.start(t0); o.stop(t0 + 0.28);
    // расстроенный обертон — металл звенит, а не «пищит»
    const o2 = this.ctx.createOscillator();
    o2.type = 'sine';
    o2.frequency.setValueAtTime(1330, t0);
    o2.frequency.exponentialRampToValueAtTime(330, t0 + 0.16);
    this._env(o2, t0, 0.003, 0.06, 0.18);
    o2.start(t0); o2.stop(t0 + 0.22);
    // глухой осадочный удар о грунт
    const o3 = this.ctx.createOscillator();
    o3.type = 'sine';
    o3.frequency.setValueAtTime(145, t0);
    o3.frequency.exponentialRampToValueAtTime(50, t0 + 0.1);
    this._env(o3, t0, 0.004, 0.22, 0.13);
    o3.start(t0); o3.stop(t0 + 0.17);
  },

  _hum: null,

  // Гул двигателя: тянется, пока летит самолёт (on = запустить, off = затухание)
  planeHum(on) {
    if (!this.ensure()) return;
    if (on && !this._hum) {
      const t0 = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.12, t0 + 0.5);
      g.connect(this.master);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 480; f.Q.value = 1.2;
      const o1 = this.ctx.createOscillator();
      o1.type = 'sawtooth'; o1.frequency.value = 76;
      const o2 = this.ctx.createOscillator();
      o2.type = 'square'; o2.frequency.value = 152;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.3;
      o1.connect(f); o2.connect(g2); g2.connect(f);
      f.connect(g);
      // тремоло пропеллера
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 21;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.05;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      o1.start(t0); o2.start(t0); lfo.start(t0);
      this._hum = { g: g, nodes: [o1, o2, lfo] };
    } else if (!on && this._hum) {
      const t0 = this.ctx.currentTime;
      const h = this._hum; this._hum = null;
      h.g.gain.cancelScheduledValues(t0);
      h.g.gain.setValueAtTime(Math.max(0.0002, h.g.gain.value), t0);
      h.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3);
      for (const n of h.nodes) { try { n.stop(t0 + 0.35); } catch (e) {} }
    }
  },

  /* Жужжание супер-жука в полёте: тянется, пока жук в режимном полёте
     (on = запустить, off = затухание). Пила ~110 Гц со слегка расстроенной
     копией (биение взмахов), тремоло-LFO 24 Гц (трепет крыльев) и медленным
     вибрато (гул не механический). Состояние читается из снарядов (st=2 +
     w.bug) обеими сторонами — жук слышен как видно (протокол не тронут) */
  _bug: null,
  bugBuzz(on) {
    if (!this.ensure()) return;
    if (on && !this._bug) {
      const t0 = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.085, t0 + 0.22);
      g.connect(this.master);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 820; f.Q.value = 1.6;
      const o1 = this.ctx.createOscillator();
      o1.type = 'sawtooth'; o1.frequency.value = 110;
      const o2 = this.ctx.createOscillator();
      o2.type = 'sawtooth'; o2.frequency.value = 113.5; // расстройка — «биение» взмахов
      const g2 = this.ctx.createGain(); g2.gain.value = 0.5;
      o1.connect(f); o2.connect(g2); g2.connect(f);
      f.connect(g);
      // трепет крыльев: быстрый LFO на громкости
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 24;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.03;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      // медленное вибрато высоты — жужжание живое, не пилотажный тон
      const lfo2 = this.ctx.createOscillator();
      lfo2.type = 'sine'; lfo2.frequency.value = 5.2;
      const lfo2G = this.ctx.createGain(); lfo2G.gain.value = 3.5;
      lfo2.connect(lfo2G); lfo2G.connect(o1.frequency);
      o1.start(t0); o2.start(t0); lfo.start(t0); lfo2.start(t0);
      this._bug = { g: g, nodes: [o1, o2, lfo, lfo2] };
    } else if (!on && this._bug) {
      const t0 = this.ctx.currentTime;
      const b = this._bug; this._bug = null;
      b.g.gain.cancelScheduledValues(t0);
      b.g.gain.setValueAtTime(Math.max(0.0002, b.g.gain.value), t0);
      b.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.28);
      for (const n of b.nodes) { try { n.stop(t0 + 0.33); } catch (e) {} }
    }
  },

  /* Шуршание бегущей заводной мыши: шум через полосовой фильтр (яркое
     скребение) с быстрым тремоло — отчётливое «цып-цып» маленьких лапок —
     и медленным неровным качанием (несоизмеримая частота — ритм не
     забивается в такт). Луп с guard'ом (_mouse), как bugBuzz: заводится,
     когда на поле появилась мышь-бегун (st=1), глохнет вместе с последней;
     сторож читает массив снарядов у ОБЕИХ сторон (st едет снапшотом),
     по сети ничего не едет. Уровень фоновый — текстура боя, не акцент */
  mouseRustle(on) {
    if (!this.ensure()) return;
    if (on && !this._mouse) {
      const t0 = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.09, t0 + 0.15);
      g.connect(this.master);
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      src.loop = true; // бег может тянуться дольше секундного буфера
      src.playbackRate.value = 0.9 + Math.random() * 0.25; // у каждой мыши свой «голос»
      const bp = this.ctx.createBiquadFilter();
      bp.type = 'bandpass'; bp.frequency.value = 2900; bp.Q.value = 1.1;
      src.connect(bp); bp.connect(g);
      // цыканье лапок: быстрое тремоло — отчётливое скребение, не сплошной шорох
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 17.5;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.065;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      // неровный ритм: медленное качание — текстура не «залипает» в один такт
      const lfo2 = this.ctx.createOscillator();
      lfo2.type = 'sine'; lfo2.frequency.value = 5.7;
      const lfo2G = this.ctx.createGain(); lfo2G.gain.value = 0.028;
      lfo2.connect(lfo2G); lfo2G.connect(g.gain);
      src.start(t0); lfo.start(t0); lfo2.start(t0);
      this._mouse = { g: g, nodes: [src, lfo, lfo2] };
    } else if (!on && this._mouse) {
      const t0 = this.ctx.currentTime;
      const m = this._mouse; this._mouse = null;
      m.g.gain.cancelScheduledValues(t0);
      m.g.gain.setValueAtTime(Math.max(0.0002, m.g.gain.value), t0);
      m.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
      for (const n of m.nodes) { try { n.stop(t0 + 0.25); } catch (e) {} }
    }
  },

  /* Рёв огненной струи огнемёта: низкий гул горящего топлива (шум через
     lowpass, дышащий медленным LFO) поверх которого — шипение выхлопа
     (полосовой фильтр с быстрым тремоло). Луп с guard'ом (_flame), как
     bugBuzz/mouseRustle: заводится, пока на поле есть пиксель струи
     (w.flame), глохнет, когда догорел последний; сторож (_updateFlameRoar)
     читает массив снарядов у ОБЕИХ сторон MP (пиксели — обычные снаряды
     снапшота), по сети ничего не едет. Громче мыши, тише взрыва: это
     акцент хода, а не фон */
  flameRoar(on) {
    if (!this.ensure()) return;
    if (on && !this._flame) {
      const t0 = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.13, t0 + 0.09);
      g.connect(this.master);
      // гул топлива: низкий шум, «дышит» медленным LFO — огонь живой
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      src.loop = true; // струя с очередью длиннее секундного буфера
      src.playbackRate.value = 0.55 + Math.random() * 0.15; // у каждой струи свой тембр
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass'; lp.frequency.value = 480; lp.Q.value = 0.8;
      const body = this.ctx.createGain(); body.gain.value = 1;
      src.connect(lp); lp.connect(body); body.connect(g);
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 7.3; // неровное пламя
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.035;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      // шипение выхлопа: яркий полосовой слой поверх гула
      const hiss = this.ctx.createBiquadFilter();
      hiss.type = 'bandpass'; hiss.frequency.value = 2400; hiss.Q.value = 0.9;
      const hg = this.ctx.createGain(); hg.gain.value = 0.35;
      src.connect(hiss); hiss.connect(hg); hg.connect(g);
      const lfo2 = this.ctx.createOscillator();
      lfo2.type = 'sine'; lfo2.frequency.value = 13.1; // несоизмеримо с 7.3 — ритм не слипается
      const lfo2G = this.ctx.createGain(); lfo2G.gain.value = 0.028;
      lfo2.connect(lfo2G); lfo2G.connect(hg.gain);
      src.start(t0); lfo.start(t0); lfo2.start(t0);
      this._flame = { g: g, nodes: [src, lfo, lfo2] };
    } else if (!on && this._flame) {
      const t0 = this.ctx.currentTime;
      const f = this._flame; this._flame = null;
      f.g.gain.cancelScheduledValues(t0);
      f.g.gain.setValueAtTime(Math.max(0.0002, f.g.gain.value), t0);
      f.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.3); // огонь «оседает», а не щёлкает
      for (const n of f.nodes) { try { n.stop(t0 + 0.35); } catch (e) {} }
    }
  },

  /* Разрыв «Осиного гнезда»: злое жужжание роя — два расстроенных
     пилообразных осциллятора через lowpass, с быстрым тремоло громкости
     (трепет крыльев) и глиссандо высоты (рой нарастает и оседает).
     Разовый (~0.8 с), без состояния лупа: играет симулятор в
     releaseHornets, наблюдатель — из счётчика новых ос в снапшоте
     (_waspSeen в applySnapshot) */
  hiveBurst() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.15, t0 + 0.06);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
    g.connect(this.master);
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.value = 950; f.Q.value = 1.4;
    f.connect(g);
    const o1 = this.ctx.createOscillator();
    o1.type = 'sawtooth'; o1.frequency.value = 148;
    const o2 = this.ctx.createOscillator();
    o2.type = 'sawtooth'; o2.frequency.value = 154; // расстройка — «биение» крыльев
    const g2 = this.ctx.createGain(); g2.gain.value = 0.6;
    o1.connect(f); o2.connect(g2); g2.connect(f);
    // трепет крыльев: быстрый LFO поверх огибающей громкости
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 27;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.05;
    lfo.connect(lfoG); lfoG.connect(g.gain);
    // глиссандо: рой нарастает и оседает
    o1.frequency.exponentialRampToValueAtTime(190, t0 + 0.25);
    o1.frequency.exponentialRampToValueAtTime(140, t0 + 0.8);
    o2.frequency.exponentialRampToValueAtTime(196, t0 + 0.25);
    o2.frequency.exponentialRampToValueAtTime(146, t0 + 0.8);
    o1.start(t0); o2.start(t0); lfo.start(t0);
    o1.stop(t0 + 0.85); o2.stop(t0 + 0.85); lfo.stop(t0 + 0.85);
  },

  /* «Пружина»: мультяшное «пру-ужина!» — классический boing: высокий
     треугольный тон быстро съезжает вниз, а затухающий вибрато-LFO
     (24 Гц) звенит, как раскручивающаяся пружина. Разовый (~0.6 с),
     играет симулятор в triggerSpringAt, наблюдатель — из события
     'spring' снапшота */
  springBoing() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.22, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.58);
    g.connect(this.master);
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    // съезд высоты: вверх-всплеск → вниз → лёгкий отскок → оседание
    o.frequency.setValueAtTime(340, t0);
    o.frequency.exponentialRampToValueAtTime(760, t0 + 0.05);
    o.frequency.exponentialRampToValueAtTime(130, t0 + 0.2);
    o.frequency.exponentialRampToValueAtTime(210, t0 + 0.28);
    o.frequency.exponentialRampToValueAtTime(95, t0 + 0.55);
    // вибрато пружины: быстрый тремолл высоты, постепенно затухающий
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 24;
    const lfoG = this.ctx.createGain();
    lfoG.gain.setValueAtTime(110, t0);
    lfoG.gain.exponentialRampToValueAtTime(3, t0 + 0.55);
    lfo.connect(lfoG);
    lfoG.connect(o.frequency);
    o.connect(g);
    o.start(t0); lfo.start(t0);
    o.stop(t0 + 0.62); lfo.stop(t0 + 0.62);
  },

  /* «Скользкое мыло»: скрип кота, потерявшего лапы — визгливый «скри-ич»
     (высокий треугольный тон съезжает вниз с завывающим вибрато) поверх
     короткого юза (шум через полосовой фильтр, сползающий вниз). Разовый
     (~0.4 с), тихий; играет симулятор в slipCat, наблюдатель — из события
     'slip' снапшота */
  slip() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // визг: высокий тон съезжает вниз с завыванием (вибрато 21 Гц затухает)
    const o = this.ctx.createOscillator();
    o.type = 'triangle';
    o.frequency.setValueAtTime(1500, t0);
    o.frequency.exponentialRampToValueAtTime(520, t0 + 0.16);
    o.frequency.exponentialRampToValueAtTime(880, t0 + 0.24);
    o.frequency.exponentialRampToValueAtTime(300, t0 + 0.38);
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 21;
    const lfoG = this.ctx.createGain();
    lfoG.gain.setValueAtTime(160, t0);
    lfoG.gain.exponentialRampToValueAtTime(20, t0 + 0.38);
    lfo.connect(lfoG); lfoG.connect(o.frequency);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.13, t0 + 0.02);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
    o.connect(g); g.connect(this.master);
    o.start(t0); lfo.start(t0);
    o.stop(t0 + 0.42); lfo.stop(t0 + 0.42);
    // юз: сухой шум «скользящих» лап (полосовой фильтр сползает вниз)
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 1.6;
    f.frequency.setValueAtTime(2600, t0);
    f.frequency.exponentialRampToValueAtTime(900, t0 + 0.3);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.exponentialRampToValueAtTime(0.07, t0 + 0.03);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    src.connect(f); f.connect(g2); g2.connect(this.master);
    src.start(t0); src.stop(t0 + 0.34);
  },

  /* «Рыбный бумеранг»: свист броска — шум через полосовой фильтр с
     «доплерным» съездом высоты вверх и обратно (бумеранг свистит, пролетая
     мимо уха). Разовый (~0.55 с); играет симулятор в tryFire, наблюдатель —
     из флага bm события 'shot' снапшота */
  boomerang() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 1.7;
    f.frequency.setValueAtTime(420, t0);
    f.frequency.exponentialRampToValueAtTime(1500, t0 + 0.18);
    f.frequency.exponentialRampToValueAtTime(460, t0 + 0.5);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.07);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.52);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.55);
  },

  /* Бумеранг пойман в лапы: мягкий глухой «хлоп» (короткий синус с быстрым
     съездом высоты) + сухой шлёп ладони по рыбьему телу. Разовый (~0.25 с);
     играет симулятор при ловле, наблюдатель — из события 'boomerang' */
  boomerangCatch() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(680, t0);
    o.frequency.exponentialRampToValueAtTime(210, t0 + 0.13);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.11, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.19);
    o.connect(g); g.connect(this.master);
    o.start(t0); o.stop(t0 + 0.21);
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.frequency.value = 1700; f.Q.value = 1.1;
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.exponentialRampToValueAtTime(0.07, t0 + 0.01);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
    src.connect(f); f.connect(g2); g2.connect(this.master);
    src.start(t0); src.stop(t0 + 0.09);
  },

  /* «Снежный ком»: мягкий снежный «пх» — короткий шум через lowpass-фильтр,
     сползающий вниз (разлетающийся снег) + глухой низкий удар. Разовый
     (~0.22 с), тихий; играет симулятор при шлепке/распылении/таянии кома,
     наблюдатель MP — из события 'splat' снапшота */
  snowSplat() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // снег: шум через lowpass, сползающий вниз
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'lowpass';
    f.frequency.setValueAtTime(950, t0);
    f.frequency.exponentialRampToValueAtTime(240, t0 + 0.2);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.13, t0 + 0.015);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.2);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.22);
    // глухой низкий «шлепок»
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(190, t0);
    o.frequency.exponentialRampToValueAtTime(70, t0 + 0.14);
    const g2 = this.ctx.createGain();
    g2.gain.setValueAtTime(0.0001, t0);
    g2.gain.exponentialRampToValueAtTime(0.08, t0 + 0.012);
    g2.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.16);
    o.connect(g2); g2.connect(this.master);
    o.start(t0); o.stop(t0 + 0.18);
  },

  /* «Коктейль Мурзикова»: разбитие стекла — резкий «дзинь» шума через верхний
     фильтр + разброс нисходящих «дзинь-дзинь» (осколки) + тихое низкое
     «фшш» воспламенения смеси (~0.4 с). Играет симулятор при ударе бутылки о
     грунт/кота/ящик (impactProjectile → molotovBurst), наблюдатель MP — из
     события 'molotovPop' снапшота */
  glassBreak() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // «дзинь»: шум через highpass — острый бой стекла
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 2600;
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.16, t0 + 0.008);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.17);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.2);
    // осколки: три коротких нисходящих «дзинь» разной высоты
    for (let k = 0; k < 3; k++) {
      const tk = t0 + 0.02 + k * 0.05;
      const o = this.ctx.createOscillator();
      o.type = 'triangle';
      const f0 = 2200 - k * 520;
      o.frequency.setValueAtTime(f0, tk);
      o.frequency.exponentialRampToValueAtTime(f0 * 0.42, tk + 0.09);
      const g2 = this.ctx.createGain();
      g2.gain.setValueAtTime(0.0001, tk);
      g2.gain.exponentialRampToValueAtTime(0.075 - k * 0.018, tk + 0.006);
      g2.gain.exponentialRampToValueAtTime(0.0001, tk + 0.1);
      o.connect(g2); g2.connect(this.master);
      o.start(tk); o.stop(tk + 0.12);
    }
    // «фшш» воспламенения: тихий раскрывающийся низкий шум (смесь горит)
    const src2 = this.ctx.createBufferSource();
    src2.buffer = this._noise();
    src2.playbackRate.value = 0.7;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.setValueAtTime(280, t0 + 0.02);
    f2.frequency.exponentialRampToValueAtTime(950, t0 + 0.1);
    f2.frequency.exponentialRampToValueAtTime(240, t0 + 0.36);
    const g3 = this.ctx.createGain();
    g3.gain.setValueAtTime(0.0001, t0 + 0.02);
    g3.gain.exponentialRampToValueAtTime(0.1, t0 + 0.09);
    g3.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.4);
    src2.connect(f2); f2.connect(g3); g3.connect(this.master);
    src2.start(t0); src2.stop(t0 + 0.42);
  },

  // Молния: электрический треск + раскат грома
  zap() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // треск разряда: шум через верхний фильтр
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    const f = this.ctx.createBiquadFilter();
    f.type = 'highpass'; f.frequency.value = 1800;
    src.connect(f);
    this._env(f, t0, 0.005, 0.45, 0.22);
    src.start(t0); src.stop(t0 + 0.28);
    // раскат грома: низкий гулкий шум
    const src2 = this.ctx.createBufferSource();
    src2.buffer = this._noise();
    src2.playbackRate.value = 0.35;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.setValueAtTime(420, t0);
    f2.frequency.exponentialRampToValueAtTime(80, t0 + 0.9);
    src2.connect(f2);
    this._env(f2, t0 + 0.03, 0.02, 0.5, 1.0);
    src2.start(t0 + 0.03); src2.stop(t0 + 1.15);
    // тонкий «пила-разряд» сверху
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(2400, t0);
    o.frequency.exponentialRampToValueAtTime(200, t0 + 0.18);
    this._env(o, t0, 0.005, 0.1, 0.2);
    o.start(t0); o.stop(t0 + 0.25);
  },

  // Рейлган: громкое «пиу-вщ-щ-щ-щ!» с затихающим шипением. «Пиу» — быстрый
  // соскоб пилы сверху вниз; «вщ-щ-щ-щ» — серия коротких тресков (шум через
  // полосовой фильтр, частота полосы прыгает вниз — разряды уходят вглубь);
  // шипение — долгий шум, тонущий и затихающий (~1.4 с, луп из 1-секундного
  // буфера). Громче среднего: супероружие должно слышно быть на всём поле
  railgun() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // «пиу»: соскоб
    const o = this.ctx.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(1900, t0);
    o.frequency.exponentialRampToValueAtTime(160, t0 + 0.16);
    this._env(o, t0, 0.004, 0.5, 0.22);
    o.start(t0); o.stop(t0 + 0.26);
    // «вщ-щ-щ-щ»: пять тресков, уходящих вниз по частоте и тишая
    for (let i = 0; i < 5; i++) {
      const ts = t0 + 0.05 + i * 0.09;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise();
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass'; f.Q.value = 2.5;
      f.frequency.setValueAtTime(3200 - i * 480, ts);
      f.frequency.exponentialRampToValueAtTime(Math.max(200, 900 - i * 130), ts + 0.07);
      src.connect(f);
      this._env(f, ts, 0.004, 0.4 - i * 0.055, 0.09);
      src.start(ts); src.stop(ts + 0.1);
    }
    // шипение: тонущий остаток разряда (луп — буфер шумовит всего секунду)
    const src2 = this.ctx.createBufferSource();
    src2.buffer = this._noise();
    src2.loop = true;
    src2.playbackRate.value = 0.7;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'highpass';
    f2.frequency.setValueAtTime(2600, t0);
    f2.frequency.exponentialRampToValueAtTime(500, t0 + 1.2);
    src2.connect(f2);
    this._env(f2, t0, 0.02, 0.16, 1.4);
    src2.start(t0); src2.stop(t0 + 1.45);
  },

  // Телепорт: восходящий свист с мерцанием
  teleport() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    for (let i = 0; i < 3; i++) {
      const o = this.ctx.createOscillator();
      o.type = 'sine';
      o.frequency.setValueAtTime(300 + i * 130, t0);
      o.frequency.exponentialRampToValueAtTime(1500 + i * 320, t0 + 0.26);
      this._env(o, t0 + i * 0.03, 0.01, 0.11, 0.3);
      o.start(t0 + i * 0.03); o.stop(t0 + 0.38);
    }
  },

  // Гул чёрной дыры: тянется, пока воронка активна (on = запустить, off = затухание)
  _hole: null,
  holeHum(on) {
    if (!this.ensure()) return;
    if (on && !this._hole) {
      const t0 = this.ctx.currentTime;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.17, t0 + 0.4);
      g.connect(this.master);
      const o = this.ctx.createOscillator();
      o.type = 'sine'; o.frequency.value = 46;
      const o2 = this.ctx.createOscillator();
      o2.type = 'sine'; o2.frequency.value = 93;
      const g2 = this.ctx.createGain(); g2.gain.value = 0.4;
      o.connect(g); o2.connect(g2); g2.connect(g);
      // вибрато «завихрения»
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 5.5;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0.06;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      o.start(t0); o2.start(t0); lfo.start(t0);
      this._hole = { g: g, nodes: [o, o2, lfo] };
    } else if (!on && this._hole) {
      const t0 = this.ctx.currentTime;
      const h = this._hole; this._hole = null;
      h.g.gain.cancelScheduledValues(t0);
      h.g.gain.setValueAtTime(Math.max(0.0002, h.g.gain.value), t0);
      h.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.35);
      for (const n of h.nodes) { try { n.stop(t0 + 0.4); } catch (e) {} }
    }
  },

  // Дождь: тихий фоновый шелест на всю погоду (loop)
  _rain: null,
  rain(on) {
    if (!this.ensure()) return;
    if (on && !this._rain) {
      const t0 = this.ctx.currentTime;
      const src = this.ctx.createBufferSource();
      src.buffer = this._noise(); src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 850;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      g.gain.exponentialRampToValueAtTime(0.05, t0 + 1.4);
      src.connect(f); f.connect(g); g.connect(this.master);
      src.start(t0);
      this._rain = { src: src, g: g };
    } else if (!on && this._rain) {
      const t0 = this.ctx.currentTime;
      const r = this._rain; this._rain = null;
      r.g.gain.cancelScheduledValues(t0);
      r.g.gain.setValueAtTime(Math.max(0.0002, r.g.gain.value), t0);
      r.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
      try { r.src.stop(t0 + 0.9); } catch (e) {}
    }
  },

  /* Ветер: фоновый вой на весь матч. Громкость и яркость растут с силой
     ветра (level 0..1), медленные порывы — LFO на громкости и на фильтре
     (несоразмерные периоды, чтобы вой не был механическим).
     pan (-1..1) — стереопанорама: вой слышен со стороны, куда дует ветер
     (в браузерах без StereoPanner — старьё вроде старых Safari — остаётся
     по центру, без падений). boost (0..1) — порыв: пока летят снаряды,
     ветер «свистит» громче и звонче вместе с бомбой. level < 0 — затухание
     и остановка. Сила ветра синхронизируется снапшотом (поле w), поэтому
     вой одинаков у обеих сторон */
  _wind: null,
  wind(level = 0, pan = 0, boost = 0) {
    if (!this.ensure()) return;
    if (level < 0) {
      if (!this._wind) return;
      const t0 = this.ctx.currentTime;
      const wd = this._wind; this._wind = null;
      wd.g.gain.cancelScheduledValues(t0);
      wd.g.gain.setValueAtTime(Math.max(0.0002, wd.g.gain.value), t0);
      wd.g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.8);
      for (const n of wd.nodes) { try { n.stop(t0 + 0.9); } catch (e) {} }
      return;
    }
    const lv = clamp(level, 0, 1);
    const bn = clamp(boost, 0, 1);
    if (!this._wind) {
      const t0 = this.ctx.currentTime;
      // свой шум подлиннее (~2.7 с): луп в одну секунду слышен как повторяющийся вой
      const len = Math.floor(this.ctx.sampleRate * 2.7);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
      const src = this.ctx.createBufferSource();
      src.buffer = buf; src.loop = true;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 240; f.Q.value = 0.9;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t0);
      src.connect(f); f.connect(g);
      // стереопанорама в цепь: если StereoPanner недоступен — вой по центру
      const p = this.ctx.createStereoPanner ? this.ctx.createStereoPanner() : null;
      if (p) { g.connect(p); p.connect(this.master); } else { g.connect(this.master); }
      // порывы: дыхание громкости (lfo) и медленный сдвиг фильтра (lfo2)
      const lfo = this.ctx.createOscillator();
      lfo.type = 'sine'; lfo.frequency.value = 0.13;
      const lfoG = this.ctx.createGain(); lfoG.gain.value = 0;
      lfo.connect(lfoG); lfoG.connect(g.gain);
      const lfo2 = this.ctx.createOscillator();
      lfo2.type = 'sine'; lfo2.frequency.value = 0.047;
      const lfo2G = this.ctx.createGain(); lfo2G.gain.value = 0;
      lfo2.connect(lfo2G); lfo2G.connect(f.frequency);
      src.start(t0); lfo.start(t0); lfo2.start(t0);
      this._wind = { src: src, f: f, g: g, p: p, lfoG: lfoG, lfo2G: lfo2G, nodes: [src, lfo, lfo2] };
    }
    const t0 = this.ctx.currentTime;
    const wd = this._wind;
    const vol = (0.010 + 0.070 * Math.pow(lv, 1.3)) * (1 + 0.55 * bn); // тихий бриз → гроза; порыв громче
    wd.g.gain.cancelScheduledValues(t0);
    wd.g.gain.setTargetAtTime(vol, t0, 0.4);
    wd.lfoG.gain.setTargetAtTime(vol * 0.45, t0, 0.4); // глубина порывов — от силы
    wd.f.frequency.cancelScheduledValues(t0);
    wd.f.frequency.setTargetAtTime(220 + 520 * lv + 240 * bn, t0, 0.4); // сильный ветер/порыв ярче и звонче
    wd.lfo2G.gain.setTargetAtTime(60 + 160 * lv, t0, 0.4);
    if (wd.p) wd.p.pan.setTargetAtTime(clamp(pan, -1, 1) * 0.65, t0, 0.6); // панорама плывёт за ветром
  },

  // Свист бомбы: характерный нисходящий тон, громкий и пронзительный
  whistle(dur = 0.85) {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const f0 = rand(1450, 1650), f1 = rand(300, 370);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.34, t0 + dur * 0.55);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur + 0.06);
    g.connect(this.master);
    // вибрато, чтобы свист не был механическим
    const lfo = this.ctx.createOscillator();
    lfo.type = 'sine'; lfo.frequency.value = 8;
    const lfoG = this.ctx.createGain(); lfoG.gain.value = 26;
    lfo.connect(lfoG);
    const mk = (type, mult, vol) => {
      const o = this.ctx.createOscillator();
      o.type = type;
      o.frequency.setValueAtTime(f0 * mult, t0);
      o.frequency.exponentialRampToValueAtTime(f1 * mult, t0 + dur);
      lfoG.connect(o.frequency);
      const og = this.ctx.createGain(); og.gain.value = vol;
      o.connect(og); og.connect(g);
      o.start(t0); o.stop(t0 + dur + 0.1);
    };
    mk('sine', 1, 1);
    mk('triangle', 2.02, 0.35); // пронзительный обертон на октаву выше
    lfo.start(t0); lfo.stop(t0 + dur + 0.1);
  },

  /* Взмах метательного оружия (рыба, клубок, мина, мышь…): короткий воздушный
     «ф-ш» — шум через полосовой фильтр, разъезжающийся вверх и обратно с
     мягкой нарастающей огибающей (метаемое тело рассекает воздух). Разовый
     (~0.35 с), тише выстрела; играет симулятор в tryFire, наблюдатель MP —
     из флага snd='w' события 'shot' снапшота (старый клиент мяв не слышит —
     деградация мягкая) */
  whoosh() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const src = this.ctx.createBufferSource();
    src.buffer = this._noise();
    src.playbackRate.value = rand(0.9, 1.1);
    const f = this.ctx.createBiquadFilter();
    f.type = 'bandpass'; f.Q.value = 0.9; // полоса чуть шире — шум взмаха слышен, но не спорит
    f.frequency.setValueAtTime(rand(480, 580), t0);
    f.frequency.exponentialRampToValueAtTime(rand(1250, 1550), t0 + 0.09); // свист проходит мимо уха
    f.frequency.exponentialRampToValueAtTime(rand(400, 480), t0 + 0.3);    // и затихает
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(0.34, t0 + 0.06);   // мягкая атака — «разгон»
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.32);
    src.connect(f); f.connect(g); g.connect(this.master);
    src.start(t0); src.stop(t0 + 0.35);
  },

  /* Хлопок гаубицы (базука, рыбомёт): резонансный «бу-у-ум» — шум через
     lowpass с высоким Q, частота среза которого сползает вниз (резонанс
     «тянет» гул за собой, оттого пушечный «у-у-ум», а не сухой щелчок);
     плюс саб «в грудь» и катящийся хвост раската. У тяжёлого оружия
     поверх играет гул ствола heavyShot (он про отдачу). Громкость поднята
     по просьбе владельца: выстрел громче взрыва (~0.29). Разовый (~1 с);
     играет симулятор в tryFire, наблюдатель MP — из флага snd='g'
     события 'shot' снапшота */
  bang() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    // острота выстрела: короткий треск
    const n0 = this.ctx.createBufferSource();
    n0.buffer = this._noise();
    n0.playbackRate.value = rand(0.95, 1.05);
    const f0 = this.ctx.createBiquadFilter();
    f0.type = 'bandpass'; f0.frequency.value = rand(2500, 2700); f0.Q.value = 1;
    this._env(f0, t0, 0.003, 0.37, 0.05);
    n0.connect(f0);
    n0.start(t0); n0.stop(t0 + 0.1);
    // «бу-у-ум»: голос пушки — lowpass с высоким Q и сползающей частотой среза
    const n1 = this.ctx.createBufferSource();
    n1.buffer = this._noise();
    n1.playbackRate.value = rand(0.9, 1.05);
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'lowpass'; f1.Q.value = 9;
    f1.frequency.setValueAtTime(rand(480, 560), t0);
    f1.frequency.exponentialRampToValueAtTime(85, t0 + 0.38);
    this._env(f1, t0, 0.006, 0.85, 0.6);
    n1.connect(f1);
    n1.start(t0); n1.stop(t0 + 0.65);
    // саб «в грудь» — вес выстрела
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(rand(100, 110), t0);
    o.frequency.exponentialRampToValueAtTime(30, t0 + 0.3);
    this._env(o, t0, 0.005, 0.6, 0.5);
    o.start(t0); o.stop(t0 + 0.55);
    // хвост раската — далёкий гул, катящийся после выстрела
    const n2 = this.ctx.createBufferSource();
    n2.buffer = this._noise();
    n2.playbackRate.value = 0.5;
    const f2 = this.ctx.createBiquadFilter();
    f2.type = 'lowpass';
    f2.frequency.setValueAtTime(320, t0);
    f2.frequency.exponentialRampToValueAtTime(70, t0 + 0.85);
    this._env(f2, t0, 0.03, 0.17, 0.95);
    n2.connect(f2);
    n2.start(t0); n2.stop(t0 + 1.0);
  },

  /* Раскат артобстрела: ядро гаубичного хлопка + ЭХО — сухой звук уходит
     в DelayNode (115 мс) с обратной связью 0.42 и темнеющим lowpass
     (850 Гц) в петле: раскат катится по каньону, каждый повтор тише и
     мрачнее прежнего. Хвост перед отключением плавно гаснет, а сама
     эхо-сеть отключается через ~2.9 с (тихий осциллятор-таймер — приём
     как у _muffleBreathe), чтобы не висеть в памяти. Громкость поднята
     по просьбе владельца (как у bang — выстрел громче взрыва). Разовый (~1.5 с);
     играет симулятор в tryFire, наблюдатель MP — из флага snd='c'
     события 'shot' снапшота */
  artyShot() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const bus = this.ctx.createGain();
    bus.connect(this.master);
    // эхо-сеть: delay → lowpass → обратная связь → delay (петля), мокрый сигнал — на мастер
    const dl = this.ctx.createDelay(1.0);
    dl.delayTime.value = 0.115;
    const fbF = this.ctx.createBiquadFilter();
    fbF.type = 'lowpass'; fbF.frequency.value = 850; fbF.Q.value = 0.7;
    const fb = this.ctx.createGain();
    fb.gain.value = 0.42;
    bus.connect(dl);
    dl.connect(fbF); fbF.connect(fb); fb.connect(dl);
    const wet = this.ctx.createGain();
    wet.gain.value = 0.5;
    wet.gain.setTargetAtTime(0, t0 + 1.6, 0.2); // хвост плавно в ноль до отключения
    dl.connect(wet); wet.connect(this.master);
    // ядро — в шину (эхо повторяет и сухое, и мокрое)
    const n0 = this.ctx.createBufferSource();
    n0.buffer = this._noise();
    n0.playbackRate.value = rand(0.95, 1.05);
    const f0 = this.ctx.createBiquadFilter();
    f0.type = 'bandpass'; f0.frequency.value = rand(2650, 2950); f0.Q.value = 0.8;
    const g0 = this.ctx.createGain();
    g0.gain.setValueAtTime(0.0001, t0);
    g0.gain.exponentialRampToValueAtTime(0.5, t0 + 0.002);
    g0.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.07);
    n0.connect(f0); f0.connect(g0); g0.connect(bus);
    n0.start(t0); n0.stop(t0 + 0.12);
    const n1 = this.ctx.createBufferSource();
    n1.buffer = this._noise();
    n1.playbackRate.value = rand(0.9, 1.05);
    const f1 = this.ctx.createBiquadFilter();
    f1.type = 'lowpass'; f1.Q.value = 7;
    f1.frequency.setValueAtTime(rand(450, 520), t0);
    f1.frequency.exponentialRampToValueAtTime(75, t0 + 0.32);
    const g1 = this.ctx.createGain();
    g1.gain.setValueAtTime(0.0001, t0);
    g1.gain.exponentialRampToValueAtTime(0.68, t0 + 0.005);
    g1.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.5);
    n1.connect(f1); f1.connect(g1); g1.connect(bus);
    n1.start(t0); n1.stop(t0 + 0.55);
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(rand(115, 125), t0);
    o.frequency.exponentialRampToValueAtTime(32, t0 + 0.22);
    const og = this.ctx.createGain();
    og.gain.setValueAtTime(0.0001, t0);
    og.gain.exponentialRampToValueAtTime(0.68, t0 + 0.005);
    og.gain.exponentialRampToValueAtTime(0.0001, t0 + 0.42);
    o.connect(og); og.connect(bus);
    o.start(t0); o.stop(t0 + 0.47);
    // эхо-сеть отключить, когда раскат уже умер (иначе петля висит в памяти);
    // start раньше stop — иначе InvalidStateError
    const kill = this.ctx.createOscillator();
    kill.start(t0);
    kill.stop(t0 + 2.9);
    kill.onended = () => {
      try { dl.disconnect(); fbF.disconnect(); fb.disconnect(); wet.disconnect(); } catch (e) { /* уже отключена — не страшно */ }
    };
  },

  /* Морзянка вызова авиаудара: радиопосылка «SOS» (…---…) точками и тире —
     узнаваемый сигнал наведения. Тон ~740 Гц через lowpass — «радийный»
     тембр без пилы; точка 0.055 с, тире ×3, пауза внутри буквы — точка,
     между буквами — двойная (~1.4 с). Играет авиаудар/лавовый удар/молния/
     Котаклизм: симулятор в tryFire, наблюдатель MP — из флага snd='m'
     события 'shot' снапшота */
  morse() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const D = 0.055; // длительность точки
    // SOS: три точки, три тире, три точки; 0 — пауза между буквами
    const seq = [D, D, D, 0, D * 3, D * 3, D * 3, 0, D, D, D];
    let t = t0;
    for (const el of seq) {
      if (!el) { t += D * 2; continue; } // между буквами — длиннее, чем внутри
      const o = this.ctx.createOscillator();
      o.type = 'square';
      o.frequency.value = 740;
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 1500;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(0.17, t + 0.008);
      g.gain.setValueAtTime(0.17, t + el - 0.01);
      g.gain.exponentialRampToValueAtTime(0.0001, t + el);
      o.connect(f); f.connect(g); g.connect(this.master);
      o.start(t); o.stop(t + el + 0.02);
      t += el + D; // внутри буквы — пауза в одну точку
    }
  },

  /* Фанфары взлёта супер-жука: горновая «ту-ту-ДУ!» — две короткие ноты и
     длинная с вибрато, квинта сверху приглушённо — «медь» звучит шире.
     Треугольник+пила через lowpass — без резкости. Разовые (~0.8 с);
     играет симулятор в launchBug, наблюдатель MP — из события 'bugFly' */
  fanfare() {
    if (!this.ensure(true) || this.muted) return;
    const t0 = this.ctx.currentTime;
    const note = (fr, st, dur, vol, vib) => {
      const o = this.ctx.createOscillator();
      o.type = 'sawtooth';
      o.frequency.setValueAtTime(fr, st);
      const f = this.ctx.createBiquadFilter();
      f.type = 'lowpass'; f.frequency.value = 2400; f.Q.value = 0.7;
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.0001, st);
      g.gain.exponentialRampToValueAtTime(vol, st + 0.018);
      g.gain.setValueAtTime(vol, st + dur - 0.07);
      g.gain.exponentialRampToValueAtTime(0.0001, st + dur);
      o.connect(f); f.connect(g); g.connect(this.master);
      if (vib) { // вибрато на длинной ноте — «живая» медь
        const lfo = this.ctx.createOscillator();
        lfo.type = 'sine'; lfo.frequency.value = 6.5;
        const lg = this.ctx.createGain(); lg.gain.value = 8;
        lfo.connect(lg); lg.connect(o.frequency);
        lfo.start(st); lfo.stop(st + dur + 0.05);
      }
      o.start(st); o.stop(st + dur + 0.05);
    };
    note(523, t0, 0.11, 0.2, 0);        // ту  (C5)
    note(523, t0 + 0.13, 0.11, 0.2, 0); // ту  (C5)
    note(784, t0 + 0.27, 0.5, 0.22, 1); // ДУ! (G5, с вибрато)
    note(1046, t0 + 0.27, 0.5, 0.07, 1); // квинта сверху — размах
  },

  /* Голос набора силы выстрела — «тетива» (победитель прослушки
     dev/charge-preview.html): низкое стенание (60→170 Гц с силой) с медленным
     качанием + скрип — шум через узкий резонанс (lowpass Q=6), ползущий вверх,
     дрожание скрипа учащается с силой. Непрерывный фоновый голос, не акцент:
     chargeStart() заводит, charge(p) ведёт за силой (0..100), chargeStop()
     отпускает быстро (60 мс). ВСЕ ТРИ ИДЕМПОТЕНТНЫ — сторож в frame() зовёт
     их каждый кадр, поэтому заводить chargeStop в ~15 мест сброса заряда не
     нужно. Голос идёт через мастер-шину (на паузе глушится muffle'ом, под
     мьютом молчит — toggleMute гасит master). Набор силы локален у каждой
     стороны (хост и гость с жетоном заряжаются на своей машине, у наблюдателя
     заряда нет вовсе — canLocalControl), протокол не тронут. Шумовой слой —
     луп: «голосовой бюджет» разовых звуков не проходит, как ветер/дождь/гулы */
  _charge: null,

  chargeStart() {
    if (this._charge || this.muted || !this.ensure()) return;
    const ctx = this.ctx, t0 = ctx.currentTime;
    const fade = ctx.createGain();
    fade.gain.value = 0.0001;
    fade.connect(this.master);
    // стенание: синус, высота которого ведёт charge() за силой
    const o = ctx.createOscillator();
    o.type = 'sine';
    o.frequency.value = 60;
    const og = ctx.createGain();
    og.gain.value = 0.06;
    o.connect(og); og.connect(fade);
    // медленное качание стенания (с силой — чаще и глубже)
    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 3;
    const lfoG = ctx.createGain();
    lfoG.gain.value = 3;
    lfo.connect(lfoG); lfoG.connect(o.frequency);
    // скрип: шум через узкий резонанс, частота ползёт вверх с силой
    const n = ctx.createBufferSource();
    n.buffer = this._noise();
    n.loop = true; // набор силы может тянуться дольше буфера («качели» 0→100→0)
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.Q.value = 6;
    lp.frequency.value = 250;
    const ng = ctx.createGain();
    ng.gain.value = 0.04;
    n.connect(lp); lp.connect(ng); ng.connect(fade);
    // дрожание скрипа (тремоло в ng.gain), учащается с силой
    const wob = ctx.createOscillator();
    wob.type = 'sine';
    wob.frequency.value = 7;
    const wobG = ctx.createGain();
    wobG.gain.value = 0.02;
    wob.connect(wobG); wobG.connect(ng.gain);
    o.start(t0); lfo.start(t0); n.start(t0); wob.start(t0);
    fade.gain.setValueAtTime(0.0001, t0);
    fade.gain.linearRampToValueAtTime(1, t0 + 0.04); // мягкий вход
    this._charge = { fade, o, og, lfo, lfoG, n, lp, ng, wob, wobG };
  },

  /* сила 0..100 → высота и напряжение голоса (каждый кадр из сторожа frame()) */
  charge(p) {
    const v = this._charge;
    if (!v) return;
    const k = Math.max(0, Math.min(100, p || 0)) / 100;
    v.o.frequency.value = 60 + 110 * k;     // стенание 60→170 Гц
    v.lfo.frequency.value = 3 + 2 * k;      // качание чуть чаще
    v.lfoG.gain.value = 3 + 4 * k;          // и глубже — «напряжение»
    v.lp.frequency.value = 250 + 850 * k;   // скрип ползёт вверх
    v.wob.frequency.value = 7 + 5 * k;      // дрожание учащается
    v.wobG.gain.value = 0.02 + 0.05 * k;
    v.ng.gain.value = 0.04 + 0.08 * k;
    v.og.gain.value = 0.06 + 0.10 * k;      // стенание громче
  },

  chargeStop() {
    const v = this._charge;
    if (!v) return;
    this._charge = null;
    if (!this.ctx) return;
    const now = this.ctx.currentTime;
    v.fade.gain.cancelScheduledValues(now);
    v.fade.gain.setValueAtTime(v.fade.gain.value, now);
    v.fade.gain.linearRampToValueAtTime(0.0001, now + 0.06); // быстрый слёт
    for (const s of [v.o, v.lfo, v.n, v.wob]) {
      try { s.stop(now + 0.1); } catch (e) { /* уже остановлен — не страшно */ }
    }
  },
};
