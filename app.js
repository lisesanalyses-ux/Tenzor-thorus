// Torus Tonnetz Synth - Audio Engine, Isomorphic Grid, 3D Torus, Looper & MIDI/WAV Export

const NOTE_NAMES = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
const SCALES = {
  chromatic: [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11],
  major_pent: [0, 2, 4, 7, 9],
  minor_pent: [0, 3, 5, 7, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11]
};

// Zrcadlová osa D (2) - Ab (8): n_mirror = (4 - n) mod 12
function getMirrorNoteClass(pitchClass) {
  return ((4 - pitchClass) % 12 + 12) % 12;
}

function getMirrorMidi(midi) {
  const octave = Math.floor(midi / 12);
  const pc = midi % 12;
  const mirrorPc = getMirrorNoteClass(pc);
  return octave * 12 + mirrorPc;
}

class SoundEngine {
  constructor() {
    this.ctx = null;
    this.masterGain = null;
    this.convolver = null;
    this.dryGain = null;
    this.wetGain = null;
    this.a4 = 432;
    this.instrument = "harp";
    this.droneNodes = null;
    this.rainGain = null;
    this.oceanGain = null;
  }

  init() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") this.ctx.resume();
      return;
    }
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    this.ctx = new AudioCtx();

    this.masterGain = this.ctx.createGain();
    this.masterGain.gain.value = 0.75;

    this.dryGain = this.ctx.createGain();
    this.dryGain.gain.value = 0.7;

    this.wetGain = this.ctx.createGain();
    this.wetGain.gain.value = 0.45;

    this.convolver = this.ctx.createConvolver();
    this.convolver.buffer = this.createImpulseResponse(3.2, 2.5);

    this.dryGain.connect(this.masterGain);
    this.wetGain.connect(this.convolver);
    this.convolver.connect(this.masterGain);
    this.masterGain.connect(this.ctx.destination);

    this.initAmbientNoise();
  }

  createImpulseResponse(duration, decay) {
    const rate = this.ctx.sampleRate;
    const length = Math.floor(rate * duration);
    const impulse = this.ctx.createBuffer(2, length, rate);
    for (let ch = 0; ch < 2; ch++) {
      const data = impulse.getChannelData(ch);
      for (let i = 0; i < length; i++) {
        const t = i / length;
        data[i] = (Math.random() * 2 - 1) * Math.pow(1 - t, decay);
      }
    }
    return impulse;
  }

  setReverb(amount) {
    if (!this.ctx) return;
    this.wetGain.gain.setTargetAtTime(amount, this.ctx.currentTime, 0.05);
    this.dryGain.gain.setTargetAtTime(1 - amount * 0.4, this.ctx.currentTime, 0.05);
  }

  midiToFreq(midi) {
    return this.a4 * Math.pow(2, (midi - 69) / 12);
  }

  playNote(midi, duration = 1.6, timeOffset = 0, targetCtx = null, targetDest = null) {
    const ctx = targetCtx || this.ctx;
    if (!ctx) return;
    const now = ctx.currentTime + timeOffset;
    const freq = this.midiToFreq(midi);

    const env = ctx.createGain();
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";

    const osc1 = ctx.createOscillator();
    const osc2 = ctx.createOscillator();

    if (this.instrument === "harp") {
      osc1.type = "triangle";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 2, now);
      filter.frequency.setValueAtTime(freq * 4, now);
      filter.frequency.exponentialRampToValueAtTime(Math.max(120, freq * 1.2), now + duration);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.28, now + 0.015);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration);
    } else if (this.instrument === "bowl") {
      osc1.type = "sine";
      osc2.type = "sine";
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 2.756, now); // Alikvotní tón mísy
      filter.frequency.setValueAtTime(2400, now);

      const dur = duration * 1.8;
      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.22, now + 0.12);
      env.gain.exponentialRampToValueAtTime(0.0001, now + dur);
      duration = dur;
    } else {
      osc1.type = "sine";
      osc2.type = "triangle";
      osc1.frequency.setValueAtTime(freq, now);
      osc2.frequency.setValueAtTime(freq * 1.003, now);
      filter.frequency.setValueAtTime(1600, now);

      env.gain.setValueAtTime(0.0001, now);
      env.gain.linearRampToValueAtTime(0.24, now + 0.03);
      env.gain.exponentialRampToValueAtTime(0.0001, now + duration * 1.2);
      duration *= 1.2;
    }

    const subGain = ctx.createGain();
    subGain.gain.value = 0.35;

    osc1.connect(filter);
    osc2.connect(subGain);
    subGain.connect(filter);
    filter.connect(env);

    if (targetDest) {
      env.connect(targetDest);
    } else {
      env.connect(this.dryGain);
      env.connect(this.wetGain);
    }

    osc1.start(now);
    osc2.start(now);
    osc1.stop(now + duration + 0.05);
    osc2.stop(now + duration + 0.05);
  }

  toggleDrone(enabled) {
    this.init();
    const now = this.ctx.currentTime;
    if (enabled && !this.droneNodes) {
      const freq = this.midiToFreq(36); // C2
      const osc1 = this.ctx.createOscillator();
      const osc2 = this.ctx.createOscillator();
      const gain = this.ctx.createGain();
      const filter = this.ctx.createBiquadFilter();

      osc1.type = "sine";
      osc2.type = "triangle";
      osc1.frequency.value = freq;
      osc2.frequency.value = freq * 1.5; // Kvinta G2
      filter.type = "lowpass";
      filter.frequency.value = 260;

      gain.gain.setValueAtTime(0.0001, now);
      gain.gain.linearRampToValueAtTime(0.16, now + 1.5);

      osc1.connect(filter);
      osc2.connect(filter);
      filter.connect(gain);
      gain.connect(this.wetGain);
      gain.connect(this.dryGain);

      osc1.start(now);
      osc2.start(now);
      this.droneNodes = { osc1, osc2, gain };
    } else if (!enabled && this.droneNodes) {
      const { osc1, osc2, gain } = this.droneNodes;
      gain.gain.setTargetAtTime(0.0001, now, 0.4);
      setTimeout(() => {
        osc1.stop();
        osc2.stop();
      }, 1600);
      this.droneNodes = null;
    }
  }

  initAmbientNoise() {
    const bufferSize = this.ctx.sampleRate * 4;
    const noiseBuffer = this.ctx.createBuffer(1, bufferSize, this.ctx.sampleRate);
    const out = noiseBuffer.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0;
    for (let i = 0; i < bufferSize; i++) {
      const white = Math.random() * 2 - 1;
      b0 = 0.99765 * b0 + white * 0.099046;
      b1 = 0.96300 * b1 + white * 0.2965164;
      b2 = 0.57000 * b2 + white * 1.0526913;
      out[i] = (b0 + b1 + b2 + white * 0.1848) * 0.15;
    }

    // Déšť
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = noiseBuffer;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = "bandpass";
    rainFilter.frequency.value = 1200;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();

    // Moře (modulovaný lowpass)
    const oceanSrc = this.ctx.createBufferSource();
    oceanSrc.buffer = noiseBuffer;
    oceanSrc.loop = true;
    const oceanFilter = this.ctx.createBiquadFilter();
    oceanFilter.type = "lowpass";
    oceanFilter.frequency.value = 340;
    const lfo = this.ctx.createOscillator();
    lfo.frequency.value = 0.12;
    const lfoGain = this.ctx.createGain();
    lfoGain.gain.value = 220;
    lfo.connect(lfoGain);
    lfoGain.connect(oceanFilter.frequency);

    this.oceanGain = this.ctx.createGain();
    this.oceanGain.gain.value = 0;
    oceanSrc.connect(oceanFilter);
    oceanFilter.connect(this.oceanGain);
    this.oceanGain.connect(this.masterGain);
    oceanSrc.start();
    lfo.start();
  }

  setAmbient(type, level) {
    this.init();
    const target = type === "rain" ? this.rainGain : this.oceanGain;
    if (target) {
      target.gain.setTargetAtTime(level * 0.35, this.ctx.currentTime, 0.1);
    }
  }
}

