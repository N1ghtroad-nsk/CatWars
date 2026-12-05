'use strict';

/* ============================ Утилиты ============================ */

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

const Sfx = {
  ctx: null,
  master: null,
  muted: false,
  _noiseBuf: null,

  ensure() {
    if (this.ctx) { if (this.ctx.state === 'suspended') this.ctx.resume(); return true; }
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return false;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.5;
      this.master.connect(this.ctx.destination);
      return true;
    } catch (e) { return false; }
  },

  toggleMute() {
    this.muted = !this.muted;
    if (this.master) this.master.gain.value = this.muted ? 0 : 0.5;
    return this.muted;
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
    if (!this.ensure() || this.muted) return;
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

  // «Ой!» — урон
  hurt() {
    if (!this.ensure() || this.muted) return;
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
    if (!this.ensure() || this.muted) return;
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
    if (!this.ensure() || this.muted) return;
    const t0 = this.ctx.currentTime;
    const o = this.ctx.createOscillator();
    o.type = 'sine';
    o.frequency.setValueAtTime(240, t0);
    o.frequency.exponentialRampToValueAtTime(90, t0 + 0.09);
    this._env(o, t0, 0.005, 0.2, 0.1);
    o.start(t0); o.stop(t0 + 0.14);
  },

  // Пшик молока
  splash() {
    if (!this.ensure() || this.muted) return;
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
    if (!this.ensure() || this.muted) return;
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

  click() {
    if (!this.ensure() || this.muted) return;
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
    if (!this.ensure() || this.muted) return;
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

  // Молния: электрический треск + раскат грома
  zap() {
    if (!this.ensure() || this.muted) return;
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

  // Телепорт: восходящий свист с мерцанием
  teleport() {
    if (!this.ensure() || this.muted) return;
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

  // Свист бомбы: характерный нисходящий тон, громкий и пронзительный
  whistle(dur = 0.85) {
    if (!this.ensure() || this.muted) return;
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
};
