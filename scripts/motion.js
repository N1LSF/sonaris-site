/* ─────────────────────────────────────────────────────────────
   SONARIS — motion flag
   One job: publish the reader's motion preference as
   html[data-motion="reduced|full"], so CSS and the two canvases
   can read it without each asking matchMedia themselves.

   Nothing here animates. The page's motion lives in eq.js,
   nodal.js and footer.js, and each of them checks this flag.
   ───────────────────────────────────────────────────────────── */

(() => {
  const query = window.matchMedia('(prefers-reduced-motion: reduce)');
  const root = document.documentElement;

  const apply = () => {
    root.dataset.motion = query.matches ? 'reduced' : 'full';
  };

  apply();
  query.addEventListener('change', () => {
    apply();
    document.dispatchEvent(new CustomEvent('motionchange'));
  });
})();
