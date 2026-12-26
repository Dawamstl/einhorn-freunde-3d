(() => {
  "use strict";

  if (typeof window.THREE === "undefined") {
    alert("Three.js konnte nicht geladen werden. Bitte prüfe kurz die Internetverbindung und lade die Seite neu (F5).");
    return;
  }

  const THREE = window.THREE;

  // =========================================================
  // Welt-Dimensionen (4x so große Fläche: 184 x 128 Einheiten!)
  // =========================================================
  const HALF_W = 92;
  const HALF_D = 64;
  const RIVER_HALF_W = 5.4; // Fluss / Lava / Schlucht bei X = -5.4 .. +5.4
  const BRIDGE_HALF_D = 4.6; // Brücke bei Z = -4.6 .. +4.6

  // =========================================================
  // Freischaltbare Einhorn-Charaktere (nach dem Durchspielen!)
  // =========================================================
  const CHARACTERS = {
    sternchen: {
      id: "sternchen",
      name: "🦄 Sternchen",
      desc: "Ausgewogen: 100 % Tempo, normale Herzen.",
      speedMult: 1.0,
      heartMult: 1.0,
      special: false,
      colors: { body: 0xfffaf0, gold: 0xf2b705, mane: 0xee4f8b, flank: 0xffcb2b }
    },
    lovely: {
      id: "lovely",
      name: "💖 Lovely",
      desc: "Gerettete Freundin! Taste F: 2 Sek. unverwundbar (10 Sek. Cooldown).",
      speedMult: 1.0,
      heartMult: 1.0,
      special: true,
      colors: { body: 0xffe4f3, gold: 0x72efdd, mane: 0x9b5de5, flank: 0xff4da6 }
    },
    tachio: {
      id: "tachio",
      name: "⚡ Tachio",
      desc: "+50 % schneller, aber nur halbe Herzanzahl!",
      speedMult: 1.5,
      heartMult: 0.5,
      special: false,
      colors: { body: 0xfff8c9, gold: 0x00d4ff, mane: 0xff9f1c, flank: 0x38bdf8 }
    },
    slotty: {
      id: "slotty",
      name: "🐢 Slotty",
      desc: "Halbe Geschwindigkeit, aber doppelte Herzanzahl!",
      speedMult: 0.5,
      heartMult: 2.0,
      special: false,
      colors: { body: 0xd9f9e6, gold: 0xffd166, mane: 0x2ec4b6, flank: 0x52b788 }
    }
  };

  // =========================================================
  // Ton & Deutsche Sprachausgabe
  // =========================================================
  let audioCtx = null;
  let soundEnabled = true;
  let voiceEnabled = true;
  let germanVoice = null;
  let lastHintAt = 0;
  let currentAudio = null;
  const AUDIO_EXTS = ["m4a", "mp3", "wav", "ogg"];
  const clipExtCache = {};

  function loadGermanVoice() {
    if (!("speechSynthesis" in window)) return;
    const voices = window.speechSynthesis.getVoices();
    if (!voices || !voices.length) return;
    germanVoice =
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de") && /katja|hedda|anna|google/i.test(v.name)) ||
      voices.find((v) => v.lang && v.lang.toLowerCase().startsWith("de")) ||
      null;
  }
  if ("speechSynthesis" in window) {
    loadGermanVoice();
    window.speechSynthesis.onvoiceschanged = loadGermanVoice;
  }

  function stopVoice() {
    if (currentAudio) {
      currentAudio.pause();
      currentAudio.currentTime = 0;
      currentAudio = null;
    }
    if ("speechSynthesis" in window) window.speechSynthesis.cancel();
  }

  function speakTTS(text) {
    if (!voiceEnabled || !("speechSynthesis" in window)) return;
    const cleaned = text.replace(/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "").replace(/\s+/g, " ").trim();
    if (!cleaned) return;
    const u = new SpeechSynthesisUtterance(cleaned);
    u.lang = "de-DE";
    if (germanVoice) u.voice = germanVoice;
    u.rate = 0.97;
    u.pitch = 1.07;
    window.speechSynthesis.speak(u);
  }

  function tryPlayClip(clipId, idx, fallbackText) {
    if (!voiceEnabled) return;
    if (idx >= AUDIO_EXTS.length) {
      clipExtCache[clipId] = null;
      speakTTS(fallbackText);
      return;
    }
    const ext = AUDIO_EXTS[idx];
    const audio = new Audio(`audio/${clipId}.${ext}`);
    currentAudio = audio;
    audio.addEventListener("canplaythrough", () => {
      if (currentAudio === audio) clipExtCache[clipId] = ext;
    }, { once: true });
    audio.addEventListener("error", () => {
      if (currentAudio !== audio) return;
      currentAudio = null;
      tryPlayClip(clipId, idx + 1, fallbackText);
    }, { once: true });
    const p = audio.play();
    if (p && typeof p.catch === "function") {
      p.catch(() => {
        if (currentAudio !== audio) return;
        currentAudio = null;
        tryPlayClip(clipId, idx + 1, fallbackText);
      });
    }
  }

  function speak(text, clipId = null) {
    if (!voiceEnabled) return;
    stopVoice();
    if (!clipId) {
      speakTTS(text);
      return;
    }
    if (clipId in clipExtCache) {
      const ext = clipExtCache[clipId];
      if (!ext) {
        speakTTS(text);
        return;
      }
      const audio = new Audio(`audio/${clipId}.${ext}`);
      currentAudio = audio;
      audio.play().catch(() => speakTTS(text));
      return;
    }
    tryPlayClip(clipId, 0, text);
  }

  function speakHint(text, clipId = null, cooldownMs = 4800) {
    const now = performance.now();
    if (now - lastHintAt < cooldownMs) return;
    lastHintAt = now;
    speak(text, clipId);
  }

  function ensureAudio() {
    if (!audioCtx && (window.AudioContext || window.webkitAudioContext)) {
      audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    }
    if (audioCtx && audioCtx.state === "suspended") audioCtx.resume();
  }

  function playTone(freq, duration, type = "sine", vol = 0.12, slideTo = null) {
    if (!soundEnabled) return;
    ensureAudio();
    if (!audioCtx) return;
    const now = audioCtx.currentTime;
    const osc = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(slideTo, now + duration);
    gain.gain.setValueAtTime(vol, now);
    gain.gain.exponentialRampToValueAtTime(0.001, now + duration);
    osc.connect(gain);
    gain.connect(audioCtx.destination);
    osc.start(now);
    osc.stop(now + duration);
  }

  const SFX = {
    jump() { playTone(320, 0.14, "sine", 0.11, 580); },
    hit() { playTone(230, 0.08, "triangle", 0.12, 140); },
    collect() {
      playTone(560, 0.11, "triangle", 0.13, 860);
      setTimeout(() => playTone(880, 0.14, "sine", 0.11, 1180), 60);
    },
    attack() { playTone(720, 0.14, "sine", 0.11, 1320); },
    hurt() { playTone(210, 0.22, "sawtooth", 0.1, 95); },
    heal() {
      playTone(460, 0.18, "sine", 0.12, 720);
      setTimeout(() => playTone(720, 0.2, "sine", 0.11, 980), 80);
    },
    shieldBlock() {
      playTone(880, 0.14, "sine", 0.13, 1380);
      setTimeout(() => playTone(1240, 0.15, "triangle", 0.1, 1620), 50);
    },
    portal() {
      [392, 523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.22, "sine", 0.13), i * 70));
    },
    vortex() {
      playTone(120, 0.9, "sawtooth", 0.1, 460);
      setTimeout(() => playTone(460, 0.8, "triangle", 0.1, 110), 400);
    },
    fireball() { playTone(280, 0.18, "sawtooth", 0.09, 110); },
    craft() {
      [523, 659, 784, 1046].forEach((f, i) => setTimeout(() => playTone(f, 0.18, "triangle", 0.14), i * 80));
    },
    win() {
      [523, 659, 784, 1046, 784, 1046, 1318].forEach((f, i) => setTimeout(() => playTone(f, 0.24, "triangle", 0.15), i * 110));
    },
    poop() {
      // Lustiges Comic-Pups- und Plopp-Geräusch!
      playTone(175, 0.18, "sawtooth", 0.13, 72);
      setTimeout(() => playTone(125, 0.22, "sawtooth", 0.12, 55), 110);
      setTimeout(() => playTone(380, 0.09, "sine", 0.14, 680), 280);
    }
  };

  // =========================================================
  // Rezepte für alle 3 Ebenen (Taste E)
  // =========================================================
  const RECIPES = [
    // Ebene 1
    {
      id: "pickaxe",
      name: "Zauber-Spitzhacke",
      icon: "⛏️",
      desc: "Zwingend nötig, um Diamanten & Obsidian abzubauen!",
      cost: { wood: 4 },
      minStage: 1
    },
    {
      id: "bridge1",
      name: "Regenbogen-Brücke",
      icon: "🌈",
      desc: "Baut die bunte 3D-Brücke über den Kristallfluss in den Osten!",
      cost: { wood: 5, flower: 3 },
      minStage: 1
    },
    {
      id: "wand1",
      name: "Regenbogen-Zauberstab",
      icon: "🪄",
      desc: "Stufe-1-Zauberstab: Verstärkt deinen Rechtsklick-Angriff deutlich!",
      cost: { wood: 3, flower: 3, diamond: 2 },
      minStage: 1
    },
    {
      id: "shoes",
      name: "Glitzer-Hufeisen",
      icon: "👟",
      desc: "Schneller galoppieren & höher auf Plattformen springen!",
      cost: { wood: 2, diamond: 3, star: 2 },
      minStage: 1
    },
    {
      id: "diamond_portal",
      name: "Diamant-Portal",
      icon: "🌀",
      desc: "Erschafft das große 3D-Diamant-Portal zur Lava-Hölle (Ebene 2)!",
      cost: { diamond: 6, star: 3 },
      minStage: 1
    },
    // Ebene 2
    {
      id: "bridge2",
      name: "Obsidian-Brücke",
      icon: "🌋",
      desc: "Baut die feuerfeste Brücke über den Lava-Fluss zum Magma-König!",
      cost: { obsidian: 4, fire: 2 },
      minStage: 2
    },
    {
      id: "shield",
      name: "Eis-Schild",
      icon: "🛡️",
      desc: "Schenkt dir +2 Herzen (8 Herzen!) & eine 3D-Eis-Schutzblase gegen Feuer!",
      cost: { fire: 3, diamond: 2 },
      minStage: 2
    },
    {
      id: "wand2",
      name: "Super-Regenbogen-Stab",
      icon: "⚡",
      desc: "Stufe-2-Zauberstab: Schießt 3 starke Regenbogen-Sterne gleichzeitig!",
      cost: { fire: 4, star: 2 },
      minStage: 2
    },
    // Ebene 3
    {
      id: "bridge3",
      name: "Sternen-Brücke",
      icon: "🌌",
      desc: "Baut die glitzernde Sternen-Brücke über die Schlucht zum Finsteren Drachen!",
      cost: { cloud: 4, star: 3 },
      minStage: 3
    },
    {
      id: "wand3",
      name: "Sternen-Drachen-Stab",
      icon: "🌟",
      desc: "Stufe-3-Zauberstab: Schießt 5 mächtige Sternen-Strahlen gleichzeitig!",
      cost: { cloud: 5, fire: 3, star: 4 },
      minStage: 3
    },
    // Immer verfügbar
    {
      id: "potion",
      name: "Sternen-Heiltrank",
      icon: "🧪",
      desc: "Füllt sofort alle deine Herzen wieder auf!",
      cost: { star: 2 },
      repeatable: true,
      minStage: 1
    }
  ];

  const RES_META = {
    wood: { icon: "🪵", label: "Holz" },
    flower: { icon: "🌸", label: "Blumen" },
    diamond: { icon: "💎", label: "Diamanten" },
    star: { icon: "⭐", label: "Sternensteine" },
    obsidian: { icon: "🪨", label: "Obsidian" },
    fire: { icon: "🔥", label: "Feuer-Kristalle" },
    cloud: { icon: "☁️", label: "Wolken-Kristalle" }
  };

  // =========================================================
  // Three.js Renderer (verbesserte Grafik, ToneMapping, 2048px Schatten)
  // =========================================================
  const isTouchDevice =
    ("ontouchstart" in window) ||
    (navigator.maxTouchPoints && navigator.maxTouchPoints > 0) ||
    window.matchMedia("(pointer: coarse)").matches;

  // Automatische Erkennung von Amazon Fire Tablets & langsameren Geräten (Tablet-Turbo-Modus)
  const ua = navigator.userAgent || "";
  const isFireTablet = /\b(Silk|KF[A-Z]{2,4}WI|Amazon|Fire)\b/i.test(ua);
  const lowCores = typeof navigator.hardwareConcurrency === "number" && navigator.hardwareConcurrency <= 4;
  const lowRam = typeof navigator.deviceMemory === "number" && navigator.deviceMemory <= 3;
  let savedLowPerf = null;
  try {
    savedLowPerf = localStorage.getItem("einhorn3d_low_perf");
  } catch {}
  let lowPerf = savedLowPerf !== null ? savedLowPerf === "1" : (isFireTablet || (isTouchDevice && (lowCores || lowRam)));
  if (lowPerf) document.body.classList.add("low-perf");

  const container = document.getElementById("canvas-container");
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, lowPerf ? 185 : 280);
  const renderer = new THREE.WebGLRenderer({
    antialias: !isTouchDevice && !lowPerf,
    powerPreference: "high-performance"
  });
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.setPixelRatio(
    lowPerf
      ? Math.min(window.devicePixelRatio || 1, 0.85)
      : Math.min(window.devicePixelRatio || 1, isTouchDevice ? 1.25 : 2)
  );
  renderer.shadowMap.enabled = !lowPerf;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  renderer.toneMapping = lowPerf ? THREE.NoToneMapping : THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.1;
  container.appendChild(renderer.domElement);

  const hemiLight = new THREE.HemisphereLight(0xfff5ff, 0x3b2a66, lowPerf ? 0.95 : 0.72);
  scene.add(hemiLight);

  const dirLight = new THREE.DirectionalLight(0xfff6e0, lowPerf ? 0.95 : 1.05);
  dirLight.position.set(28, 46, 26);
  dirLight.castShadow = !lowPerf;
  const shadowSize = isTouchDevice ? 512 : 2048;
  dirLight.shadow.mapSize.width = shadowSize;
  dirLight.shadow.mapSize.height = shadowSize;
  dirLight.shadow.camera.near = 4;
  dirLight.shadow.camera.far = 160;
  const dCam = 48;
  dirLight.shadow.camera.left = -dCam;
  dirLight.shadow.camera.right = dCam;
  dirLight.shadow.camera.top = dCam;
  dirLight.shadow.camera.bottom = -dCam;
  dirLight.shadow.bias = -0.0005;
  scene.add(dirLight);
  scene.add(dirLight.target);

  const worldGroup = new THREE.Group();
  scene.add(worldGroup);

  const raycaster = new THREE.Raycaster();
  const mouseNDC = new THREE.Vector2(0, 0);
  const groundPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  // =========================================================
  // Spielzustand
  // =========================================================
  const state = {
    started: false,
    paused: false,
    world: "intro", // "intro" | "stage1" | "stage2" | "stage3" | "home" | "challenge"
    maxStageReached: 1,
    magmaDefeated: false,
    dragonDefeated: false,
    gameCompleted: (() => {
      try {
        return localStorage.getItem("einhorn3d_completed") === "1";
      } catch {
        return false;
      }
    })(),
    selectedChar: "sternchen",
    challenge: {
      wave: 1,
      kills: 0,
      bestKills: (() => {
        try {
          return parseInt(localStorage.getItem("einhorn3d_challenge_best") || "0", 10) || 0;
        } catch {
          return 0;
        }
      })(),
      spawnTimer: 0
    },
    time: 0,
    cutscene: null,

    inventory: { wood: 0, flower: 0, diamond: 0, star: 0, obsidian: 0, fire: 0, cloud: 0 },
    crafted: {
      pickaxe: false,
      bridge1: false,
      wand1: false,
      shoes: false,
      diamond_portal: false,
      bridge2: false,
      shield: false,
      wand2: false,
      bridge3: false,
      wand3: false
    },

    player: {
      x: -58,
      y: 0,
      z: 0,
      vy: 0,
      onGround: true,
      coyoteTimer: 0,
      facing: Math.PI / 2,
      hearts: 6,
      maxHearts: 6,
      shieldReady: false,
      shieldCooldown: 0,
      lovelyInvuln: 0,
      lovelyCooldown: 0,
      invuln: 0,
      harvestCd: 0,
      attackCd: 0,
      trot: 0,
      mesh: null
    },

    campWorkbench: new THREE.Vector3(-64, 0, -9),
    campFountain: new THREE.Vector3(-70, 0, 8),
    portalPos: new THREE.Vector3(68, 0, 0),
    challengePortalPos: new THREE.Vector3(0, 0, -18),
    challengePortalMesh: null,

    bridgeMesh: null,
    portalMesh: null,
    friendMesh: null,
    cageMesh: null,
    vortexMesh: null,
    clouds: [],
    waterMesh: null,

    keys: {},
    touchInput: { x: 0, z: 0, active: false, pointerId: null },
    platforms: [],
    hazards: [], // { kind: 'lava'|'chasm', x, z, w, d, mesh }
    resources: [],
    enemies: [],
    projectiles: [],
    enemyProjectiles: [],
    particles: [],
    poops: []
  };

  function getActiveChar() {
    return CHARACTERS[state.selectedChar] || CHARACTERS.sternchen;
  }

  function recalcPlayerMaxHearts(refill = false) {
    const base = state.crafted.shield ? 8 : 6;
    const ch = getActiveChar();
    const newMax = Math.max(1, Math.round(base * ch.heartMult));
    state.player.maxHearts = newMax;
    if (refill || state.player.hearts > newMax) {
      state.player.hearts = newMax;
    }
  }

  // =========================================================
  // Hochwertige, rundere 3D-Modelle (inkl. echtem 3D-Einhorn-Modell!)
  // =========================================================
  function buildUnicornGeometry(charId = "sternchen") {
    const ch = CHARACTERS[charId] || CHARACTERS.sternchen;
    const data = window.UNICORN_MODEL;
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(data.v);
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.setIndex(data.i);
    geom.computeVertexNormals();

    const count = pos.length / 3;
    const colors = new Float32Array(count * 3);
    const cBody = new THREE.Color(ch.colors.body);
    const cGold = new THREE.Color(ch.colors.gold);
    const cPink = new THREE.Color(ch.colors.mane);
    const cEye = new THREE.Color(0x1b1024);
    const cFlank = new THREE.Color(ch.colors.flank);

    for (let i = 0; i < count; i++) {
      const x = pos[i * 3];
      const y = pos[i * 3 + 1];
      const z = pos[i * 3 + 2];

      let col = cBody;

      // 1) Goldene Hufe (ganz unten)
      if (y < 0.085) {
        col = cGold;
      }
      // 2) Goldenes Spiralhorn (oben vorne)
      else if (y > 0.77 && z > 0.22) {
        col = cGold;
      }
      // 3) Rosa Schweif (hinten)
      else if (z < -0.255 && y > 0.11) {
        col = cPink;
      }
      // 4) Fließende rosa Mähne (linke Halsseite & Nacken)
      else if (
        (x < -0.072 && y > 0.35 && y < 0.86 && z > -0.15 && z < 0.25) ||
        (y > 0.73 && y < 0.88 && z > -0.02 && z < 0.21 && x < 0.03)
      ) {
        col = cPink;
      }
      // 5) Dunkle Augen (beide Kopfseiten)
      else if (Math.abs(x) > 0.044 && y > 0.675 && y < 0.745 && z > 0.205 && z < 0.275) {
        col = cEye;
      }
      // 6) Kleine goldene Sternchen auf der Flanke
      else if (Math.abs(x) > 0.088 && Math.hypot(z + 0.12, y - 0.46) < 0.065) {
        col = cFlank;
      }

      colors[i * 3] = col.r;
      colors[i * 3 + 1] = col.g;
      colors[i * 3 + 2] = col.b;
    }

    geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    return geom;
  }

  function smoothstep(edge0, edge1, x) {
    const t = Math.max(0, Math.min(1, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
  }

  function buildAnimatedUnicornData(charId = "sternchen") {
    const geom = buildUnicornGeometry(charId);
    const posAttr = geom.getAttribute("position");
    const basePos = new Float32Array(posAttr.array);
    const count = basePos.length / 3;

    // Nur die beweglichen Vertices (4 Beine, Schweif, Kopf/Hals) vorsortieren -> extrem schnell!
    const legVerts = []; // { idx, legId (0=FL,1=FR,2=BL,3=BR), w, pz, py }
    const tailVerts = []; // { idx, w }
    const headVerts = []; // { idx, w }

    for (let i = 0; i < count; i++) {
      const x = basePos[i * 3];
      const y = basePos[i * 3 + 1];
      const z = basePos[i * 3 + 2];

      // 4 Beine (y < 0.37, ohne Schweifspitze ganz hinten)
      if (y < 0.37 && z > -0.295) {
        const w = smoothstep(0.37, 0.24, y);
        if (w > 0.001) {
          const isFront = z > -0.04;
          const isRight = x >= 0;
          const legId = isFront ? (isRight ? 1 : 0) : (isRight ? 3 : 2);
          const pz = isFront ? 0.125 : -0.225;
          legVerts.push({ idx: i, legId, w, pz, py: 0.36 });
        }
      }

      // Fließender Schweif (hinten)
      if (z < -0.255 && y > 0.08) {
        const w = smoothstep(-0.255, -0.39, z);
        if (w > 0.001) tailVerts.push({ idx: i, w });
      }

      // Kopf & Hals (sanftes Nicken beim Galopp)
      if (y > 0.56 && z > 0.05) {
        const w = smoothstep(0.56, 0.72, y);
        if (w > 0.001) headVerts.push({ idx: i, w });
      }
    }

    return { geom, posAttr, basePos, legVerts, tailVerts, headVerts };
  }

  let rigAnimFrame = 0;
  function animateUnicornRig(rig, phase, speedFactor, inAir, vy, time) {
    // Im Tablet-Turbo-Modus CPU-Vertex-Animation nur jedes 2. Frame berechnen
    if (lowPerf && ((rigAnimFrame++) & 1) === 1) return;
    const { posAttr, basePos, legVerts, tailVerts, headVerts } = rig;
    const arr = posAttr.array;

    // Beinwinkel berechnen (Trab/Galopp oder eleganter Sprung!)
    let legAngles;
    let legLifts;
    if (inAir) {
      // Eleganter Einhorn-Sprung: Vorderbeine nach vorne-oben, Hinterbeine gestreckt nach hinten
      legAngles = [0.62, 0.52, -0.52, -0.62];
      legLifts = [0.055, 0.045, 0.025, 0.035];
    } else {
      const amp = 0.52 * speedFactor;
      const s1 = Math.sin(phase);
      const s2 = Math.sin(phase + Math.PI);
      legAngles = [s1 * amp, s2 * amp, s2 * amp, s1 * amp];
      legLifts = [
        Math.max(0, Math.cos(phase)) * 0.035 * speedFactor,
        Math.max(0, Math.cos(phase + Math.PI)) * 0.035 * speedFactor,
        Math.max(0, Math.cos(phase + Math.PI)) * 0.035 * speedFactor,
        Math.max(0, Math.cos(phase)) * 0.035 * speedFactor
      ];
    }

    // 4 Beine um Schulter-/Hüftgelenk drehen
    for (let k = 0; k < legVerts.length; k++) {
      const lv = legVerts[k];
      const i3 = lv.idx * 3;
      const bx = basePos[i3];
      const by = basePos[i3 + 1];
      const bz = basePos[i3 + 2];

      const ang = legAngles[lv.legId] * lv.w;
      const c = Math.cos(ang);
      const s = Math.sin(ang);
      const dy = by - lv.py;
      const dz = bz - lv.pz;

      arr[i3] = bx;
      arr[i3 + 1] = lv.py + (dy * c - dz * s) + legLifts[lv.legId] * lv.w;
      arr[i3 + 2] = lv.pz + (dy * s + dz * c);
    }

    // Schweif wedelt weich im Wind / beim Laufen
    const tailSway = Math.sin(time * (4.5 + speedFactor * 5)) * (0.045 + speedFactor * 0.05);
    const tailLift = (inAir ? 0.06 : speedFactor * 0.035) + Math.cos(time * 6) * 0.015;
    for (let k = 0; k < tailVerts.length; k++) {
      const tv = tailVerts[k];
      const i3 = tv.idx * 3;
      arr[i3] = basePos[i3] + tailSway * tv.w;
      arr[i3 + 1] = basePos[i3 + 1] + tailLift * tv.w;
      arr[i3 + 2] = basePos[i3 + 2];
    }

    // Sanftes Kopf-Nicken beim Laufen & ruhiges Atmen im Stand
    const headBob = inAir
      ? Math.max(-0.04, Math.min(0.05, vy * 0.004))
      : speedFactor > 0.05
      ? Math.sin(phase * 2) * 0.022 * speedFactor
      : Math.sin(time * 2.4) * 0.008;
    for (let k = 0; k < headVerts.length; k++) {
      const hv = headVerts[k];
      const i3 = hv.idx * 3;
      arr[i3] = basePos[i3];
      arr[i3 + 1] = basePos[i3 + 1] + headBob * hv.w;
      arr[i3 + 2] = basePos[i3 + 2] + headBob * 0.6 * hv.w;
    }

    posAttr.needsUpdate = true;
  }

  function createUnicornMesh(charIdOrFriend = "sternchen") {
    const charId = charIdOrFriend === true ? "lovely" : charIdOrFriend === false ? state.selectedChar : charIdOrFriend;
    const g = new THREE.Group();

    if (window.UNICORN_MODEL) {
      const rig = buildAnimatedUnicornData(charId);
      const mat = new THREE.MeshStandardMaterial({
        vertexColors: true,
        roughness: 0.38,
        metalness: 0.08
      });
      const model = new THREE.Mesh(rig.geom, mat);
      model.scale.set(3.2, 3.2, 3.2);
      model.castShadow = true;
      model.receiveShadow = true;
      g.add(model);

      // 3D-Eis-Schild-Blase (wird sichtbar wenn Eis-Schild bereit ist)
      const shieldBubble = new THREE.Mesh(
        new THREE.SphereGeometry(2.05, 24, 18),
        new THREE.MeshStandardMaterial({
          color: 0x72efdd,
          emissive: 0x38bdf8,
          emissiveIntensity: 0.35,
          transparent: true,
          opacity: 0.26,
          roughness: 0.1
        })
      );
      shieldBubble.position.set(0, 1.55, 0.1);
      shieldBubble.visible = false;
      g.add(shieldBubble);

      // Lovelys Unverwundbarkeits-Aura (Taste F!)
      const lovelyAura = new THREE.Mesh(
        new THREE.SphereGeometry(2.25, 24, 18),
        new THREE.MeshStandardMaterial({
          color: 0xff70b8,
          emissive: 0xffd166,
          emissiveIntensity: 0.65,
          transparent: true,
          opacity: 0.34,
          roughness: 0.1
        })
      );
      lovelyAura.position.set(0, 1.55, 0.1);
      lovelyAura.visible = false;
      g.add(lovelyAura);

      g.userData = { isObjModel: true, model, rig, shieldBubble, lovelyAura };
      return g;
    }

    // Fallback falls unicorn_model.js nicht geladen ist
    const isFriend = charId === "lovely";
    const coatHex = isFriend ? 0xffd1ea : 0xffffff;
    const coatMat = new THREE.MeshStandardMaterial({ color: coatHex, roughness: 0.35, metalness: 0.05 });
    const hoofMat = new THREE.MeshStandardMaterial({
      color: isFriend ? 0xa66bff : 0xff6db7,
      roughness: 0.25,
      metalness: 0.2
    });
    const hornMat = new THREE.MeshStandardMaterial({
      color: isFriend ? 0x72efdd : 0xffd147,
      emissive: isFriend ? 0x00b4d8 : 0xff9f1c,
      emissiveIntensity: 0.45,
      metalness: 0.45,
      roughness: 0.18
    });

    // Geschmeidiger, runder Körper (hohe Polygonzahl!)
    const body = new THREE.Mesh(new THREE.SphereGeometry(0.75, 22, 16), coatMat);
    body.scale.set(0.88, 0.78, 1.48);
    body.position.set(0, 1.22, 0);
    body.castShadow = true;
    g.add(body);

    // 4 runde, glatte Beine mit Hufen
    const legGeo = new THREE.CylinderGeometry(0.14, 0.12, 0.9, 14);
    const hoofGeo = new THREE.CylinderGeometry(0.14, 0.16, 0.2, 14);
    const legCoords = [
      [-0.34, 0.92, 0.62],
      [0.34, 0.92, 0.62],
      [-0.34, 0.92, -0.62],
      [0.34, 0.92, -0.62]
    ];
    const legs = [];
    for (const [lx, ly, lz] of legCoords) {
      const pivot = new THREE.Group();
      pivot.position.set(lx, ly, lz);
      const leg = new THREE.Mesh(legGeo, coatMat);
      leg.position.y = -0.44;
      leg.castShadow = true;
      const hoof = new THREE.Mesh(hoofGeo, hoofMat);
      hoof.position.y = -0.84;
      pivot.add(leg, hoof);
      g.add(pivot);
      legs.push(pivot);
    }

    // Geschwungener Hals & runder Kopf mit süßer Schnauze
    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.38, 0.95, 16), coatMat);
    neck.position.set(0, 1.76, 0.78);
    neck.rotation.x = 0.28;
    neck.castShadow = true;
    g.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.42, 20, 16), coatMat);
    head.position.set(0, 2.22, 1.05);
    head.castShadow = true;
    g.add(head);

    const muzzle = new THREE.Mesh(new THREE.SphereGeometry(0.28, 16, 14), coatMat);
    muzzle.scale.set(1.0, 0.85, 1.25);
    muzzle.position.set(0, 2.1, 1.38);
    g.add(muzzle);

    // Große glänzende Augen mit weißen Lichtpunkten
    const eyeMat = new THREE.MeshStandardMaterial({ color: 0x24103a, roughness: 0.1 });
    const shineMat = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const s of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.095, 12, 12), eyeMat);
      eye.position.set(s * 0.34, 2.3, 1.24);
      g.add(eye);
      const shine = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 8), shineMat);
      shine.position.set(s * 0.38, 2.34, 1.31);
      g.add(shine);

      // Ohren
      const ear = new THREE.Mesh(new THREE.ConeGeometry(0.12, 0.38, 12), coatMat);
      ear.position.set(s * 0.22, 2.64, 0.9);
      ear.rotation.z = -s * 0.18;
      g.add(ear);
    }

    // Gedrehtes Spiral-Horn
    const horn = new THREE.Mesh(new THREE.ConeGeometry(0.11, 0.82, 16), hornMat);
    horn.position.set(0, 2.7, 1.4);
    horn.rotation.x = 0.45;
    g.add(horn);

    // Fließende mehrteilige Regenbogen-/Pastell-Mähne
    const maneColors = isFriend ? [0xc77dff, 0x72efdd, 0xa0c4ff, 0xff99c8] : [0xff5ea8, 0xffd93d, 0x5ce67a, 0x4cc9f0, 0xa66bff];
    maneColors.forEach((col, i) => {
      const tuft = new THREE.Mesh(
        new THREE.SphereGeometry(0.22 - i * 0.015, 14, 12),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 })
      );
      tuft.scale.set(0.75, 1.0, 1.25);
      tuft.position.set(0, 2.48 - i * 0.22, 0.74 - i * 0.12);
      g.add(tuft);
    });

    // Weicher, welliger Schweif
    const tail = new THREE.Group();
    tail.position.set(0, 1.35, -1.05);
    maneColors.slice(0, 4).forEach((col, i) => {
      const seg = new THREE.Mesh(
        new THREE.SphereGeometry(0.2 - i * 0.025, 12, 10),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.35 })
      );
      seg.scale.set(0.8, 0.85, 1.4);
      seg.position.set(0, -i * 0.16, -0.22 - i * 0.22);
      tail.add(seg);
    });
    g.add(tail);

    // 3D-Eis-Schild-Blase (wird sichtbar wenn Eis-Schild bereit ist)
    const shieldBubble = new THREE.Mesh(
      new THREE.SphereGeometry(1.85, 24, 18),
      new THREE.MeshStandardMaterial({
        color: 0x72efdd,
        emissive: 0x38bdf8,
        emissiveIntensity: 0.35,
        transparent: true,
        opacity: 0.26,
        roughness: 0.1
      })
    );
    shieldBubble.position.set(0, 1.45, 0.1);
    shieldBubble.visible = false;
    g.add(shieldBubble);

    g.userData = { legs, tail, shieldBubble };
    return g;
  }

  // =========================================================
  // Hilfsfunktionen für geladene STL-Assets & Bodentexturen
  // =========================================================
  const assetGeomCache = {};
  const textureCache = {};

  function getNamedTexture(assetKey, repX = 8, repY = 12) {
    if (!window.GAME_ASSETS || !window.GAME_ASSETS[assetKey]) return null;
    if (!textureCache[assetKey]) {
      const base = new THREE.TextureLoader().load(window.GAME_ASSETS[assetKey]);
      base.wrapS = THREE.RepeatWrapping;
      base.wrapT = THREE.RepeatWrapping;
      textureCache[assetKey] = base;
    }
    const tex = textureCache[assetKey].clone();
    tex.needsUpdate = true;
    tex.repeat.set(repX, repY);
    return tex;
  }

  function getGrassTexture(repX = 10, repY = 12) {
    return getNamedTexture("grassDataUrl", repX, repY);
  }

  const skyTexCache = {};
  function setSkyBackground(key, fallbackHex) {
    if (window.SKY_BACKGROUNDS && window.SKY_BACKGROUNDS[key]) {
      if (!skyTexCache[key]) {
        const tex = new THREE.TextureLoader().load(window.SKY_BACKGROUNDS[key]);
        tex.encoding = THREE.sRGBEncoding;
        skyTexCache[key] = tex;
      }
      scene.background = skyTexCache[key];
    } else {
      scene.background = new THREE.Color(fallbackHex);
    }
  }

  function getAssetGeometry(key, colorFn = null) {
    const cacheKey = colorFn ? `${key}_col` : key;
    if (assetGeomCache[cacheKey]) return assetGeomCache[cacheKey];
    if (!window.GAME_ASSETS || !window.GAME_ASSETS[key]) return null;

    const data = window.GAME_ASSETS[key];
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(data.v);
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.setIndex(data.i);
    geom.computeVertexNormals();

    if (colorFn) {
      const count = pos.length / 3;
      const colors = new Float32Array(count * 3);
      for (let i = 0; i < count; i++) {
        const c = colorFn(pos[i * 3], pos[i * 3 + 1], pos[i * 3 + 2]);
        colors[i * 3] = c.r;
        colors[i * 3 + 1] = c.g;
        colors[i * 3 + 2] = c.b;
      }
      geom.setAttribute("color", new THREE.BufferAttribute(colors, 3));
    }

    assetGeomCache[cacheKey] = geom;
    return geom;
  }

  function createTreeMesh(x, z, style = "meadow") {
    const g = new THREE.Group();
    const isCrystal = style === "crystal";
    const key = isCrystal ? "tree_crystal" : "tree_meadow";

    if (!lowPerf && window.GAME_ASSETS && window.GAME_ASSETS.tree) {
      if (!assetGeomCache[key]) {
        const cTrunk = new THREE.Color(isCrystal ? 0x5d3b66 : 0x7c4d2e);
        const cLeaf1 = new THREE.Color(isCrystal ? 0x48bfe3 : 0x3eb857);
        const cLeaf2 = new THREE.Color(isCrystal ? 0x9d4edd : 0x70d964);
        const geom = getAssetGeometry("tree").clone();
        const pos = geom.getAttribute("position").array;
        const count = pos.length / 3;
        const cols = new Float32Array(count * 3);
        for (let i = 0; i < count; i++) {
          const y = pos[i * 3 + 1];
          const c = y < 0.38 ? cTrunk : y > 0.72 ? cLeaf2 : cLeaf1;
          cols[i * 3] = c.r;
          cols[i * 3 + 1] = c.g;
          cols[i * 3 + 2] = c.b;
        }
        geom.setAttribute("color", new THREE.BufferAttribute(cols, 3));
        assetGeomCache[key] = geom;
      }
      const mesh = new THREE.Mesh(
        assetGeomCache[key],
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.72 })
      );
      mesh.scale.set(5.4, 5.4, 5.4);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      g.add(mesh);
      g.position.set(x, 0, z);
      return g;
    }

    const trunkCol = style === "crystal" ? 0x5d3b66 : 0x8b5a3c;
    const trunk = new THREE.Mesh(
      new THREE.CylinderGeometry(0.26, 0.45, 2.5, 12),
      new THREE.MeshStandardMaterial({ color: trunkCol, roughness: 0.82 })
    );
    trunk.position.y = 1.25;
    trunk.castShadow = true;
    g.add(trunk);

    const c1 = style === "crystal" ? 0x48bfe3 : 0x4ec968;
    const c2 = style === "crystal" ? 0x9d4edd : 0x7be06b;
    const puffs = [
      [0, 3.0, 0, 1.45, c1],
      [0.75, 2.7, 0.45, 0.95, c2],
      [-0.7, 2.8, -0.4, 1.0, c2],
      [0.15, 3.85, -0.1, 0.92, c1]
    ];
    for (const [px, py, pz, r, col] of puffs) {
      const m = new THREE.Mesh(
        new THREE.SphereGeometry(r, 16, 14),
        new THREE.MeshStandardMaterial({ color: col, roughness: 0.65 })
      );
      m.position.set(px, py, pz);
      m.castShadow = true;
      g.add(m);
    }

    // Kleine Blüten auf der Baumkrone
    const blossomMat = new THREE.MeshBasicMaterial({ color: style === "crystal" ? 0xffd166 : 0xff85c8 });
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2;
      const b = new THREE.Mesh(new THREE.SphereGeometry(0.18, 8, 8), blossomMat);
      b.position.set(Math.cos(a) * 1.15, 3.1 + (i % 2) * 0.4, Math.sin(a) * 1.15);
      g.add(b);
    }

    g.position.set(x, 0, z);
    return g;
  }

  function createFlowerMesh(x, z) {
    const g = new THREE.Group();

    if (!lowPerf && window.GAME_ASSETS && window.GAME_ASSETS.flower) {
      const geom = getAssetGeometry("flower", (vx, vy) => {
        if (vy < 0.42) return new THREE.Color(0x38b000);
        if (vy > 0.78) return new THREE.Color(0xffd93d);
        return new THREE.Color(0xff5ea8);
      });
      const mesh = new THREE.Mesh(
        geom,
        new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.45 })
      );
      mesh.scale.set(1.85, 1.85, 1.85);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.castShadow = true;
      g.add(mesh);
      g.position.set(x, 0, z);
      return g;
    }

    const stem = new THREE.Mesh(
      new THREE.CylinderGeometry(0.06, 0.08, 0.65, 8),
      new THREE.MeshStandardMaterial({ color: 0x38b000 })
    );
    stem.position.y = 0.32;
    g.add(stem);

    const petalMat = new THREE.MeshStandardMaterial({ color: 0xff70b8, emissive: 0xff4da6, emissiveIntensity: 0.2 });
    for (let i = 0; i < 6; i++) {
      const a = (i / 6) * Math.PI * 2;
      const p = new THREE.Mesh(new THREE.SphereGeometry(0.24, 10, 10), petalMat);
      p.scale.set(1, 0.5, 1.3);
      p.position.set(Math.cos(a) * 0.32, 0.72, Math.sin(a) * 0.32);
      g.add(p);
    }
    const center = new THREE.Mesh(
      new THREE.SphereGeometry(0.22, 12, 12),
      new THREE.MeshStandardMaterial({ color: 0xffd93d, emissive: 0xffb703, emissiveIntensity: 0.35 })
    );
    center.position.y = 0.76;
    g.add(center);

    g.position.set(x, 0, z);
    return g;
  }

  function createCrystalCluster(x, y, z, colorHex, emissiveHex) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: colorHex,
      emissive: emissiveHex,
      emissiveIntensity: 0.48,
      roughness: 0.14,
      metalness: 0.35
    });

    if (!lowPerf && window.GAME_ASSETS && window.GAME_ASSETS.crystal) {
      const geom = getAssetGeometry("crystal");
      const mesh = new THREE.Mesh(geom, mat);
      mesh.scale.set(2.8, 2.8, 2.8);
      mesh.rotation.y = Math.random() * Math.PI * 2;
      mesh.castShadow = true;
      g.add(mesh);
      g.position.set(x, y, z);
      return g;
    }

    const specs = [
      [0, 1.1, 0, 0.78, 1.45, 0, 0],
      [0.58, 0.68, 0.28, 0.48, 0.95, 0.25, -0.35],
      [-0.5, 0.62, -0.22, 0.44, 0.88, -0.2, 0.3]
    ];
    for (const [cx, cy, cz, rx, ry, rotX, rotZ] of specs) {
      const c = new THREE.Mesh(new THREE.OctahedronGeometry(rx, 0), mat);
      c.scale.set(1, ry / rx, 1);
      c.position.set(cx, cy, cz);
      c.rotation.set(rotX, 0, rotZ);
      c.castShadow = true;
      g.add(c);
    }
    g.position.set(x, y, z);
    return g;
  }

  function createObsidianMesh(x, y, z) {
    const g = new THREE.Group();
    const mat = new THREE.MeshStandardMaterial({
      color: 0x241038,
      emissive: 0x5a189a,
      emissiveIntensity: 0.32,
      roughness: 0.25,
      metalness: 0.5
    });
    const rock = new THREE.Mesh(new THREE.DodecahedronGeometry(1.15, 0), mat);
    rock.position.y = 0.95;
    rock.scale.set(1.1, 0.95, 1.0);
    rock.castShadow = true;
    g.add(rock);
    const shard = new THREE.Mesh(new THREE.OctahedronGeometry(0.6, 0), mat);
    shard.position.set(0.7, 0.55, 0.45);
    g.add(shard);
    g.position.set(x, y, z);
    return g;
  }

  function createCloudCrystalMesh(x, y, z) {
    const g = new THREE.Group();
    const cloudMat = new THREE.MeshStandardMaterial({ color: 0xe6f2ff, roughness: 0.5 });
    for (const [cx, cy, cz, r] of [[-0.55, 0.85, 0, 0.58], [0.55, 0.85, 0, 0.58], [0, 1.15, 0, 0.72]]) {
      const p = new THREE.Mesh(new THREE.SphereGeometry(r, 14, 12), cloudMat);
      p.position.set(cx, cy, cz);
      g.add(p);
    }
    const core = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.58, 0),
      new THREE.MeshStandardMaterial({ color: 0x72efdd, emissive: 0x00b4d8, emissiveIntensity: 0.6 })
    );
    core.position.y = 1.65;
    g.add(core);
    g.position.set(x, y, z);
    return g;
  }

  function createFountainMesh(x, z) {
    const g = new THREE.Group();
    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(2.1, 0.42, 14, 28),
      new THREE.MeshStandardMaterial({ color: 0xd9c2ff, roughness: 0.4 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.45;
    rim.castShadow = true;
    g.add(rim);

    const water = new THREE.Mesh(
      new THREE.CylinderGeometry(1.95, 1.95, 0.4, 24),
      new THREE.MeshStandardMaterial({ color: 0x64e9ff, emissive: 0x00b4d8, emissiveIntensity: 0.45, roughness: 0.1 })
    );
    water.position.y = 0.32;
    g.add(water);

    const orb = new THREE.Mesh(
      new THREE.SphereGeometry(0.45, 16, 16),
      new THREE.MeshStandardMaterial({ color: 0xff70b8, emissive: 0xff4da6, emissiveIntensity: 0.65 })
    );
    orb.position.y = 1.5;
    g.add(orb);
    g.userData.orb = orb;

    g.position.set(x, 0, z);
    return g;
  }

  function createWorkbenchMesh(x, z) {
    const g = new THREE.Group();
    const base = new THREE.Mesh(
      new THREE.BoxGeometry(2.2, 1.15, 1.6),
      new THREE.MeshStandardMaterial({ color: 0xa6693a, roughness: 0.7 })
    );
    base.position.y = 0.58;
    base.castShadow = true;
    g.add(base);

    const top = new THREE.Mesh(
      new THREE.BoxGeometry(2.45, 0.26, 1.85),
      new THREE.MeshStandardMaterial({ color: 0xe6a86c, roughness: 0.45 })
    );
    top.position.y = 1.24;
    g.add(top);

    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(0.38, 0),
      new THREE.MeshStandardMaterial({ color: 0xff70b8, emissive: 0xff4da6, emissiveIntensity: 0.65 })
    );
    gem.position.y = 1.85;
    g.add(gem);
    g.userData.gem = gem;

    g.position.set(x, 0, z);
    return g;
  }

  function createBridgeMesh(stage, built) {
    const g = new THREE.Group();
    const span = RIVER_HALF_W * 2 + 2.4;
    const width = BRIDGE_HALF_D * 2;

    if (!built) {
      // Gestrichelte/transparente Baustellen-Markierung
      const mat = new THREE.MeshBasicMaterial({
        color: stage === 1 ? 0xff99c8 : stage === 2 ? 0xffb703 : 0xa0c4ff,
        transparent: true,
        opacity: 0.32,
        wireframe: true
      });
      const frame = new THREE.Mesh(new THREE.BoxGeometry(span, 0.5, width), mat);
      frame.position.y = 0.3;
      g.add(frame);
      return g;
    }

    if (stage === 1) {
      // Regenbogen-Brücke!
      const cols = [0xff5ea8, 0xff9f43, 0xffd93d, 0x5ce67a, 0x4cc9f0, 0xa66bff];
      const stripW = width / cols.length;
      cols.forEach((c, i) => {
        const plank = new THREE.Mesh(
          new THREE.BoxGeometry(span, 0.45, stripW + 0.04),
          new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.18, roughness: 0.35 })
        );
        plank.position.set(0, 0.22, -width / 2 + stripW * (i + 0.5));
        plank.receiveShadow = true;
        g.add(plank);
      });
    } else if (stage === 2) {
      // Obsidian-Brücke mit glühenden Kanten
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(span, 0.5, width),
        new THREE.MeshStandardMaterial({ color: 0x3b244d, roughness: 0.55, metalness: 0.3 })
      );
      deck.position.y = 0.25;
      deck.receiveShadow = true;
      g.add(deck);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(span, 0.4, 0.4),
          new THREE.MeshStandardMaterial({ color: 0xff9f1c, emissive: 0xff5900, emissiveIntensity: 0.5 })
        );
        rail.position.set(0, 0.6, s * (width / 2 - 0.2));
        g.add(rail);
      }
    } else {
      // Glitzernde Sternen-Brücke
      const deck = new THREE.Mesh(
        new THREE.BoxGeometry(span, 0.45, width),
        new THREE.MeshStandardMaterial({
          color: 0xa0c4ff,
          emissive: 0x6930c3,
          emissiveIntensity: 0.4,
          roughness: 0.2
        })
      );
      deck.position.y = 0.22;
      deck.receiveShadow = true;
      g.add(deck);
      for (const s of [-1, 1]) {
        const rail = new THREE.Mesh(
          new THREE.BoxGeometry(span, 0.35, 0.35),
          new THREE.MeshStandardMaterial({ color: 0xfff066, emissive: 0xffb703, emissiveIntensity: 0.55 })
        );
        rail.position.set(0, 0.58, s * (width / 2 - 0.18));
        g.add(rail);
      }
    }
    return g;
  }

  function createPortalMesh(x, z, built, colorHex = 0x48e5ff, swirlHex = 0x9d4edd) {
    const g = new THREE.Group();
    const plinth = new THREE.Mesh(
      new THREE.CylinderGeometry(3.2, 3.7, 0.55, 20),
      new THREE.MeshStandardMaterial({ color: 0x523873, roughness: 0.55 })
    );
    plinth.position.y = 0.28;
    plinth.receiveShadow = true;
    g.add(plinth);

    if (built) {
      const ring = new THREE.Mesh(
        new THREE.TorusGeometry(2.6, 0.42, 16, 36),
        new THREE.MeshStandardMaterial({
          color: colorHex,
          emissive: colorHex,
          emissiveIntensity: 0.55,
          roughness: 0.15,
          metalness: 0.35
        })
      );
      ring.position.y = 3.0;
      ring.castShadow = true;
      g.add(ring);

      const swirl = new THREE.Mesh(
        new THREE.CircleGeometry(2.2, 32),
        new THREE.MeshBasicMaterial({ color: swirlHex, transparent: true, opacity: 0.72, side: THREE.DoubleSide })
      );
      swirl.position.y = 3.0;
      g.add(swirl);
      g.userData.swirl = swirl;

      const light = new THREE.PointLight(colorHex, 1.5, 18);
      light.position.y = 3.0;
      g.add(light);
    } else {
      const ghost = new THREE.Mesh(
        new THREE.TorusGeometry(2.4, 0.14, 10, 28),
        new THREE.MeshBasicMaterial({ color: colorHex, transparent: true, opacity: 0.42 })
      );
      ghost.position.y = 2.8;
      g.add(ghost);
      g.userData.swirl = ghost;
    }

    g.position.set(x, 0, z);
    return g;
  }

  function createSlimeMesh(x, z, isKing = false) {
    const g = new THREE.Group();
    const s = isKing ? 1.55 : 1.0;
    const slimeTex = makeEnemyTexture("slime");
    const body = new THREE.Mesh(
      new THREE.SphereGeometry(0.95 * s, 20, 16),
      new THREE.MeshStandardMaterial({
        map: slimeTex,
        color: isKing ? 0xd0a8ff : 0xffffff,
        emissive: 0x3b0764,
        emissiveIntensity: 0.25,
        roughness: 0.22,
        metalness: 0.12
      })
    );
    body.scale.set(1.05, 0.85, 1.05);
    body.position.y = 0.82 * s;
    body.castShadow = true;
    g.add(body);

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff066 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.16 * s, 10, 10), eyeMat);
      eye.position.set(side * 0.32 * s, 0.98 * s, 0.8 * s);
      g.add(eye);
    }
    if (isKing) {
      const crown = new THREE.Mesh(
        new THREE.ConeGeometry(0.55, 0.65, 6),
        new THREE.MeshStandardMaterial({ color: 0xffd93d, emissive: 0xffaa00, emissiveIntensity: 0.35 })
      );
      crown.position.y = 1.9 * s;
      g.add(crown);
    }
    g.position.set(x, 0, z);
    return g;
  }

  // =========================================================
  // Prozedurale Gegner-Texturen (Schuppen, Magma-Adern, Schleim) + Auto-UVs für STL
  // =========================================================
  const enemyTexCache = {};

  function addBoxUVs(geom) {
    const pos = geom.getAttribute("position");
    const norm = geom.getAttribute("normal");
    if (!pos || !norm) return;
    const count = pos.count;
    const uvs = new Float32Array(count * 2);
    for (let i = 0; i < count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      const nx = Math.abs(norm.getX(i));
      const ny = Math.abs(norm.getY(i));
      const nz = Math.abs(norm.getZ(i));
      let u, v;
      if (nx >= ny && nx >= nz) {
        u = z; v = y;
      } else if (ny >= nx && ny >= nz) {
        u = x; v = z;
      } else {
        u = x; v = y;
      }
      uvs[i * 2] = u * 3.2;
      uvs[i * 2 + 1] = v * 3.2;
    }
    geom.setAttribute("uv", new THREE.BufferAttribute(uvs, 2));
  }

  function makeEnemyTexture(kind) {
    if (enemyTexCache[kind]) return enemyTexCache[kind];
    const c = document.createElement("canvas");
    c.width = 256;
    c.height = 256;
    const g = c.getContext("2d");

    if (kind === "slime") {
      // Glitzernde Galaxie-Schleim-Textur
      const gr = g.createLinearGradient(0, 0, 256, 256);
      gr.addColorStop(0, "#7c3aed");
      gr.addColorStop(0.5, "#5b21b6");
      gr.addColorStop(1, "#9d4edd");
      g.fillStyle = gr;
      g.fillRect(0, 0, 256, 256);
      for (let i = 0; i < 65; i++) {
        g.fillStyle = i % 3 === 0 ? "rgba(255,240,120,0.45)" : "rgba(220,180,255,0.3)";
        g.beginPath();
        g.arc((i * 73) % 256, (i * 137) % 256, 4 + (i % 9), 0, Math.PI * 2);
        g.fill();
      }
    } else if (kind === "demon" || kind === "magma_boss") {
      // Dunkle Obsidian-Dämonenhaut mit glühenden Magma-Adern
      g.fillStyle = kind === "magma_boss" ? "#260812" : "#4a0e1c";
      g.fillRect(0, 0, 256, 256);
      // Raue Schuppen/Gesteins-Flecken
      for (let i = 0; i < 90; i++) {
        g.fillStyle = i % 2 === 0 ? "rgba(120,20,35,0.55)" : "rgba(25,5,12,0.5)";
        g.beginPath();
        g.arc((i * 53) % 256, (i * 97) % 256, 10 + (i % 14), 0, Math.PI * 2);
        g.fill();
      }
      // Glühende Lava-Risse
      g.strokeStyle = kind === "magma_boss" ? "#ff9f1c" : "#ff4d2e";
      g.lineWidth = kind === "magma_boss" ? 4.5 : 3;
      for (let i = 0; i < 16; i++) {
        let px = (i * 41) % 256;
        let py = (i * 67) % 256;
        g.beginPath();
        g.moveTo(px, py);
        for (let s = 0; s < 5; s++) {
          px += ((i + s) % 2 === 0 ? 22 : -18);
          py += 18;
          g.lineTo(px, py);
        }
        g.stroke();
      }
      // Heller Gelb-Kern in den Rissen
      g.strokeStyle = "#fff066";
      g.lineWidth = 1.4;
      for (let i = 0; i < 10; i++) {
        let px = (i * 41) % 256;
        let py = (i * 67) % 256;
        g.beginPath();
        g.moveTo(px, py);
        for (let s = 0; s < 4; s++) {
          px += ((i + s) % 2 === 0 ? 22 : -18);
          py += 18;
          g.lineTo(px, py);
        }
        g.stroke();
      }
    } else if (kind === "minidragon" || kind === "boss_dragon") {
      // Überlappende Drachenschuppen (Smaragd-Lila für Minions, Dunkel-Obsidian + Purpur-Glanz für Boss!)
      const isBoss = kind === "boss_dragon";
      g.fillStyle = isBoss ? "#1b0630" : "#24473c";
      g.fillRect(0, 0, 256, 256);

      const stepX = 28;
      const stepY = 22;
      for (let row = -1; row < 14; row++) {
        const offset = (row % 2) * (stepX / 2);
        for (let col = -1; col < 11; col++) {
          const cx = col * stepX + offset;
          const cy = row * stepY;
          const grad = g.createRadialGradient(cx, cy - 4, 2, cx, cy, 16);
          if (isBoss) {
            grad.addColorStop(0, "#7b2cbf");
            grad.addColorStop(0.55, "#3c096c");
            grad.addColorStop(1, "#140324");
          } else {
            grad.addColorStop(0, "#52b788");
            grad.addColorStop(0.6, "#2d6a4f");
            grad.addColorStop(1, "#1b4332");
          }
          g.fillStyle = grad;
          g.beginPath();
          g.arc(cx, cy, 15, 0, Math.PI * 2);
          g.fill();
          g.strokeStyle = isBoss ? "rgba(255, 110, 199, 0.42)" : "rgba(180, 255, 220, 0.35)";
          g.lineWidth = 1.6;
          g.stroke();
        }
      }
      if (isBoss) {
        // Glühende Runen-Adern beim Finsteren Drachen
        g.strokeStyle = "rgba(255, 77, 166, 0.55)";
        g.lineWidth = 2.5;
        for (let i = 0; i < 8; i++) {
          g.beginPath();
          g.moveTo((i * 37) % 256, 0);
          g.lineTo(((i * 37) + 45) % 256, 128);
          g.lineTo((i * 37) % 256, 256);
          g.stroke();
        }
      }
    }

    const tex = new THREE.CanvasTexture(c);
    tex.wrapS = THREE.RepeatWrapping;
    tex.wrapT = THREE.RepeatWrapping;
    tex.encoding = THREE.sRGBEncoding;
    enemyTexCache[kind] = tex;
    return tex;
  }

  // Prozedurales Flügel-, Kopf- & Schwanz-Rigging für STL-Dämonen & STL-Drachen!
  function buildWingRigFromData(data, wingStartX = 0.14, wingSpan = 0.24, fullBody = false) {
    const geom = new THREE.BufferGeometry();
    const pos = new Float32Array(data.v);
    geom.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    geom.setIndex(data.i);
    geom.computeVertexNormals();
    addBoxUVs(geom);

    const posAttr = geom.getAttribute("position");
    const basePos = new Float32Array(pos);
    const wingVerts = [];
    const spineVerts = []; // Kopf/Hals & Schwanz für den großen Boss-Drachen!
    const count = basePos.length / 3;
    for (let i = 0; i < count; i++) {
      const x = basePos[i * 3];
      const y = basePos[i * 3 + 1];
      const z = basePos[i * 3 + 2];
      const ax = Math.abs(x);
      if (ax > wingStartX) {
        const w = smoothstep(wingStartX, wingStartX + wingSpan, ax);
        if (w > 0.001) {
          wingVerts.push({ idx: i, w, side: x >= 0 ? 1 : -1 });
        }
      }
      if (fullBody && Math.abs(z) > 0.14) {
        const sw = smoothstep(0.14, 0.46, Math.abs(z));
        if (sw > 0.001) {
          spineVerts.push({ idx: i, w: sw, dir: z >= 0 ? 1 : -1, y });
        }
      }
    }
    return { geom, posAttr, basePos, wingVerts, spineVerts };
  }

  function animateWingRig(rig, phase, amp = 0.22) {
    const { posAttr, basePos, wingVerts, spineVerts } = rig;
    const arr = posAttr.array;

    // Erst Kopf/Hals-Nicken & Schwanz-Schlängeln (beim Boss-Drachen!)
    if (spineVerts && spineVerts.length > 0) {
      const swayX = Math.sin(phase * 0.75) * 0.075;
      const bobY = Math.cos(phase) * 0.045;
      for (let k = 0; k < spineVerts.length; k++) {
        const sv = spineVerts[k];
        const i3 = sv.idx * 3;
        arr[i3] = basePos[i3] + swayX * sv.w * sv.dir;
        arr[i3 + 1] = basePos[i3 + 1] + bobY * sv.w;
        arr[i3 + 2] = basePos[i3 + 2];
      }
    }

    // Kräftiger 3D-Flügelschlag!
    const flapY = Math.sin(phase) * amp;
    const flapZ = Math.cos(phase) * (amp * 0.3);
    for (let k = 0; k < wingVerts.length; k++) {
      const wv = wingVerts[k];
      const i3 = wv.idx * 3;
      arr[i3] = basePos[i3];
      arr[i3 + 1] = basePos[i3 + 1] + flapY * wv.w;
      arr[i3 + 2] = basePos[i3 + 2] + flapZ * wv.w;
    }
    posAttr.needsUpdate = true;
  }

  function createCottonCandyPoop(x, y, z) {
    const g = new THREE.Group();
    const cols = [0xff85c8, 0xa0c4ff, 0xffb3de, 0xc77dff];
    // 3 flauschige Zuckerwatte-Ringe zu einem lustigen Haufen gestapelt
    const tiers = [
      { y: 0.24, r: 0.52, puffs: 7, pr: 0.26 },
      { y: 0.56, r: 0.34, puffs: 6, pr: 0.23 },
      { y: 0.84, r: 0.16, puffs: 4, pr: 0.19 }
    ];
    let idx = 0;
    for (const t of tiers) {
      for (let i = 0; i < t.puffs; i++) {
        const a = (i / t.puffs) * Math.PI * 2 + idx * 0.3;
        const m = new THREE.Mesh(
          new THREE.SphereGeometry(t.pr, 10, 8),
          new THREE.MeshStandardMaterial({ color: cols[idx % cols.length], roughness: 0.75 })
        );
        m.position.set(Math.cos(a) * t.r, t.y, Math.sin(a) * t.r);
        m.castShadow = true;
        g.add(m);
        idx++;
      }
    }
    // Glitzer-Spitze oben drauf
    const tip = new THREE.Mesh(
      new THREE.ConeGeometry(0.18, 0.32, 8),
      new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xff9f1c, emissiveIntensity: 0.35 })
    );
    tip.position.y = 1.08;
    g.add(tip);

    g.position.set(x, y, z);
    return g;
  }

  function createDemonMesh(x, z, isBoss = false) {
    const g = new THREE.Group();

    if (!lowPerf && window.GAME_ASSETS && window.GAME_ASSETS.daemon) {
      const wingRig = buildWingRigFromData(window.GAME_ASSETS.daemon, 0.18);
      const tex = makeEnemyTexture(isBoss ? "magma_boss" : "demon");
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: tex,
        bumpScale: 0.04,
        emissive: isBoss ? 0xff4500 : 0x801020,
        emissiveMap: tex,
        emissiveIntensity: isBoss ? 0.55 : 0.35,
        roughness: 0.42,
        metalness: 0.22
      });
      const mesh = new THREE.Mesh(wingRig.geom, mat);
      const sc = isBoss ? 7.6 : 3.6;
      mesh.scale.set(sc, sc, sc);
      mesh.castShadow = true;
      g.add(mesh);

      if (isBoss) {
        const bossLight = new THREE.PointLight(0xff5900, 2.0, 22);
        bossLight.position.y = 4.2;
        g.add(bossLight);
      }

      g.position.set(x, 0, z);
      g.userData = { wingRig, innerMesh: mesh };
      return g;
    }

    const s = isBoss ? 2.15 : 1.05;
    const bodyMat = new THREE.MeshStandardMaterial({
      color: isBoss ? 0x800f2f : 0xc1121f,
      roughness: 0.4
    });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x3a071a,
      emissive: 0xff4d2e,
      emissiveIntensity: 0.22,
      side: THREE.DoubleSide
    });
    const hornMat = new THREE.MeshStandardMaterial({ color: 0xffd166, emissive: 0xff6b00, emissiveIntensity: 0.35 });

    const torso = new THREE.Mesh(new THREE.CylinderGeometry(0.48 * s, 0.68 * s, 1.3 * s, 16), bodyMat);
    torso.position.y = 1.45 * s;
    torso.castShadow = true;
    g.add(torso);

    const head = new THREE.Mesh(new THREE.SphereGeometry(0.55 * s, 18, 16), bodyMat);
    head.position.y = 2.4 * s;
    head.castShadow = true;
    g.add(head);

    if (isBoss) {
      const core = new THREE.Mesh(
        new THREE.OctahedronGeometry(0.42 * s, 0),
        new THREE.MeshBasicMaterial({ color: 0xffbe0b })
      );
      core.position.set(0, 1.55 * s, 0.52 * s);
      g.add(core);
      const bossLight = new THREE.PointLight(0xff5900, 1.6, 18);
      bossLight.position.y = 2.5 * s;
      g.add(bossLight);
    }

    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xfff066 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.12 * s, 10, 10), eyeMat);
      eye.position.set(side * 0.22 * s, 2.45 * s, 0.46 * s);
      g.add(eye);

      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.14 * s, 0.65 * s, 10), hornMat);
      horn.position.set(side * 0.34 * s, 2.95 * s, 0);
      horn.rotation.z = -side * 0.42;
      g.add(horn);
    }

    const wingGeo = new THREE.BoxGeometry(1.7 * s, 0.1 * s, 1.05 * s);
    const wingL = new THREE.Group();
    wingL.position.set(0.45 * s, 1.85 * s, -0.15 * s);
    const wMeshL = new THREE.Mesh(wingGeo, wingMat);
    wMeshL.position.x = 0.85 * s;
    wingL.add(wMeshL);
    g.add(wingL);

    const wingR = new THREE.Group();
    wingR.position.set(-0.45 * s, 1.85 * s, -0.15 * s);
    const wMeshR = new THREE.Mesh(wingGeo, wingMat);
    wMeshR.position.x = -0.85 * s;
    wingR.add(wMeshR);
    g.add(wingR);

    g.position.set(x, 0, z);
    g.userData = { wingL, wingR };
    return g;
  }

  function createDragonMesh(x, z, isBoss = true) {
    const g = new THREE.Group();

    // Normale Drachen nutzen das "dragon minion.stl" Modell mit animierten Flügeln & Schuppen-Textur!
    if (!lowPerf && !isBoss && window.DRAGON_MINION_MODEL) {
      const wingRig = buildWingRigFromData(window.DRAGON_MINION_MODEL, 0.13);
      const tex = makeEnemyTexture("minidragon");
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: tex,
        bumpScale: 0.035,
        emissive: 0x1b4332,
        emissiveIntensity: 0.28,
        roughness: 0.34,
        metalness: 0.28
      });
      const mesh = new THREE.Mesh(wingRig.geom, mat);
      mesh.scale.set(6.2, 6.2, 6.2);
      mesh.castShadow = true;
      g.add(mesh);
      g.position.set(x, 0, z);
      g.userData = { wingRig, innerMesh: mesh };
      return g;
    }

    // Großer Boss-Drache nutzt das neue "boss dragon with head.stl" Modell mit voller Flügel-, Kopf- & Schwanz-Animation + Schuppen-Textur!
    const bossData = window.BOSS_DRAGON_MODEL || (window.GAME_ASSETS && window.GAME_ASSETS.dragon);
    if (!lowPerf && isBoss && bossData) {
      const wingRig = buildWingRigFromData(bossData, 0.055, 0.14, true);
      const tex = makeEnemyTexture("boss_dragon");
      const mat = new THREE.MeshStandardMaterial({
        map: tex,
        bumpMap: tex,
        bumpScale: 0.045,
        emissive: 0x4c1d95,
        emissiveMap: tex,
        emissiveIntensity: 0.45,
        roughness: 0.3,
        metalness: 0.35
      });
      const mesh = new THREE.Mesh(wingRig.geom, mat);
      mesh.scale.set(12.2, 12.2, 12.2);
      mesh.rotation.y = Math.PI; // Kopf nach vorne!
      mesh.castShadow = true;
      g.add(mesh);

      const light = new THREE.PointLight(0xc77dff, 2.2, 28);
      light.position.y = 4.5;
      g.add(light);

      g.position.set(x, 0, z);
      g.userData = { wingRig, innerMesh: mesh };
      return g;
    }

    const s = isBoss ? 1.0 : 0.45;
    const darkMat = new THREE.MeshStandardMaterial({ color: 0x26103a, roughness: 0.35, metalness: 0.3 });
    const bellyMat = new THREE.MeshStandardMaterial({ color: 0x7b2cbf, emissive: 0x5a189a, emissiveIntensity: 0.38 });
    const wingMat = new THREE.MeshStandardMaterial({
      color: 0x3c096c,
      emissive: 0x9d4edd,
      emissiveIntensity: 0.3,
      side: THREE.DoubleSide
    });
    const eyeMat = new THREE.MeshBasicMaterial({ color: 0xff4d2e });

    const body = new THREE.Mesh(new THREE.SphereGeometry(1.75 * s, 22, 16), darkMat);
    body.scale.set(0.95, 0.85, 1.65);
    body.position.y = 3.2 * s;
    body.castShadow = true;
    g.add(body);

    const belly = new THREE.Mesh(new THREE.SphereGeometry(1.35 * s, 16, 12), bellyMat);
    belly.scale.set(0.85, 0.45, 1.45);
    belly.position.y = 2.15 * s;
    g.add(belly);

    const neck = new THREE.Mesh(new THREE.CylinderGeometry(0.65 * s, 0.9 * s, 2.2 * s, 16), darkMat);
    neck.position.set(0, 4.6 * s, 2.2 * s);
    neck.rotation.x = 0.35;
    g.add(neck);

    const head = new THREE.Mesh(new THREE.SphereGeometry(1.05 * s, 20, 16), darkMat);
    head.scale.set(0.95, 0.85, 1.35);
    head.position.set(0, 5.6 * s, 3.1 * s);
    head.castShadow = true;
    g.add(head);

    const hornMat = new THREE.MeshStandardMaterial({ color: 0xffbe0b, emissive: 0xff6b00, emissiveIntensity: 0.35 });
    for (const side of [-1, 1]) {
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.24 * s, 12, 12), eyeMat);
      eye.position.set(side * 0.72 * s, 5.8 * s, 3.85 * s);
      g.add(eye);
      const horn = new THREE.Mesh(new THREE.ConeGeometry(0.26 * s, 1.55 * s, 12), hornMat);
      horn.position.set(side * 0.72 * s, 6.7 * s, 2.55 * s);
      horn.rotation.x = -0.35;
      horn.rotation.z = -side * 0.25;
      g.add(horn);
    }

    const wingGeo = new THREE.BoxGeometry(5.2 * s, 0.18 * s, 3.0 * s);
    const wingL = new THREE.Group();
    wingL.position.set(1.4 * s, 3.9 * s, 0.2 * s);
    const wL = new THREE.Mesh(wingGeo, wingMat);
    wL.position.x = 2.6 * s;
    wL.castShadow = true;
    wingL.add(wL);
    g.add(wingL);

    const wingR = new THREE.Group();
    wingR.position.set(-1.4 * s, 3.9 * s, 0.2 * s);
    const wR = new THREE.Mesh(wingGeo, wingMat);
    wR.position.x = -2.6 * s;
    wR.castShadow = true;
    wingR.add(wR);
    g.add(wingR);

    const tail = new THREE.Mesh(new THREE.ConeGeometry(0.7 * s, 4.6 * s, 12), darkMat);
    tail.position.set(0, 2.9 * s, -4.1 * s);
    tail.rotation.x = -Math.PI / 2 + 0.15;
    g.add(tail);

    if (isBoss) {
      const light = new THREE.PointLight(0x9d4edd, 1.8, 22);
      light.position.y = 4.5;
      g.add(light);
    }

    g.position.set(x, 0, z);
    g.userData = { wingL, wingR };
    return g;
  }

  function createCageMesh(x, z) {
    const g = new THREE.Group();
    const barMat = new THREE.MeshStandardMaterial({
      color: 0xffd166,
      emissive: 0xff9f1c,
      emissiveIntensity: 0.45,
      metalness: 0.55
    });
    for (const ry of [0.2, 3.6]) {
      const ring = new THREE.Mesh(new THREE.TorusGeometry(2.1, 0.15, 12, 28), barMat);
      ring.rotation.x = Math.PI / 2;
      ring.position.y = ry;
      g.add(ring);
    }
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const bar = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 3.5, 10), barMat);
      bar.position.set(Math.cos(a) * 2.1, 1.9, Math.sin(a) * 2.1);
      g.add(bar);
    }
    g.position.set(x, 0, z);
    return g;
  }

  // Solide 3D-Hügel & Berge (keine schwebenden Platten in der Luft!)
  function addPlatform(x, topY, z, w = 5.0, d = 5.0, bodyHex = 0x6b5b7b, topHex = 0x72efdd) {
    const g = new THREE.Group();
    const topR = Math.max(w, d) * 0.56;
    const botR = topR + topY * 0.42;

    // Fester Berg-/Hügel-Körper bis ganz runter zum Boden (y = 0)
    const hill = new THREE.Mesh(
      new THREE.CylinderGeometry(topR, botR, topY, 10),
      new THREE.MeshStandardMaterial({ color: bodyHex, roughness: 0.85, flatShading: true })
    );
    hill.position.y = topY / 2;
    hill.castShadow = true;
    hill.receiveShadow = true;
    g.add(hill);

    // Flache, begehbare Berg-Kuppe (Gras / Vulkan / Schnee)
    const cap = new THREE.Mesh(
      new THREE.CylinderGeometry(topR * 1.02, topR * 1.05, 0.36, 10),
      new THREE.MeshStandardMaterial({ color: topHex, roughness: 0.65 })
    );
    cap.position.y = topY - 0.16;
    cap.receiveShadow = true;
    g.add(cap);

    g.position.set(x, 0, z);
    worldGroup.add(g);
    state.platforms.push({ x, y: topY / 2, topY, z, w: topR * 1.9, h: topY, d: topR * 1.9, mesh: g });
  }

  function addSkyClouds(count, tintHex = 0xffffff) {
    const mat = new THREE.MeshStandardMaterial({ color: tintHex, roughness: 0.85, transparent: true, opacity: 0.88 });
    for (let i = 0; i < count; i++) {
      const cg = new THREE.Group();
      for (const [cx, cy, cz, r] of [[-1.6, 0, 0, 1.4], [0, 0.5, 0, 1.9], [1.7, 0.1, 0.3, 1.4]]) {
        const s = new THREE.Mesh(new THREE.SphereGeometry(r, 12, 10), mat);
        s.position.set(cx, cy, cz);
        cg.add(s);
      }
      cg.position.set((Math.random() - 0.5) * 110, 15 + Math.random() * 8, (Math.random() - 0.5) * 80);
      worldGroup.add(cg);
      state.clouds.push({ mesh: cg, speed: 0.6 + Math.random() * 0.9 });
    }
  }

  // =========================================================
  // 3D Partikel
  // =========================================================
  const particleGeo = new THREE.SphereGeometry(0.18, 8, 8);
  const particleMatCache = {};
  function getParticleMat(col) {
    if (!particleMatCache[col]) {
      particleMatCache[col] = new THREE.MeshBasicMaterial({ color: col });
    }
    return particleMatCache[col];
  }

  function spawnParticles(x, y, z, count, colors, speed = 7) {
    const n = lowPerf ? Math.max(3, Math.ceil(count * 0.45)) : count;
    for (let i = 0; i < n; i++) {
      const col = colors[Math.floor(Math.random() * colors.length)];
      const mesh = new THREE.Mesh(particleGeo, getParticleMat(col));
      mesh.position.set(x, y, z);
      worldGroup.add(mesh);
      state.particles.push({
        mesh,
        vx: (Math.random() - 0.5) * speed * 2,
        vy: Math.random() * speed + 1.6,
        vz: (Math.random() - 0.5) * speed * 2,
        life: 0.45 + Math.random() * 0.45,
        maxLife: 0.9
      });
    }
  }

  // =========================================================
  // 3 Große Welten aufbauen
  // =========================================================
  function addHazard(kind, x, z, w, d) {
    const g = new THREE.Group();
    if (kind === "lava") {
      const lavaTex = getNamedTexture("feuerboden", Math.max(1, Math.round(w / 3)), Math.max(1, Math.round(d / 3)));
      const mat = lavaTex
        ? new THREE.MeshStandardMaterial({
            map: lavaTex,
            emissive: 0xff4500,
            emissiveMap: lavaTex,
            emissiveIntensity: 0.75,
            roughness: 0.25
          })
        : new THREE.MeshStandardMaterial({ color: 0xff4d00, emissive: 0xff6b00, emissiveIntensity: 0.7 });
      const strip = new THREE.Mesh(new THREE.BoxGeometry(w, 0.14, d), mat);
      strip.position.y = 0.03;
      g.add(strip);

      // Glühende Kante
      const rim = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.3, 0.08, d + 0.3),
        new THREE.MeshBasicMaterial({ color: 0xffbe0b, transparent: true, opacity: 0.45 })
      );
      rim.position.y = 0.01;
      g.add(rim);
    } else {
      // Tiefe dunkle Schlucht (Level 3)
      const pit = new THREE.Mesh(
        new THREE.BoxGeometry(w, 0.16, d),
        new THREE.MeshBasicMaterial({ color: 0x070312 })
      );
      pit.position.y = 0.03;
      g.add(pit);

      // Leuchtende Sternen-Kante damit man die Schlucht gut erkennt!
      const edge = new THREE.Mesh(
        new THREE.BoxGeometry(w + 0.36, 0.08, d + 0.36),
        new THREE.MeshBasicMaterial({ color: 0x72efdd, transparent: true, opacity: 0.6 })
      );
      edge.position.y = 0.01;
      g.add(edge);
    }
    g.position.set(x, 0, z);
    worldGroup.add(g);
    state.hazards.push({ kind, x, z, w, d, mesh: g });
  }

  function clearWorld() {
    while (worldGroup.children.length > 0) worldGroup.remove(worldGroup.children[0]);
    state.platforms = [];
    state.hazards = [];
    state.resources = [];
    state.enemies = [];
    state.projectiles = [];
    state.enemyProjectiles = [];
    state.particles = [];
    state.poops = [];
    state.clouds = [];
    state.bridgeMesh = null;
    state.portalMesh = null;
    state.challengePortalMesh = null;
    state.friendMesh = null;
    state.cageMesh = null;
    state.vortexMesh = null;
    state.waterMesh = null;
  }

  function addSplitGround(westCol, eastCol, riverCol, riverEmissive, westTexKey = null, eastTexKey = null, riverTexKey = null) {
    const halfSpan = HALF_W - RIVER_HALF_W;
    const fullD = HALF_D * 2;

    const wTex = westTexKey ? getNamedTexture(westTexKey, 14, 20) : null;
    const westMat = wTex
      ? new THREE.MeshStandardMaterial({ map: wTex, roughness: 0.86 })
      : new THREE.MeshStandardMaterial({ color: westCol, roughness: 0.82 });
    const west = new THREE.Mesh(new THREE.BoxGeometry(halfSpan, 2, fullD), westMat);
    west.position.set(-RIVER_HALF_W - halfSpan / 2, -1, 0);
    west.receiveShadow = true;
    worldGroup.add(west);

    const eTex = eastTexKey ? getNamedTexture(eastTexKey, 14, 20) : null;
    const eastMat = eTex
      ? new THREE.MeshStandardMaterial({ map: eTex, roughness: 0.86 })
      : new THREE.MeshStandardMaterial({ color: eastCol, roughness: 0.82 });
    const east = new THREE.Mesh(new THREE.BoxGeometry(halfSpan, 2, fullD), eastMat);
    east.position.set(RIVER_HALF_W + halfSpan / 2, -1, 0);
    east.receiveShadow = true;
    worldGroup.add(east);

    // Fluss / Lava / Sternen-Schlucht
    const rTex = riverTexKey ? getNamedTexture(riverTexKey, 3, 24) : null;
    const riverMat = rTex
      ? new THREE.MeshStandardMaterial({
          map: rTex,
          emissive: riverEmissive,
          emissiveMap: rTex,
          emissiveIntensity: 0.75,
          roughness: 0.2
        })
      : new THREE.MeshStandardMaterial({
          color: riverCol,
          emissive: riverEmissive,
          emissiveIntensity: 0.45,
          roughness: 0.15
        });
    const river = new THREE.Mesh(new THREE.BoxGeometry(RIVER_HALF_W * 2 + 0.4, 1.4, fullD), riverMat);
    river.position.set(0, -1.05, 0);
    worldGroup.add(river);
    state.waterMesh = river;
  }

  function addResAt(type, x, y, z) {
    let mesh;
    if (type === "wood") mesh = createTreeMesh(x, z, state.world === "stage1" && x > 0 ? "crystal" : "meadow");
    else if (type === "flower") mesh = createFlowerMesh(x, z);
    else if (type === "diamond") mesh = createCrystalCluster(x, y, z, 0x48e5ff, 0x00b4d8);
    else if (type === "star") mesh = createCrystalCluster(x, y, z, 0xffe066, 0xffb703);
    else if (type === "fire") mesh = createCrystalCluster(x, y, z, 0xff4d2e, 0xff9f1c);
    else if (type === "obsidian") mesh = createObsidianMesh(x, y, z);
    else mesh = createCloudCrystalMesh(x, y, z);

    worldGroup.add(mesh);
    state.resources.push({
      type,
      x,
      y,
      z,
      hp: type === "flower" || type === "star" ? 1 : 3,
      maxHp: type === "flower" || type === "star" ? 1 : 3,
      respawn: 0,
      hitAnim: 0,
      mesh
    });
  }

  function scatterGroundRes(type, count, minX, maxX, minZ, maxZ) {
    let placed = 0;
    let tries = 0;
    while (placed < count && tries < count * 30) {
      tries++;
      const x = minX + Math.random() * (maxX - minX);
      const z = minZ + Math.random() * (maxZ - minZ);
      if (Math.abs(x) < RIVER_HALF_W + 3.5) continue;
      if (Math.hypot(x - state.campWorkbench.x, z - state.campWorkbench.z) < 5) continue;
      if (Math.hypot(x - state.campFountain.x, z - state.campFountain.z) < 5.5) continue;
      if (Math.hypot(x - state.portalPos.x, z - state.portalPos.z) < 6.5) continue;
      if (state.platforms.some((pl) => Math.hypot(pl.x - x, pl.z - z) < 5)) continue;
      if (state.hazards.some((hz) => Math.abs(x - hz.x) < hz.w / 2 + 2.2 && Math.abs(z - hz.z) < hz.d / 2 + 2.2)) continue;
      if (state.resources.some((r) => Math.hypot(r.x - x, r.z - z) < 4.5)) continue;
      addResAt(type, x, 0, z);
      placed++;
    }
  }

  function buildIntroMeadow() {
    clearWorld();
    state.world = "intro";
    setSkyBackground("level1", 0x87cefa);
    scene.fog = new THREE.Fog(0x87cefa, 95, 260);
    hemiLight.intensity = 0.85;

    const introGrass = getGrassTexture(10, 10);
    const meadow = new THREE.Mesh(
      new THREE.CylinderGeometry(36, 38, 2, 36),
      introGrass
        ? new THREE.MeshStandardMaterial({ map: introGrass, roughness: 0.88 })
        : new THREE.MeshStandardMaterial({ color: 0x7be06b, roughness: 0.85 })
    );
    meadow.position.y = -1;
    meadow.receiveShadow = true;
    worldGroup.add(meadow);

    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      worldGroup.add(createTreeMesh(Math.cos(a) * 23, Math.sin(a) * 23, "meadow"));
    }
    addSkyClouds(10, 0xffffff);

    state.player.mesh = createUnicornMesh(false);
    state.player.mesh.position.set(-8, 0, 0);
    state.player.mesh.rotation.y = Math.PI / 2;
    worldGroup.add(state.player.mesh);

    state.friendMesh = createUnicornMesh(true);
    state.friendMesh.position.set(8, 0, 0);
    state.friendMesh.rotation.y = -Math.PI / 2;
    worldGroup.add(state.friendMesh);

    const vortex = new THREE.Mesh(
      new THREE.TorusGeometry(2.8, 0.58, 14, 32),
      new THREE.MeshBasicMaterial({ color: 0x9d4edd })
    );
    vortex.position.set(0, 7.5, 0);
    vortex.rotation.x = Math.PI / 2;
    vortex.scale.set(0.01, 0.01, 0.01);
    worldGroup.add(vortex);
    state.vortexMesh = vortex;

    camera.position.set(0, 9, 18);
    camera.lookAt(0, 2.2, 0);
  }

  function buildStage1() {
    clearWorld();
    state.world = "stage1";
    setSkyBackground("level1", 0x7cc8ff);
    scene.fog = new THREE.Fog(0x7cc8ff, 110, 290);
    hemiLight.intensity = 0.78;

    addSplitGround(0x7be06b, 0x5cc4c0, 0x38bdf8, 0x0ea5e9, "grassDataUrl", null, null);
    addSkyClouds(20, 0xffffff);

    // Camp (Westen): Werkbank & Heilbrunnen
    worldGroup.add(createWorkbenchMesh(state.campWorkbench.x, state.campWorkbench.z));
    worldGroup.add(createFountainMesh(state.campFountain.x, state.campFountain.z));

    // Brücke & Portal
    state.bridgeMesh = createBridgeMesh(1, state.crafted.bridge1);
    worldGroup.add(state.bridgeMesh);
    state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, state.crafted.diamond_portal, 0x48e5ff, 0x9d4edd);
    worldGroup.add(state.portalMesh);

    // Hügel- & Berg-Sprungpassagen zu Diamanten (Westen + Osten, keine schwebenden Platten!)
    addPlatform(-34, 1.5, -24, 5.4, 5.4, 0x7c5840, 0x5ec956);
    addPlatform(-27, 3.1, -30, 5.2, 5.2, 0x7c5840, 0x5ec956);
    addPlatform(-34, 4.7, -37, 6.0, 6.0, 0x6b4e3d, 0x48e5ff);
    addResAt("diamond", -34, 4.7, -37);
    addResAt("diamond", -27, 3.1, -30);

    addPlatform(-26, 1.5, 26, 5.4, 5.4, 0x7c5840, 0x5ec956);
    addPlatform(-19, 3.1, 33, 5.6, 5.6, 0x6b4e3d, 0x48e5ff);
    addResAt("diamond", -19, 3.1, 33);

    addPlatform(28, 1.5, 22, 5.4, 5.4, 0x4b6e78, 0x64dfdf);
    addPlatform(36, 3.1, 27, 5.2, 5.2, 0x4b6e78, 0x64dfdf);
    addPlatform(44, 4.7, 22, 6.2, 6.2, 0x3b5968, 0xffd166);
    addResAt("diamond", 43, 4.7, 22);
    addResAt("diamond", 45, 4.7, 22);
    addResAt("star", 36, 3.1, 27);

    addPlatform(30, 1.5, -22, 5.4, 5.4, 0x4b6e78, 0x64dfdf);
    addPlatform(38, 3.1, -28, 5.6, 5.6, 0x3b5968, 0x48e5ff);
    addPlatform(46, 4.7, -33, 6.0, 6.0, 0x3b5968, 0xffd166);
    addResAt("diamond", 38, 3.1, -28);
    addResAt("diamond", 46, 4.7, -33);
    addResAt("star", 46, 4.7, -31);

    // Boden-Ressourcen für die 4x größere Welt
    scatterGroundRes("wood", 28, -84, -12, -56, 56);
    scatterGroundRes("flower", 28, -84, -12, -56, 56);
    scatterGroundRes("diamond", 6, -80, -14, 10, 52);
    scatterGroundRes("wood", 16, 14, 82, -54, 54);
    scatterGroundRes("diamond", 12, 14, 80, -52, 52);
    scatterGroundRes("star", 16, 14, 80, -52, 52);

    // Gegner im Osten: 7 Schatten-Schleime + 1 Schleim-König
    for (const [ex, ez, king] of [
      [22, -12, false], [28, 14, false], [40, -18, false], [42, 32, false],
      [56, -24, false], [58, 22, false], [35, 0, false], [70, -34, true]
    ]) {
      const m = createSlimeMesh(ex, ez, king);
      worldGroup.add(m);
      state.enemies.push({
        kind: "slime",
        isKing: king,
        isBoss: false,
        x: ex,
        z: ez,
        homeX: ex,
        homeZ: ez,
        hp: king ? 8 : 3,
        maxHp: king ? 8 : 3,
        speed: king ? 5.8 : 4.4,
        radius: king ? 1.6 : 1.1,
        respawn: 0,
        hitAnim: 0,
        shootTimer: 99,
        mesh: m
      });
    }

    placePlayerAtCamp();
    document.getElementById("boss-bar").classList.add("hidden");
    document.getElementById("challenge-hud").classList.add("hidden");
    updateHUD();
  }

  function buildStage2() {
    clearWorld();
    state.world = "stage2";
    state.maxStageReached = Math.max(state.maxStageReached, 2);
    setSkyBackground("level2", 0x240b18);
    scene.fog = new THREE.Fog(0x240b18, 105, 280);
    hemiLight.intensity = 0.65;

    addSplitGround(0x361626, 0x4a171c, 0xff4d00, 0xff6b00, "boden2_2", "boden2_1", "feuerboden");
    addSkyClouds(14, 0x5c2434);

    // Lava-Gräben zum Drüberspringen (Berühren kostet 1 Herz!)
    addHazard("lava", -30, 0, 3.8, 38);
    addHazard("lava", -50, 26, 30, 3.6);
    addHazard("lava", -48, -28, 28, 3.6);
    addHazard("lava", 24, -6, 3.8, 36);
    addHazard("lava", 46, 26, 30, 3.6);
    addHazard("lava", 46, -28, 28, 3.6);

    worldGroup.add(createWorkbenchMesh(state.campWorkbench.x, state.campWorkbench.z));
    worldGroup.add(createFountainMesh(state.campFountain.x, state.campFountain.z));

    state.bridgeMesh = createBridgeMesh(2, state.crafted.bridge2);
    worldGroup.add(state.bridgeMesh);
    state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, state.magmaDefeated, 0xc77dff, 0x72efdd);
    worldGroup.add(state.portalMesh);

    // Vulkan-Berge als Sprungpassagen (Westen & Boss-Arena)
    addPlatform(-38, 1.5, -24, 5.4, 5.4, 0x3a1c28, 0x6e283b);
    addPlatform(-30, 3.1, -31, 5.6, 5.6, 0x3a1c28, 0xff6b1a);
    addResAt("fire", -30, 3.1, -31);
    addResAt("obsidian", -38, 1.5, -24);

    addPlatform(-36, 1.5, 32, 5.4, 5.4, 0x3a1c28, 0x6e283b);
    addPlatform(-28, 3.1, 38, 5.6, 5.6, 0x3a1c28, 0xff9f1c);
    addResAt("fire", -28, 3.1, 38);
    addResAt("star", -28, 3.1, 40);

    // Vulkan-Hügel in der Boss-Arena zum Ausweichen
    addPlatform(36, 1.7, -18, 5.6, 5.6, 0x3a1c28, 0xff6b1a);
    addPlatform(36, 1.7, 18, 5.6, 5.6, 0x3a1c28, 0xff6b1a);

    scatterGroundRes("obsidian", 18, -82, -12, -54, 54);
    scatterGroundRes("fire", 15, -82, -12, -54, 54);
    scatterGroundRes("diamond", 8, -80, -14, -50, 50);
    scatterGroundRes("star", 10, -80, -14, -50, 50);
    scatterGroundRes("fire", 12, 14, 78, -52, 52);

    // 7 3D Feuer-Dämonen
    for (const [dx, dz] of [
      [-24, 14], [-22, -18], [26, -28], [28, 28], [46, -24], [48, 22], [38, 0]
    ]) {
      const dm = createDemonMesh(dx, dz, false);
      worldGroup.add(dm);
      state.enemies.push({
        kind: "demon",
        isBoss: false,
        x: dx,
        z: dz,
        homeX: dx,
        homeZ: dz,
        hp: 5,
        maxHp: 5,
        speed: 5.0,
        radius: 1.35,
        respawn: 0,
        hitAnim: 0,
        shootTimer: 2.5 + Math.random() * 1.5,
        mesh: dm
      });
    }

    // 3D Magma-König (Boss, 45 HP!)
    if (!state.magmaDefeated) {
      const bm = createDemonMesh(56, 0, true);
      worldGroup.add(bm);
      state.enemies.push({
        kind: "magma_boss",
        isBoss: true,
        x: 56,
        z: 0,
        homeX: 56,
        homeZ: 0,
        hp: 45,
        maxHp: 45,
        speed: 5.4,
        radius: 2.7,
        respawn: 0,
        hitAnim: 0,
        shootTimer: 1.9,
        mesh: bm
      });
    }

    placePlayerAtCamp();
    document.getElementById("challenge-hud").classList.add("hidden");
    updateHUD();
  }

  function buildStage3() {
    clearWorld();
    state.world = "stage3";
    state.maxStageReached = 3;
    setSkyBackground("level3", 0x1b1140);
    scene.fog = new THREE.Fog(0x1b1140, 110, 290);
    hemiLight.intensity = 0.72;

    addSplitGround(0x322066, 0x4b1d5e, 0x100826, 0x4cc9f0, "boden3_1", "boden3_2", null);
    addSkyClouds(20, 0xd8d0ff);

    // Tiefe Sternen-Schluchten zum Drüberspringen (Wer reinfällt landet wieder am Start!)
    addHazard("chasm", -30, 0, 3.8, 38);
    addHazard("chasm", -48, -28, 30, 3.8);
    addHazard("chasm", -48, 28, 28, 3.8);
    addHazard("chasm", 24, 4, 3.8, 38);
    addHazard("chasm", 46, -28, 30, 3.8);
    addHazard("chasm", 46, 28, 28, 3.8);

    worldGroup.add(createWorkbenchMesh(state.campWorkbench.x, state.campWorkbench.z));
    worldGroup.add(createFountainMesh(state.campFountain.x, state.campFountain.z));

    state.bridgeMesh = createBridgeMesh(3, state.crafted.bridge3);
    worldGroup.add(state.bridgeMesh);
    state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, state.dragonDefeated, 0xffd166, 0xff70b8);
    worldGroup.add(state.portalMesh);

    // Berg-Sprungpassagen für Wolken-Kristalle
    addPlatform(-38, 1.6, -24, 5.4, 5.4, 0x475569, 0xe2e8f0);
    addPlatform(-30, 3.2, -31, 5.8, 5.8, 0x334155, 0xa0c4ff);
    addResAt("cloud", -30, 3.2, -31);
    addResAt("star", -38, 1.6, -24);

    addPlatform(-36, 1.6, 26, 5.4, 5.4, 0x475569, 0xe2e8f0);
    addPlatform(-28, 3.2, 33, 5.8, 5.8, 0x334155, 0x72efdd);
    addResAt("cloud", -28, 3.2, 33);
    addResAt("cloud", -36, 1.6, 26);

    // Fels-Berge in der Drachen-Arena
    addPlatform(36, 1.8, -18, 5.6, 5.6, 0x475569, 0x72efdd);
    addPlatform(36, 1.8, 18, 5.6, 5.6, 0x475569, 0x72efdd);

    scatterGroundRes("cloud", 16, -82, -12, -54, 54);
    scatterGroundRes("star", 14, -82, -12, -54, 54);
    scatterGroundRes("fire", 10, -80, -14, -50, 50);

    // Gefangene Freundin Lovely im Zauberkäfig im Osten!
    state.friendMesh = createUnicornMesh("lovely");
    state.friendMesh.position.set(76, 0, 0);
    state.friendMesh.rotation.y = -Math.PI / 2;
    worldGroup.add(state.friendMesh);

    if (!state.dragonDefeated) {
      state.cageMesh = createCageMesh(76, 0);
      worldGroup.add(state.cageMesh);

      // 4 normale Drachen (neues dragon_minion.stl Modell!) + Großer Finsterer Drache (Boss!)
      for (const [mx, mz] of [[24, -26], [24, 26], [46, -22], [46, 22]]) {
        const mm = createDragonMesh(mx, mz, false);
        worldGroup.add(mm);
        state.enemies.push({
          kind: "minidragon",
          isBoss: false,
          x: mx,
          z: mz,
          homeX: mx,
          homeZ: mz,
          hp: 7,
          maxHp: 7,
          speed: 5.5,
          radius: 1.8,
          respawn: 0,
          hitAnim: 0,
          shootTimer: 2.6,
          mesh: mm
        });
      }

      const dm = createDragonMesh(56, 0, true);
      worldGroup.add(dm);
      state.enemies.push({
        kind: "dragon_boss",
        isBoss: true,
        x: 56,
        z: 0,
        homeX: 56,
        homeZ: 0,
        hp: 195,
        maxHp: 195,
        speed: 5.8,
        radius: 3.4,
        respawn: 0,
        hitAnim: 0,
        shootTimer: 1.75,
        mesh: dm
      });
    }

    placePlayerAtCamp();
    document.getElementById("challenge-hud").classList.add("hidden");
    updateHUD();
  }

  function buildHomeMeadow() {
    clearWorld();
    state.world = "home";
    setSkyBackground("level1", 0x87cefa);
    scene.fog = new THREE.Fog(0x87cefa, 105, 280);
    hemiLight.intensity = 0.88;

    const homeGrass = getGrassTexture(12, 12);
    const meadow = new THREE.Mesh(
      new THREE.CylinderGeometry(42, 44, 2, 36),
      homeGrass
        ? new THREE.MeshStandardMaterial({ map: homeGrass, roughness: 0.88 })
        : new THREE.MeshStandardMaterial({ color: 0x7be06b, roughness: 0.85 })
    );
    meadow.position.y = -1;
    meadow.receiveShadow = true;
    worldGroup.add(meadow);

    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * Math.PI * 2;
      worldGroup.add(createTreeMesh(Math.cos(a) * 28, Math.sin(a) * 28, "meadow"));
    }
    addSkyClouds(14, 0xffffff);

    // Herausforderungs-Portal auf der Heimatwiese (nach dem ersten Durchspielen!)
    if (state.gameCompleted) {
      state.challengePortalMesh = createPortalMesh(
        state.challengePortalPos.x,
        state.challengePortalPos.z,
        true,
        0xff5900,
        0xffbe0b
      );
      worldGroup.add(state.challengePortalMesh);
    }

    recalcPlayerMaxHearts(true);
    state.player.mesh = createUnicornMesh(state.selectedChar);
    state.player.x = -3;
    state.player.y = 0;
    state.player.z = 4;
    state.player.vy = 0;
    state.player.mesh.position.set(-3, 0, 4);
    worldGroup.add(state.player.mesh);

    state.friendMesh = createUnicornMesh(state.selectedChar === "lovely" ? "sternchen" : "lovely");
    state.friendMesh.position.set(3, 0, 4);
    worldGroup.add(state.friendMesh);

    document.getElementById("boss-bar").classList.add("hidden");
    document.getElementById("challenge-hud").classList.add("hidden");
    updateHUD();
  }

  // =========================================================
  // Herausforderungsebene (Endlos-Wellen nach dem Durchspielen!)
  // =========================================================
  function spawnChallengeWave(wave) {
    const count = 3 + wave * 2;
    const isBossWave = wave % 5 === 0;
    showToast(`⚔️ Welle ${wave} startet! (${count} Gegner${isBossWave ? " + BOSS!" : ""})`, 3200);
    speak(`Welle ${wave} startet!`);

    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const r = 24 + Math.random() * 14;
      const ex = Math.cos(a) * r;
      const ez = Math.sin(a) * r;
      const roll = Math.random();
      if (wave >= 3 && roll < 0.35) {
        const m = createDragonMesh(ex, ez, false);
        worldGroup.add(m);
        state.enemies.push({
          kind: "minidragon", isBoss: false, x: ex, z: ez, homeX: ex, homeZ: ez,
          hp: 5 + Math.floor(wave * 0.6), maxHp: 5 + Math.floor(wave * 0.6),
          speed: 5.5, radius: 1.8, respawn: 0, hitAnim: 0, shootTimer: 2.5, mesh: m
        });
      } else if (wave >= 2 && roll < 0.7) {
        const m = createDemonMesh(ex, ez, false);
        worldGroup.add(m);
        state.enemies.push({
          kind: "demon", isBoss: false, x: ex, z: ez, homeX: ex, homeZ: ez,
          hp: 4 + Math.floor(wave * 0.5), maxHp: 4 + Math.floor(wave * 0.5),
          speed: 5.1, radius: 1.35, respawn: 0, hitAnim: 0, shootTimer: 2.8, mesh: m
        });
      } else {
        const m = createSlimeMesh(ex, ez, false);
        worldGroup.add(m);
        state.enemies.push({
          kind: "slime", isBoss: false, x: ex, z: ez, homeX: ex, homeZ: ez,
          hp: 3 + Math.floor(wave * 0.4), maxHp: 3 + Math.floor(wave * 0.4),
          speed: 4.9, radius: 1.15, respawn: 0, hitAnim: 0, shootTimer: 99, mesh: m
        });
      }
    }

    if (isBossWave) {
      const useDragon = wave % 10 === 0;
      const bm = useDragon ? createDragonMesh(0, -28, true) : createDemonMesh(0, -28, true);
      worldGroup.add(bm);
      state.enemies.push({
        kind: useDragon ? "dragon_boss" : "magma_boss",
        isBoss: true, x: 0, z: -28, homeX: 0, homeZ: -28,
        hp: 35 + wave * 4, maxHp: 35 + wave * 4,
        speed: 5.6, radius: 3.0, respawn: 0, hitAnim: 0, shootTimer: 1.8, mesh: bm
      });
    }
    updateHUD();
  }

  function buildChallengeWorld() {
    clearWorld();
    state.world = "challenge";
    state.challenge.wave = 1;
    state.challenge.kills = 0;
    state.challenge.spawnTimer = 1.2;

    // Gute Kampf-Ausrüstung bereitstellen, falls direkt vom Startbildschirm gestartet
    state.crafted.wand1 = true;
    state.crafted.wand2 = true;
    state.crafted.shoes = true;

    setSkyBackground("level2", 0x1f0c2e);
    scene.fog = new THREE.Fog(0x1f0c2e, 105, 280);
    hemiLight.intensity = 0.72;

    const arenaTex = getNamedTexture("boden2_1", 12, 12);
    const arena = new THREE.Mesh(
      new THREE.CylinderGeometry(46, 48, 2, 40),
      arenaTex
        ? new THREE.MeshStandardMaterial({ map: arenaTex, roughness: 0.85 })
        : new THREE.MeshStandardMaterial({ color: 0x3b1847, roughness: 0.85 })
    );
    arena.position.y = -1;
    arena.receiveShadow = true;
    worldGroup.add(arena);

    addSkyClouds(12, 0x6b2f6e);

    // 4 Hügel zum Ausweichen in der Arena
    addPlatform(-18, 1.8, -14, 5.4, 5.4, 0x4c1d4f, 0xff9f1c);
    addPlatform(18, 1.8, -14, 5.4, 5.4, 0x4c1d4f, 0xff9f1c);
    addPlatform(-18, 1.8, 14, 5.4, 5.4, 0x4c1d4f, 0x72efdd);
    addPlatform(18, 1.8, 14, 5.4, 5.4, 0x4c1d4f, 0x72efdd);

    // Rückkehr-Portal zur Heimatwiese am Südrand
    state.challengePortalMesh = createPortalMesh(0, 34, true, 0x72efdd, 0xff70b8);
    worldGroup.add(state.challengePortalMesh);

    recalcPlayerMaxHearts(true);
    state.player.mesh = createUnicornMesh(state.selectedChar);
    state.player.x = 0;
    state.player.y = 0;
    state.player.z = 8;
    state.player.vy = 0;
    state.player.invuln = 1.2;
    state.player.lovelyInvuln = 0;
    state.player.lovelyCooldown = 0;
    state.player.mesh.position.set(0, 0, 8);
    worldGroup.add(state.player.mesh);
    camera.position.set(0, 15, 24);

    document.getElementById("challenge-hud").classList.remove("hidden");
    document.getElementById("boss-bar").classList.add("hidden");
    showToast("⚔️ Herausforderungsebene! Besiege so viele Wellen wie möglich!", 4000);
    updateHUD();
  }

  function placePlayerAtCamp() {
    recalcPlayerMaxHearts(true);
    state.player.mesh = createUnicornMesh(state.selectedChar);
    state.player.x = -58;
    state.player.y = 0;
    state.player.z = 0;
    state.player.vy = 0;
    state.player.invuln = 1.2;
    state.player.mesh.position.set(-58, 0, 0);
    worldGroup.add(state.player.mesh);
    camera.position.set(-58, 15, 17);
  }

  // =========================================================
  // HUD & Crafting
  // =========================================================
  let toastTimer = null;
  function showToast(msg, ms = 2800) {
    const el = document.getElementById("toast");
    el.textContent = msg;
    el.classList.remove("hidden");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add("hidden"), ms);
  }

  function canAfford(cost) {
    return Object.entries(cost).every(([k, v]) => state.inventory[k] >= v);
  }

  function isRecipeVisible(r) {
    return r.minStage <= state.maxStageReached;
  }

  function hasCraftable() {
    return RECIPES.some((r) => {
      if (!isRecipeVisible(r)) return false;
      if (!r.repeatable && state.crafted[r.id]) return false;
      if (r.id === "potion" && state.player.hearts >= state.player.maxHearts) return false;
      return canAfford(r.cost);
    });
  }

  function getQuestText() {
    if (state.world === "challenge") {
      return `⚔️ Herausforderungsebene (Welle ${state.challenge.wave}) – Besiege alle Gegner!`;
    }
    if (state.world === "home") {
      return state.gameCompleted
        ? "🌈 Wieder vereint mit Lovely! Geh ins orange Portal für die ⚔️ Herausforderungsebene!"
        : "🌈 Hurra! Ihr seid wieder zusammen auf der Heimatwiese! ✨";
    }
    if (state.world === "stage1") {
      if (!state.crafted.pickaxe) return "🪵 Sammle 4 Holz (Linksklick) und bastle die Zauber-Spitzhacke (Taste E)!";
      if (!state.crafted.bridge1) return "🌈 Sammle 5🪵 Holz & 3🌸 Blumen und baue die Regenbogen-Brücke!";
      if (!state.crafted.diamond_portal) return "💎 Springe über Plattformen zu Diamanten und baue das Diamant-Portal (6💎, 3⭐)!";
      return "🌀 Lauf im Osten durch das Diamant-Portal in die Lava-Hölle (Ebene 2)!";
    }
    if (state.world === "stage2") {
      if (!state.crafted.bridge2) return "🌋 Sammle 4🪨 Obsidian & 2🔥 Feuer-Kristalle und baue die Obsidian-Brücke!";
      if (!state.magmaDefeated) return "🔥 Überquere die Brücke, bastle Eis-Schild / Super-Stab und besiege den Magma-König!";
      return "🌌 Magma-König besiegt! Geh im Osten durch das Sternen-Portal zu Ebene 3!";
    }
    if (state.world === "stage3") {
      if (!state.crafted.bridge3) return "🌌 Sammle 4☁️ Wolken-Kristalle & 3⭐ Sternensteine für die Sternen-Brücke!";
      if (!state.dragonDefeated) return "🐉 Bastle den Sternen-Drachen-Stab (🌟) und besiege den Finsteren Drachen im Osten!";
      return "🏆 Drache besiegt! Geh durch das goldene Portal zurück nach Hause!";
    }
    return "🦄 Erkunde die 3D-Welt!";
  }

  function updateHUD() {
    let h = "";
    for (let i = 0; i < state.player.maxHearts; i++) h += i < state.player.hearts ? "💖" : "🤍";
    if (state.crafted.shield && state.player.shieldReady) h += " 🛡️";
    document.getElementById("hearts-bar").textContent = h;

    const stageNames = {
      intro: "Sonnenwiese",
      stage1: "Ebene 1: Diamant-Insel",
      stage2: "Ebene 2: Lava-Hölle",
      stage3: "Ebene 3: Drachen-Gipfel",
      home: "Heimatwiese 🌈",
      challenge: "⚔️ Herausforderungsebene"
    };
    document.getElementById("stage-badge").textContent = stageNames[state.world] || "";

    // Charakter-Button & Challenge-Button anzeigen, sobald einmal durchgespielt!
    document.getElementById("btn-char-modal").classList.toggle("hidden", !state.gameCompleted);
    document.getElementById("start-char-box").classList.toggle("hidden", !state.gameCompleted);
    document.getElementById("btn-start-challenge").classList.toggle("hidden", !state.gameCompleted);

    // Lovelys Spezialfähigkeit (Taste F / Touch-Button) im HUD anzeigen
    const abEl = document.getElementById("ability-hint");
    const touchSpec = document.getElementById("tbtn-special");
    if (state.selectedChar === "lovely") {
      abEl.classList.remove("hidden");
      if (touchSpec) touchSpec.classList.remove("hidden");
      if (state.player.lovelyInvuln > 0) {
        abEl.classList.remove("cooling");
        abEl.innerHTML = `💖 <b>UNVERWUNDBAR!</b> (${state.player.lovelyInvuln.toFixed(1)}s)`;
        if (touchSpec) touchSpec.textContent = "✨";
      } else if (state.player.lovelyCooldown > 0) {
        abEl.classList.add("cooling");
        abEl.innerHTML = `💖 <b>F</b>: lädt... (${Math.ceil(state.player.lovelyCooldown)}s)`;
        if (touchSpec) touchSpec.textContent = `${Math.ceil(state.player.lovelyCooldown)}`;
      } else {
        abEl.classList.remove("cooling");
        abEl.innerHTML = `💖 <b>F</b>: Unverwundbar (Bereit!)`;
        if (touchSpec) touchSpec.textContent = "💖";
      }
    } else {
      abEl.classList.add("hidden");
      if (touchSpec) touchSpec.classList.add("hidden");
    }

    // Challenge-HUD aktualisieren
    if (state.world === "challenge") {
      document.getElementById("ch-wave").textContent = `⚔️ Welle ${state.challenge.wave}`;
      document.getElementById("ch-kills").textContent = `Besiegt: ${state.challenge.kills}`;
      document.getElementById("ch-best").textContent = `🏆 Rekord: ${state.challenge.bestKills}`;
    }

    for (const k of ["wood", "flower", "diamond", "star", "obsidian", "fire", "cloud"]) {
      document.getElementById(`count-${k}`).textContent = state.inventory[k];
    }
    document.getElementById("inv-obsidian-wrap").classList.toggle("hidden", state.maxStageReached < 2);
    document.getElementById("inv-fire-wrap").classList.toggle("hidden", state.maxStageReached < 2);
    document.getElementById("inv-cloud-wrap").classList.toggle("hidden", state.maxStageReached < 3);

    document.getElementById("gear-pickaxe").classList.toggle("locked", !state.crafted.pickaxe);
    document.getElementById("gear-wand1").classList.toggle("locked", !state.crafted.wand1);
    document.getElementById("gear-shoes").classList.toggle("locked", !state.crafted.shoes);
    const sh = document.getElementById("gear-shield");
    const w2 = document.getElementById("gear-wand2");
    const w3 = document.getElementById("gear-wand3");
    sh.classList.toggle("hidden", state.maxStageReached < 2);
    w2.classList.toggle("hidden", state.maxStageReached < 2);
    w3.classList.toggle("hidden", state.maxStageReached < 3);
    sh.classList.toggle("locked", !state.crafted.shield);
    w2.classList.toggle("locked", !state.crafted.wand2);
    w3.classList.toggle("locked", !state.crafted.wand3);

    document.getElementById("quest-text").textContent = getQuestText();
    document.getElementById("craft-badge").classList.toggle("hidden", !hasCraftable());
  }

  function renderCraftingMenu() {
    const list = document.getElementById("recipe-list");
    list.innerHTML = "";
    for (const r of RECIPES) {
      if (!isRecipeVisible(r)) continue;
      const done = !r.repeatable && state.crafted[r.id];
      const ok = canAfford(r.cost);
      const fullPotion = r.id === "potion" && state.player.hearts >= state.player.maxHearts;

      const card = document.createElement("div");
      card.className = "recipe-card" + (done ? " crafted" : ok && !fullPotion ? " can-craft" : "");

      const costs = Object.entries(r.cost)
        .map(([k, v]) => {
          const have = state.inventory[k];
          return `<span class="cost-pill ${have >= v ? "ok" : "missing"}">${RES_META[k].icon} ${have}/${v} ${RES_META[k].label}</span>`;
        })
        .join("");

      const action = done
        ? `<div class="craft-done-tag">✓ Gebaut</div>`
        : `<button class="craft-go-btn" ${!ok || fullPotion ? "disabled" : ""}>${fullPotion ? "Volle Herzen" : "Basteln!"}</button>`;

      card.innerHTML = `
        <div class="recipe-info">
          <div class="recipe-icon">${r.icon}</div>
          <div>
            <div class="recipe-title">${r.name}</div>
            <div class="recipe-desc">${r.desc}</div>
            <div class="recipe-cost">${costs}</div>
          </div>
        </div>
        <div class="recipe-actions">
          <button class="speak-btn" title="Vorlesen">🔊</button>
          ${action}
        </div>
      `;

      card.querySelector(".speak-btn").addEventListener("click", () => {
        const parts = Object.entries(r.cost).map(([k, v]) => `${v} ${RES_META[k].label}`).join(" und ");
        speak(`${r.name}. ${r.desc} Dafür brauchst du ${parts}.`, `rezept_${r.id}`);
      });

      const btn = card.querySelector(".craft-go-btn");
      if (btn) btn.addEventListener("click", () => craftRecipe(r));
      list.appendChild(card);
    }
  }

  function craftRecipe(r) {
    if (!r.repeatable && state.crafted[r.id]) return;
    if (!canAfford(r.cost)) return;

    for (const [k, v] of Object.entries(r.cost)) state.inventory[k] -= v;

    if (r.id === "potion") {
      state.player.hearts = state.player.maxHearts;
      SFX.heal();
      spawnParticles(state.player.x, 1.8, state.player.z, 22, [0xff70b8, 0xffffff, 0x72efdd]);
      showToast("🧪 Alle Herzen sind wieder voll!");
      speak("Alle deine Herzen sind wieder voll!", "gebaut_potion");
    } else {
      state.crafted[r.id] = true;
      SFX.craft();
      spawnParticles(state.player.x, 2, state.player.z, 30, [0x48e5ff, 0xff70b8, 0xffe066]);

      if (r.id === "pickaxe") {
        showToast("⛏️ Zauber-Spitzhacke gebaut! Jetzt kannst du Diamanten abbauen!");
        speak("Super! Mit der Zauber-Spitzhacke kannst du jetzt Diamanten abbauen!", "gebaut_pickaxe");
      } else if (r.id === "bridge1" && state.world === "stage1") {
        worldGroup.remove(state.bridgeMesh);
        state.bridgeMesh = createBridgeMesh(1, true);
        worldGroup.add(state.bridgeMesh);
        spawnParticles(0, 1.5, 0, 45, [0xff5ea8, 0xffd93d, 0x4cc9f0], 10);
        showToast("🌈 Die Regenbogen-Brücke ist fertig! Lauf rüber in den Osten!");
        speak("Toll! Die Regenbogen-Brücke über den Fluss ist fertig!", "gebaut_bridge1");
      } else if (r.id === "bridge2" && state.world === "stage2") {
        worldGroup.remove(state.bridgeMesh);
        state.bridgeMesh = createBridgeMesh(2, true);
        worldGroup.add(state.bridgeMesh);
        spawnParticles(0, 1.5, 0, 45, [0xff9f1c, 0xc77dff, 0xfff066], 10);
        showToast("🌋 Die Obsidian-Brücke über die Lava ist fertig!");
        speak("Stark! Die Obsidian-Brücke über die Lava ist fertig! Auf zum Magma-König!", "gebaut_bridge2");
      } else if (r.id === "bridge3" && state.world === "stage3") {
        worldGroup.remove(state.bridgeMesh);
        state.bridgeMesh = createBridgeMesh(3, true);
        worldGroup.add(state.bridgeMesh);
        spawnParticles(0, 1.5, 0, 45, [0xa0c4ff, 0xffd6ff, 0xfff066], 10);
        showToast("🌌 Die Sternen-Brücke zum Finsteren Drachen ist fertig!");
        speak("Wunderschön! Die Sternen-Brücke ist fertig! Besiege jetzt den Finsteren Drachen!", "gebaut_bridge3");
      } else if (r.id === "wand1") {
        showToast("🪄 Regenbogen-Zauberstab! Dein Rechtsklick-Angriff ist jetzt viel stärker!");
        speak("Klasse! Dein Rechtsklick-Angriff ist jetzt doppelt so stark!", "gebaut_wand1");
      } else if (r.id === "wand2") {
        showToast("⚡ Super-Regenbogen-Stab! Rechtsklick schießt jetzt 3 Sterne!");
        speak("Wow! Dein Zauberstab schießt jetzt drei Regenbogen-Sterne gleichzeitig!", "gebaut_wand2");
      } else if (r.id === "wand3") {
        showToast("🌟 Sternen-Drachen-Stab! 5 super-starke Sterne gleichzeitig!");
        speak("Unglaublich! Der Sternen-Drachen-Stab schießt fünf mächtige Sterne gleichzeitig!", "gebaut_wand3");
      } else if (r.id === "shoes") {
        showToast("👟 Glitzer-Hufeisen! Du bist jetzt schneller und springst noch höher!");
        speak("Juhu! Mit den Glitzer-Hufeisen bist du schneller und springst noch höher!", "gebaut_shoes");
      } else if (r.id === "shield") {
        recalcPlayerMaxHearts(true);
        state.player.shieldReady = true;
        showToast(`🛡️ Eis-Schild! ${state.player.maxHearts} Herzen & eine leuchtende Eis-Schutzblase!`);
        speak("Stark! Mit dem Eis-Schild hast du extra Herzen und eine Eis-Schutzblase!", "gebaut_shield");
      } else if (r.id === "diamond_portal" && state.world === "stage1") {
        worldGroup.remove(state.portalMesh);
        state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, true, 0x48e5ff, 0x9d4edd);
        worldGroup.add(state.portalMesh);
        SFX.portal();
        spawnParticles(state.portalPos.x, 3, state.portalPos.z, 50, [0x48e5ff, 0x9d4edd, 0xffffff], 11);
        showToast("🌀 Das Diamant-Portal ist offen! Lauf im Osten hindurch zu Ebene 2!");
        speak("Super! Das Diamant-Portal ist fertig! Geh im Osten hindurch in die Lava-Hölle!", "gebaut_diamond_portal");
      }
    }

    updateHUD();
    renderCraftingMenu();
  }

  function openCraft() {
    if (!state.started || state.cutscene) return;
    state.paused = true;
    renderCraftingMenu();
    document.getElementById("craft-modal").classList.remove("hidden");
    document.getElementById("custom-cursor").classList.add("hidden");
  }

  function renderCharacterGrid(containerId) {
    const grid = document.getElementById(containerId);
    if (!grid) return;
    grid.innerHTML = "";
    for (const ch of Object.values(CHARACTERS)) {
      const card = document.createElement("div");
      card.className = "char-card" + (state.selectedChar === ch.id ? " active" : "");
      card.innerHTML = `
        <div class="char-card-name">${ch.name}</div>
        <div class="char-card-desc">${ch.desc}</div>
      `;
      card.addEventListener("click", () => {
        selectCharacter(ch.id);
        renderCharacterGrid("start-char-grid");
        renderCharacterGrid("modal-char-grid");
      });
      grid.appendChild(card);
    }
  }

  function selectCharacter(charId) {
    if (!CHARACTERS[charId]) return;
    state.selectedChar = charId;
    recalcPlayerMaxHearts(true);
    if (state.started && state.player.mesh) {
      const oldPos = state.player.mesh.position.clone();
      const oldRot = state.player.mesh.rotation.y;
      worldGroup.remove(state.player.mesh);
      state.player.mesh = createUnicornMesh(charId);
      state.player.mesh.position.copy(oldPos);
      state.player.mesh.rotation.y = oldRot;
      worldGroup.add(state.player.mesh);
      spawnParticles(oldPos.x, oldPos.y + 1.5, oldPos.z, 25, [0xff70b8, 0xffe066, 0x72efdd, 0xffffff], 7);
    }
    SFX.collect();
    showToast(`🦄 Du spielst jetzt als ${CHARACTERS[charId].name}!`);
    updateHUD();
  }

  function closeCraft() {
    document.getElementById("craft-modal").classList.add("hidden");
    if (
      document.getElementById("win-overlay").classList.contains("hidden") &&
      document.getElementById("char-modal").classList.contains("hidden")
    ) {
      state.paused = false;
    }
  }

  // =========================================================
  // Spieler-Aktionen (Linksklick = Abbauen/Interaktion, Rechtsklick = Angriff)
  // =========================================================
  function getMouseWorldPoint() {
    raycaster.setFromCamera(mouseNDC, camera);
    const pt = new THREE.Vector3();
    raycaster.ray.intersectPlane(groundPlane, pt);
    return pt;
  }

  function tryUsePortal() {
    const p = state.player;
    if (Math.hypot(p.x - state.portalPos.x, p.z - state.portalPos.z) > 5.2) return false;

    if (state.world === "stage1") {
      if (state.crafted.diamond_portal) {
        SFX.portal();
        buildStage2();
        showToast("🌋 Ebene 2: Die Lava-Hölle! Baue die Obsidian-Brücke & besiege den Magma-König!", 4500);
        speak("Willkommen in der Lava-Hölle! Sammle Obsidian und Feuer-Kristalle, baue die Obsidian-Brücke und besiege den Magma-König!", "ebene2_start");
      } else {
        showToast("🌀 Baue erst das Diamant-Portal im Crafting-Menü (Taste E)!");
        speakHint("Baue erst das Diamant-Portal im Crafting-Menü mit Taste E!", "portal_fehlt");
      }
      return true;
    }

    if (state.world === "stage2") {
      if (state.magmaDefeated) {
        SFX.portal();
        buildStage3();
        showToast("🐉 Ebene 3: Der Drachen-Gipfel! Rette deinen Einhorn-Freund!", 4500);
        speak("Willkommen auf dem Drachen-Gipfel! Sammle Wolken-Kristalle, baue die Sternen-Brücke und besiege den Finsteren Drachen!", "ebene3_start");
      } else {
        showToast("🔥 Besiege erst den Magma-König, um das Portal zu Ebene 3 zu öffnen!");
        speakHint("Besiege erst den Magma-König, um das Portal zu öffnen!", "magma_fehlt");
      }
      return true;
    }

    if (state.world === "stage3") {
      if (state.dragonDefeated) {
        state.gameCompleted = true;
        try { localStorage.setItem("einhorn3d_completed", "1"); } catch {}
        SFX.win();
        buildHomeMeadow();
        renderCharacterGrid("start-char-grid");
        renderCharacterGrid("modal-char-grid");
        document.getElementById("win-overlay").classList.remove("hidden");
        state.paused = true;
        speak("Hurra! Du hast den Finsteren Drachen besiegt und bist mit Lovely zurück auf der Heimatwiese! Jetzt sind Lovely, Tachio, Slotty und die Herausforderungsebene freigeschaltet!", "happy_end");
      } else {
        showToast("🐉 Besiege erst den Finsteren Drachen, um Lovely zu befreien!");
      }
      return true;
    }
    return false;
  }

  function doLeftClickAction() {
    const p = state.player;
    if (p.harvestCd > 0) return;

    if (tryUsePortal()) return;

    if (state.world.startsWith("stage") && Math.hypot(p.x - state.campWorkbench.x, p.z - state.campWorkbench.z) < 4.5) {
      openCraft();
      return;
    }

    let nearest = null;
    let bestD = 4.8;
    for (const r of state.resources) {
      if (r.respawn > 0) continue;
      if (Math.abs(p.y - (r.y || 0)) > 2.4) continue;
      const d = Math.hypot(p.x - r.x, p.z - r.z);
      if (d < bestD) {
        bestD = d;
        nearest = r;
      }
    }

    if (nearest) {
      p.harvestCd = 0.22;
      if ((nearest.type === "diamond" || nearest.type === "obsidian") && !state.crafted.pickaxe) {
        SFX.hit();
        spawnParticles(nearest.x, (nearest.y || 0) + 1.3, nearest.z, 8, [0xffd166, 0xffffff], 4);
        showToast("⛏️ Dafür brauchst du erst die Zauber-Spitzhacke! (4🪵 Holz in Taste E)", 3200);
        speakHint("Dafür brauchst du erst die Zauber-Spitzhacke! Sammle vier Holz und drücke Taste E.", "hacke_fehlt");
        return;
      }

      const dmg = state.crafted.pickaxe ? 2 : 1;
      nearest.hp -= dmg;
      nearest.hitAnim = 0.2;

      if (nearest.hp <= 0) {
        nearest.respawn = 18;
        nearest.mesh.visible = false;
        state.inventory[nearest.type] += 1;
        SFX.collect();
        spawnParticles(nearest.x, (nearest.y || 0) + 1.4, nearest.z, 18, [0x48e5ff, 0xffe066, 0xff70b8, 0xffffff], 6);
        showToast(`+1 ${RES_META[nearest.type].icon} ${RES_META[nearest.type].label}`, 1300);
        updateHUD();
      } else {
        SFX.hit();
        spawnParticles(nearest.x, (nearest.y || 0) + 1.3, nearest.z, 7, [0xffffff, 0x48e5ff], 4);
      }
    }
  }

  function doRightClickAttack(useAutoAim = false) {
    const p = state.player;
    if (p.attackCd > 0) return;

    const tier = state.crafted.wand3 ? 3 : state.crafted.wand2 ? 2 : state.crafted.wand1 ? 1 : 0;
    p.attackCd = tier === 3 ? 0.22 : tier === 2 ? 0.26 : 0.3;

    let dx = Math.sin(p.facing);
    let dz = Math.cos(p.facing);

    if (useAutoAim) {
      // Auf Android / Touch: automatisch auf den nächsten sichtbaren Gegner zielen!
      let bestEnemy = null;
      let bestD = 36;
      for (const e of state.enemies) {
        if (e.respawn > 0) continue;
        const d = Math.hypot(e.x - p.x, e.z - p.z);
        if (d < bestD) {
          bestD = d;
          bestEnemy = e;
        }
      }
      if (bestEnemy) {
        dx = bestEnemy.x - p.x;
        dz = bestEnemy.z - p.z;
      }
    } else {
      const target = getMouseWorldPoint();
      dx = target.x - p.x;
      dz = target.z - p.z;
    }

    const len = Math.hypot(dx, dz) || 1;
    dx /= len;
    dz /= len;
    const baseA = Math.atan2(dx, dz);
    p.facing = baseA;

    let angles = [baseA];
    let dmg = 1.0;
    let col = 0xff9ed2;
    let spd = 27;

    if (tier === 1) {
      dmg = 2.0;
      col = 0xff5ea8;
      spd = 30;
    } else if (tier === 2) {
      angles = [baseA - 0.2, baseA, baseA + 0.2];
      dmg = 2.2;
      col = 0x48e5ff;
      spd = 32;
    } else if (tier === 3) {
      angles = [baseA - 0.34, baseA - 0.17, baseA, baseA + 0.17, baseA + 0.34];
      dmg = 2.8;
      col = 0x72efdd;
      spd = 36;
    }

    for (const a of angles) {
      const mesh = new THREE.Mesh(
        new THREE.OctahedronGeometry(tier === 3 ? 0.45 : 0.36, 0),
        new THREE.MeshBasicMaterial({ color: col })
      );
      mesh.position.set(p.x + Math.sin(a) * 1.4, p.y + 1.45, p.z + Math.cos(a) * 1.4);
      worldGroup.add(mesh);
      state.projectiles.push({
        mesh,
        vx: Math.sin(a) * spd,
        vz: Math.cos(a) * spd,
        life: 1.25,
        damage: dmg
      });
    }

    SFX.attack();
    spawnParticles(p.x + dx * 1.5, p.y + 1.5, p.z + dz * 1.5, tier >= 2 ? 12 : 7, [col, 0xffe066, 0xffffff], 4.5);
  }

  // =========================================================
  // Intro-Cutscene (2 Einhorn-Freunde -> Strudel trennt sie!)
  // =========================================================
  function startIntroCutscene() {
    buildIntroMeadow();
    const banner = document.getElementById("cutscene-banner");
    banner.textContent = "🦄 Zwei beste Einhorn-Freunde treffen sich auf der Sonnenwiese...";
    banner.classList.remove("hidden");
    state.cutscene = { type: "intro", timer: 0, vortexStarted: false };
    speak(
      "Zwei beste Einhorn-Freunde treffen sich auf der Sonnenwiese. Doch plötzlich öffnet sich ein geheimnisvoller Strudel und zieht sie in eine fremde Welt!",
      "intro_story"
    );
  }

  function updateCutscene(dt) {
    const cs = state.cutscene;
    cs.timer += dt;
    if (cs.type === "intro") {
      const u1 = state.player.mesh;
      const u2 = state.friendMesh;
      const banner = document.getElementById("cutscene-banner");

      if (cs.timer < 2.2) {
        const t = cs.timer / 2.2;
        u1.position.x = -8 + t * 6.0;
        u2.position.x = 8 - t * 6.0;
        u1.position.y = Math.abs(Math.sin(cs.timer * 9)) * 0.32;
        u2.position.y = Math.abs(Math.sin(cs.timer * 9)) * 0.32;
        if (u1.userData.rig) animateUnicornRig(u1.userData.rig, cs.timer * 12, 1, false, 0, state.time);
        if (u2.userData.rig) animateUnicornRig(u2.userData.rig, cs.timer * 12 + 1, 1, false, 0, state.time);
      } else {
        if (!cs.vortexStarted) {
          cs.vortexStarted = true;
          SFX.vortex();
          banner.textContent = "🌀 OH NEIN! Ein Strudel zieht sie in eine andere Welt und trennt sie!";
        }
        const vt = cs.timer - 2.2;
        const sc = Math.min(2.3, vt * 1.9);
        state.vortexMesh.scale.set(sc, sc, sc);
        state.vortexMesh.rotation.z += dt * 7.5;
        u1.position.y += dt * 4.0;
        u1.position.x -= dt * 3.5;
        u1.rotation.y += dt * 8;
        u2.position.y += dt * 4.4;
        u2.position.x += dt * 3.8;
        u2.rotation.y -= dt * 8;
        if (Math.random() < 0.55) spawnParticles(0, 5.5, 0, 3, [0x9d4edd, 0x48e5ff, 0xff70b8], 6);
      }

      const ttsTalking = "speechSynthesis" in window && window.speechSynthesis.speaking;
      const clipPlaying = currentAudio && !currentAudio.ended && !currentAudio.paused;
      if ((cs.timer >= 6.4 && !ttsTalking && !clipPlaying) || cs.timer >= 20) {
        state.cutscene = null;
        banner.classList.add("hidden");
        buildStage1();
        showToast("💎 Du bist auf der Diamant-Insel! Sammle 4🪵 Holz für die Spitzhacke (Taste E)!", 4500);
        speak("Dein Freund ist verschwunden! Sammle zuerst vier Holz mit Linksklick und bastle die Zauber-Spitzhacke!", "ebene1_start");
      }
    }
  }

  // =========================================================
  // Schaden & Haupt-Update
  // =========================================================
  function damagePlayer() {
    const p = state.player;
    if (p.invuln > 0) return;

    // Lovelys Spezialfähigkeit (Taste F): 2 Sekunden komplett unverwundbar!
    if (p.lovelyInvuln > 0) {
      spawnParticles(p.x, p.y + 1.5, p.z, 12, [0xff70b8, 0xffd166, 0xffffff], 6);
      return;
    }

    if (state.crafted.shield && p.shieldReady) {
      p.shieldReady = false;
      p.shieldCooldown = 7.0;
      p.invuln = 0.9;
      SFX.shieldBlock();
      spawnParticles(p.x, p.y + 1.5, p.z, 22, [0x72efdd, 0xffffff, 0x90e0ef], 8);
      showToast("🛡️ Eis-Schild hat den Treffer geblockt!", 1600);
      updateHUD();
      return;
    }

    p.hearts -= 1;
    p.invuln = 1.25;
    SFX.hurt();
    spawnParticles(p.x, p.y + 1.4, p.z, 16, [0xff4d2e, 0xff70b8, 0xffffff], 7);
    if (p.hearts <= 0) {
      if (state.world === "challenge") {
        showToast(`⚔️ Herausforderung vorbei! Welle ${state.challenge.wave} · Besiegt: ${state.challenge.kills}`, 4500);
        speak(`Herausforderung vorbei! Du hast ${state.challenge.kills} Gegner besiegt!`);
        buildHomeMeadow();
        return;
      }
      p.hearts = p.maxHearts;
      p.x = -58;
      p.z = 0;
      p.y = 0;
      p.vy = 0;
      showToast("💫 Hui! Sicher zurück im Camp mit vollen Herzen!");
      speakHint("Hui! Du wurdest sicher zurück ins Camp gezaubert!", "camp_zurueck");
    }
    updateHUD();
  }

  function update(dt) {
    state.time += dt;

    // Wolken sanft ziehen lassen
    for (const c of state.clouds) {
      c.mesh.position.x += c.speed * dt;
      if (c.mesh.position.x > 65) c.mesh.position.x = -65;
    }

    if (state.cutscene) {
      updateCutscene(dt);
      updateParticles(dt);
      return;
    }

    const p = state.player;
    if (p.invuln > 0) p.invuln -= dt;
    if (p.harvestCd > 0) p.harvestCd -= dt;
    if (p.attackCd > 0) p.attackCd -= dt;

    // Lovelys Spezialfähigkeit Timer (2s aktiv, 10s Cooldown)
    if (p.lovelyInvuln > 0) {
      p.lovelyInvuln = Math.max(0, p.lovelyInvuln - dt);
      updateHUD();
    } else if (p.lovelyCooldown > 0) {
      p.lovelyCooldown = Math.max(0, p.lovelyCooldown - dt);
      updateHUD();
    }

    if (state.crafted.shield && !p.shieldReady) {
      p.shieldCooldown -= dt;
      if (p.shieldCooldown <= 0) {
        p.shieldReady = true;
        spawnParticles(p.x, p.y + 1.5, p.z, 14, [0x72efdd, 0xffffff], 5);
        updateHUD();
      }
    }

    // Bewegung (WASD / Pfeile ODER Android Touch-Joystick!) — inkl. Charakter-Tempo (Tachio +50%, Slotty -50%!)
    let mx = 0;
    let mz = 0;
    if (state.keys["KeyW"] || state.keys["ArrowUp"]) mz -= 1;
    if (state.keys["KeyS"] || state.keys["ArrowDown"]) mz += 1;
    if (state.keys["KeyA"] || state.keys["ArrowLeft"]) mx -= 1;
    if (state.keys["KeyD"] || state.keys["ArrowRight"]) mx += 1;
    if (state.touchInput.active) {
      mx += state.touchInput.x;
      mz += state.touchInput.z;
    }

    const moving = Math.hypot(mx, mz) > 0.08;
    let nextX = p.x;
    let nextZ = p.z;
    if (moving) {
      const len = Math.hypot(mx, mz);
      const mag = Math.min(1, len);
      mx = (mx / len) * mag;
      mz = (mz / len) * mag;
      const baseSpd = state.crafted.shoes ? 16.5 : 12.6;
      const spd = baseSpd * getActiveChar().speedMult;
      nextX += mx * spd * dt;
      nextZ += mz * spd * dt;
      p.facing = Math.atan2(mx, mz);
      p.trot += dt * (state.crafted.shoes ? 16 : 13) * Math.max(0.65, getActiveChar().speedMult);
    }

    // Weltgrenzen
    if (state.world === "home" || state.world === "challenge") {
      const maxR = state.world === "challenge" ? 42 : 34;
      const rDist = Math.hypot(nextX, nextZ);
      if (rDist > maxR) {
        nextX = (nextX / rDist) * maxR;
        nextZ = (nextZ / rDist) * maxR;
      }
    } else {
      nextX = Math.max(-HALF_W + 2, Math.min(HALF_W - 2, nextX));
      nextZ = Math.max(-HALF_D + 2, Math.min(HALF_D - 2, nextZ));

      // Fluss-/Lava-/Schlucht-Kollision in der Mitte (X = -RIVER_HALF_W .. +RIVER_HALF_W)
      const bridgeBuilt =
        (state.world === "stage1" && state.crafted.bridge1) ||
        (state.world === "stage2" && state.crafted.bridge2) ||
        (state.world === "stage3" && state.crafted.bridge3);
      const onBridgeZ = Math.abs(nextZ) < BRIDGE_HALF_D - 0.5;
      const hitsRiver = Math.abs(nextX) < RIVER_HALF_W + 0.8 && !(bridgeBuilt && onBridgeZ);

      if (hitsRiver) {
        if (p.x < 0) {
          nextX = -RIVER_HALF_W - 0.8;
          if (!bridgeBuilt && Math.abs(p.z) < 6 && Math.random() < 0.04) {
            const msg =
              state.world === "stage1" ? "🌈 Baue erst die Regenbogen-Brücke (5🪵, 3🌸 in Taste E)!" :
              state.world === "stage2" ? "🌋 Baue erst die Obsidian-Brücke (4🪨, 2🔥 in Taste E)!" :
              "🌌 Baue erst die Sternen-Brücke (4☁️, 3⭐ in Taste E)!";
            const clip = state.world === "stage1" ? "bruecke1_fehlt" : state.world === "stage2" ? "bruecke2_fehlt" : "bruecke3_fehlt";
            showToast(msg, 3000);
            speakHint(msg, clip, 6500);
          }
        } else {
          nextX = RIVER_HALF_W + 0.8;
        }
      }
    }

    p.x = nextX;
    p.z = nextZ;

    // Springen, Schwerkraft, 3D-Plattform-Landung, Lava-Gräben (Level 2) & Schluchten (Level 3)
    const prevY = p.y;
    p.vy -= 30 * dt;
    p.y += p.vy * dt;

    // Prüfen ob über einer tiefen Schlucht (Level 3)
    let overChasm = false;
    let overLava = false;
    for (const hz of state.hazards) {
      if (Math.abs(p.x - hz.x) < hz.w / 2 - 0.15 && Math.abs(p.z - hz.z) < hz.d / 2 - 0.15) {
        if (hz.kind === "chasm") overChasm = true;
        if (hz.kind === "lava") overLava = true;
      }
    }

    let floorY = overChasm ? -12 : 0;
    for (const pl of state.platforms) {
      if (Math.abs(p.x - pl.x) <= pl.w / 2 + 0.6 && Math.abs(p.z - pl.z) <= pl.d / 2 + 0.6) {
        if (prevY >= pl.topY - 0.35 && pl.topY > floorY) floorY = pl.topY;
      }
    }

    if (p.y <= floorY) {
      p.y = floorY;
      p.vy = 0;
      p.onGround = true;
      p.coyoteTimer = 0.14;
    } else {
      p.onGround = false;
      if (p.coyoteTimer > 0) p.coyoteTimer -= dt;
    }

    // Level 2: Lava-Graben berührt -> 1 Herz Schaden + kleiner Hopser raus!
    if (overLava && p.y < 0.35) {
      damagePlayer();
      p.vy = 9.5;
      p.onGround = false;
      spawnParticles(p.x, 0.4, p.z, 14, [0xff4d00, 0xffbe0b, 0xffffff], 6);
    }

    // Level 3: In tiefe Schlucht gefallen -> zurück am Start!
    if (p.y < -5.5) {
      SFX.vortex();
      p.x = -58;
      p.y = 0;
      p.z = 0;
      p.vy = 0;
      p.onGround = true;
      p.invuln = 1.0;
      spawnParticles(p.x, 1.5, p.z, 24, [0x72efdd, 0xc77dff, 0xffffff], 7);
      showToast("🌌 Hui! In die Schlucht gefallen – wieder am Start!", 2800);
      speakHint("Hui! In die Schlucht gefallen! Du bist wieder am Start!", "schlucht_gefallen");
    }

    // Herausforderungs-Portal auf Heimatwiese / Rückkehr-Portal in Challenge-Arena
    if (state.world === "home" && state.gameCompleted && state.challengePortalMesh) {
      if (Math.hypot(p.x - state.challengePortalPos.x, p.z - state.challengePortalPos.z) < 2.8) {
        SFX.portal();
        buildChallengeWorld();
        return;
      }
    }
    if (state.world === "challenge" && state.challengePortalMesh) {
      if (Math.hypot(p.x - 0, p.z - 34) < 2.8 && p.invuln <= 0) {
        SFX.portal();
        buildHomeMeadow();
        return;
      }
    }

    // Endlos-Wellen in der Herausforderungsebene spawnen
    if (state.world === "challenge") {
      const alive = state.enemies.filter((e) => e.respawn <= 0).length;
      if (alive === 0) {
        if (state.challenge.spawnTimer <= 0) {
          state.challenge.spawnTimer = 2.0;
          if (state.challenge.kills > 0) {
            state.challenge.wave += 1;
            p.hearts = Math.min(p.maxHearts, p.hearts + 2);
            SFX.heal();
            showToast(`✨ Welle geschafft! +2 💖 · Gleich kommt Welle ${state.challenge.wave}!`, 2200);
            updateHUD();
          }
        } else {
          state.challenge.spawnTimer -= dt;
          if (state.challenge.spawnTimer <= 0) {
            spawnChallengeWave(state.challenge.wave);
          }
        }
      }
    }

    // Heilbrunnen im Camp
    if (state.world.startsWith("stage") && p.hearts < p.maxHearts) {
      if (Math.hypot(p.x - state.campFountain.x, p.z - state.campFountain.z) < 3.4) {
        p.hearts = p.maxHearts;
        SFX.heal();
        spawnParticles(p.x, p.y + 1.5, p.z, 22, [0x64e9ff, 0xff70b8, 0xffffff], 6);
        showToast("💖 Heilbrunnen! Alle Herzen wieder voll!");
        updateHUD();
      }
    }

    // Automatisch durchs fertige Portal laufen
    if (state.world.startsWith("stage") && Math.hypot(p.x - state.portalPos.x, p.z - state.portalPos.z) < 2.5) {
      const portalReady =
        (state.world === "stage1" && state.crafted.diamond_portal) ||
        (state.world === "stage2" && state.magmaDefeated) ||
        (state.world === "stage3" && state.dragonDefeated);
      if (portalReady && tryUsePortal()) return;
    }

    // Spieler-Mesh animieren
    if (p.mesh) {
      p.mesh.position.set(p.x, p.y, p.z);
      p.mesh.rotation.y = p.facing;
      p.mesh.visible = !(p.invuln > 0 && Math.floor(p.invuln * 14) % 2 === 0);

      const ud = p.mesh.userData;
      if (ud.isObjModel) {
        // Echte 3D-Bein-, Schweif- & Kopf-Laufanimation!
        const gallopBob = moving && p.onGround ? Math.abs(Math.sin(p.trot)) * 0.18 : 0;
        ud.model.position.y = gallopBob;
        ud.model.rotation.x = !p.onGround ? -Math.max(-0.3, Math.min(0.3, p.vy * 0.022)) : moving ? Math.sin(p.trot) * 0.06 : 0;
        ud.model.rotation.z = moving && p.onGround ? Math.cos(p.trot) * 0.035 : 0;
        animateUnicornRig(ud.rig, p.trot, moving ? 1.0 : 0.0, !p.onGround, p.vy, state.time);
      } else {
        const swing = moving && p.onGround ? Math.sin(p.trot) * 0.55 : p.onGround ? 0 : 0.45;
        ud.legs[0].rotation.x = swing;
        ud.legs[1].rotation.x = -swing;
        ud.legs[2].rotation.x = -swing;
        ud.legs[3].rotation.x = swing;
        ud.tail.rotation.y = Math.sin(state.time * 6) * 0.25;
      }
      ud.shieldBubble.visible = state.crafted.shield && p.shieldReady;
      if (ud.shieldBubble.visible) ud.shieldBubble.rotation.y += dt * 1.4;
      if (ud.lovelyAura) {
        ud.lovelyAura.visible = p.lovelyInvuln > 0;
        if (ud.lovelyAura.visible) ud.lovelyAura.rotation.y -= dt * 3;
      }
    }

    // Freund animieren (ebenfalls mit echter Bein- & Schweif-Animation!)
    if (state.friendMesh) {
      let friendMoving = false;
      if (state.world === "home" || (state.world === "stage3" && state.dragonDefeated)) {
        const dx = p.x - 2.6 - state.friendMesh.position.x;
        const dz = p.z + 1.2 - state.friendMesh.position.z;
        const d = Math.hypot(dx, dz);
        if (d > 1.3) {
          friendMoving = true;
          state.friendMesh.position.x += (dx / d) * Math.min(d, 10 * dt);
          state.friendMesh.position.z += (dz / d) * Math.min(d, 10 * dt);
          state.friendMesh.rotation.y = Math.atan2(dx, dz);
        }
        state.friendMesh.position.y = friendMoving ? Math.abs(Math.sin(state.time * 11)) * 0.18 : 0;
      } else {
        state.friendMesh.position.y = 0;
      }
      if (state.friendMesh.userData && state.friendMesh.userData.rig) {
        animateUnicornRig(state.friendMesh.userData.rig, state.time * 12, friendMoving ? 1.0 : 0.0, false, 0, state.time);
      }
    }

    if (state.portalMesh && state.portalMesh.userData.swirl) {
      state.portalMesh.userData.swirl.rotation.z += dt * 1.9;
    }

    // Ressourcen animieren & Respawn
    for (const r of state.resources) {
      if (r.respawn > 0) {
        r.respawn -= dt;
        if (r.respawn <= 0) {
          r.hp = r.maxHp;
          r.mesh.visible = true;
        }
        continue;
      }
      if (r.type === "diamond" || r.type === "star" || r.type === "fire" || r.type === "cloud") {
        r.mesh.rotation.y += dt * 1.1;
      }
      if (r.hitAnim > 0) {
        r.hitAnim -= dt;
        const sc = 1 + Math.sin(r.hitAnim * 35) * 0.14;
        r.mesh.scale.set(sc, sc, sc);
      } else {
        r.mesh.scale.set(1, 1, 1);
      }
    }

    // Spieler-Projektile
    for (let i = state.projectiles.length - 1; i >= 0; i--) {
      const pr = state.projectiles[i];
      pr.mesh.position.x += pr.vx * dt;
      pr.mesh.position.z += pr.vz * dt;
      pr.mesh.rotation.y += dt * 9;
      pr.life -= dt;

      let hit = false;
      for (const e of state.enemies) {
        if (e.respawn > 0) continue;
        if (Math.hypot(pr.mesh.position.x - e.x, pr.mesh.position.z - e.z) < e.radius + 0.8) {
          hit = true;
          e.hp -= pr.damage;
          e.hitAnim = 0.18;
          SFX.hit();
          spawnParticles(pr.mesh.position.x, 1.8, pr.mesh.position.z, 9, [0x48e5ff, 0xff70b8, 0xffe066], 6);

          if (e.hp <= 0) {
            if (state.world === "challenge") {
              e.respawn = 99999;
              e.mesh.visible = false;
              state.challenge.kills += 1;
              if (state.challenge.kills > state.challenge.bestKills) {
                state.challenge.bestKills = state.challenge.kills;
                try { localStorage.setItem("einhorn3d_challenge_best", String(state.challenge.bestKills)); } catch {}
              }
              SFX.collect();
              spawnParticles(e.x, 1.8, e.z, e.isBoss ? 50 : 20, [0xff70b8, 0xffe066, 0x48e5ff, 0xffffff], e.isBoss ? 12 : 8);
              updateHUD();
            } else if (e.kind === "magma_boss") {
              e.respawn = 99999;
              e.mesh.visible = false;
              state.magmaDefeated = true;
              state.enemyProjectiles.forEach((ep) => worldGroup.remove(ep.mesh));
              state.enemyProjectiles = [];
              SFX.win();
              spawnParticles(e.x, 3, e.z, 60, [0xff9f1c, 0xff70b8, 0xffe066, 0xffffff], 12);
              worldGroup.remove(state.portalMesh);
              state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, true, 0xc77dff, 0x72efdd);
              worldGroup.add(state.portalMesh);
              document.getElementById("boss-bar").classList.add("hidden");
              showToast("🏆 Magma-König besiegt! Das Portal zu Ebene 3 (Drachen-Gipfel) ist offen!", 5000);
              speak("Super! Du hast den Magma-König besiegt! Geh durch das leuchtende Portal auf den Drachen-Gipfel!", "magma_besiegt");
              updateHUD();
            } else if (e.kind === "dragon_boss") {
              e.respawn = 99999;
              e.mesh.visible = false;
              state.dragonDefeated = true;
              state.enemyProjectiles.forEach((ep) => worldGroup.remove(ep.mesh));
              state.enemyProjectiles = [];
              SFX.win();
              spawnParticles(e.x, 3.5, e.z, 70, [0xff70b8, 0xffe066, 0x48e5ff, 0xffffff], 14);
              if (state.cageMesh) {
                spawnParticles(76, 2, 0, 40, [0xffd166, 0xff70b8, 0xffffff], 10);
                worldGroup.remove(state.cageMesh);
                state.cageMesh = null;
              }
              worldGroup.remove(state.portalMesh);
              state.portalMesh = createPortalMesh(state.portalPos.x, state.portalPos.z, true, 0xffd166, 0xff70b8);
              worldGroup.add(state.portalMesh);
              document.getElementById("boss-bar").classList.add("hidden");
              showToast("🏆 Finsterer Drache besiegt! Geh durch das goldene Portal zurück nach Hause!", 5500);
              speak("Geschafft! Du hast den Finsteren Drachen besiegt und deine Freundin Lovely gerettet! Geht gemeinsam durch das goldene Portal nach Hause!", "drache_besiegt");
              updateHUD();
            } else {
              e.respawn = 18;
              e.mesh.visible = false;
              SFX.collect();
              if (e.kind === "demon") {
                state.inventory.fire += 1;
                showToast("+1 🔥 Feuer-Kristall!");
              } else {
                const drop = e.isKing || e.kind === "minidragon" ? 2 : 1;
                state.inventory.star += drop;
                showToast(`+${drop} ⭐ Sternensteine!`);
              }
              spawnParticles(e.x, 1.5, e.z, 20, [0xffe066, 0xc77dff, 0xffffff], 8);
              updateHUD();
            }
          }
          break;
        }
      }

      if (hit || pr.life <= 0) {
        worldGroup.remove(pr.mesh);
        state.projectiles.splice(i, 1);
      }
    }

    // Gegner-Feuerbälle (man kann mit Space drüberspringen!)
    for (let i = state.enemyProjectiles.length - 1; i >= 0; i--) {
      const ep = state.enemyProjectiles[i];
      ep.mesh.position.x += ep.vx * dt;
      ep.mesh.position.z += ep.vz * dt;
      ep.life -= dt;

      if (Math.hypot(ep.mesh.position.x - p.x, ep.mesh.position.z - p.z) < 1.4 && p.y < 1.55) {
        damagePlayer();
        worldGroup.remove(ep.mesh);
        state.enemyProjectiles.splice(i, 1);
        continue;
      }
      if (ep.life <= 0) {
        worldGroup.remove(ep.mesh);
        state.enemyProjectiles.splice(i, 1);
      }
    }

    // Gegner KI & Boss-Balken
    let activeBoss = null;
    for (const e of state.enemies) {
      if (e.respawn > 0) {
        if (!e.isBoss) {
          e.respawn -= dt;
          if (e.respawn <= 0) {
            e.hp = e.maxHp;
            e.x = e.homeX;
            e.z = e.homeZ;
            e.mesh.visible = true;
          }
        }
        continue;
      }

      if (e.isBoss) activeBoss = e;
      const dx = p.x - e.x;
      const dz = p.z - e.z;
      const d = Math.hypot(dx, dz) || 1;
      const inChallenge = state.world === "challenge";
      const sameSide = inChallenge || (p.x > 0 && e.homeX > 0) || (p.x < 0 && e.homeX < 0);
      const inCamp = !inChallenge && Math.hypot(p.x + 64, p.z) < 15;

      if (e.mesh.userData && e.mesh.userData.wingL) {
        const flap = Math.sin(state.time * 7.5 + e.homeX) * 0.55;
        e.mesh.userData.wingL.rotation.z = flap;
        e.mesh.userData.wingR.rotation.z = -flap;
      }
      if (e.mesh.userData && e.mesh.userData.wingRig) {
        const flapSpeed = e.kind === "dragon_boss" ? 5.8 : e.kind === "minidragon" ? 8.5 : 7.0;
        const flapAmp = e.kind === "dragon_boss" ? 0.18 : e.kind === "minidragon" ? 0.22 : 0.12;
        animateWingRig(e.mesh.userData.wingRig, state.time * flapSpeed + e.homeX, flapAmp);
      }

      if (sameSide && !inCamp && d < (inChallenge ? 90 : e.isBoss ? 48 : 22)) {
        const ang = Math.atan2(dx, dz);
        if (e.isBoss && !inChallenge) {
          const tx = Math.max(18, Math.min(72, p.x * 0.65 + Math.sin(state.time * 0.9) * 14 + 14));
          const tz = Math.max(-44, Math.min(44, p.z * 0.65 + Math.cos(state.time * 0.8) * 14));
          e.x += (tx - e.x) * dt * 1.1;
          e.z += (tz - e.z) * dt * 1.1;
        } else {
          e.x += Math.sin(ang) * e.speed * dt;
          e.z += Math.cos(ang) * e.speed * dt;
        }
        e.mesh.rotation.y = ang;

        // Feuerbälle (Dämonen, Mini-Drachen, Bosse)
        if (e.kind !== "slime") {
          e.shootTimer -= dt;
          if (e.shootTimer <= 0) {
            const enraged = e.isBoss && e.hp <= e.maxHp * 0.5;
            e.shootTimer = e.isBoss ? (enraged ? 1.5 : 1.95) : 3.2;
            SFX.fireball();
            const fan = e.kind === "dragon_boss" ? [-3, -2, -1, 0, 1, 2, 3] : e.kind === "magma_boss" ? [-2, -1, 0, 1, 2] : [0];
            for (const k of fan) {
              const a = ang + k * 0.24;
              const fm = new THREE.Mesh(
                new THREE.SphereGeometry(e.isBoss ? 0.55 : 0.4, 10, 10),
                new THREE.MeshBasicMaterial({ color: e.kind === "dragon_boss" || e.kind === "minidragon" ? 0x9d4edd : 0xff5900 })
              );
              fm.position.set(e.x + Math.sin(a) * e.radius, 1.0, e.z + Math.cos(a) * e.radius);
              worldGroup.add(fm);
              state.enemyProjectiles.push({
                mesh: fm,
                vx: Math.sin(a) * (e.isBoss ? 15.5 : 12.5),
                vz: Math.cos(a) * (e.isBoss ? 15.5 : 12.5),
                life: 2.5
              });
            }
          }
        }
      }

      // Lebendige Gegner-Animationen (Hüpfen, Schweben, Neigen, Squash & Stretch!)
      const animPhase = state.time * (e.kind === "slime" ? 5.5 : 4.2) + e.homeX;
      const hoverH = e.kind === "slime" ? Math.abs(Math.sin(animPhase)) * 0.65 : (e.isBoss ? 1.1 : 0.6) + Math.sin(animPhase) * 0.45;
      e.mesh.position.set(e.x, hoverH, e.z);
      e.mesh.rotation.z = Math.sin(animPhase * 0.8) * (e.kind === "slime" ? 0.1 : 0.08);
      e.mesh.rotation.x = Math.cos(animPhase * 0.9) * 0.06;

      if (e.hitAnim > 0) {
        e.hitAnim -= dt;
        e.mesh.scale.set(1.14, 1.14, 1.14);
      } else if (e.kind === "slime") {
        const sq = Math.sin(animPhase * 2) * 0.12;
        e.mesh.scale.set(1 + sq, 1 - sq * 1.1, 1 + sq);
      } else {
        const pulse = 1 + Math.sin(animPhase) * 0.03;
        e.mesh.scale.set(pulse, pulse, pulse);
      }

      if (d < e.radius + 0.9 && p.y < 2.1) damagePlayer();
    }

    const bossBar = document.getElementById("boss-bar");
    if (activeBoss && (state.world === "challenge" || p.x > RIVER_HALF_W)) {
      bossBar.classList.remove("hidden");
      document.getElementById("boss-title").textContent =
        activeBoss.kind === "dragon_boss" ? "🐉 Der Finstere Drache 🐉" : "🔥 Magma-König 🔥";
      document.getElementById("boss-hp-fill").style.width = `${Math.max(0, (activeBoss.hp / activeBoss.maxHp) * 100)}%`;
    } else {
      bossBar.classList.add("hidden");
    }

    updateParticles(dt);

    // Schatten-Licht folgt dem Spieler für gestochen scharfe Schatten in der 4x großen Welt!
    dirLight.position.set(p.x + 26, 46, p.z + 24);
    dirLight.target.position.set(p.x, 0, p.z);
    dirLight.target.updateMatrixWorld();

    // 3rd-Person-Kamera sanft nachführen
    const desiredCam = new THREE.Vector3(p.x, p.y + 15.5, p.z + 18.0);
    camera.position.lerp(desiredCam, Math.min(1, dt * 6));
    camera.lookAt(p.x, p.y + 1.4, p.z - 1.5);

    drawMinimap();
  }

  function drawMinimap() {
    const mm = document.getElementById("minimap");
    if (!mm) return;
    const show = state.started && !state.cutscene && state.world.startsWith("stage");
    mm.classList.toggle("hidden", !show);
    if (!show) return;

    const mctx = mm.getContext("2d");
    const w = mm.width;
    const h = mm.height;
    mctx.clearRect(0, 0, w, h);

    const toX = (wx) => ((wx + HALF_W) / (HALF_W * 2)) * (w - 8) + 4;
    const toY = (wz) => ((wz + HALF_D) / (HALF_D * 2)) * (h - 8) + 4;

    // West & Ost
    mctx.fillStyle = state.world === "stage1" ? "#8ce37d" : state.world === "stage2" ? "#4a2232" : "#3b2375";
    mctx.fillRect(4, 4, (w - 8) / 2, h - 8);
    mctx.fillStyle = state.world === "stage1" ? "#72d6cf" : state.world === "stage2" ? "#691e22" : "#5c256b";
    mctx.fillRect(4 + (w - 8) / 2, 4, (w - 8) / 2, h - 8);

    // Fluss / Lava / Schlucht
    mctx.fillStyle = state.world === "stage1" ? "#38bdf8" : state.world === "stage2" ? "#ff5714" : "#120929";
    mctx.fillRect(w / 2 - 4, 4, 8, h - 8);

    // Brücke
    const br =
      (state.world === "stage1" && state.crafted.bridge1) ||
      (state.world === "stage2" && state.crafted.bridge2) ||
      (state.world === "stage3" && state.crafted.bridge3);
    if (br) {
      mctx.fillStyle = "#ffdf59";
      mctx.fillRect(w / 2 - 6, h / 2 - 5, 12, 10);
    }

    // Gefahren (Lava-Gräben / Schluchten)
    for (const hz of state.hazards) {
      mctx.fillStyle = hz.kind === "lava" ? "#ff5714" : "#0b0518";
      const rx = toX(hz.x - hz.w / 2);
      const ry = toY(hz.z - hz.d / 2);
      const rw = Math.max(2, (hz.w / (HALF_W * 2)) * (w - 8));
      const rh = Math.max(2, (hz.d / (HALF_D * 2)) * (h - 8));
      mctx.fillRect(rx, ry, rw, rh);
    }

    // Camp & Portal
    mctx.fillStyle = "#ffd93d";
    mctx.beginPath();
    mctx.arc(toX(-64), toY(0), 4, 0, Math.PI * 2);
    mctx.fill();

    mctx.fillStyle = "#48e5ff";
    mctx.beginPath();
    mctx.arc(toX(state.portalPos.x), toY(state.portalPos.z), 4.5, 0, Math.PI * 2);
    mctx.fill();

    // Gegner
    for (const e of state.enemies) {
      if (e.respawn > 0) continue;
      mctx.fillStyle = e.isBoss ? "#ff2e63" : "#c77dff";
      mctx.beginPath();
      mctx.arc(toX(e.x), toY(e.z), e.isBoss ? 4.5 : 2.3, 0, Math.PI * 2);
      mctx.fill();
    }

    // Spieler
    mctx.fillStyle = "#ffffff";
    mctx.beginPath();
    mctx.arc(toX(state.player.x), toY(state.player.z), 4, 0, Math.PI * 2);
    mctx.fill();
    mctx.strokeStyle = "#ff2e93";
    mctx.lineWidth = 2;
    mctx.stroke();
  }

  function updateParticles(dt) {
    for (let i = state.particles.length - 1; i >= 0; i--) {
      const pt = state.particles[i];
      pt.mesh.position.x += pt.vx * dt;
      pt.mesh.position.y += pt.vy * dt;
      pt.mesh.position.z += pt.vz * dt;
      pt.vy -= 14 * dt;
      pt.life -= dt;
      const sc = Math.max(0.01, pt.life / pt.maxLife);
      pt.mesh.scale.set(sc, sc, sc);
      if (pt.life <= 0) {
        worldGroup.remove(pt.mesh);
        state.particles.splice(i, 1);
      }
    }
  }

  // =========================================================
  // Eingabe & Events
  // =========================================================
  const customCursor = document.getElementById("custom-cursor");

  window.addEventListener("resize", () => {
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  function triggerJump() {
    if (state.paused || state.cutscene || !state.started) return;
    if (state.player.onGround || state.player.coyoteTimer > 0) {
      state.player.vy = state.crafted.shoes ? 15.6 : 14.2;
      state.player.onGround = false;
      state.player.coyoteTimer = 0;
      SFX.jump();
      spawnParticles(state.player.x, state.player.y + 0.2, state.player.z, 8, [0xffffff, 0xffd166, 0xff70b8], 3.5);
    }
  }

  function triggerPoop() {
    if (state.paused || state.cutscene || !state.started) return;
    const p = state.player;
    const bx = p.x - Math.sin(p.facing) * 1.65;
    const bz = p.z - Math.cos(p.facing) * 1.65;
    const poopMesh = createCottonCandyPoop(bx, p.y, bz);
    worldGroup.add(poopMesh);
    state.poops.push(poopMesh);
    if (state.poops.length > 25) {
      worldGroup.remove(state.poops.shift());
    }
    SFX.poop();
    spawnParticles(bx, p.y + 0.6, bz, 16, [0xff85c8, 0xa0c4ff, 0xffd166, 0xffffff], 5.5);
    showToast("🍭 Plopp! Ein Zuckerwatte-Haufen! 🦄💨", 1800);
  }

  function triggerLovelySpecial() {
    if (state.paused || state.cutscene || !state.started) return;
    if (state.selectedChar !== "lovely") return;
    if (state.player.lovelyCooldown <= 0 && state.player.lovelyInvuln <= 0) {
      state.player.lovelyInvuln = 2.0;
      state.player.lovelyCooldown = 10.0;
      SFX.shieldBlock();
      spawnParticles(state.player.x, state.player.y + 1.6, state.player.z, 28, [0xff70b8, 0xffd166, 0xffffff], 8);
      showToast("💖 Lovelys Zauberschild! 2 Sekunden unverwundbar!", 2000);
      updateHUD();
    } else if (state.player.lovelyCooldown > 0) {
      showToast(`💖 Spezialfähigkeit lädt noch (${Math.ceil(state.player.lovelyCooldown)}s)!`, 1200);
    }
  }

  window.addEventListener("keydown", (e) => {
    state.keys[e.code] = true;
    if (!state.started) return;

    if (e.code === "KeyE") {
      e.preventDefault();
      if (document.getElementById("craft-modal").classList.contains("hidden")) openCraft();
      else closeCraft();
      return;
    }

    if (e.code === "Escape") {
      closeCraft();
      document.getElementById("char-modal").classList.add("hidden");
      return;
    }

    if (!state.paused && !state.cutscene && e.key && e.key.toLowerCase() === "z") {
      triggerPoop();
      return;
    }

    if (!state.paused && !state.cutscene && e.code === "KeyF") {
      triggerLovelySpecial();
      return;
    }

    if (!state.paused && !state.cutscene && e.code === "Space") {
      e.preventDefault();
      triggerJump();
    }
  });

  window.addEventListener("keyup", (e) => {
    state.keys[e.code] = false;
  });

  container.addEventListener("mousemove", (e) => {
    mouseNDC.x = (e.clientX / window.innerWidth) * 2 - 1;
    mouseNDC.y = -(e.clientY / window.innerHeight) * 2 + 1;
    if (!state.paused) {
      customCursor.classList.remove("hidden");
      customCursor.style.left = `${e.clientX}px`;
      customCursor.style.top = `${e.clientY}px`;
    }
  });

  container.addEventListener("mouseleave", () => customCursor.classList.add("hidden"));
  container.addEventListener("contextmenu", (e) => e.preventDefault());

  container.addEventListener("mousedown", (e) => {
    if (!state.started || state.paused || state.cutscene) return;
    ensureAudio();
    if (e.button === 0) doLeftClickAction();
    else if (e.button === 2) doRightClickAttack();
  });

  document.getElementById("btn-start-read").addEventListener("click", () => {
    speak(
      "Einhorn-Freunde 3D! Zwei beste Einhorn-Freunde werden in eine fremde Welt gezogen und getrennt. Erkunde drei große 3D-Ebenen, baue Brücken und das Diamant-Portal, bastle stärkere Zauberstäbe, besiege den Magma-König und den Finsteren Drachen und kehre mit deinem Freund nach Hause zurück!",
      "start_vorlesen"
    );
  });

  document.getElementById("btn-start").addEventListener("click", () => {
    ensureAudio();
    state.started = true;
    state.paused = false;
    document.getElementById("start-overlay").classList.add("hidden");
    startIntroCutscene();
  });

  document.getElementById("btn-craft").addEventListener("click", () => {
    if (document.getElementById("craft-modal").classList.contains("hidden")) openCraft();
    else closeCraft();
  });
  document.getElementById("btn-close-craft").addEventListener("click", closeCraft);

  document.getElementById("quest-banner").addEventListener("click", () => {
    if (state.started) speak(getQuestText());
  });

  document.getElementById("btn-voice").addEventListener("click", () => {
    voiceEnabled = !voiceEnabled;
    document.getElementById("btn-voice").classList.toggle("muted", !voiceEnabled);
    if (!voiceEnabled) stopVoice();
    else speak("Sprachausgabe ist an!");
  });

  document.getElementById("btn-sound").addEventListener("click", () => {
    soundEnabled = !soundEnabled;
    document.getElementById("btn-sound").textContent = soundEnabled ? "🔊" : "🔇";
  });

  document.getElementById("btn-continue").addEventListener("click", () => {
    document.getElementById("win-overlay").classList.add("hidden");
    state.paused = false;
  });

  document.getElementById("btn-win-challenge").addEventListener("click", () => {
    document.getElementById("win-overlay").classList.add("hidden");
    state.paused = false;
    SFX.portal();
    buildChallengeWorld();
  });

  document.getElementById("btn-start-challenge").addEventListener("click", () => {
    ensureAudio();
    state.started = true;
    state.paused = false;
    document.getElementById("start-overlay").classList.add("hidden");
    SFX.portal();
    buildChallengeWorld();
  });

  document.getElementById("btn-char-modal").addEventListener("click", () => {
    if (!state.gameCompleted) return;
    state.paused = true;
    renderCharacterGrid("modal-char-grid");
    document.getElementById("char-modal").classList.remove("hidden");
    document.getElementById("custom-cursor").classList.add("hidden");
  });

  document.getElementById("btn-close-char").addEventListener("click", () => {
    document.getElementById("char-modal").classList.add("hidden");
    if (
      document.getElementById("craft-modal").classList.contains("hidden") &&
      document.getElementById("win-overlay").classList.contains("hidden")
    ) {
      state.paused = false;
    }
  });

  document.getElementById("btn-restart").addEventListener("click", () => window.location.reload());

  // Tablet-Turbo-Modus Button (⚡)
  const btnPerf = document.getElementById("btn-perf");
  function syncPerfBtn() {
    if (!btnPerf) return;
    btnPerf.classList.toggle("perf-on", lowPerf);
    btnPerf.title = lowPerf
      ? "Tablet-Turbo ist AN (klicken für volle Grafik)"
      : "Tablet-Turbo ist AUS (klicken für flüssigere Grafik)";
  }
  syncPerfBtn();
  if (btnPerf) {
    btnPerf.addEventListener("click", () => {
      lowPerf = !lowPerf;
      try {
        localStorage.setItem("einhorn3d_low_perf", lowPerf ? "1" : "0");
      } catch {}
      window.location.reload();
    });
  }

  function applyLiveLowPerf() {
    if (lowPerf) return;
    lowPerf = true;
    document.body.classList.add("low-perf");
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 0.85));
    renderer.shadowMap.enabled = false;
    dirLight.castShadow = false;
    renderer.toneMapping = THREE.NoToneMapping;
    hemiLight.intensity = 0.95;
    dirLight.intensity = 0.95;
    camera.far = 185;
    camera.updateProjectionMatrix();
    try {
      localStorage.setItem("einhorn3d_low_perf", "1");
    } catch {}
    syncPerfBtn();
    showToast("⚡ Tablet-Turbo automatisch aktiviert!");
  }

  // =========================================================
  // Vollbild & Android Touch-Steuerung (Multi-Touch Joystick + Buttons)
  // =========================================================
  document.getElementById("btn-fullscreen").addEventListener("click", () => {
    if (!document.fullscreenElement) {
      document.documentElement.requestFullscreen?.().catch(() => {});
    } else {
      document.exitFullscreen?.().catch(() => {});
    }
  });

  function enableTouchMode() {
    document.body.classList.add("touch-mode");
    document.getElementById("touch-controls").classList.remove("hidden");
    checkOrientation();
  }

  function checkOrientation() {
    if (!document.body.classList.contains("touch-mode")) return;
    const isPortrait = window.innerHeight > window.innerWidth && window.innerWidth < 700;
    document.getElementById("rotate-hint").classList.toggle("hidden", !isPortrait);
  }

  window.addEventListener("resize", checkOrientation);
  window.addEventListener("orientationchange", checkOrientation);

  if (isTouchDevice) {
    enableTouchMode();
  } else {
    // Falls ein Hybrid-Gerät (z. B. Tablet mit Tastatur) zuerst per Touch bedient wird
    window.addEventListener("touchstart", enableTouchMode, { once: true, passive: true });
  }

  // Virtueller 360°-Joystick (Multi-Touch per Pointer Events)
  const joyZone = document.getElementById("joystick-zone");
  const joyBase = document.getElementById("joystick-base");
  const joyKnob = document.getElementById("joystick-knob");
  const JOY_MAX_R = 46;

  function updateJoystickFromPoint(clientX, clientY) {
    const rect = joyBase.getBoundingClientRect();
    const cx = rect.left + rect.width / 2;
    const cy = rect.top + rect.height / 2;
    let dx = clientX - cx;
    let dy = clientY - cy;
    const d = Math.hypot(dx, dy);
    if (d > JOY_MAX_R) {
      dx = (dx / d) * JOY_MAX_R;
      dy = (dy / d) * JOY_MAX_R;
    }
    joyKnob.style.transform = `translate(${dx}px, ${dy}px)`;
    state.touchInput.x = dx / JOY_MAX_R;
    state.touchInput.z = dy / JOY_MAX_R;
    state.touchInput.active = true;
  }

  function resetJoystick() {
    joyKnob.style.transform = "translate(0px, 0px)";
    state.touchInput.x = 0;
    state.touchInput.z = 0;
    state.touchInput.active = false;
    state.touchInput.pointerId = null;
  }

  joyZone.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    ensureAudio();
    state.touchInput.pointerId = e.pointerId;
    joyZone.setPointerCapture?.(e.pointerId);
    updateJoystickFromPoint(e.clientX, e.clientY);
  });
  joyZone.addEventListener("pointermove", (e) => {
    if (e.pointerId !== state.touchInput.pointerId) return;
    e.preventDefault();
    updateJoystickFromPoint(e.clientX, e.clientY);
  });
  joyZone.addEventListener("pointerup", (e) => {
    if (e.pointerId === state.touchInput.pointerId) resetJoystick();
  });
  joyZone.addEventListener("pointercancel", (e) => {
    if (e.pointerId === state.touchInput.pointerId) resetJoystick();
  });

  // Action-Buttons rechts unten (Multi-Touch, gleichzeitig zum Joystick nutzbar!)
  function bindTouchBtn(id, fn) {
    const el = document.getElementById(id);
    if (!el) return;
    el.addEventListener("pointerdown", (e) => {
      e.preventDefault();
      e.stopPropagation();
      ensureAudio();
      el.classList.add("pressed");
      fn();
    });
    const up = () => el.classList.remove("pressed");
    el.addEventListener("pointerup", up);
    el.addEventListener("pointercancel", up);
    el.addEventListener("pointerleave", up);
  }

  bindTouchBtn("tbtn-jump", triggerJump);
  bindTouchBtn("tbtn-action", () => {
    if (state.started && !state.paused && !state.cutscene) doLeftClickAction();
  });
  bindTouchBtn("tbtn-attack", () => {
    if (state.started && !state.paused && !state.cutscene) doRightClickAttack(true);
  });
  bindTouchBtn("tbtn-special", triggerLovelySpecial);
  bindTouchBtn("tbtn-poop", triggerPoop);

  // =========================================================
  // Hauptschleife (+ automatischer FPS-Schutz für langsamere Tablets)
  // =========================================================
  let last = performance.now();
  let fpsSampleTime = 0;
  let fpsSampleFrames = 0;
  let autoPerfChecked = lowPerf || savedLowPerf === "0";
  function animate(now) {
    requestAnimationFrame(animate);
    const rawDt = (now - last) / 1000;
    const dt = Math.min(0.05, rawDt);
    last = now;

    if (state.started && !state.paused) {
      update(dt);
      if (!autoPerfChecked && rawDt > 0 && rawDt < 1.0) {
        fpsSampleTime += rawDt;
        fpsSampleFrames++;
        if (fpsSampleTime >= 3.0) {
          const avgFps = fpsSampleFrames / fpsSampleTime;
          autoPerfChecked = true;
          if (avgFps < 18) {
            applyLiveLowPerf();
          }
        }
      }
    }
    renderer.render(scene, camera);
  }

  buildIntroMeadow();
  renderCharacterGrid("start-char-grid");
  renderCharacterGrid("modal-char-grid");
  updateHUD();
  requestAnimationFrame(animate);
})();
