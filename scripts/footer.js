/* ─────────────────────────────────────────────────────────────
   SONARIS — footer.js
   The ASCII fire in the footer stage, plus the two small controls
   in the build bar.

   A heat field on a character grid. The bottom row is an ember bed,
   each row above it advects from the row below with a little sideways
   wind, and cools on the way up. Character and alpha are picked by
   heat band, so the flame is made of glyphs, not pixels.

     <canvas data-ftr-fire>          the flame
     <button data-ftr-pause>         pauses it
     <time data-ftr-clock>           local clock
     <button data-ftr-top>           back to top

   Motion: html[data-motion="reduced"] freezes it on a still frame.
   Colour: reads the canvas's own `color`, so it is ink on paper and
   follows the token that set it.
   ───────────────────────────────────────────────────────────── */

(() => {
  const canvas = document.querySelector('[data-ftr-fire]');
  const stage = canvas ? canvas.parentElement : null;
  if (!canvas || !stage) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const brand = (canvas.dataset.brand || 'SONARIS')
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, '')
    .split('');
  const GLYPHS = brand.length ? brand : ['S'];

  const SPARK = ['.', '.', ':', '.'];
  const WISP = ['.', ':', '/', '\\', '-', ':'];
  const EDGE = ['/', '\\', '+', '*', '=', ':', '/', '\\'];

  const INTENSITY = 0.68;
  const SPEED = 1;
  const FIXED_STEP = 1 / 28;

  let paused = false;
  let ink = '#121212';

  let cols = 0;
  let rows = 0;
  let cellW = 7;
  let cellH = 10.8;
  let heat = new Float32Array(0);
  let nextHeat = new Float32Array(0);
  let ready = false;

  let rafId = 0;
  let lastTs = 0;
  let accumulator = 0;
  let tick = 0;
  let clockT = 0;
  let rise = 0.14;

  const ptr = { x: -1, y: -1, on: false };

  function reducedMotion() {
    return (
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'reduced'
    );
  }

  /* deterministic value noise: same cell, same tick, same number */
  function hash(x, y, seed) {
    let h = (x * 374761393 + y * 668265263 + seed * 1442695041) | 0;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967296;
  }

  function readInk() {
    const c = getComputedStyle(canvas).color;
    if (c) ink = c;
  }

  function resize() {
    const rect = stage.getBoundingClientRect();
    if (rect.width < 2 || rect.height < 2) return;

    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(rect.width * dpr));
    canvas.height = Math.max(1, Math.round(rect.height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const small = rect.width < 520;
    cellW = small ? 6.2 : 7;
    cellH = small ? 9.6 : 10.8;

    const nextCols = Math.max(24, Math.ceil(rect.width / cellW));
    const nextRows = Math.max(12, Math.ceil(rect.height / cellH));
    if (nextCols !== cols || nextRows !== rows) {
      cols = nextCols;
      rows = nextRows;
      heat = new Float32Array(cols * rows);
      nextHeat = new Float32Array(cols * rows);
    }
    ready = true;

    if (reducedMotion()) still();
  }

  /* ── one simulation step ─────────────────────────────────── */
  function step(dt) {
    if (!ready || cols === 0 || rows === 0) return;

    tick += 1;
    clockT += dt;
    rise = Math.min(1, rise + dt * 0.85);
    const eased = 1 - Math.pow(1 - rise, 3);

    const reach = Math.max(6, rows * (0.34 + INTENSITY * 0.56) * eased);
    const cooling = 1.06 / reach;

    const pCol = ptr.on ? Math.floor(ptr.x * cols) : -1;
    const pRow = ptr.on ? Math.floor(ptr.y * rows) : -1;

    /* ember bed: three drifting plumes plus per-cell flicker */
    for (let c = 0; c < cols; c++) {
      const nx = c / Math.max(1, cols - 1);
      const plume =
        0.54 +
        0.22 * Math.sin(nx * 13 + clockT * 1.4) +
        0.15 * Math.cos(nx * 27 - clockT * 2 + 0.7) +
        0.1 * Math.sin(nx * 44 + clockT * 3.1);

      const bed = Math.min(
        1,
        Math.max(0.26, (plume * 0.82 + hash(c, tick, 13) * 0.4) * eased)
      );

      heat[(rows - 1) * cols + c] = bed;
      if (rows > 2) {
        const i2 = (rows - 2) * cols + c;
        heat[i2] = Math.max(heat[i2] * 0.45, bed * (0.8 + hash(c, tick, 29) * 0.25));
      }
    }

    /* the pointer stokes the flame where it hovers */
    if (pCol >= 0 && pRow >= 0) {
      const r = Math.max(3, Math.floor(cols * 0.055));
      for (let dy = -r; dy <= r; dy++) {
        const rr = pRow + dy;
        if (rr < 1 || rr >= rows) continue;
        for (let dx = -r; dx <= r; dx++) {
          const cc = pCol + dx;
          if (cc < 0 || cc >= cols) continue;
          const d2 = dx * dx + dy * dy;
          if (d2 > r * r) continue;
          const idx = rr * cols + cc;
          heat[idx] = Math.min(1, Math.max(heat[idx], (1 - d2 / (r * r)) * 0.62));
        }
      }
    }

    /* advect upward with sideways wind and cooling pockets */
    for (let row = 0; row < rows - 1; row++) {
      const heightRatio = (rows - 1 - row) / Math.max(1, rows - 1);
      for (let c = 0; c < cols; c++) {
        const wind = hash(c, row, tick * 3 + 7);
        const decay = hash(c, row, tick * 5 + 19);

        const breeze = Math.sin(clockT * 1.15 + row * 0.14) * 0.2;
        let src = c;
        if (wind + breeze < 0.31) src = c - 1;
        else if (wind + breeze > 0.69) src = c + 1;
        if (src < 0) src = 0;
        else if (src >= cols) src = cols - 1;

        const below = heat[(row + 1) * cols + src];
        const centre = heat[(row + 1) * cols + c];
        const below2 = row + 2 < rows ? heat[(row + 2) * cols + c] : centre;

        const advected = below * 0.62 + centre * 0.24 + below2 * 0.14;
        const eddy =
          Math.sin(c * 0.28 + clockT * 1.7) * Math.cos(row * 0.24 - clockT * 2.5);

        const cool =
          cooling *
          (0.45 + decay * 1.2 + (eddy > 0.35 ? 0.5 : 0)) *
          (1 + heightRatio * 0.42);

        const v = advected - cool;
        nextHeat[row * cols + c] = v > 0.015 ? v : 0;
      }
    }

    for (let c = 0; c < cols; c++) {
      nextHeat[(rows - 1) * cols + c] = heat[(rows - 1) * cols + c];
    }
    const swap = heat;
    heat = nextHeat;
    nextHeat = swap;
  }

  /* ── draw the field ──────────────────────────────────────── */
  function render() {
    if (!ready) return;
    const w = cols * cellW;
    const h = rows * cellH;

    ctx.clearRect(0, 0, w, h);
    ctx.font =
      '500 ' + Math.round(cellH - 1.5) + 'px ' + getComputedStyle(canvas).fontFamily;
    ctx.textBaseline = 'top';
    ctx.fillStyle = ink;

    const glyphTick = Math.floor(tick / 2);

    for (let row = 0; row < rows; row++) {
      const py = row * cellH;
      const offset = row * cols;

      for (let c = 0; c < cols; c++) {
        const v = heat[offset + c];
        if (v < 0.065) continue;

        const pick = hash(c, row, glyphTick);
        let ch;
        let alpha;

        if (v < 0.15) {
          if (pick < 0.56) continue;
          ch = SPARK[Math.floor(pick * SPARK.length) % SPARK.length];
          alpha = 0.38 + v * 1.6;
        } else if (v < 0.3) {
          if (pick < 0.14) continue;
          ch = WISP[Math.floor(pick * WISP.length) % WISP.length];
          alpha = 0.48 + v * 1.05;
        } else if (v < 0.5) {
          ch = EDGE[Math.floor(pick * EDGE.length) % EDGE.length];
          alpha = 0.68 + v * 0.4;
        } else if (v < 0.76) {
          if (pick < 0.16) ch = pick < 0.08 ? '/' : '\\';
          else if (pick < 0.24) ch = '*';
          else ch = GLYPHS[Math.floor(hash(c, row, glyphTick + 97) * GLYPHS.length) % GLYPHS.length];
          alpha = 0.86;
        } else {
          ch = pick < 0.78
            ? '#'
            : GLYPHS[Math.floor(hash(c, row, glyphTick + 41) * GLYPHS.length) % GLYPHS.length];
          alpha = 0.96;
        }

        ctx.globalAlpha = Math.min(1, alpha);
        ctx.fillText(ch, c * cellW, py);
      }
    }
    ctx.globalAlpha = 1;
  }

  /* one settled frame, for reduced motion */
  function still() {
    rise = 1;
    for (let i = 0; i < 40; i++) step(FIXED_STEP);
    render();
  }

  function loop(ts) {
    const dt = Math.min((ts - lastTs) / 1000 || 0, 0.08);
    lastTs = ts;

    if (!paused) {
      accumulator += dt * SPEED;
      let steps = 0;
      while (accumulator >= FIXED_STEP && steps < 3) {
        step(FIXED_STEP);
        accumulator -= FIXED_STEP;
        steps += 1;
      }
      render();
    }

    rafId = requestAnimationFrame(loop);
  }

  function start() {
    cancelAnimationFrame(rafId);
    if (reducedMotion()) {
      still();
      return;
    }
    lastTs = performance.now();
    accumulator = 0;
    rafId = requestAnimationFrame(loop);
  }

  /* ── pointer stoking ─────────────────────────────────────── */
  canvas.addEventListener('pointermove', (e) => {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    ptr.x = (e.clientX - rect.left) / rect.width;
    ptr.y = (e.clientY - rect.top) / rect.height;
    ptr.on = true;
  });
  canvas.addEventListener('pointerleave', () => {
    ptr.on = false;
  });

  /* ── resize & colour ─────────────────────────────────────── */
  let resizeTimer = 0;
  const ro = new ResizeObserver(() => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => {
      resize();
      if (!reducedMotion() && paused) render();
    }, 60);
  });
  ro.observe(stage);

  readInk();
  resize();
  start();

  document.addEventListener('motionchange', start);
  window.addEventListener('pagehide', () => cancelAnimationFrame(rafId));

  const themeWatcher = new MutationObserver(() => {
    readInk();
    if (paused || reducedMotion()) render();
  });
  themeWatcher.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['class', 'data-theme'],
  });

  /* theme.js flips data-theme; the ink has to be read again */
  document.addEventListener('themechange', () => {
    readInk();
    if (paused || reducedMotion()) render();
  });

  /* ── pause control ───────────────────────────────────────── */
  const pauseBtn = document.querySelector('[data-ftr-pause]');
  if (pauseBtn) {
    pauseBtn.addEventListener('click', () => {
      paused = !paused;
      pauseBtn.textContent = paused ? 'пуск' : 'стоп';
      pauseBtn.setAttribute('aria-pressed', String(paused));
      const live = document.querySelector('[data-ftr-live]');
      if (live) live.textContent = paused ? 'ascii.idle' : 'ascii.live';
      if (paused) render();
    });
  }

  /* ── back to top ─────────────────────────────────────────── */
  const topBtn = document.querySelector('[data-ftr-top]');
  if (topBtn) {
    topBtn.addEventListener('click', () => {
      window.scrollTo({ top: 0, behavior: reducedMotion() ? 'auto' : 'smooth' });
    });
  }

  /* ── clock ───────────────────────────────────────────────── */
  const clockEl = document.querySelector('[data-ftr-clock]');
  if (clockEl) {
    const tickClock = () => {
      const now = new Date();
      const pad = (n) => String(n).padStart(2, '0');
      clockEl.textContent =
        pad(now.getHours()) + ':' + pad(now.getMinutes()) + ':' + pad(now.getSeconds());
    };
    tickClock();
    setInterval(tickClock, 1000);
  }
})();
