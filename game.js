"use strict";
// DOOMSDAY DRIFT — a neon asteroid shooter.
// TypeScript source; compiled to game.js by tsc (see ../tsconfig.json).
(() => {
    // ---------- DOM ----------
    const canvas = document.getElementById('game');
    const ctx = canvas.getContext('2d');
    const hudScore = document.getElementById('score');
    const hudBest = document.getElementById('best');
    const hudWave = document.getElementById('wave');
    const hudLives = document.getElementById('lives');
    const overlay = document.getElementById('overlay');
    const muteBtn = document.getElementById('mute');
    const warpBtn = document.getElementById('warp');
    // ---------- constants ----------
    const TAU = Math.PI * 2;
    const SHIP_R = 12;
    const SIZE_R = { big: 38, med: 22, small: 12 };
    // ---------- canvas sizing ----------
    let W = window.innerWidth;
    let H = window.innerHeight;
    let DPR = 1;
    function resize() {
        DPR = Math.min(window.devicePixelRatio || 1, 2);
        W = window.innerWidth;
        H = window.innerHeight;
        canvas.width = Math.round(W * DPR);
        canvas.height = Math.round(H * DPR);
        ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    }
    window.addEventListener('resize', resize);
    resize();
    const rand = (a, b) => a + Math.random() * (b - a);
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    // ---------- audio (procedural WebAudio, no assets) ----------
    let actx = null;
    let master = null;
    let thrustGain = null;
    let muted = false;
    function audio() {
        if (!actx) {
            actx = new AudioContext();
            master = actx.createGain();
            master.gain.value = muted ? 0 : 0.5;
            master.connect(actx.destination);
        }
        if (actx.state === 'suspended')
            void actx.resume();
        return actx;
    }
    function sfxLaser() {
        const ac = audio();
        if (muted || !master)
            return;
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'square';
        o.frequency.setValueAtTime(880, ac.currentTime);
        o.frequency.exponentialRampToValueAtTime(180, ac.currentTime + 0.12);
        g.gain.setValueAtTime(0.14, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.12);
        o.connect(g);
        g.connect(master);
        o.start();
        o.stop(ac.currentTime + 0.14);
    }
    function sfxBoom(size) {
        const ac = audio();
        if (muted || !master)
            return;
        const dur = 0.25 + size * 0.15;
        const len = Math.floor(ac.sampleRate * dur);
        const buf = ac.createBuffer(1, len, ac.sampleRate);
        const d = buf.getChannelData(0);
        for (let i = 0; i < len; i++)
            d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 2);
        const src = ac.createBufferSource();
        src.buffer = buf;
        const f = ac.createBiquadFilter();
        f.type = 'lowpass';
        f.frequency.setValueAtTime(1400 - size * 250, ac.currentTime);
        f.frequency.exponentialRampToValueAtTime(70, ac.currentTime + dur);
        const g = ac.createGain();
        g.gain.value = 0.35 + size * 0.12;
        src.connect(f);
        f.connect(g);
        g.connect(master);
        src.start();
    }
    function sfxWarp() {
        const ac = audio();
        if (muted || !master)
            return;
        const o = ac.createOscillator();
        const g = ac.createGain();
        o.type = 'sine';
        o.frequency.setValueAtTime(220, ac.currentTime);
        o.frequency.exponentialRampToValueAtTime(1400, ac.currentTime + 0.3);
        g.gain.setValueAtTime(0.2, ac.currentTime);
        g.gain.exponentialRampToValueAtTime(0.001, ac.currentTime + 0.35);
        o.connect(g);
        g.connect(master);
        o.start();
        o.stop(ac.currentTime + 0.4);
    }
    function sfxWave() {
        const ac = audio();
        if (muted || !master)
            return;
        const notes = [523.25, 659.25, 783.99, 1046.5];
        notes.forEach((freq, i) => {
            const o = ac.createOscillator();
            const g = ac.createGain();
            o.type = 'triangle';
            o.frequency.value = freq;
            const t = ac.currentTime + i * 0.09;
            g.gain.setValueAtTime(0.0001, t);
            g.gain.exponentialRampToValueAtTime(0.16, t + 0.02);
            g.gain.exponentialRampToValueAtTime(0.0001, t + 0.24);
            o.connect(g);
            g.connect(master);
            o.start(t);
            o.stop(t + 0.3);
        });
    }
    function setThrust(on) {
        if (!actx || !master)
            return;
        if (!thrustGain) {
            const len = actx.sampleRate;
            const buf = actx.createBuffer(1, len, actx.sampleRate);
            const d = buf.getChannelData(0);
            for (let i = 0; i < len; i++)
                d[i] = Math.random() * 2 - 1;
            const src = actx.createBufferSource();
            src.buffer = buf;
            src.loop = true;
            const f = actx.createBiquadFilter();
            f.type = 'lowpass';
            f.frequency.value = 320;
            thrustGain = actx.createGain();
            thrustGain.gain.value = 0;
            src.connect(f);
            f.connect(thrustGain);
            thrustGain.connect(master);
            src.start();
        }
        const t = actx.currentTime;
        thrustGain.gain.cancelScheduledValues(t);
        thrustGain.gain.setTargetAtTime(on ? 0.2 : 0, t, 0.05);
    }
    function toggleMute() {
        muted = !muted;
        if (master)
            master.gain.value = muted ? 0 : 0.5;
        muteBtn.textContent = muted ? 'SND OFF' : 'SND ON';
    }
    let state = 'menu';
    let paused = false;
    let score = 0;
    let best = Number(localStorage.getItem('dd-best') || 0);
    let lives = 3;
    let wave = 0;
    let waveTimer = 0;
    let saucerTimer = 0;
    let shake = 0;
    let extraGiven = 0;
    let gameoverAt = 0;
    let respawnTimer = 0;
    let bullets = [];
    let asteroids = [];
    let particles = [];
    let floaters = [];
    let saucers = [];
    let stars = [];
    const ship = {
        x: 0, y: 0, vx: 0, vy: 0, a: 0,
        alive: true, invuln: 0, fireCd: 0, warpCd: 0, thrusting: false,
    };
    const keys = new Set();
    let touching = false;
    let tx = 0;
    let ty = 0;
    function makeStars() {
        stars = [];
        for (let i = 0; i < 150; i++) {
            stars.push({ x: rand(0, W), y: rand(0, H), z: rand(0.25, 1) });
        }
    }
    makeStars();
    // ---------- overlays ----------
    function menuHtml() {
        return `
      <h1>DOOMSDAY<span>DRIFT</span></h1>
      <p class="tag">// asteroid sector 7 — clear the belt, survive the drift</p>
      <div class="controls">
        <p><b>DESKTOP</b> &nbsp;←→ rotate · ↑ thrust · SPACE fire · SHIFT warp · P pause · M mute</p>
        <p><b>MOBILE</b> &nbsp;drag anywhere to fly · auto-fire · WARP button</p>
      </div>
      <p class="prompt">PRESS SPACE OR TAP TO LAUNCH</p>
      <p class="foot">BEST ${best} &nbsp;·&nbsp; a bilbodev.net game</p>`;
    }
    function overHtml() {
        const isNew = score > 0 && score >= best;
        return `
      <h1 class="lost">SIGNAL LOST</h1>
      <p class="tag">// the belt claims another ship</p>
      <p class="score-line">SCORE ${score}${isNew ? ' — NEW BEST' : ''} &nbsp;·&nbsp; BEST ${best}</p>
      <p class="prompt">PRESS SPACE OR TAP TO RETRY</p>`;
    }
    function pauseHtml() {
        return `<h1 class="paused">PAUSED</h1><p class="prompt">PRESS P OR TAP TO RESUME</p>`;
    }
    function showOverlay(html) {
        overlay.innerHTML = html;
        overlay.classList.remove('hidden');
    }
    function hideOverlay() {
        overlay.classList.add('hidden');
    }
    // ---------- flow ----------
    function start() {
        audio();
        bullets = [];
        asteroids = [];
        particles = [];
        floaters = [];
        saucers = [];
        score = 0;
        lives = 3;
        wave = 0;
        waveTimer = 0;
        saucerTimer = 0;
        shake = 0;
        extraGiven = 0;
        respawnTimer = 0;
        ship.x = W / 2;
        ship.y = H / 2;
        ship.vx = 0;
        ship.vy = 0;
        ship.a = -Math.PI / 2;
        ship.alive = true;
        ship.invuln = 2;
        ship.fireCd = 0;
        ship.warpCd = 0;
        spawnWave();
        state = 'playing';
        paused = false;
        hideOverlay();
    }
    function gameOver() {
        state = 'gameover';
        gameoverAt = Date.now();
        if (score > best) {
            best = score;
            localStorage.setItem('dd-best', String(best));
        }
        setThrust(false);
        showOverlay(overHtml());
    }
    function togglePause() {
        if (state !== 'playing')
            return;
        paused = !paused;
        setThrust(false);
        if (paused)
            showOverlay(pauseHtml());
        else
            hideOverlay();
    }
    // ---------- spawning ----------
    function spawnWave() {
        wave++;
        const n = Math.min(3 + wave, 12);
        for (let i = 0; i < n; i++)
            spawnAsteroid('big');
        floaters.push({ x: W / 2, y: H / 2 - 90, text: 'WAVE ' + wave, life: 2.2, big: true });
        sfxWave();
        saucerTimer = wave >= 2 ? rand(5, 10) : 0;
    }
    function spawnAsteroid(size, x, y) {
        let px = x;
        let py = y;
        if (px === undefined || py === undefined) {
            const edge = Math.floor(rand(0, 4));
            if (edge === 0) {
                px = rand(0, W);
                py = -50;
            }
            else if (edge === 1) {
                px = W + 50;
                py = rand(0, H);
            }
            else if (edge === 2) {
                px = rand(0, W);
                py = H + 50;
            }
            else {
                px = -50;
                py = rand(0, H);
            }
        }
        const base = rand(40, 80) + wave * 6;
        const speed = base + (size === 'med' ? 45 : size === 'small' ? 75 : 0);
        const ang = rand(0, TAU);
        const n = 9 + Math.floor(rand(0, 4));
        const verts = [];
        for (let i = 0; i < n; i++)
            verts.push(rand(0.72, 1.18));
        asteroids.push({
            x: px, y: py,
            vx: Math.cos(ang) * speed, vy: Math.sin(ang) * speed,
            size, rot: rand(0, TAU), vr: rand(-1, 1), verts,
        });
    }
    function spawnSaucer() {
        const small = wave >= 3 && Math.random() < 0.35;
        const fromLeft = Math.random() < 0.5;
        saucers.push({
            x: fromLeft ? -60 : W + 60,
            y: rand(H * 0.15, H * 0.85),
            vx: (fromLeft ? 1 : -1) * (small ? 150 : 90),
            vy: 0,
            cd: rand(0.5, 1.2),
            small,
            life: 16,
        });
    }
    // ---------- effects ----------
    function burst(x, y, n, hue) {
        for (let i = 0; i < n; i++) {
            const ang = rand(0, TAU);
            const sp = rand(40, 260);
            particles.push({
                x, y,
                vx: Math.cos(ang) * sp, vy: Math.sin(ang) * sp,
                life: rand(0.35, 0.9), max: 0.9,
                hue: hue + rand(-30, 30),
                ring: false, r: 0, vr: 0,
            });
        }
        particles.push({ x, y, vx: 0, vy: 0, life: 0.45, max: 0.45, hue, ring: true, r: 4, vr: 240 });
    }
    function addScore(pts, x, y) {
        score += pts;
        floaters.push({ x, y, text: '+' + pts, life: 0.9, big: false });
        while (score >= (extraGiven + 1) * 10000) {
            extraGiven++;
            lives++;
            floaters.push({ x: ship.x, y: ship.y - 30, text: 'EXTRA LIFE', life: 1.4, big: false });
        }
    }
    function wrap(o) {
        const m = 50;
        if (o.x < -m)
            o.x = W + m;
        if (o.x > W + m)
            o.x = -m;
        if (o.y < -m)
            o.y = H + m;
        if (o.y > H + m)
            o.y = -m;
    }
    function hitShip() {
        if (!ship.alive || ship.invuln > 0)
            return;
        lives--;
        burst(ship.x, ship.y, 42, 25);
        sfxBoom(3);
        shake += 14;
        ship.alive = false;
        ship.thrusting = false;
        setThrust(false);
        if (lives <= 0) {
            gameOver();
        }
        else {
            respawnTimer = 1.4;
        }
    }
    // ---------- actions ----------
    function fire() {
        ship.fireCd = 0.16;
        bullets.push({
            x: ship.x + Math.cos(ship.a) * SHIP_R,
            y: ship.y + Math.sin(ship.a) * SHIP_R,
            vx: Math.cos(ship.a) * 560 + ship.vx * 0.25,
            vy: Math.sin(ship.a) * 560 + ship.vy * 0.25,
            life: 1.1,
            foe: false,
        });
        sfxLaser();
    }
    function warp() {
        if (state !== 'playing' || paused || !ship.alive || ship.warpCd > 0)
            return;
        ship.warpCd = 4;
        burst(ship.x, ship.y, 22, 190);
        ship.x = rand(60, W - 60);
        ship.y = rand(60, H - 60);
        ship.vx = 0;
        ship.vy = 0;
        ship.invuln = Math.max(ship.invuln, 1.5);
        burst(ship.x, ship.y, 22, 190);
        sfxWarp();
    }
    // ---------- update ----------
    function driftStars(dt) {
        for (const s of stars) {
            s.x -= (6 + s.z * 26) * dt;
            if (s.x < 0) {
                s.x = W;
                s.y = rand(0, H);
            }
        }
    }
    function updateFx(dt) {
        for (let i = particles.length - 1; i >= 0; i--) {
            const p = particles[i];
            p.x += p.vx * dt;
            p.y += p.vy * dt;
            p.vx *= Math.exp(-1.5 * dt);
            p.vy *= Math.exp(-1.5 * dt);
            if (p.ring)
                p.r += p.vr * dt;
            p.life -= dt;
            if (p.life <= 0)
                particles.splice(i, 1);
        }
        for (let i = floaters.length - 1; i >= 0; i--) {
            const f = floaters[i];
            f.y -= 26 * dt;
            f.life -= dt;
            if (f.life <= 0)
                floaters.splice(i, 1);
        }
        shake = Math.max(0, shake - shake * 6 * dt - 2 * dt);
    }
    function update(dt) {
        // --- ship control ---
        if (ship.alive) {
            let rot = 0;
            if (keys.has('ArrowLeft') || keys.has('KeyA'))
                rot -= 1;
            if (keys.has('ArrowRight') || keys.has('KeyD'))
                rot += 1;
            let thrust = keys.has('ArrowUp') || keys.has('KeyW');
            if (touching) {
                const target = Math.atan2(ty - ship.y, tx - ship.x);
                let diff = ((target - ship.a + Math.PI) % TAU + TAU) % TAU - Math.PI;
                ship.a += clamp(diff, -4 * dt, 4 * dt);
                thrust = true;
            }
            else {
                ship.a += rot * 3.6 * dt;
            }
            ship.thrusting = thrust;
            setThrust(thrust);
            if (thrust) {
                ship.vx += Math.cos(ship.a) * 300 * dt;
                ship.vy += Math.sin(ship.a) * 300 * dt;
                // exhaust particles
                for (let i = 0; i < 2; i++) {
                    const back = ship.a + Math.PI + rand(-0.4, 0.4);
                    particles.push({
                        x: ship.x + Math.cos(ship.a + Math.PI) * SHIP_R,
                        y: ship.y + Math.sin(ship.a + Math.PI) * SHIP_R,
                        vx: Math.cos(back) * rand(60, 140) + ship.vx * 0.4,
                        vy: Math.sin(back) * rand(60, 140) + ship.vy * 0.4,
                        life: rand(0.2, 0.45), max: 0.45,
                        hue: rand(15, 45), ring: false, r: 0, vr: 0,
                    });
                }
            }
            const drag = Math.exp(-0.7 * dt);
            ship.vx *= drag;
            ship.vy *= drag;
            const sp = Math.hypot(ship.vx, ship.vy);
            if (sp > 420) {
                ship.vx *= 420 / sp;
                ship.vy *= 420 / sp;
            }
            ship.x += ship.vx * dt;
            ship.y += ship.vy * dt;
            wrap(ship);
            ship.invuln -= dt;
            ship.fireCd -= dt;
            ship.warpCd -= dt;
            if ((keys.has('Space') || touching) && ship.fireCd <= 0)
                fire();
        }
        else if (respawnTimer > 0) {
            respawnTimer -= dt;
            if (respawnTimer <= 0) {
                ship.x = W / 2;
                ship.y = H / 2;
                ship.vx = 0;
                ship.vy = 0;
                ship.alive = true;
                ship.invuln = 2.5;
            }
        }
        // --- bullets ---
        for (let i = bullets.length - 1; i >= 0; i--) {
            const b = bullets[i];
            b.x += b.vx * dt;
            b.y += b.vy * dt;
            b.life -= dt;
            if (b.life <= 0 || b.x < -60 || b.x > W + 60 || b.y < -60 || b.y > H + 60) {
                bullets.splice(i, 1);
            }
        }
        // --- asteroids ---
        for (const a of asteroids) {
            a.x += a.vx * dt;
            a.y += a.vy * dt;
            a.rot += a.vr * dt;
            wrap(a);
        }
        // --- saucers ---
        if (saucerTimer > 0) {
            saucerTimer -= dt;
            if (saucerTimer <= 0) {
                if (saucers.length < 2)
                    spawnSaucer();
                saucerTimer = wave >= 4 ? rand(7, 13) : rand(9, 16);
            }
        }
        for (let i = saucers.length - 1; i >= 0; i--) {
            const s = saucers[i];
            s.life -= dt;
            s.x += s.vx * dt;
            s.vy = Math.sin(s.life * 2.2) * 45;
            s.y += s.vy * dt;
            s.cd -= dt;
            if (s.cd <= 0 && ship.alive) {
                s.cd = s.small ? rand(0.9, 1.6) : rand(1.3, 2.2);
                const spread = s.small ? 0.12 : 0.3;
                const ang = Math.atan2(ship.y - s.y, ship.x - s.x) + rand(-spread, spread);
                bullets.push({
                    x: s.x, y: s.y,
                    vx: Math.cos(ang) * 320, vy: Math.sin(ang) * 320,
                    life: 2.2, foe: true,
                });
            }
            if (s.life <= 0 || s.x < -80 || s.x > W + 80)
                saucers.splice(i, 1);
        }
        // --- collisions: player bullets vs asteroids ---
        for (let bi = bullets.length - 1; bi >= 0; bi--) {
            const b = bullets[bi];
            if (b.foe)
                continue;
            for (let ai = asteroids.length - 1; ai >= 0; ai--) {
                const a = asteroids[ai];
                const r = SIZE_R[a.size];
                if ((b.x - a.x) * (b.x - a.x) + (b.y - a.y) * (b.y - a.y) < r * r) {
                    bullets.splice(bi, 1);
                    asteroids.splice(ai, 1);
                    const pts = a.size === 'big' ? 20 : a.size === 'med' ? 50 : 100;
                    addScore(pts, a.x, a.y);
                    burst(a.x, a.y, a.size === 'big' ? 26 : a.size === 'med' ? 18 : 12, 210);
                    sfxBoom(a.size === 'big' ? 3 : a.size === 'med' ? 2 : 1);
                    shake += a.size === 'big' ? 7 : a.size === 'med' ? 4 : 2;
                    if (a.size !== 'small') {
                        const child = a.size === 'big' ? 'med' : 'small';
                        spawnAsteroid(child, a.x + rand(-8, 8), a.y + rand(-8, 8));
                        spawnAsteroid(child, a.x + rand(-8, 8), a.y + rand(-8, 8));
                    }
                    break;
                }
            }
        }
        // --- collisions: player bullets vs saucers ---
        for (let bi = bullets.length - 1; bi >= 0; bi--) {
            const b = bullets[bi];
            if (b.foe)
                continue;
            for (let si = saucers.length - 1; si >= 0; si--) {
                const s = saucers[si];
                const r = s.small ? 13 : 18;
                if ((b.x - s.x) * (b.x - s.x) + (b.y - s.y) * (b.y - s.y) < r * r) {
                    bullets.splice(bi, 1);
                    saucers.splice(si, 1);
                    addScore(s.small ? 500 : 200, s.x, s.y);
                    burst(s.x, s.y, 30, 320);
                    sfxBoom(3);
                    shake += 8;
                    break;
                }
            }
        }
        // --- collisions: ship vs asteroids ---
        if (ship.alive && ship.invuln <= 0) {
            for (const a of asteroids) {
                const r = SIZE_R[a.size];
                const dx = ship.x - a.x;
                const dy = ship.y - a.y;
                if (dx * dx + dy * dy < (r + SHIP_R * 0.7) * (r + SHIP_R * 0.7)) {
                    hitShip();
                    break;
                }
            }
        }
        // --- collisions: ship vs saucers / foe bullets ---
        if (ship.alive && ship.invuln <= 0) {
            for (let si = saucers.length - 1; si >= 0; si--) {
                const s = saucers[si];
                const r = s.small ? 13 : 18;
                const dx = ship.x - s.x;
                const dy = ship.y - s.y;
                if (dx * dx + dy * dy < (r + SHIP_R * 0.7) * (r + SHIP_R * 0.7)) {
                    saucers.splice(si, 1);
                    burst(s.x, s.y, 26, 320);
                    sfxBoom(2);
                    hitShip();
                    break;
                }
            }
        }
        if (ship.alive && ship.invuln <= 0) {
            for (let bi = bullets.length - 1; bi >= 0; bi--) {
                const b = bullets[bi];
                if (!b.foe)
                    continue;
                const dx = ship.x - b.x;
                const dy = ship.y - b.y;
                if (dx * dx + dy * dy < SHIP_R * SHIP_R) {
                    bullets.splice(bi, 1);
                    hitShip();
                    break;
                }
            }
        }
        // --- wave progression ---
        if (asteroids.length === 0) {
            if (waveTimer <= 0)
                waveTimer = 2;
            waveTimer -= dt;
            if (waveTimer <= 0)
                spawnWave();
        }
    }
    // ---------- render ----------
    function drawShip() {
        if (!ship.alive)
            return;
        if (ship.invuln > 0 && Math.floor(ship.invuln * 10) % 2 === 0)
            return;
        ctx.save();
        ctx.translate(ship.x, ship.y);
        ctx.rotate(ship.a);
        ctx.strokeStyle = '#7dfcff';
        ctx.shadowColor = '#38d6ff';
        ctx.shadowBlur = 14;
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(SHIP_R, 0);
        ctx.lineTo(-SHIP_R * 0.8, SHIP_R * 0.7);
        ctx.lineTo(-SHIP_R * 0.45, 0);
        ctx.lineTo(-SHIP_R * 0.8, -SHIP_R * 0.7);
        ctx.closePath();
        ctx.stroke();
        if (ship.thrusting) {
            ctx.strokeStyle = '#ffb454';
            ctx.shadowColor = '#ff8a3c';
            ctx.beginPath();
            ctx.moveTo(-SHIP_R * 0.55, SHIP_R * 0.32);
            ctx.lineTo(-SHIP_R * (1.3 + Math.random() * 0.7), 0);
            ctx.lineTo(-SHIP_R * 0.55, -SHIP_R * 0.32);
            ctx.stroke();
        }
        ctx.restore();
    }
    function render() {
        // motion-trail fade
        ctx.fillStyle = 'rgba(4, 7, 14, 0.35)';
        ctx.fillRect(0, 0, W, H);
        // starfield
        for (const s of stars) {
            ctx.fillStyle = `rgba(170, 195, 255, ${0.2 + s.z * 0.5})`;
            const sz = s.z * 2;
            ctx.fillRect(s.x, s.y, sz, sz);
        }
        ctx.save();
        if (shake > 0.1)
            ctx.translate(rand(-shake, shake), rand(-shake, shake));
        // particles (additive)
        ctx.globalCompositeOperation = 'lighter';
        for (const p of particles) {
            const t = p.life / p.max;
            if (p.ring) {
                ctx.strokeStyle = `hsla(${p.hue}, 100%, 70%, ${t * 0.7})`;
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.arc(p.x, p.y, p.r, 0, TAU);
                ctx.stroke();
            }
            else {
                ctx.fillStyle = `hsla(${p.hue}, 100%, 65%, ${t})`;
                ctx.fillRect(p.x - 1.5, p.y - 1.5, 3, 3);
            }
        }
        ctx.globalCompositeOperation = 'source-over';
        // asteroids
        ctx.strokeStyle = '#9fb6ff';
        ctx.shadowColor = '#5f7dff';
        ctx.shadowBlur = 10;
        ctx.lineWidth = 2;
        for (const a of asteroids) {
            const r = SIZE_R[a.size];
            ctx.save();
            ctx.translate(a.x, a.y);
            ctx.rotate(a.rot);
            ctx.beginPath();
            for (let i = 0; i < a.verts.length; i++) {
                const ang = (i / a.verts.length) * TAU;
                const rr = r * a.verts[i];
                if (i === 0)
                    ctx.moveTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
                else
                    ctx.lineTo(Math.cos(ang) * rr, Math.sin(ang) * rr);
            }
            ctx.closePath();
            ctx.stroke();
        }
        ctx.shadowBlur = 0;
        // saucers
        for (const s of saucers) {
            const r = s.small ? 13 : 18;
            ctx.strokeStyle = '#ff6ad5';
            ctx.shadowColor = '#ff2fb2';
            ctx.shadowBlur = 12;
            ctx.lineWidth = 2;
            ctx.beginPath();
            ctx.ellipse(s.x, s.y, r, r * 0.45, 0, 0, TAU);
            ctx.stroke();
            ctx.beginPath();
            ctx.ellipse(s.x, s.y - r * 0.3, r * 0.5, r * 0.4, 0, Math.PI, TAU);
            ctx.stroke();
            ctx.shadowBlur = 0;
        }
        drawShip();
        // bullets (additive glow)
        ctx.globalCompositeOperation = 'lighter';
        for (const b of bullets) {
            ctx.strokeStyle = b.foe ? '#ff6ad5' : '#7dfcff';
            ctx.shadowColor = b.foe ? '#ff2fb2' : '#38d6ff';
            ctx.shadowBlur = 8;
            ctx.lineWidth = 2.5;
            ctx.beginPath();
            ctx.moveTo(b.x, b.y);
            ctx.lineTo(b.x - b.vx * 0.02, b.y - b.vy * 0.02);
            ctx.stroke();
        }
        ctx.shadowBlur = 0;
        ctx.globalCompositeOperation = 'source-over';
        // floaters
        for (const f of floaters) {
            const t = clamp(f.life, 0, 1);
            ctx.textAlign = 'center';
            if (f.big) {
                ctx.font = '700 44px "JetBrains Mono", monospace';
                ctx.fillStyle = `rgba(125, 252, 255, ${t})`;
                ctx.shadowColor = '#38d6ff';
                ctx.shadowBlur = 18;
            }
            else {
                ctx.font = '700 15px "JetBrains Mono", monospace';
                ctx.fillStyle = `rgba(255, 210, 122, ${t})`;
                ctx.shadowBlur = 0;
            }
            ctx.fillText(f.text, f.x, f.y);
            ctx.shadowBlur = 0;
        }
        ctx.restore();
    }
    function updateHud() {
        hudScore.textContent = String(score);
        hudBest.textContent = String(best);
        hudWave.textContent = String(wave);
        hudLives.textContent = lives > 0 ? '▲'.repeat(Math.min(lives, 9)) : '';
    }
    // ---------- main loop ----------
    let last = performance.now();
    function frame(now) {
        const dt = Math.min((now - last) / 1000, 0.05);
        last = now;
        if (!paused) {
            driftStars(dt);
            if (state === 'playing')
                update(dt);
            updateFx(dt);
        }
        render();
        updateHud();
        requestAnimationFrame(frame);
    }
    requestAnimationFrame(frame);
    // ---------- input ----------
    window.addEventListener('keydown', (e) => {
        keys.add(e.code);
        if (['Space', 'ArrowUp', 'ArrowDown', 'ArrowLeft', 'ArrowRight'].includes(e.code))
            e.preventDefault();
        if (e.repeat)
            return;
        if (e.code === 'Space' || e.code === 'Enter') {
            if (state !== 'playing')
                start();
            else if (paused)
                togglePause();
        }
        if (e.code === 'KeyP')
            togglePause();
        if (e.code === 'KeyM')
            toggleMute();
        if (e.code === 'ShiftLeft' || e.code === 'ShiftRight')
            warp();
    });
    window.addEventListener('keyup', (e) => {
        keys.delete(e.code);
    });
    function isUiTarget(t) {
        return t instanceof HTMLElement && !!t.closest('button');
    }
    window.addEventListener('touchstart', (e) => {
        if (isUiTarget(e.target))
            return;
        e.preventDefault();
        audio();
        const t = e.changedTouches[0];
        if (state !== 'playing') {
            if (state === 'gameover' && Date.now() - gameoverAt < 700)
                return;
            if (paused)
                togglePause();
            else
                start();
            return;
        }
        if (paused) {
            togglePause();
            return;
        }
        touching = true;
        tx = t.clientX;
        ty = t.clientY;
    }, { passive: false });
    window.addEventListener('touchmove', (e) => {
        if (!touching)
            return;
        e.preventDefault();
        const t = e.changedTouches[0];
        tx = t.clientX;
        ty = t.clientY;
    }, { passive: false });
    window.addEventListener('touchend', (e) => {
        if (isUiTarget(e.target))
            return;
        e.preventDefault();
        touching = false;
        setThrust(false);
    }, { passive: false });
    muteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        audio();
        toggleMute();
    });
    warpBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        warp();
    });
    // show warp button only on touch devices
    if (window.matchMedia('(pointer: coarse)').matches) {
        warpBtn.classList.add('shown');
    }
    // pause when the tab goes away
    document.addEventListener('visibilitychange', () => {
        if (document.hidden && state === 'playing' && !paused)
            togglePause();
    });
    // ---------- boot ----------
    hudBest.textContent = String(best);
    showOverlay(menuHtml());
})();
