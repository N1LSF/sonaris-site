/* ─────────────────────────────────────────────────────────────
   SONARIS — nodal lines
   An ambient ASCII field behind the hero. It draws the DESTRUCTIVE
   INTERFERENCE pattern of four point emitters: the four radial waves
   are summed, and ink appears only on the ZERO SET of that sum at the
   current instant — the cells where the waves cancel each other out
   right now. Everything that is oscillating with any amplitude draws
   nothing, so what remains is the ripple-tank photograph: smooth
   curved hairlines, the hyperbolic dead-fringe families, fanning
   between four unmarked focal points. The emitters are never drawn.

   The pointer is a FIFTH emitter, locked in antiphase with emitter 0:
   adding one reorganises the whole nodal family and fans a fresh set
   of dead fringes out from the cursor; on leave its amplitude eases
   back to zero and the four-source geometry returns.

   Ported from the React component to plain DOM — same maths, no build.
   ───────────────────────────────────────────────────────────── */

(() => {
  const canvas = document.querySelector('[data-nodal]');
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  const CELL = 12;
  const RAMP = ' .:-=+*#%@';
  const ALPHA_BUCKETS = 6;

  /* normalized emitter positions on a slightly irregular quadrilateral */
  const SOURCES = [
    { nx: 0.24, ny: 0.3, amp: 1.0, phi: 0.0, drift: 0.05 },
    { nx: 0.76, ny: 0.26, amp: 0.88, phi: 0.6, drift: -0.037 },
    { nx: 0.3, ny: 0.74, amp: 1.12, phi: 1.9, drift: 0.061 },
    { nx: 0.72, ny: 0.78, amp: 0.95, phi: 3.1, drift: -0.044 },
  ];

  const K = 0.042; // rad/px — spatial wavenumber
  const OMEGA = 1.15; // rad/s — temporal frequency
  const R_MIN = 8; // px — clamp so the 1/sqrt(r) decay never blows up
  const BAND_PX = 4.0; // px — half-width of the inked band around the zero set
  const NODE_POW = 1.3; // falloff across that band
  const FLAT_GUARD = 0.4; // skip loud cells
  const POINTER_TAU = 0.5; // s — pointer emitter amplitude ease in/out
  const POINTER_AMP = 1.0;
  const POINTER_PHI = Math.PI; // antiphase with emitter 0
  const DT_MAX = 0.05;
  const FRAME_MS = 33; // a slow field does not need every display frame

  const n = SOURCES.length;
  const reduced =
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';

  let fg = '#8c8c84';
  let cellW = CELL;
  let cellH = CELL;
  let cols = 0;
  let rows = 0;
  let sized = false;

  let charBuf = new Uint8Array(0);
  const bucketLists = Array.from({ length: ALPHA_BUCKETS }, () => []);

  const sx = new Float64Array(n + 1);
  const sy = new Float64Array(n + 1);
  const sa = new Float64Array(n + 1);
  const sp = new Float64Array(n + 1);

  function readColor() {
    fg = getComputedStyle(canvas).color;
  }

  function resize() {
    const { width, height } = canvas.getBoundingClientRect();
    if (width < 2 || height < 2) {
      sized = false;
      return;
    }
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

    const family = getComputedStyle(canvas).fontFamily;
    const off = document.createElement('canvas');
    const octx = off.getContext('2d');
    if (octx) {
      octx.font = CELL + 'px ' + family;
      cellW = Math.max(4, octx.measureText('MMMMMMMMMM').width / 10);
    }
    cellH = CELL;

    ctx.font = CELL + 'px ' + family;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';

    cols = Math.max(4, Math.ceil(width / cellW));
    rows = Math.max(4, Math.ceil(height / cellH));
    charBuf = new Uint8Array(cols * rows);

    placed = false;
    sized = true;
  }

  /* ── emitters, tied to the letters ──────────────────────────
     The word publishes four points in page pixels (window.__eqAnchors):
     the front and back centre of E, then of Q. The four emitters ride
     on them, so the dead-fringe fan opens out of the letters and turns
     with them. Before the first anchor arrives the field falls back to
     its own quadrilateral. */
  let placed = false;
  const ANCHOR_TAU = 0.12; // s — ease, so the fringes glide instead of jumping

  function placeEmitters(ease) {
    const rect = canvas.getBoundingClientRect();
    const anchors = window.__eqAnchors;
    for (let i = 0; i < n; i++) {
      const s = SOURCES[i];
      let tx = s.nx * rect.width;
      let ty = s.ny * rect.height;
      let ta = s.amp;
      if (anchors && anchors.length === n) {
        tx = anchors[i].x - rect.left;
        ty = anchors[i].y - rect.top;
        ta = s.amp * anchors[i].amp;
      }
      if (!placed) {
        sx[i] = tx;
        sy[i] = ty;
        sa[i] = ta;
      } else {
        sx[i] += (tx - sx[i]) * ease;
        sy[i] += (ty - sy[i]) * ease;
        sa[i] += (ta - sa[i]) * ease;
      }
    }
    placed = true;
  }

  /* One frame. `count` emitters are loaded into sx/sy/sa/sp.
     A = Σ aᵢ·cos(k·rᵢ − ωt + φᵢ)/√max(rᵢ, R_MIN)
     Ink marks only the zero set of A. Point-sampling |A| aliases into
     speckle, so the distance to the nodal curve is taken analytically:
     d = |A| / |∇A|, in px. */
  function draw(t, count) {
    if (!sized) return;
    const w = cols * cellW;
    const h = rows * cellH;
    ctx.clearRect(0, 0, w, h);

    for (let b = 0; b < ALPHA_BUCKETS; b++) bucketLists[b].length = 0;

    let i = 0;
    for (let gy = 0; gy < rows; gy++) {
      const y = gy * cellH + cellH / 2;
      for (let gx = 0; gx < cols; gx++, i++) {
        const x = gx * cellW + cellW / 2;
        let a = 0;
        let aMax = 0;
        let gradX = 0;
        let gradY = 0;

        for (let s = 0; s < count; s++) {
          const amp = sa[s];
          if (amp <= 0.001) continue;
          const dx = x - sx[s];
          const dy = y - sy[s];
          const r = Math.max(Math.sqrt(dx * dx + dy * dy), R_MIN);
          const inv = amp / Math.sqrt(r);
          const theta = K * r - OMEGA * t + sp[s];
          const c = Math.cos(theta);
          const sn = Math.sin(theta);
          a += inv * c;
          aMax += inv;
          const dAdr = inv * (-sn * K) - (0.5 * inv * c) / r;
          gradX += (dAdr * dx) / r;
          gradY += (dAdr * dy) / r;
        }

        charBuf[i] = 0;
        if (aMax <= 1e-9) continue;
        const abs = Math.abs(a);
        if (abs / aMax > FLAT_GUARD) continue;
        const grad = Math.sqrt(gradX * gradX + gradY * gradY);
        if (grad < 1e-9) continue;
        const d = abs / grad;
        if (d >= BAND_PX) continue;

        const v = Math.pow(1 - d / BAND_PX, NODE_POW);
        const bucket = Math.min(ALPHA_BUCKETS - 1, Math.floor(v * ALPHA_BUCKETS));
        const ci = Math.floor(v * (RAMP.length - 1));
        charBuf[i] = ci;
        if (ci !== 0) bucketLists[bucket].push(i);
      }
    }

    ctx.fillStyle = fg;
    for (let b = 0; b < ALPHA_BUCKETS; b++) {
      const list = bucketLists[b];
      if (list.length === 0) continue;
      ctx.globalAlpha = 0.14 + (b / (ALPHA_BUCKETS - 1)) * 0.86;
      for (let k = 0; k < list.length; k++) {
        const idx = list[k];
        const gx = idx % cols;
        const gy = (idx - gx) / cols;
        ctx.fillText(
          RAMP[charBuf[idx]],
          gx * cellW + cellW / 2,
          gy * cellH + cellH / 2
        );
      }
    }
    ctx.globalAlpha = 1;
  }

  function drawStatic() {
    for (let i = 0; i < n; i++) sp[i] = SOURCES[i].phi;
    placeEmitters(1);
    draw(0, n);
  }

  /* ── loop ─────────────────────────────────────────────────── */
  let raf = 0;
  let last = 0;
  let lastDraw = 0;
  let t = 0;
  const pointer = { x: 0, y: 0, has: false, amp: 0 };

  function loop(now) {
    const dt = last ? Math.min(DT_MAX, (now - last) / 1000) : 1 / 60;
    last = now;
    t += dt;

    for (let i = 0; i < n; i++) {
      sp[i] = SOURCES[i].phi + SOURCES[i].drift * t;
    }

    const target = pointer.has ? POINTER_AMP : 0;
    pointer.amp += (target - pointer.amp) * Math.min(1, dt / POINTER_TAU);

    let count = n;
    if (pointer.amp > 0.001) {
      sx[n] = pointer.x;
      sy[n] = pointer.y;
      sa[n] = pointer.amp;
      sp[n] = POINTER_PHI;
      count = n + 1;
    }

    if (now - lastDraw >= FRAME_MS) {
      placeEmitters(Math.min(1, dt / ANCHOR_TAU));
      draw(t, count);
      lastDraw = now;
    }
    if (!document.hidden) raf = requestAnimationFrame(loop);
  }

  function onPointerMove(e) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = e.clientX - rect.left;
    pointer.y = e.clientY - rect.top;
    pointer.has = true;
  }

  function onPointerLeave() {
    pointer.has = false;
  }

  function onResize() {
    resize();
    if (reduced) drawStatic();
  }

  document.addEventListener('visibilitychange', () => {
    if (!document.hidden && !reduced) {
      cancelAnimationFrame(raf);
      last = 0;
      lastDraw = 0;
      raf = requestAnimationFrame(loop);
    }
  });

  /* the canvas sits behind the content, so the pointer is read on
     the section that holds it */
  const surface = canvas.parentElement || canvas;

  document.fonts.ready.then(() => {
    readColor();
    resize();
    if (reduced) {
      drawStatic();
      return;
    }
    surface.addEventListener('pointermove', onPointerMove);
    surface.addEventListener('pointerleave', onPointerLeave);
    raf = requestAnimationFrame(loop);
  });

  window.addEventListener('resize', onResize);

  /* the field takes its colour from the page, so a theme flip
     means a repaint in the new ink */
  document.addEventListener('themechange', () => {
    readColor();
    if (reduced) drawStatic();
  });
})();
