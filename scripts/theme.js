/* ─────────────────────────────────────────────────────────────
   SONARIS — theme.js
   One switch for the whole page. The choice is remembered; with no
   choice yet, the system preference decides.

     <button data-theme-toggle>
       <span class="theme-toggle__dot" aria-hidden="true"></span>
       <span class="theme-toggle__label">тема</span>
     </button>

   The attribute lives on <html>, so the nodal field and the fire
   canvas — which read their colour from the page — follow it too.
   ───────────────────────────────────────────────────────────── */

(() => {
  const KEY = 'sonaris:theme';
  const root = document.documentElement;
  const buttons = document.querySelectorAll('[data-theme-toggle]');

  const systemPrefersDark = () =>
    window.matchMedia('(prefers-color-scheme: dark)').matches;

  function stored() {
    try {
      return localStorage.getItem(KEY);
    } catch {
      return null;
    }
  }

  function apply(theme, remember) {
    root.dataset.theme = theme;
    if (remember) {
      try {
        localStorage.setItem(KEY, theme);
      } catch {
        /* private mode: the choice just does not survive a reload */
      }
    }

    const dark = theme === 'dark';
    buttons.forEach((btn) => {
      btn.setAttribute('aria-pressed', String(dark));
      btn.setAttribute('aria-label', dark ? 'Светлая тема' : 'Тёмная тема');
      const label = btn.querySelector('.theme-toggle__label');
      if (label) label.textContent = dark ? 'светлая' : 'тёмная';
    });

    /* canvases in the page read their colour at paint time */
    document.dispatchEvent(new CustomEvent('themechange', { detail: { theme } }));
  }

  /* paint the right theme before first paint, so nothing flashes */
  const initial = stored() || (systemPrefersDark() ? 'dark' : 'light');
  apply(initial, false);

  buttons.forEach((btn) => {
    btn.addEventListener('click', () => {
      apply(root.dataset.theme === 'dark' ? 'light' : 'dark', true);
    });
  });

  /* follow the system only while the reader has not chosen */
  window.matchMedia('(prefers-color-scheme: dark)').addEventListener('change', (e) => {
    if (!stored()) apply(e.matches ? 'dark' : 'light', false);
  });
})();
