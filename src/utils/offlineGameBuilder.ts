export interface OfflineGameTemplateResult {
  name: string;
  gameType: 'racing' | 'space_shooter' | 'cyber_arena';
  description: string;
  triggers: string[];
  controlsSummary: string;
  widgetHtml: string;
  generatedTsCode: string;
}

/**
 * Generates a self-contained, 60fps HTML5 Canvas physics game with dynamic lighting,
 * parallax depth, particle FX, procedural Web Audio SFX, keyboard & mobile touch controls.
 * Strictly zero external CDNs so it passes offline sandbox CSP.
 */
export function buildOfflineRealisticGameSpec(userPrompt: string): OfflineGameTemplateResult {
  const lower = String(userPrompt || '').toLowerCase();

  if (/\b(?:car|race|racing|drive|driving|bike|moto|highway|drift|gaadi|gadi)\b/i.test(lower)) {
    return {
      name: 'Neon Apex 3D Highway',
      gameType: 'racing',
      description:
        'High-speed pseudo-3D highway drift racer with dynamic headlights, nitro flames, traffic physics, synthesized engine/collision SFX, and mobile touch steering.',
      triggers: ['neon apex', 'car racing game', 'racing game', 'realistic car game'],
      controlsSummary: 'Arrow Left/Right ya A/D (Steer), Up/Space (Nitro Boost) · Mobile: Left/Right/Nitro touch buttons',
      widgetHtml: buildNeonApexRacingHtml(),
      generatedTsCode: `export interface RacerPhysicsState {
  playerX: number;
  speed: number;
  nitro: number;
  score: number;
  hp: number;
}
export function stepRacerPhysics(state: RacerPhysicsState, steer: number, boost: boolean, dt: number): RacerPhysicsState {
  const maxSpeed = boost && state.nitro > 4 ? 320 : 215;
  const accel = boost && state.nitro > 4 ? 140 : 75;
  const speed = Math.min(maxSpeed, state.speed + accel * dt);
  const playerX = Math.max(-1, Math.min(1, state.playerX + steer * dt * 2.1));
  const nitro = boost ? Math.max(0, state.nitro - 28 * dt) : Math.min(100, state.nitro + 9 * dt);
  return { ...state, playerX, speed, nitro, score: state.score + speed * dt * 0.25 };
}`,
    };
  }

  return {
    name: 'Vanguard 3D Starfighter',
    gameType: 'space_shooter',
    description:
      'Procedural deep-space 3D starfield combat shooter with dynamic thruster glow, plasma lasers, shockwave particles, asteroid physics, Web Audio SFX, and mobile touch controls.',
    triggers: ['vanguard starfighter', 'space game', 'shooter game', 'realistic game'],
    controlsSummary: 'WASD / Arrows (Fly), Space (Rapid Plasma) · Mobile: Touch/Drag Ship + Fire & Overdrive buttons',
    widgetHtml: buildVanguardShooterHtml(),
    generatedTsCode: `export interface StarfighterState {
  x: number;
  y: number;
  vx: number;
  vy: number;
  hull: number;
  score: number;
  wave: number;
}
export function integrateStarfighter(state: StarfighterState, ax: number, ay: number, dt: number): StarfighterState {
  const vx = (state.vx + ax * dt) * Math.pow(0.08, dt);
  const vy = (state.vy + ay * dt) * Math.pow(0.08, dt);
  return {
    ...state,
    x: Math.max(24, Math.min(776, state.x + vx * dt)),
    y: Math.max(40, Math.min(540, state.y + vy * dt)),
    vx,
    vy,
  };
}`,
  };
}

function buildNeonApexRacingHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  *{box-sizing:border-box;user-select:none;-webkit-user-select:none;}
  body{margin:0;background:#03070b;color:#ecfdf5;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;display:flex;flex-direction:column;height:100vh;}
  #wrap{position:relative;flex:1;width:100%;height:100%;overflow:hidden;}
  canvas{display:block;width:100%;height:100%;}
  .hud{position:absolute;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;align-items:flex-start;pointer-events:none;gap:8px;}
  .panel{background:rgba(4,12,18,0.74);backdrop-filter:blur(8px);border:1px solid rgba(16,185,129,0.35);border-radius:14px;padding:8px 12px;font-size:12px;}
  .val{font-size:18px;font-weight:800;font-variant-numeric:tabular-nums;color:#34d399;}
  .barOuter{width:110px;height:7px;background:rgba(255,255,255,0.12);border-radius:99px;overflow:hidden;margin-top:4px;}
  .barFill{height:100%;background:linear-gradient(90deg,#10b981,#fbbf24);width:100%;transition:width 0.08s;}
  .controls{position:absolute;bottom:14px;left:14px;right:14px;display:flex;justify-content:space-between;align-items:center;pointer-events:none;}
  .touchGroup{display:flex;gap:10px;pointer-events:auto;}
  .btn{width:62px;height:56px;border-radius:16px;border:1px solid rgba(52,211,153,0.45);background:rgba(6,18,24,0.78);color:#ecfdf5;font-size:20px;font-weight:800;display:flex;align-items:center;justify-content:center;cursor:pointer;touch-action:none;}
  .btn:active{transform:scale(0.94);background:rgba(16,185,129,0.35);}
  .nitroBtn{width:auto;padding:0 18px;font-size:13px;letter-spacing:0.5px;border-color:rgba(251,191,36,0.6);color:#fde68a;}
  #overlay{position:absolute;inset:0;background:radial-gradient(circle at center,rgba(8,24,22,0.82),rgba(2,6,10,0.94));display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;z-index:5;}
  #overlay h1{margin:0 0 8px;font-size:26px;letter-spacing:0.5px;color:#34d399;text-shadow:0 0 24px rgba(16,185,129,0.5);}
  #overlay p{margin:0 0 18px;font-size:13px;color:#cbd5e1;max-width:340px;line-height:1.5;}
  #startBtn{padding:12px 28px;border:none;border-radius:14px;background:linear-gradient(135deg,#10b981,#059669);color:#03120d;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 0 28px rgba(16,185,129,0.4);}
</style>
</head>
<body>
<div id="wrap">
  <canvas id="c"></canvas>
  <div class="hud">
    <div class="panel">
      <div>SCORE <span id="score" class="val">0</span></div>
      <div style="color:#94a3b8;font-size:11px;">BEST <span id="best">0</span></div>
    </div>
    <div class="panel" style="text-align:right;">
      <div><span id="spd" class="val">0</span> <span style="font-size:11px;color:#94a3b8;">KM/H</span></div>
      <div style="font-size:10px;color:#fbbf24;margin-top:2px;">NITRO · HULL <span id="hp">100</span>%</div>
      <div class="barOuter"><div id="nitroBar" class="barFill"></div></div>
    </div>
  </div>
  <div class="controls">
    <div class="touchGroup">
      <button class="btn" id="leftBtn" aria-label="Steer Left">◀</button>
      <button class="btn" id="rightBtn" aria-label="Steer Right">▶</button>
    </div>
    <div class="touchGroup">
      <button class="btn nitroBtn" id="nitroBtn">⚡ NITRO</button>
    </div>
  </div>
  <div id="overlay">
    <h1 id="ovTitle">NEON APEX 3D</h1>
    <p id="ovSub">Dynamic headlight reflections, traffic physics &amp; nitro drift. Keyboard (A/D + Space) ya touch controls se khelein.</p>
    <button id="startBtn">START RACE</button>
  </div>
</div>
<script>
(() => {
  const canvas = document.getElementById('c');
  const ctx = canvas.getContext('2d');
  const scoreEl = document.getElementById('score');
  const bestEl = document.getElementById('best');
  const spdEl = document.getElementById('spd');
  const hpEl = document.getElementById('hp');
  const nitroBar = document.getElementById('nitroBar');
  const overlay = document.getElementById('overlay');
  const ovTitle = document.getElementById('ovTitle');
  const ovSub = document.getElementById('ovSub');
  const startBtn = document.getElementById('startBtn');

  let w = 800, h = 500, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  let audioCtx = null;
  function playTone(freq, dur, type = 'sawtooth', vol = 0.06) {
    try {
      if (!audioCtx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) audioCtx = new AC();
      }
      if (!audioCtx) return;
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = type;
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.55), audioCtx.currentTime + dur);
      gain.gain.setValueAtTime(vol, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + dur);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + dur);
    } catch {}
  }

  const keys = { left: false, right: false, nitro: false };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = true;
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keys.nitro = true;
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') keys.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') keys.right = false;
    if (e.key === ' ' || e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') keys.nitro = false;
  });

  function bindTouch(id, prop) {
    const el = document.getElementById(id);
    const down = (ev) => { ev.preventDefault(); keys[prop] = true; };
    const up = (ev) => { ev.preventDefault(); keys[prop] = false; };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    el.addEventListener('pointerleave', up);
    el.addEventListener('touchstart', down, { passive: false });
    el.addEventListener('touchend', up, { passive: false });
  }
  bindTouch('leftBtn', 'left');
  bindTouch('rightBtn', 'right');
  bindTouch('nitroBtn', 'nitro');

  const stars = Array.from({ length: 48 }, () => ({
    x: Math.random(),
    y: Math.random() * 0.45,
    s: 0.7 + Math.random() * 1.6,
  }));

  let running = false;
  let score = 0;
  let best = 0;
  let hp = 100;
  let nitro = 100;
  let speed = 110;
  let playerX = 0;
  let vx = 0;
  let roadOffset = 0;
  let curve = 0;
  let shake = 0;
  let enemies = [];
  let particles = [];
  let spawnTimer = 0;
  let lastTs = performance.now();

  function spawnSpark(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const ang = Math.random() * Math.PI * 2;
      const spd = 60 + Math.random() * 220;
      particles.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 40,
        life: 0.4 + Math.random() * 0.45,
        maxLife: 0.85,
        size: 2 + Math.random() * 3.5,
        color,
      });
    }
  }

  function resetGame() {
    score = 0;
    hp = 100;
    nitro = 100;
    speed = 135;
    playerX = 0;
    vx = 0;
    shake = 0;
    enemies = [];
    particles = [];
    spawnTimer = 0.6;
    running = true;
    overlay.style.display = 'none';
    playTone(220, 0.2, 'triangle', 0.08);
  }

  startBtn.addEventListener('click', resetGame);

  function gameOver() {
    running = false;
    best = Math.max(best, Math.floor(score));
    bestEl.textContent = String(best);
    ovTitle.textContent = 'RACE COMPLETE · WRECKED';
    ovSub.textContent = 'Final Score: ' + Math.floor(score) + ' pts (Best: ' + best + '). Dobara race karne ke liye tap karein.';
    startBtn.textContent = 'RESTART RACE';
    overlay.style.display = 'flex';
    playTone(95, 0.45, 'sawtooth', 0.1);
  }

  function update(dt) {
    if (!running) return;
    const boosting = keys.nitro && nitro > 4;
    const targetSpeed = boosting ? 320 : 210 + Math.min(70, score * 0.02);
    speed += (targetSpeed - speed) * Math.min(1, dt * (boosting ? 3.5 : 1.4));
    if (boosting) {
      nitro = Math.max(0, nitro - dt * 28);
      if (Math.random() < 0.65) {
        const carScreenX = w * 0.5 + playerX * (w * 0.25);
        spawnSpark(carScreenX - 10, h * 0.84, '#fbbf24', 1);
        spawnSpark(carScreenX + 10, h * 0.84, '#38bdf8', 1);
      }
    } else {
      nitro = Math.min(100, nitro + dt * 10);
    }

    const steerInput = (keys.right ? 1 : 0) - (keys.left ? 1 : 0);
    vx += (steerInput * 2.1 - vx) * Math.min(1, dt * 11);
    playerX = Math.max(-0.92, Math.min(0.92, playerX + vx * dt));

    roadOffset += speed * dt * 0.045;
    curve = Math.sin(roadOffset * 0.14) * 0.35;
    score += speed * dt * 0.18;
    shake = Math.max(0, shake - dt * 28);

    spawnTimer -= dt;
    if (spawnTimer <= 0) {
      spawnTimer = Math.max(0.38, 1.05 - speed * 0.0018);
      const lane = (Math.floor(Math.random() * 3) - 1) * 0.52;
      const colors = ['#f43f5e', '#38bdf8', '#a855f7', '#fb923c'];
      enemies.push({
        lane: lane + (Math.random() - 0.5) * 0.14,
        z: 1.0,
        spd: 70 + Math.random() * 55,
        color: colors[Math.floor(Math.random() * colors.length)],
        passed: false,
      });
    }

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      const rel = (speed - e.spd) * 0.0032;
      e.z -= rel * dt;
      if (!e.passed && e.z < 0.14 && e.z > 0.03) {
        const dist = Math.abs(e.lane - playerX);
        if (dist < 0.24) {
          hp = Math.max(0, hp - 34);
          shake = 14;
          speed = Math.max(85, speed * 0.55);
          const hitX = w * 0.5 + playerX * (w * 0.28);
          spawnSpark(hitX, h * 0.78, '#fb7185', 22);
          playTone(120, 0.22, 'square', 0.09);
          enemies.splice(i, 1);
          if (hp <= 0) {
            gameOver();
            return;
          }
          continue;
        }
      }
      if (e.z < 0.02) {
        score += 25;
        playTone(440, 0.06, 'sine', 0.03);
        enemies.splice(i, 1);
      }
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.vy += 180 * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    scoreEl.textContent = String(Math.floor(score));
    spdEl.textContent = String(Math.floor(speed));
    hpEl.textContent = String(Math.floor(hp));
    nitroBar.style.width = Math.round(nitro) + '%';
  }

  function render() {
    ctx.save();
    if (shake > 0) {
      ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);
    }
    const horizon = h * 0.44;
    const sky = ctx.createLinearGradient(0, 0, 0, horizon);
    sky.addColorStop(0, '#020612');
    sky.addColorStop(0.65, '#091b2b');
    sky.addColorStop(1, '#13313d');
    ctx.fillStyle = sky;
    ctx.fillRect(0, 0, w, horizon);

    stars.forEach((st) => {
      ctx.fillStyle = 'rgba(226,232,240,0.75)';
      ctx.fillRect(st.x * w, st.y * h, st.s, st.s);
    });

    // Parallax city skyline glow
    const sunGrad = ctx.createRadialGradient(w * 0.5 + curve * 90, horizon, 6, w * 0.5 + curve * 90, horizon, 160);
    sunGrad.addColorStop(0, 'rgba(16,185,129,0.55)');
    sunGrad.addColorStop(0.5, 'rgba(56,189,248,0.18)');
    sunGrad.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = sunGrad;
    ctx.fillRect(0, horizon - 160, w, 160);

    // Ground
    const groundGrad = ctx.createLinearGradient(0, horizon, 0, h);
    groundGrad.addColorStop(0, '#071411');
    groundGrad.addColorStop(1, '#020706');
    ctx.fillStyle = groundGrad;
    ctx.fillRect(0, horizon, w, h - horizon);

    // Pseudo-3D Road Strips
    const strips = 36;
    for (let i = 0; i < strips; i++) {
      const t0 = i / strips;
      const t1 = (i + 1) / strips;
      const y0 = horizon + Math.pow(t0, 1.75) * (h - horizon);
      const y1 = horizon + Math.pow(t1, 1.75) * (h - horizon);
      const w0 = w * (0.08 + t0 * 0.42);
      const w1 = w * (0.08 + t1 * 0.42);
      const cx0 = w * 0.5 + (1 - t0) * (1 - t0) * curve * 110;
      const cx1 = w * 0.5 + (1 - t1) * (1 - t1) * curve * 110;
      const band = Math.floor(t0 * 14 - roadOffset) % 2 === 0;

      // Rumble strips
      ctx.fillStyle = band ? '#10b981' : '#f43f5e';
      ctx.beginPath();
      ctx.moveTo(cx0 - w0 * 1.07, y0);
      ctx.lineTo(cx0 + w0 * 1.07, y0);
      ctx.lineTo(cx1 + w1 * 1.07, y1);
      ctx.lineTo(cx1 - w1 * 1.07, y1);
      ctx.closePath();
      ctx.fill();

      // Asphalt
      ctx.fillStyle = band ? '#111922' : '#0d141c';
      ctx.beginPath();
      ctx.moveTo(cx0 - w0, y0);
      ctx.lineTo(cx0 + w0, y0);
      ctx.lineTo(cx1 + w1, y1);
      ctx.lineTo(cx1 - w1, y1);
      ctx.closePath();
      ctx.fill();

      // Center lane dashes
      if (band) {
        ctx.fillStyle = 'rgba(251,191,36,0.75)';
        ctx.fillRect(cx1 - w1 * 0.34, y0, Math.max(2, w1 * 0.025), Math.max(1, y1 - y0));
        ctx.fillRect(cx1 + w1 * 0.32, y0, Math.max(2, w1 * 0.025), Math.max(1, y1 - y0));
      }
    }

    // Traffic Cars sorted back-to-front
    enemies.slice().sort((a, b) => b.z - a.z).forEach((e) => {
      const t = Math.max(0.02, Math.min(1, 1 - e.z));
      const ey = horizon + Math.pow(t, 1.75) * (h - horizon);
      const roadW = w * (0.08 + t * 0.42);
      const center = w * 0.5 + (1 - t) * (1 - t) * curve * 110;
      const ex = center + e.lane * roadW * 0.85;
      const carW = Math.max(12, roadW * 0.24);
      const carH = carW * 0.58;

      ctx.save();
      ctx.shadowColor = e.color;
      ctx.shadowBlur = 16;
      ctx.fillStyle = e.color;
      ctx.beginPath();
      ctx.roundRect(ex - carW * 0.5, ey - carH, carW, carH, 6);
      ctx.fill();
      ctx.fillStyle = '#071018';
      ctx.fillRect(ex - carW * 0.34, ey - carH * 0.82, carW * 0.68, carH * 0.32);
      // Taillights
      ctx.fillStyle = '#fda4af';
      ctx.fillRect(ex - carW * 0.44, ey - carH * 0.26, carW * 0.2, carH * 0.14);
      ctx.fillRect(ex + carW * 0.24, ey - carH * 0.26, carW * 0.2, carH * 0.14);
      ctx.restore();
    });

    // Player Car + Dynamic Headlights
    const px = w * 0.5 + playerX * (w * 0.31);
    const py = h * 0.81;
    const pw = Math.min(92, w * 0.13);
    const ph = pw * 0.56;

    const beam = ctx.createLinearGradient(px, py - ph, px, horizon + 20);
    beam.addColorStop(0, 'rgba(52,211,153,0.34)');
    beam.addColorStop(1, 'rgba(52,211,153,0)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(px - pw * 0.35, py - ph * 0.5);
    ctx.lineTo(px + pw * 0.35, py - ph * 0.5);
    ctx.lineTo(px + pw * 1.6, horizon + 20);
    ctx.lineTo(px - pw * 1.6, horizon + 20);
    ctx.closePath();
    ctx.fill();

    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(vx * 0.08);
    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 22;
    const bodyGrad = ctx.createLinearGradient(-pw * 0.5, -ph, pw * 0.5, 0);
    bodyGrad.addColorStop(0, '#34d399');
    bodyGrad.addColorStop(0.5, '#059669');
    bodyGrad.addColorStop(1, '#064e3b');
    ctx.fillStyle = bodyGrad;
    ctx.beginPath();
    ctx.roundRect(-pw * 0.5, -ph, pw, ph, 10);
    ctx.fill();
    ctx.fillStyle = '#030d12';
    ctx.fillRect(-pw * 0.34, -ph * 0.85, pw * 0.68, ph * 0.36);
    ctx.fillStyle = '#f43f5e';
    ctx.fillRect(-pw * 0.44, -ph * 0.24, pw * 0.22, ph * 0.14);
    ctx.fillRect(pw * 0.22, -ph * 0.24, pw * 0.22, ph * 0.14);
    ctx.restore();

    // Sparks & Nitro Particles
    particles.forEach((p) => {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.size, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function frame(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    update(dt);
    render();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();
</script>
</body>
</html>`;
}

function buildVanguardShooterHtml(): string {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1,maximum-scale=1,user-scalable=no" />
<style>
  *{box-sizing:border-box;user-select:none;-webkit-user-select:none;}
  body{margin:0;background:#02060d;color:#ecfdf5;font-family:system-ui,-apple-system,sans-serif;overflow:hidden;height:100vh;display:flex;flex-direction:column;}
  #stage{position:relative;flex:1;width:100%;height:100%;overflow:hidden;}
  canvas{display:block;width:100%;height:100%;touch-action:none;}
  .hud{position:absolute;top:12px;left:12px;right:12px;display:flex;justify-content:space-between;pointer-events:none;gap:8px;}
  .pill{background:rgba(4,12,20,0.75);backdrop-filter:blur(8px);border:1px solid rgba(16,185,129,0.35);border-radius:14px;padding:8px 12px;font-size:12px;}
  .big{font-size:18px;font-weight:800;color:#34d399;font-variant-numeric:tabular-nums;}
  .touchBar{position:absolute;bottom:14px;left:14px;right:14px;display:flex;justify-content:space-between;pointer-events:none;}
  .tBtn{pointer-events:auto;padding:12px 18px;border-radius:14px;border:1px solid rgba(52,211,153,0.45);background:rgba(6,18,26,0.8);color:#ecfdf5;font-weight:700;font-size:13px;cursor:pointer;touch-action:none;}
  #overlay{position:absolute;inset:0;background:radial-gradient(circle at center,rgba(6,22,28,0.85),rgba(2,5,12,0.95));display:flex;flex-direction:column;align-items:center;justify-content:center;padding:24px;text-align:center;z-index:5;}
  #overlay h1{margin:0 0 8px;font-size:25px;color:#34d399;text-shadow:0 0 24px rgba(16,185,129,0.5);}
  #overlay p{margin:0 0 18px;font-size:13px;color:#cbd5e1;max-width:340px;line-height:1.5;}
  #playBtn{padding:12px 28px;border:none;border-radius:14px;background:linear-gradient(135deg,#10b981,#059669);color:#03120d;font-size:15px;font-weight:800;cursor:pointer;box-shadow:0 0 26px rgba(16,185,129,0.45);}
</style>
</head>
<body>
<div id="stage">
  <canvas id="g"></canvas>
  <div class="hud">
    <div class="pill">SCORE <span id="sc" class="big">0</span> <span style="color:#94a3b8;font-size:11px;">· WAVE <span id="wv">1</span></span></div>
    <div class="pill">HULL <span id="hl" class="big">100</span>%</div>
  </div>
  <div class="touchBar">
    <button class="tBtn" id="boostBtn">⚡ HYPER SHIELD</button>
    <button class="tBtn" id="fireBtn">🔥 PLASMA FIRE</button>
  </div>
  <div id="overlay">
    <h1 id="title">VANGUARD 3D STARFIGHTER</h1>
    <p id="sub">Dynamic nebula lighting, asteroid physics &amp; shockwave particles. Screen par drag/touch karein ya WASD/Arrows + Space use karein.</p>
    <button id="playBtn">LAUNCH MISSION</button>
  </div>
</div>
<script>
(() => {
  const canvas = document.getElementById('g');
  const ctx = canvas.getContext('2d');
  const scEl = document.getElementById('sc');
  const wvEl = document.getElementById('wv');
  const hlEl = document.getElementById('hl');
  const overlay = document.getElementById('overlay');
  const titleEl = document.getElementById('title');
  const subEl = document.getElementById('sub');
  const playBtn = document.getElementById('playBtn');
  const fireBtn = document.getElementById('fireBtn');
  const boostBtn = document.getElementById('boostBtn');

  let w = 800, h = 500, dpr = 1;
  function resize() {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = canvas.clientWidth || window.innerWidth;
    h = canvas.clientHeight || window.innerHeight;
    canvas.width = Math.floor(w * dpr);
    canvas.height = Math.floor(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  window.addEventListener('resize', resize);
  resize();

  let ac = null;
  function sfx(freq, dur, type = 'triangle', vol = 0.05) {
    try {
      if (!ac) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (AC) ac = new AC();
      }
      if (!ac) return;
      if (ac.state === 'suspended') ac.resume();
      const o = ac.createOscillator();
      const g = ac.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, ac.currentTime);
      o.frequency.exponentialRampToValueAtTime(Math.max(45, freq * 0.4), ac.currentTime + dur);
      g.gain.setValueAtTime(vol, ac.currentTime);
      g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + dur);
      o.connect(g);
      g.connect(ac.destination);
      o.start();
      o.stop(ac.currentTime + dur);
    } catch {}
  }

  const input = { left: false, right: false, up: false, down: false, fire: false, pointerActive: false, px: 0, py: 0 };
  window.addEventListener('keydown', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') input.left = true;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') input.right = true;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') input.up = true;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') input.down = true;
    if (e.key === ' ') input.fire = true;
  });
  window.addEventListener('keyup', (e) => {
    if (e.key === 'ArrowLeft' || e.key === 'a' || e.key === 'A') input.left = false;
    if (e.key === 'ArrowRight' || e.key === 'd' || e.key === 'D') input.right = false;
    if (e.key === 'ArrowUp' || e.key === 'w' || e.key === 'W') input.up = false;
    if (e.key === 'ArrowDown' || e.key === 's' || e.key === 'S') input.down = false;
    if (e.key === ' ') input.fire = false;
  });

  canvas.addEventListener('pointerdown', (e) => {
    input.pointerActive = true;
    input.fire = true;
    input.px = e.clientX;
    input.py = e.clientY;
  });
  canvas.addEventListener('pointermove', (e) => {
    if (!input.pointerActive) return;
    input.px = e.clientX;
    input.py = e.clientY;
  });
  const endPointer = () => { input.pointerActive = false; };
  canvas.addEventListener('pointerup', endPointer);
  canvas.addEventListener('pointercancel', endPointer);
  canvas.addEventListener('touchstart', (e) => {
    if (e.touches[0]) {
      input.pointerActive = true;
      input.fire = true;
      input.px = e.touches[0].clientX;
      input.py = e.touches[0].clientY;
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (e.touches[0]) {
      input.px = e.touches[0].clientX;
      input.py = e.touches[0].clientY;
    }
  }, { passive: true });
  canvas.addEventListener('touchend', () => { input.pointerActive = false; input.fire = false; });

  fireBtn.addEventListener('pointerdown', (e) => { e.preventDefault(); input.fire = true; });
  fireBtn.addEventListener('pointerup', () => { input.fire = false; });

  let shieldTimer = 0;
  boostBtn.addEventListener('pointerdown', (e) => {
    e.preventDefault();
    if (running && shieldTimer <= 0) {
      shieldTimer = 4.0;
      sfx(520, 0.25, 'sine', 0.07);
    }
  });

  const stars = Array.from({ length: 95 }, () => ({
    x: (Math.random() - 0.5) * 2,
    y: (Math.random() - 0.5) * 2,
    z: Math.random(),
  }));

  let running = false;
  let score = 0;
  let wave = 1;
  let hull = 100;
  let ship = { x: 400, y: 380, vx: 0, vy: 0 };
  let bullets = [];
  let enemies = [];
  let particles = [];
  let fireCooldown = 0;
  let spawnCooldown = 0;
  let shake = 0;
  let lastTs = performance.now();

  function burst(x, y, color, count) {
    for (let i = 0; i < count; i++) {
      const a = Math.random() * Math.PI * 2;
      const sp = 50 + Math.random() * 240;
      particles.push({
        x, y,
        vx: Math.cos(a) * sp,
        vy: Math.sin(a) * sp,
        life: 0.35 + Math.random() * 0.45,
        maxLife: 0.8,
        r: 1.5 + Math.random() * 3.5,
        color,
      });
    }
  }

  function startGame() {
    running = true;
    score = 0;
    wave = 1;
    hull = 100;
    shieldTimer = 2.0;
    ship = { x: w * 0.5, y: h * 0.78, vx: 0, vy: 0 };
    bullets = [];
    enemies = [];
    particles = [];
    shake = 0;
    overlay.style.display = 'none';
    sfx(320, 0.2, 'sine', 0.08);
  }
  playBtn.addEventListener('click', startGame);

  function endGame() {
    running = false;
    titleEl.textContent = 'MISSION FAILED · HULL BREACHED';
    subEl.textContent = 'Score: ' + score + ' · Wave ' + wave + '. Dubara launch karne ke liye click karein.';
    playBtn.textContent = 'RELAUNCH';
    overlay.style.display = 'flex';
    sfx(85, 0.5, 'sawtooth', 0.1);
  }

  function update(dt) {
    stars.forEach((s) => {
      s.z -= dt * (running ? 0.55 : 0.2);
      if (s.z <= 0.02) {
        s.z = 1;
        s.x = (Math.random() - 0.5) * 2;
        s.y = (Math.random() - 0.5) * 2;
      }
    });
    if (!running) return;

    shieldTimer = Math.max(0, shieldTimer - dt);
    shake = Math.max(0, shake - dt * 26);
    wave = 1 + Math.floor(score / 350);

    if (input.pointerActive) {
      ship.vx = (input.px - ship.x) * 8.5;
      ship.vy = (input.py - 32 - ship.y) * 8.5;
    } else {
      const ax = ((input.right ? 1 : 0) - (input.left ? 1 : 0)) * 1650;
      const ay = ((input.down ? 1 : 0) - (input.up ? 1 : 0)) * 1450;
      ship.vx = (ship.vx + ax * dt) * Math.pow(0.03, dt);
      ship.vy = (ship.vy + ay * dt) * Math.pow(0.03, dt);
    }
    ship.x = Math.max(26, Math.min(w - 26, ship.x + ship.vx * dt));
    ship.y = Math.max(48, Math.min(h - 32, ship.y + ship.vy * dt));

    fireCooldown -= dt;
    if ((input.fire || input.pointerActive) && fireCooldown <= 0) {
      fireCooldown = 0.14;
      bullets.push({ x: ship.x - 10, y: ship.y - 18, vy: -640 });
      bullets.push({ x: ship.x + 10, y: ship.y - 18, vy: -640 });
      sfx(680, 0.06, 'triangle', 0.035);
    }

    spawnCooldown -= dt;
    if (spawnCooldown <= 0) {
      spawnCooldown = Math.max(0.28, 0.92 - wave * 0.08);
      const r = 16 + Math.random() * 16;
      enemies.push({
        x: r + Math.random() * (w - r * 2),
        y: -r,
        vx: (Math.random() - 0.5) * 70,
        vy: 110 + Math.random() * 90 + wave * 18,
        r,
        hp: r > 25 ? 2 : 1,
        rot: Math.random() * Math.PI,
      });
    }

    for (let i = bullets.length - 1; i >= 0; i--) {
      bullets[i].y += bullets[i].vy * dt;
      if (bullets[i].y < -20) bullets.splice(i, 1);
    }

    for (let i = enemies.length - 1; i >= 0; i--) {
      const e = enemies[i];
      e.x += e.vx * dt;
      e.y += e.vy * dt;
      e.rot += dt * 1.8;
      if (e.x < e.r || e.x > w - e.r) e.vx *= -1;

      for (let b = bullets.length - 1; b >= 0; b--) {
        const bl = bullets[b];
        if (Math.hypot(bl.x - e.x, bl.y - e.y) < e.r + 8) {
          bullets.splice(b, 1);
          e.hp -= 1;
          burst(bl.x, bl.y, '#34d399', 6);
          if (e.hp <= 0) {
            score += 35;
            burst(e.x, e.y, '#fbbf24', 18);
            sfx(210, 0.14, 'sawtooth', 0.055);
            enemies.splice(i, 1);
            break;
          }
        }
      }
      if (!enemies[i]) continue;

      if (Math.hypot(ship.x - e.x, ship.y - e.y) < e.r + 18) {
        if (shieldTimer <= 0) {
          hull = Math.max(0, hull - 25);
          shake = 14;
          sfx(110, 0.25, 'square', 0.09);
        } else {
          score += 20;
        }
        burst(e.x, e.y, '#f43f5e', 20);
        enemies.splice(i, 1);
        if (hull <= 0) {
          endGame();
          return;
        }
        continue;
      }

      if (e.y > h + 40) enemies.splice(i, 1);
    }

    for (let i = particles.length - 1; i >= 0; i--) {
      const p = particles[i];
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.life -= dt;
      if (p.life <= 0) particles.splice(i, 1);
    }

    scEl.textContent = String(score);
    wvEl.textContent = String(wave);
    hlEl.textContent = String(hull);
  }

  function render() {
    ctx.save();
    if (shake > 0) ctx.translate((Math.random() - 0.5) * shake, (Math.random() - 0.5) * shake);

    const bg = ctx.createRadialGradient(w * 0.5, h * 0.35, 20, w * 0.5, h * 0.5, Math.max(w, h) * 0.8);
    bg.addColorStop(0, '#091f2a');
    bg.addColorStop(0.6, '#040c14');
    bg.addColorStop(1, '#02050a');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);

    stars.forEach((s) => {
      const sx = w * 0.5 + (s.x / s.z) * w * 0.35;
      const sy = h * 0.45 + (s.y / s.z) * h * 0.35;
      const sz = Math.max(0.8, (1 - s.z) * 3.2);
      ctx.fillStyle = 'rgba(203,213,225,' + (1 - s.z * 0.7).toFixed(2) + ')';
      ctx.fillRect(sx, sy, sz, sz);
    });

    bullets.forEach((b) => {
      ctx.save();
      ctx.shadowColor = '#34d399';
      ctx.shadowBlur = 12;
      ctx.fillStyle = '#6ee7b7';
      ctx.fillRect(b.x - 2, b.y - 12, 4, 16);
      ctx.restore();
    });

    enemies.forEach((e) => {
      ctx.save();
      ctx.translate(e.x, e.y);
      ctx.rotate(e.rot);
      const grad = ctx.createRadialGradient(-e.r * 0.3, -e.r * 0.3, 2, 0, 0, e.r);
      grad.addColorStop(0, '#fda4af');
      grad.addColorStop(0.5, '#e11d48');
      grad.addColorStop(1, '#4c0519');
      ctx.shadowColor = '#f43f5e';
      ctx.shadowBlur = 14;
      ctx.fillStyle = grad;
      ctx.beginPath();
      for (let k = 0; k < 7; k++) {
        const a = (k / 7) * Math.PI * 2;
        const rad = e.r * (k % 2 === 0 ? 1 : 0.76);
        if (k === 0) ctx.moveTo(Math.cos(a) * rad, Math.sin(a) * rad);
        else ctx.lineTo(Math.cos(a) * rad, Math.sin(a) * rad);
      }
      ctx.closePath();
      ctx.fill();
      ctx.restore();
    });

    // Player Starfighter + Thruster Glow
    ctx.save();
    ctx.translate(ship.x, ship.y);
    ctx.rotate(Math.max(-0.25, Math.min(0.25, ship.vx * 0.0005)));
    if (shieldTimer > 0) {
      ctx.strokeStyle = 'rgba(56,189,248,0.75)';
      ctx.lineWidth = 2.5;
      ctx.beginPath();
      ctx.arc(0, 0, 28, 0, Math.PI * 2);
      ctx.stroke();
    }
    const flame = ctx.createRadialGradient(0, 22, 2, 0, 22, 18);
    flame.addColorStop(0, '#fde68a');
    flame.addColorStop(1, 'rgba(16,185,129,0)');
    ctx.fillStyle = flame;
    ctx.beginPath();
    ctx.arc(0, 22, 16, 0, Math.PI * 2);
    ctx.fill();

    ctx.shadowColor = '#10b981';
    ctx.shadowBlur = 20;
    const hullGrad = ctx.createLinearGradient(0, -24, 0, 20);
    hullGrad.addColorStop(0, '#6ee7b7');
    hullGrad.addColorStop(1, '#047857');
    ctx.fillStyle = hullGrad;
    ctx.beginPath();
    ctx.moveTo(0, -24);
    ctx.lineTo(20, 14);
    ctx.lineTo(6, 10);
    ctx.lineTo(0, 18);
    ctx.lineTo(-6, 10);
    ctx.lineTo(-20, 14);
    ctx.closePath();
    ctx.fill();
    ctx.restore();

    particles.forEach((p) => {
      ctx.globalAlpha = Math.max(0, p.life / p.maxLife);
      ctx.fillStyle = p.color;
      ctx.beginPath();
      ctx.arc(p.x, p.y, p.r, 0, Math.PI * 2);
      ctx.fill();
    });
    ctx.globalAlpha = 1;
    ctx.restore();
  }

  function loop(now) {
    const dt = Math.min(0.05, (now - lastTs) / 1000);
    lastTs = now;
    update(dt);
    render();
    requestAnimationFrame(loop);
  }
  requestAnimationFrame(loop);
})();
</script>
</body>
</html>`;
}
