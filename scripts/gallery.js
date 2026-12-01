/* ─────────────────────────────────────────────────────────────
   SONARIS — screens gallery
   The cards sit in one pile and fan out when the section scrolls
   into view, each one a little behind the last. A card can be dragged
   anywhere inside the strip, lifts and tilts on hover, and comes
   back to its place when the pointer leaves.

   A port of the PhotoGallery component to plain DOM: the fan is a
   spring, done here with the browser's own easing, and the drag is
   pointer events rather than a motion library.
   ───────────────────────────────────────────────────────────── */

(() => {
  const section = document.querySelector('[data-gallery]');
  if (!section) return;
  const stage = section.querySelector('[data-shots-stage]');
  const cards = Array.from(section.querySelectorAll('[data-shot]'));
  if (!stage || cards.length === 0) return;

  const STAGGER = 150; // ms — one card behind the last
  const SETTLE = 720; // ms — how long a card takes to reach its place
  const HOVER_SCALE = 1.1;
  const HOVER_TILT = 2; // deg

  /* ── the screens follow the theme ───────────────────────────
     Every card holds the same screen in both palettes, and the page
     switch decides which one is shown. theme.js owns the choice and
     announces it on `document`; this only reads it, so there is one
     place that knows what theme the page is in.

     The images are switched by `src` rather than by stacking two
     <img> with CSS: a hidden second image would still be downloaded,
     and these five are the heaviest thing on the page. */
  const shots = Array.from(section.querySelectorAll('[data-shot-img]'));

  function paintShots() {
    const theme = document.documentElement.dataset.theme === 'light' ? 'light' : 'dark';
    for (const img of shots) {
      const src = img.dataset[theme];
      if (src && img.getAttribute('src') !== src) img.setAttribute('src', src);
    }
  }

  paintShots();
  document.addEventListener('themechange', paintShots);

  const reduced = () =>
    window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
    document.documentElement.dataset.motion === 'reduced';

  /* A phone gets the CSS snap strip instead of the fan: five cards
     cannot fan inside 375px, and inline transforms left over from a
     wider window would drag them out of that strip. */
  const phone = window.matchMedia('(max-width: 720px)');
  const clearInline = () => {
    for (const card of cards) {
      card.style.transform = '';
      card.style.zIndex = '';
      card.style.transition = '';
    }
  };
  if (phone.matches) {
    clearInline();
    return;
  }

  const place = cards.map((card) => ({
    card,
    baseX: Number(card.dataset.x) || 0,
    x: 0,
    y: Number(card.dataset.y) || 0,
    order: Number(card.dataset.order) || 0,
    dir: card.dataset.dir === 'left' ? -1 : 1,
    tilt: 0,
    dragged: false,
    offsetX: 0,
    offsetY: 0,
    scale: 1,
    hover: false,
  }));

  /* The fan was drawn against a 1120px strip. Narrower than that, the
     outer cards would be pushed past the page edge, so the spread
     shrinks to the room between the centremost card's edge and the
     strip's own edge. */
  const spreadOf = () => {
    const reach = place.reduce((max, item) => Math.max(max, Math.abs(item.baseX)), 0);
    const room = stage.clientWidth / 2 - cards[0].offsetWidth / 2 - 12;
    return reach > 0 ? Math.min(1, Math.max(0.1, room / reach)) : 1;
  };

  let spread = 1;

  const apply = (item) => {
    const { card } = item;
    const tilt = item.tilt * item.dir;
    const x = item.x + item.offsetX;
    const y = item.y + item.offsetY;
    card.style.transform = `translate3d(${x}px, ${y}px, 0) rotate(${tilt}deg) scale(${item.scale})`;
    card.style.zIndex = String(item.hover || item.dragged ? 60 : 50 - item.order);
  };

  /* the fan starts collapsed: every card in one pile, no tilt */
  const collapse = () => {
    for (const item of place) {
      item.x = 0;
      item.y = 0;
      item.tilt = 0;
      apply(item);
    }
  };

  const fanOut = () => {
    spread = spreadOf();
    if (reduced()) {
      for (const item of place) {
        item.x = item.baseX * spread;
        item.y = Number(item.card.dataset.y) || 0;
        item.tilt = 2.2;
        apply(item);
      }
      return;
    }
    for (const item of place) {
      const targetX = item.baseX * spread;
      const targetY = Number(item.card.dataset.y) || 0;
      setTimeout(() => {
        item.card.style.transition = `transform ${SETTLE}ms cubic-bezier(0.34, 1.56, 0.64, 1)`;
        item.x = targetX;
        item.y = targetY;
        item.tilt = 2.2;
        apply(item);
      }, item.order * STAGGER);
    }
  };

  const settle = (item) => {
    item.offsetX = 0;
    item.offsetY = 0;
    item.card.style.transition = `transform ${SETTLE}ms cubic-bezier(0.34, 1.56, 0.64, 1)`;
    apply(item);
  };

  /* ── drag ─────────────────────────────────────────────────── */
  let drag = null;

  for (const item of place) {
    const { card } = item;

    card.addEventListener('pointerdown', (event) => {
      if (reduced() || event.button !== 0) return;
      card.setPointerCapture(event.pointerId);
      drag = {
        item,
        startX: event.clientX,
        startY: event.clientY,
        baseX: item.offsetX,
        baseY: item.offsetY,
      };
      item.dragged = true;
      item.scale = HOVER_SCALE;
      card.style.transition = 'none';
      apply(item);
    });

    card.addEventListener('pointermove', (event) => {
      if (!drag || drag.item !== item) return;
      item.offsetX = drag.baseX + (event.clientX - drag.startX);
      item.offsetY = drag.baseY + (event.clientY - drag.startY);
      apply(item);
    });

    const release = (event) => {
      if (!drag || drag.item !== item) return;
      drag = null;
      item.dragged = false;
      item.scale = item.hover ? HOVER_SCALE : 1;
      settle(item);
      if (card.hasPointerCapture?.(event.pointerId))
        card.releasePointerCapture(event.pointerId);
    };
    card.addEventListener('pointerup', release);
    card.addEventListener('pointercancel', release);

    /* hover: a small lift and a tilt, away from the pile's centre */
    card.addEventListener('pointerenter', () => {
      if (reduced() || isPhone() || drag) return;
      item.hover = true;
      item.scale = HOVER_SCALE;
      item.tilt = HOVER_TILT;
      card.style.transition = 'transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1)';
      apply(item);
    });

    card.addEventListener('pointerleave', () => {
      item.hover = false;
      if (drag) return;
      item.scale = 1;
      item.tilt = 2.2;
      card.style.transition = 'transform 260ms cubic-bezier(0.2, 0.8, 0.2, 1)';
      apply(item);
    });

    /* keyboard users can reach the cards, and the focus is the lift */
    card.addEventListener('focus', () => {
      item.hover = true;
      item.scale = HOVER_SCALE;
      item.tilt = HOVER_TILT;
      apply(item);
    });
    card.addEventListener('blur', () => {
      item.hover = false;
      item.scale = 1;
      item.tilt = 2.2;
      apply(item);
    });

    apply(item);
  }

  collapse();

  let fanned = false;
  if ('IntersectionObserver' in window) {
    new IntersectionObserver(
      (entries) => {
        const seen = entries.some((entry) => entry.isIntersecting);
        if (seen && !fanned) {
          fanned = true;
          fanOut();
        }
      },
      { threshold: 0.25 }
    ).observe(stage);
  } else {
    fanOut();
  }

  window.addEventListener('resize', () => {
    if (phone.matches) {
      clearInline();
      return;
    }
    for (const item of place) apply(item);
  });
})();
