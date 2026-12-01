/* ─────────────────────────────────────────────────────────────
   SONARIS — marquee wave
   The strip drifts on its own (CSS). This adds the part CSS cannot:
   a pointer over the strip sends an ASCII wave along it, and the
   logos it passes are lifted by the same amount. The wave keeps the
   field's own rule — a crest line drawn in the ramp characters, here
   as a travelling ridge rather than a ring.

   The strip is decoration; it never takes the pointer and stops for
   prefers-reduced-motion.
   ───────────────────────────────────────────────────────────── */

(() => {
  const strips = Array.from(document.querySelectorAll('[data-marquee]'));
  if (strips.length === 0) return;

  for (const strip of strips) {
    const canvas = strip.querySelector('[data-mq-field]');
    const track = strip.querySelector('[data-mq-track]');
    const items = Array.from(strip.querySelectorAll('[data-mq-item]'));
    if (!canvas || !track || items.length === 0) continue;

    const RAMP = ' .:-=+*#%@';
    const CELL_W = 8;
    const CELL_H = 12;
    const WIDTH = 210; // px — half-width of the crest's envelope
    const LIFE = 2.6; // s — one crest crossing the whole strip
    const LIFT = 7; // px — the logos rise under a crest

    const ctx = canvas.getContext('2d');
    if (!ctx) {
      canvas.remove();
      continue;
    }

    const reduced = () =>
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      document.documentElement.dataset.motion === 'reduced';

  let width = 0;
  let height = 0;
  let cols = 0;
  let rows = 0;
  let ink = '#8c8c84';
  let accent = '#6d9f80';
  let crests = [];
  let raf = 0;
  let inView = false;

  const readColor = () => {
    const style = getComputedStyle(canvas);
    ink = style.color || '#8c8c84';
    const tint = style.getPropertyValue('--mq-accent').trim();
    accent = tint || '#6d9f80';
  };

  const resize = () => {
    const rect = strip.getBoundingClientRect();
    width = rect.width;
    height = rect.height;
    const dpr = Math.max(1, Math.min(window.devicePixelRatio || 1, 2));
    canvas.width = Math.max(1, Math.round(width * dpr));
    canvas.height = Math.max(1, Math.round(height * dpr));
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.max(4, Math.ceil(width / CELL_W));
    rows = Math.max(2, Math.ceil(height / CELL_H));
    ctx.font = `${CELL_H}px ${getComputedStyle(canvas).fontFamily}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
  };

  const waveAt = (x, now) => {
    let value = 0;
    const speed = (width + WIDTH * 2) / LIFE;
    for (const crest of crests) {
      const age = (now - crest.at) / 1000;
      if (age > crest.life) continue;
      /* one crest runs the whole strip, left to right, and fades as
         it goes — nothing radiates from where the pointer entered */
      const head = -WIDTH + age * speed;
      const envelope = Math.exp(-Math.pow((x - head) / WIDTH, 2));
      const ridge = Math.exp(-Math.pow((x - head) / 52, 2));
      const tail = Math.exp(-Math.pow((x - head + WIDTH * 0.55) / (WIDTH * 0.7), 2)) * 0.4;
      const fade = Math.max(0, 1 - age / crest.life);
      value = Math.max(value, (ridge + tail) * envelope * fade * crest.amp);
    }
    return Math.min(1, value);
  };

  const draw = (now) => {
    if (width === 0 || height === 0) return;
    ctx.clearRect(0, 0, width, height);
    crests = crests.filter((crest) => (now - crest.at) / 1000 < crest.life);

    const active = crests.length > 0;
    for (let row = 0; row < rows; row++) {
      const y = row * CELL_H + CELL_H / 2;
      for (let col = 0; col < cols; col++) {
        const x = col * CELL_W + CELL_W / 2;
        const v = active ? waveAt(x, now) : 0;
        if (v < 0.04) continue;
        const ci = Math.max(1, Math.min(RAMP.length - 1, Math.round(v * 9)));
        ctx.globalAlpha = 0.35 + v * 0.65;
        ctx.fillStyle = v > 0.5 ? accent : ink;
        ctx.fillText(RAMP[ci], x, y);
      }
    }
    ctx.globalAlpha = 1;

    /* the logos rise as a crest passes under them */
    const stripRect = strip.getBoundingClientRect();
    for (const item of items) {
      if (!active) {
        item.style.transform = '';
        continue;
      }
      const rect = item.getBoundingClientRect();
      const centre = rect.left - stripRect.left + rect.width / 2;
      const lift = waveAt(centre, now) * LIFT;
      item.style.transform = lift > 0.2 ? `translateY(${-lift.toFixed(1)}px)` : '';
    }
  };

  const tick = (now) => {
    if (crests.length === 0) {
      draw(now);
      raf = 0;
      return;
    }
    draw(now);
    raf = requestAnimationFrame(tick);
  };

  const play = () => {
    if (raf || !inView || reduced()) return;
    raf = requestAnimationFrame(tick);
  };

  const throwCrest = () => {
    if (reduced()) return;
    const now = performance.now();
    /* a pointer that is already crossing does not stack a second wave */
    if (crests.some((crest) => (now - crest.at) / 1000 < crest.life * 0.5))
      return;
    crests.push({ at: now, life: LIFE, amp: 1 });
    while (crests.length > 3) crests.shift();
    play();
  };

  strip.addEventListener('pointerenter', throwCrest);
  strip.addEventListener('pointermove', throwCrest);

  if ('ResizeObserver' in window) new ResizeObserver(resize).observe(strip);

  if ('IntersectionObserver' in window) {
    new IntersectionObserver((entries) => {
      inView = entries.some((entry) => entry.isIntersecting);
    }).observe(strip);
  } else {
    inView = true;
  }

  document.addEventListener('themechange', () => {
    readColor();
    if (crests.length > 0) draw(performance.now());
  });

  document.fonts.ready.then(() => {
    readColor();
    resize();
  });

  readColor();
  resize();
  }
})();
