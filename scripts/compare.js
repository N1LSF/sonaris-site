/* ─────────────────────────────────────────────────────────────
   SONARIS — comparison, phone view
   The table is five columns wide; a phone cannot show them at once.
   On a phone the rows keep only two answers — ours and one chosen
   product — and this builds the row of switches that picks which
   product that is. On a wide screen the switches are hidden and the
   whole table shows as it always did.
   ───────────────────────────────────────────────────────────── */

(() => {
  const box = document.querySelector('[data-cmp-switch]');
  const table = document.querySelector('.tbl');
  const cmp = document.querySelector('.cmp');
  if (!box || !table || !cmp) return;

  const heads = Array.from(table.querySelectorAll('thead th')).slice(2);
  if (heads.length === 0) return;

  const names = heads.map((th) => {
    const name = th.querySelector('.brand__name');
    const text = (name ? name.firstChild.textContent : th.textContent) || '';
    return text.trim();
  });

  box.textContent = '';
  names.forEach((name, i) => {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cmp__pick';
    button.textContent = name;
    button.addEventListener('click', () => select(i));
    box.append(button);
  });

  function select(index) {
    cmp.dataset.cmp = String(index);
    const buttons = box.querySelectorAll('.cmp__pick');
    buttons.forEach((button, i) => {
      button.setAttribute('aria-pressed', String(i === index));
    });
  }

  select(0);
})();
