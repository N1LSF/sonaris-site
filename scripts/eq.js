/* ─────────────────────────────────────────────────────────────
   SONARIS — hero
   A 3D ASCII renderer for the letters "EQ".

   Technique: the letters are extruded boxes in model space. Every
   frame we rotate them, project each face with perspective, and
   rasterise it into a character grid with a depth buffer — the same
   approach the reference pyramid used, minus React.

   The output is a string of characters; color comes from CSS.
   ───────────────────────────────────────────────────────────── */

(() => {
  const stage = document.getElementById('eq-stage');
  const out = document.getElementById('eq');
  if (!stage || !out) return;

  /* ── the model ─────────────────────────────────────────────
     Boxes in model space: x right, y up, z toward the viewer.
     Letters are 1 unit tall and 0.2 deep.                        */
  const DEPTH = 0.2;

  const box = (x0, y0, w, h, z0 = 0) => ({
    x0,
    y0,
    x1: x0 + w,
    y1: y0 + h,
    z0,
    z1: z0 + DEPTH,
  });

  // E — stem plus three arms.
  const E = [
    box(0, 0, 0.2, 1), // stem
    box(0, 0.8, 0.72, 0.2), // top arm
    box(0, 0.4, 0.56, 0.2), // middle arm
    box(0, 0, 0.72, 0.2), // bottom arm
  ];

  // Q — square ring plus a tail. The tail must overlap the bottom bar
  // and stay inside the letter's 0.72 width: sitting tangent to the
  // ring it broke off into a separate slab once the word turned.
  const Q = [
    box(0, 0, 0.2, 1), // left
    box(0.52, 0, 0.2, 1), // right
    box(0.2, 0.8, 0.32, 0.2), // top
    box(0.2, 0, 0.32, 0.2), // bottom
    box(0.44, -0.18, 0.34, 0.22), // tail
  ];

  // Lay the letters out, then centre the whole word on the origin.
  const GAP = 0.2;
  const WORD_W = 0.72 + GAP + 0.72;
  const parts = [
    ...E.map((b) => ({ ...b, x0: b.x0 - WORD_W / 2, x1: b.x1 - WORD_W / 2 })),
    ...Q.map((b) => ({
      ...b,
      x0: b.x0 - WORD_W / 2 + 0.72 + GAP,
      x1: b.x1 - WORD_W / 2 + 0.72 + GAP,
    })),
  ];

  // Centre vertically on the letter box (the Q tail hangs below).
  const Y_OFFSET = -0.5;
  parts.forEach((b) => {
    b.y0 += Y_OFFSET;
    b.y1 += Y_OFFSET;
  });

  /* ── faces ─────────────────────────────────────────────────
     Six quads per box, each with an outward normal.               */
  function facesOf(b) {
    const { x0, y0, x1, y1, z0, z1 } = b;
    return [
      { n: [0, 0, 1], c: [[x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]] },
      { n: [0, 0, -1], c: [[x1, y0, z0], [x0, y0, z0], [x0, y1, z0], [x1, y1, z0]] },
      { n: [1, 0, 0], c: [[x1, y0, z1], [x1, y0, z0], [x1, y1, z0], [x1, y1, z1]] },
      { n: [-1, 0, 0], c: [[x0, y0, z0], [x0, y0, z1], [x0, y1, z1], [x0, y1, z0]] },
      { n: [0, 1, 0], c: [[x0, y1, z1], [x1, y1, z1], [x1, y1, z0], [x0, y1, z0]] },
      { n: [0, -1, 0], c: [[x0, y0, z0], [x1, y0, z0], [x1, y0, z1], [x0, y0, z1]] },
    ];
  }

  const faces = parts.flatMap(facesOf);

  // Edges, used by wireframe mode: the 12 edges of each box.
  const edges = parts.flatMap((b) => {
    const p = (x, y, z) => [x, y, z];
    const { x0, y0, x1, y1, z0, z1 } = b;
    const v = [
      p(x0, y0, z0), p(x1, y0, z0), p(x1, y1, z0), p(x0, y1, z0),
      p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1),
    ];
    return [
      [0, 1], [1, 2], [2, 3], [3, 0],
      [4, 5], [5, 6], [6, 7], [7, 4],
      [0, 4], [1, 5], [2, 6], [3, 7],
    ].map(([a, b2]) => [v[a], v[b2]]);
  });

  /* ── state ────────────────────────────────────────────────── */
  const CAM = 3.4; // camera distance
  const LIGHT = norm([-0.45, 0.75, 0.62]);
  const RAMP = ' ░▒▓█';

  let yaw = -0.22;
  let pitch = 0.26;
  let spin = true;
  let wire = false;
  let dragging = false;
  let lastX = 0;
  let lastY = 0;

  function norm(v) {
    const r = Math.hypot(v[0], v[1], v[2]) || 1;
    return [v[0] / r, v[1] / r, v[2] / r];
  }

  function rotateAt(p, yawA, pitchA) {
    const cy = Math.cos(yawA);
    const sy = Math.sin(yawA);
    const cx = Math.cos(pitchA);
    const sx = Math.sin(pitchA);
    // yaw around Y
    let x = p[0] * cy + p[2] * sy;
    let z = -p[0] * sy + p[2] * cy;
    let y = p[1];
    // pitch around X
    const y2 = y * cx - z * sx;
    const z2 = y * sx + z * cx;
    return [x, y2, z2];
  }

  function rotate(p) {
    return rotateAt(p, yaw, pitch);
  }

  /* ── view fit ────────────────────────────────────────────────
     A cell is taller than it is wide, so one model unit has to span
     more columns than rows; without that the letters are squashed
     sideways and the Q's counter closes into a slit.

     The spin reaches further than the resting pose, so the scale is
     chosen from the whole turn but the frame is centred on the pose
     you actually look at.                                          */
  const PITCH_LO = 0.1;
  const PITCH_HI = 0.3;
  const REST_YAW = -0.22;
  const REST_PITCH = 0.2;
  // share of the block's height the spin is allowed to reach
  const FILL = 0.80;
  // columns to pull the word left of centre
  const SHIFT_X = -8;
  // samples per cell, per axis: 1 gives a jagged right edge, and the
  // edge is what reads as a filter tearing the letter apart
  const SS = 3;

  function cornersOf(b) {
    const { x0, y0, x1, y1, z0, z1 } = b;
    return [
      [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
      [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1],
    ];
  }

  // projected extents of the model, in units of focal length
  function span(poses) {
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    for (const pose of poses) {
      for (const b of parts) {
        for (const v of cornersOf(b)) {
          const r = rotateAt(v, pose[0], pose[1]);
          if (CAM - r[2] <= 0.15) continue;
          const invz = 1 / (CAM - r[2]);
          if (r[0] * invz < left) left = r[0] * invz;
          if (r[0] * invz > right) right = r[0] * invz;
          if (r[1] * invz < top) top = r[1] * invz;
          if (r[1] * invz > bottom) bottom = r[1] * invz;
        }
      }
    }
    return { left, right, top, bottom };
  }

  function fitView({ cols, rows, cw, ch }) {
    const ax = ch / cw; // a model unit covers this many columns
    const spin = [];
    for (let a = 0; a < Math.PI * 2; a += 0.05) {
      for (let p = PITCH_LO; p <= PITCH_HI + 1e-6; p += 0.02) spin.push([a, p]);
    }
    const turning = span(spin);
    const rest = span([[REST_YAW, REST_PITCH]]);

    const focal = Math.min(
      ((rows - 1) * FILL) / (turning.bottom - turning.top),
      (cols - 1 - SHIFT_X * 2) / ((turning.right - turning.left) * ax)
    );

    return {
      focal,
      ax,
      cxShift: SHIFT_X,
      // put the middle of the resting pose on the middle of the block
      cyShift: ((rest.top + rest.bottom) / 2) * focal,
    };
  }

  /* ── grid sizing (measured once, refreshed on resize) ─────── */
  let M = null;

  function measure() {
    M = null;
    return metrics();
  }

  function metrics() {
    if (M) return M;
    const cs = getComputedStyle(out);
    const fontSize = parseFloat(cs.fontSize) || 10;
    const lineHeight = parseFloat(cs.lineHeight) || fontSize;
    // Measure the glyph the renderer actually draws. In this face the
    // block characters are wider than a space, so a grid sized from
    // 'M' overflowed the stage and the right of the word was cut off.
    const probe = document.createElement('span');
    probe.textContent = '█'.repeat(40);
    probe.style.cssText =
      'position:absolute;visibility:hidden;white-space:pre;font:inherit;line-height:1;';
    out.appendChild(probe);
    const cw = probe.getBoundingClientRect().width / 40;
    probe.remove();
    // A hidden stage measures 0 and would make the grid infinite.
    if (!(cw > 0)) return null;
    const box = stage.getBoundingClientRect();
    M = {
      cols: Math.max(40, Math.floor(box.width / cw)),
      rows: Math.max(18, Math.floor(box.height / lineHeight)),
      cw,
      ch: lineHeight,
    };
    M.fit = fitView(M);
    return M;
  }

  /* ── anchors for the background ─────────────────────────────
     The nodal field behind the hero takes its four emitters from the
     two letters: each letter contributes the projected centre of its
     front face and the centre of its body one step back. Both ride
     the rotation, so the fringes breathe and turn with the word.   */
  const FRONT_Z = DEPTH;
  const LETTER_CENTRE = [
    [-WORD_W / 2 + 0.36, 0], // E
    [-WORD_W / 2 + 0.72 + GAP + 0.36, 0], // Q
  ];

  function publishAnchors(cx, cy, focal, cw, ch, ax) {
    const box = stage.getBoundingClientRect();
    const out = [];
    for (const [lx, ly] of LETTER_CENTRE) {
      for (const z of [FRONT_Z, 0]) {
        const p = rotate([lx, ly, z]);
        const invz = 1 / (CAM - p[2]);
        out.push({
          x: box.left + (cx + p[0] * invz * focal * ax) * cw,
          y: box.top + (cy - p[1] * invz * focal) * ch,
          // the face nearer the camera throws a stronger wave
          amp: z === FRONT_Z ? 1.06 : 0.94,
        });
      }
    }
    window.__eqAnchors = out;
  }

  /* ── render one frame ─────────────────────────────────────── */
  function draw() {
    const m = metrics();
    if (!m) return;
    const { cols, rows, cw, ch, fit } = m;
    const n = cols * rows;
    const depth = new Float32Array(n).fill(-Infinity);
    const glyph = new Array(n).fill(' ');
    const tone = new Float32Array(n);

    const cx = (cols - 1) / 2 + fit.cxShift;
    const cy = (rows - 1) / 2 + fit.cyShift;
    const focal = fit.focal;
    const ax = fit.ax;

    publishAnchors(cx, cy, focal, cw, ch, ax);

    const project = (p) => {
      const invz = 1 / (CAM - p[2]);
      if (CAM - p[2] <= 0.15) return null;
      return {
        x: cx + p[0] * invz * focal * ax,
        y: cy - p[1] * invz * focal,
        invz,
      };
    };

    const plotCell = (xi, yi, invz, ch2, t) => {
      if (xi < 0 || xi >= cols || yi < 0 || yi >= rows) return;
      const i = xi + yi * cols;
      if (invz <= depth[i]) return;
      depth[i] = invz;
      glyph[i] = ch2;
      tone[i] = t;
    };

    const plot = (sx, sy, invz, ch2, t) => {
      plotCell(Math.round(sx), Math.round(sy), invz, ch2, t);
    };

    if (!wire) {
      for (const f of faces) {
        // rotate the face and its normal
        const rc = f.c.map(rotate);
        const rn = rotate(f.n);

        // back-face culling: normal must point toward the camera
        const mid = rc.reduce(
          (a, p) => [a[0] + p[0] / 4, a[1] + p[1] / 4, a[2] + p[2] / 4],
          [0, 0, 0]
        );
        const toCam = norm([-mid[0], -mid[1], CAM - mid[2]]);
        const facing = rn[0] * toCam[0] + rn[1] * toCam[1] + rn[2] * toCam[2];
        if (facing <= 0.02) continue;

        const pr = rc.map(project);
        if (pr.some((p) => !p)) continue;

        // luminance from the normal, clamped
        let L = rn[0] * LIGHT[0] + rn[1] * LIGHT[1] + rn[2] * LIGHT[2];
        L = Math.max(0, Math.min(1, 0.34 + L * 0.72));
        const g = RAMP[Math.max(1, Math.round(L * (RAMP.length - 1)))];

        // rasterise the quad as two triangles, sampled per subcell so
        // a cell is filled by how much of it the face covers
        const tris = [
          [pr[0], pr[1], pr[2]],
          [pr[0], pr[2], pr[3]],
        ];
        for (const t of tris) {
          const loX = Math.min(t[0].x, t[1].x, t[2].x);
          const hiX = Math.max(t[0].x, t[1].x, t[2].x);
          const loY = Math.min(t[0].y, t[1].y, t[2].y);
          const hiY = Math.max(t[0].y, t[1].y, t[2].y);
          const minX = Math.max(0, Math.floor(loX));
          const maxX = Math.min(cols - 1, Math.ceil(hiX));
          const minY = Math.max(0, Math.floor(loY));
          const maxY = Math.min(rows - 1, Math.ceil(hiY));
          if (maxX < minX || maxY < minY) continue;

          const area =
            (t[1].x - t[0].x) * (t[2].y - t[0].y) -
            (t[2].x - t[0].x) * (t[1].y - t[0].y);
          if (Math.abs(area) < 1e-6) continue;

          for (let y = minY; y <= maxY; y++) {
            for (let x = minX; x <= maxX; x++) {
              let hits = 0;
              let invzSum = 0;
              for (let sy = 0; sy < SS; sy++) {
                for (let sx = 0; sx < SS; sx++) {
                  const px = x + (sx + 0.5) / SS;
                  const py = y + (sy + 0.5) / SS;
                  const w0 =
                    ((t[1].x - px) * (t[2].y - py) - (t[2].x - px) * (t[1].y - py)) / area;
                  const w1 =
                    ((t[2].x - px) * (t[0].y - py) - (t[0].x - px) * (t[2].y - py)) / area;
                  const w2 = 1 - w0 - w1;
                  if (w0 < 0 || w1 < 0 || w2 < 0) continue;
                  hits++;
                  invzSum += w0 * t[0].invz + w1 * t[1].invz + w2 * t[2].invz;
                }
              }
              if (hits * 2 < SS * SS) continue;
              plotCell(x, y, invzSum / hits, g, L);
            }
          }
        }
      }
    } else {
      // wireframe: sample along every box edge
      for (const [a, b] of edges) {
        const ra = rotate(a);
        const rb = rotate(b);
        const steps = 60;
        for (let s = 0; s <= steps; s++) {
          const t = s / steps;
          const p = [
            ra[0] + (rb[0] - ra[0]) * t,
            ra[1] + (rb[1] - ra[1]) * t,
            ra[2] + (rb[2] - ra[2]) * t,
          ];
          const q = project(p);
          if (!q) continue;
          plot(q.x, q.y, q.invz, '+', 0.9);
        }
      }
    }

    // compose the string; runs of the same tone share a span
    let html = '';
    for (let y = 0; y < rows; y++) {
      let runTone = null;
      let run = '';
      const flush = () => {
        if (!run) return;
        if (runTone === null) html += run;
        else
          html +=
            '<span style="opacity:' + runTone.toFixed(2) + '">' +
            escapeHtml(run) +
            '</span>';
        run = '';
      };
      for (let x = 0; x < cols; x++) {
        const i = x + y * cols;
        const ch2 = glyph[i];
        const t = ch2 === ' ' ? null : 1;
        if (t !== runTone) {
          flush();
          runTone = t;
        }
        run += ch2;
      }
      flush();
      if (y < rows - 1) html += '\n';
    }
    out.innerHTML = html;
  }

  function escapeHtml(s) {
    return s
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;');
  }

  /* ── loop ─────────────────────────────────────────────────── */
  const reduced = () => document.documentElement.dataset.motion === 'reduced';
  let raf = null;
  let last = 0;

  function loop(t) {
    if (!last) last = t;
    const dt = t - last;
    if (dt > 24) {
      if (spin && !dragging && !reduced()) {
        // a full turn, forever
        yaw += 0.0075 * (dt / 16);
        pitch = 0.2 + Math.sin(t / 5200) * 0.06;
      }
      draw();
      last = t;
    }
    raf = requestAnimationFrame(loop);
  }

  draw();
  raf = requestAnimationFrame(loop);

  document.addEventListener('visibilitychange', () => {
    cancelAnimationFrame(raf);
    if (!document.hidden) {
      last = 0;
      raf = requestAnimationFrame(loop);
    }
  });

  window.addEventListener('resize', () => {
    measure();
    draw();
  });

  /* drag to rotate */
  stage.addEventListener('pointerdown', (e) => {
    dragging = true;
    lastX = e.clientX;
    lastY = e.clientY;
    stage.setPointerCapture(e.pointerId);
  });

  stage.addEventListener('pointermove', (e) => {
    if (!dragging) return;
    yaw += (e.clientX - lastX) * 0.01;
    pitch = Math.max(PITCH_LO, Math.min(PITCH_HI, pitch + (e.clientY - lastY) * 0.006));
    lastX = e.clientX;
    lastY = e.clientY;
    draw();
  });

  const endDrag = () => {
    dragging = false;
  };
  stage.addEventListener('pointerup', endDrag);
  stage.addEventListener('pointercancel', endDrag);
})();