// MIDI Binární generátor (Standard MIDI File Format 0)
function exportMidiFile(events) {
  const ticksPerQuarter = 480;
  const tempoMicros = 500000; // 120 BPM
  const trackBytes = [];

  function writeVarLen(val) {
    let buffer = val & 0x7f;
    const bytes = [];
    while ((val >>= 7)) {
      buffer <<= 8;
      buffer |= (val & 0x7f) | 0x80;
    }
    while (true) {
      bytes.push(buffer & 0xff);
      if (buffer & 0x80) buffer >>= 8;
      else break;
    }
    return bytes;
  }

  // Tempo meta event
  trackBytes.push(0x00, 0xff, 0x51, 0x03, (tempoMicros >> 16) & 0xff, (tempoMicros >> 8) & 0xff, tempoMicros & 0xff);

  const flatEvents = [];
  events.forEach(ev => {
    flatEvents.push({ time: ev.time, type: 0x90, note: ev.midi, vel: 90 });
    flatEvents.push({ time: ev.time + (ev.duration || 0.5), type: 0x80, note: ev.midi, vel: 0 });
  });
  flatEvents.sort((a, b) => a.time - b.time);

  let lastTick = 0;
  flatEvents.forEach(ev => {
    const tick = Math.round(ev.time * 2 * ticksPerQuarter);
    const delta = Math.max(0, tick - lastTick);
    lastTick = tick;
    trackBytes.push(...writeVarLen(delta), ev.type, ev.note & 0x7f, ev.vel & 0x7f);
  });

  // End of track
  trackBytes.push(0x00, 0xff, 0x2f, 0x00);

  const header = [
    0x4d, 0x54, 0x68, 0x64, // MThd
    0x00, 0x00, 0x00, 0x06,
    0x00, 0x00,             // Format 0
    0x00, 0x01,             // 1 Track
    (ticksPerQuarter >> 8) & 0xff, ticksPerQuarter & 0xff
  ];

  const len = trackBytes.length;
  const trackHeader = [
    0x4d, 0x54, 0x72, 0x6b, // MTrk
    (len >> 24) & 0xff, (len >> 16) & 0xff, (len >> 8) & 0xff, len & 0xff
  ];

  const fileData = new Uint8Array([...header, ...trackHeader, ...trackBytes]);
  const blob = new Blob([fileData], { type: "audio/midi" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "torus-tonnetz-session.mid";
  a.click();
  URL.revokeObjectURL(url);
}

// Offline WAV Export
async function exportWavFile(soundEngine, events) {
  if (!events.length) return;
  const totalDuration = Math.max(...events.map(e => e.time + (e.duration || 1.2))) + 1.5;
  const sampleRate = 44100;
  const offlineCtx = new OfflineAudioContext(2, Math.ceil(totalDuration * sampleRate), sampleRate);

  events.forEach(ev => {
    soundEngine.playNote(ev.midi, ev.duration || 1.4, ev.time, offlineCtx, offlineCtx.destination);
  });

  const renderedBuffer = await offlineCtx.startRendering();
  const wavBlob = audioBufferToWav(renderedBuffer);
  const url = URL.createObjectURL(wavBlob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "torus-tonnetz-session.wav";
  a.click();
  URL.revokeObjectURL(url);
}

function audioBufferToWav(buffer) {
  const numCh = buffer.numberOfChannels;
  const sampleRate = buffer.sampleRate;
  const length = buffer.length * numCh * 2 + 44;
  const arrayBuffer = new ArrayBuffer(length);
  const view = new DataView(arrayBuffer);

  function writeStr(offset, str) {
    for (let i = 0; i < str.length; i++) view.setUint8(offset + i, str.charCodeAt(i));
  }

  writeStr(0, "RIFF");
  view.setUint32(4, length - 8, true);
  writeStr(8, "WAVE");
  writeStr(12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, numCh, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numCh * 2, true);
  view.setUint16(32, numCh * 2, true);
  view.setUint16(34, 16, true);
  writeStr(36, "data");
  view.setUint32(40, length - 44, true);

  let offset = 44;
  for (let i = 0; i < buffer.length; i++) {
    for (let ch = 0; ch < numCh; ch++) {
      let sample = Math.max(-1, Math.min(1, buffer.getChannelData(ch)[i]));
      view.setInt16(offset, sample < 0 ? sample * 0x8000 : sample * 0x7fff, true);
      offset += 2;
    }
  }
  return new Blob([arrayBuffer], { type: "audio/wav" });
}

// Hlavní UI & Vizualizace (2D Tonnetz + 3D Toroid)
const engine = new SoundEngine();
const canvas = document.getElementById("tonnetz-canvas");
const ctx = canvas.getContext("2d");

let viewMode = "2d";
let activePitchClasses = new Set();
let hexCells = [];
let recordedEvents = [];
let isRecording = false;
let recordStartTime = 0;
let patternTimer = null;
let rotX = 0.55;
let rotY = 0.35;
let isDragging = false;
let lastMouse = { x: 0, y: 0 };

function resizeCanvas() {
  const rect = canvas.parentElement.getBoundingClientRect();
  canvas.width = rect.width * window.devicePixelRatio;
  canvas.height = rect.height * window.devicePixelRatio;
  ctx.setTransform(window.devicePixelRatio, 0, 0, window.devicePixelRatio, 0, 0);
  buildHexGrid();
}

function buildHexGrid() {
  hexCells = [];
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  const radius = Math.max(26, Math.min(w, h) / 14);
  const dx = radius * Math.sqrt(3);
  const dy = radius * 1.5;

  const cols = Math.ceil(w / dx) + 2;
  const rows = Math.ceil(h / dy) + 2;
  const centerCol = Math.floor(cols / 2);
  const centerRow = Math.floor(rows / 2);

  for (let r = 0; r < rows; r++) {
    for (let c = 0; c < cols; c++) {
      const q = c - centerCol;
      const rowOffset = r - centerRow;
      const x = w / 2 + q * dx + (rowOffset % 2 !== 0 ? dx / 2 : 0);
      const y = h / 2 + rowOffset * dy;

      // Tonnetz intervalové mapování: horizontálně kvinty (+7), diagonálně velké tercie (+4)
      const semitoneOffset = q * 7 + rowOffset * 4;
      const midi = 60 + semitoneOffset;
      const pitchClass = ((midi % 12) + 12) % 12;
      hexCells.push({ x, y, r: radius, midi, pitchClass, q, row: rowOffset });
    }
  }
}

function triggerTone(midi) {
  engine.init();
  const mirrorEnabled = document.getElementById("mirror-toggle").checked;
  const chordMode = document.getElementById("chord-mode-toggle").checked;
  const arpEnabled = document.getElementById("arp-toggle").checked;

  const notesToPlay = [midi];
  if (chordMode) {
    notesToPlay.push(midi + 4, midi + 7); // Durový trojzvuk
  }
  if (mirrorEnabled) {
    const mirrorBase = getMirrorMidi(midi);
    notesToPlay.push(mirrorBase);
    if (chordMode) {
      notesToPlay.push(mirrorBase - 4, mirrorBase - 7); // Zrcadlový mollový trojzvuk
    }
  }

  const uniqueNotes = [...new Set(notesToPlay)];
  uniqueNotes.forEach((n, idx) => {
    const delay = arpEnabled ? idx * 0.14 : 0;
    engine.playNote(n, 1.8, delay);
    const pc = ((n % 12) + 12) % 12;
    activePitchClasses.add(pc);

    if (isRecording) {
      recordedEvents.push({
        time: (performance.now() - recordStartTime) / 1000 + delay,
        midi: n,
        duration: 1.2
      });
    }

    setTimeout(() => {
      activePitchClasses.delete(pc);
      updateBadge();
    }, 900 + delay * 1000);
  });

  updateBadge();
}

function updateBadge() {
  const badge = document.getElementById("active-notes-badge");
  if (activePitchClasses.size === 0) {
    badge.textContent = "Aktivní tóny: —";
  } else {
    const names = [...activePitchClasses].map(pc => NOTE_NAMES[pc]);
    badge.textContent = "Aktivní tóny: " + names.join(" • ");
  }
}

function draw2D() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  const selectedScale = SCALES[document.getElementById("scale-select").value];

  hexCells.forEach(cell => {
    const inScale = selectedScale.includes(cell.pitchClass);
    const isActive = activePitchClasses.has(cell.pitchClass);
    const isMirrorAxis = cell.pitchClass === 2 || cell.pitchClass === 8; // D a Ab

    ctx.beginPath();
    for (let i = 0; i < 6; i++) {
      const angle = (Math.PI / 3) * i - Math.PI / 6;
      const vx = cell.x + (cell.r - 2) * Math.cos(angle);
      const vy = cell.y + (cell.r - 2) * Math.sin(angle);
      if (i === 0) ctx.moveTo(vx, vy);
      else ctx.lineTo(vx, vy);
    }
    ctx.closePath();

    if (isActive) {
      ctx.fillStyle = "rgba(56, 189, 248, 0.65)";
    } else if (isMirrorAxis) {
      ctx.fillStyle = "rgba(244, 114, 182, 0.18)";
    } else if (inScale) {
      ctx.fillStyle = "rgba(30, 41, 59, 0.85)";
    } else {
      ctx.fillStyle = "rgba(15, 23, 42, 0.35)";
    }
    ctx.fill();

    ctx.lineWidth = isMirrorAxis ? 1.8 : 1;
    ctx.strokeStyle = isActive ? "#7dd3fc" : isMirrorAxis ? "rgba(244, 114, 182, 0.55)" : "rgba(148, 163, 184, 0.18)";
    ctx.stroke();

    ctx.fillStyle = isActive ? "#ffffff" : inScale ? "#e2e8f0" : "#475569";
    ctx.font = "600 12px system-ui, sans-serif";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillText(NOTE_NAMES[cell.pitchClass], cell.x, cell.y);
  });
}

function draw3DTorus() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  ctx.clearRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const R = Math.min(w, h) * 0.28;
  const r = Math.min(w, h) * 0.13;

  const stepsU = 24;
  const stepsV = 12;

  for (let i = 0; i < stepsU; i++) {
    const u = (i / stepsU) * Math.PI * 2;
    for (let j = 0; j < stepsV; j++) {
      const v = (j / stepsV) * Math.PI * 2;
      const pitchClass = ((i * 7 + j * 4) % 12 + 12) % 12;
      const isActive = activePitchClasses.has(pitchClass);
      const isMirrorAxis = pitchClass === 2 || pitchClass === 8;

      let x = (R + r * Math.cos(v)) * Math.cos(u);
      let y = (R + r * Math.cos(v)) * Math.sin(u);
      let z = r * Math.sin(v);

      // Rotace kolem X a Y
      const y1 = y * Math.cos(rotX) - z * Math.sin(rotX);
      const z1 = y * Math.sin(rotX) + z * Math.cos(rotX);
      const x2 = x * Math.cos(rotY) + z1 * Math.sin(rotY);
      const z2 = -x * Math.sin(rotY) + z1 * Math.cos(rotY);

      const scale = 420 / (420 + z2);
      const px = cx + x2 * scale;
      const py = cy + y1 * scale;

      ctx.beginPath();
      ctx.arc(px, py, isActive ? 7 * scale : 3.5 * scale, 0, Math.PI * 2);
      if (isActive) {
        ctx.fillStyle = "#38bdf8";
      } else if (isMirrorAxis) {
        ctx.fillStyle = "#f472b6";
      } else {
        ctx.fillStyle = z2 < 0 ? "rgba(148, 163, 184, 0.7)" : "rgba(71, 85, 105, 0.3)";
      }
      ctx.fill();

      if (isActive && z2 < 40) {
        ctx.fillStyle = "#ffffff";
        ctx.font = "bold 11px system-ui, sans-serif";
        ctx.fillText(NOTE_NAMES[pitchClass], px, py - 10);
      }
    }
  }
}

function renderLoop() {
  if (viewMode === "2d") {
    draw2D();
  } else {
    if (!isDragging) rotY += 0.004;
    draw3DTorus();
  }
  requestAnimationFrame(renderLoop);
}

// Interakce myší / dotykem
canvas.addEventListener("pointerdown", e => {
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;
  isDragging = true;
  lastMouse = { x, y };

  if (viewMode === "2d") {
    const hit = hexCells.find(c => Math.hypot(c.x - x, c.y - y) < c.r * 0.85);
    if (hit) triggerTone(hit.midi);
  }
});

canvas.addEventListener("pointermove", e => {
  if (!isDragging) return;
  const rect = canvas.getBoundingClientRect();
  const x = e.clientX - rect.left;
  const y = e.clientY - rect.top;

  if (viewMode === "3d") {
    rotY += (x - lastMouse.x) * 0.01;
    rotX += (y - lastMouse.y) * 0.01;
  }
  lastMouse = { x, y };
});

window.addEventListener("pointerup", () => {
  isDragging = false;
});

// Klávesnice Q-P, A-L, Z-M
const KEY_MAP = "zsxdcvgbhnjmq2w3er5t6y7ui9o0p";
window.addEventListener("keydown", e => {
  if (e.repeat) return;
  const idx = KEY_MAP.indexOf(e.key.toLowerCase());
  if (idx !== -1) triggerTone(48 + idx);
});

// UI Ovládací prvky
document.getElementById("btn-audio-init").addEventListener("click", () => engine.init());

document.getElementById("view-2d").addEventListener("click", e => {
  viewMode = "2d";
  e.target.classList.add("active");
  document.getElementById("view-3d").classList.remove("active");
});

document.getElementById("view-3d").addEventListener("click", e => {
  viewMode = "3d";
  e.target.classList.add("active");
  document.getElementById("view-2d").classList.remove("active");
});

document.getElementById("instrument-select").addEventListener("change", e => {
  engine.instrument = e.target.value;
});

document.getElementById("tuning-select").addEventListener("change", e => {
  engine.a4 = Number(e.target.value);
});

document.getElementById("reverb-slider").addEventListener("input", e => {
  document.getElementById("reverb-val").textContent = e.target.value;
  engine.setReverb(Number(e.target.value) / 100);
});

document.getElementById("drone-toggle").addEventListener("change", e => {
  engine.toggleDrone(e.target.checked);
});

document.getElementById("rain-slider").addEventListener("input", e => {
  document.getElementById("rain-val").textContent = e.target.value;
  engine.setAmbient("rain", Number(e.target.value) / 100);
});

document.getElementById("ocean-slider").addEventListener("input", e => {
  document.getElementById("ocean-val").textContent = e.target.value;
  engine.setAmbient("ocean", Number(e.target.value) / 100);
});

// Relaxační paterny
document.getElementById("btn-pattern-play").addEventListener("click", e => {
  engine.init();
  if (patternTimer) {
    clearInterval(patternTimer);
    patternTimer = null;
    e.target.textContent = "Přehrát";
    return;
  }
  e.target.textContent = "Zastavit";
  const mode = document.getElementById("pattern-select").value;
  const presets = {
    cmaj_am: [60, 64, 67, 71, 69, 64, 60, 57],
    fifths: [48, 55, 62, 69, 62, 55],
    cosmic: [60, 62, 64, 66, 67, 69, 71, 72]
  };
  let step = 0;
  patternTimer = setInterval(() => {
    const seq = presets[mode];
    const midi = mode === "cosmic"
      ? seq[Math.floor(Math.random() * seq.length)]
      : seq[step % seq.length];
    triggerTone(midi);
    step++;
  }, 650);
});

// Časovač spánku
let sleepTimeout = null;
document.getElementById("sleep-select").addEventListener("change", e => {
  if (sleepTimeout) clearTimeout(sleepTimeout);
  const mins = Number(e.target.value);
  if (mins > 0) {
    sleepTimeout = setTimeout(() => {
      if (patternTimer) clearInterval(patternTimer);
      engine.toggleDrone(false);
      engine.setAmbient("rain", 0);
      engine.setAmbient("ocean", 0);
    }, mins * 60 * 1000);
  }
});

// Looper & Export
document.getElementById("btn-loop-rec").addEventListener("click", e => {
  isRecording = !isRecording;
  if (isRecording) {
    recordedEvents = [];
    recordStartTime = performance.now();
    e.target.textContent = "■ Zastavit záznam";
  } else {
    e.target.textContent = "● Nahrát smyčku";
  }
});

document.getElementById("btn-loop-play").addEventListener("click", () => {
  if (!recordedEvents.length) return;
  engine.init();
  recordedEvents.forEach(ev => {
    setTimeout(() => triggerTone(ev.midi), ev.time * 1000);
  });
});

document.getElementById("btn-loop-clear").addEventListener("click", () => {
  recordedEvents = [];
});

document.getElementById("btn-export-midi").addEventListener("click", () => {
  if (recordedEvents.length) exportMidiFile(recordedEvents);
});

document.getElementById("btn-export-wav").addEventListener("click", () => {
  if (recordedEvents.length) exportWavFile(engine, recordedEvents);
});

if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("service-worker.js").catch(() => {});
}

window.addEventListener("resize", resizeCanvas);
resizeCanvas();
renderLoop();
