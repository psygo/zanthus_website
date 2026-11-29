// Zanthus redesign: homepage behaviour. No dependencies.

const header = document.querySelector('.site-header');

// Header shadow once the page scrolls.
const onScroll = () => header.classList.toggle('is-scrolled', window.scrollY > 8);
onScroll();
window.addEventListener('scroll', onScroll, { passive: true });

// Mobile menu.
const menuToggle = document.querySelector('.menu-toggle');
const setMenu = (open) => {
  header.classList.toggle('menu-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Fechar menu' : 'Abrir menu');
};
menuToggle.addEventListener('click', () => setMenu(!header.classList.contains('menu-open')));
header.querySelectorAll('.nav a, .header-actions a').forEach((a) => a.addEventListener('click', () => setMenu(false)));

// Dropdowns: click/tap toggles; hover opens on devices that can hover.
const items = [...document.querySelectorAll('.nav-item')];
const setOpen = (item, open) => {
  item.classList.toggle('is-open', open);
  item.querySelector('.nav-trigger').setAttribute('aria-expanded', String(open));
};
const canHover = window.matchMedia('(hover: hover) and (min-width: 1100px)');
for (const item of items) {
  const trigger = item.querySelector('.nav-trigger');
  trigger.addEventListener('click', () => {
    const open = !item.classList.contains('is-open');
    items.forEach((other) => other !== item && setOpen(other, false));
    setOpen(item, open);
  });
  item.addEventListener('mouseenter', () => canHover.matches && setOpen(item, true));
  item.addEventListener('mouseleave', () => canHover.matches && setOpen(item, false));
  item.addEventListener('focusout', (e) => {
    if (!item.contains(e.relatedTarget)) setOpen(item, false);
  });
}
document.addEventListener('click', (e) => {
  for (const item of items) if (!item.contains(e.target)) setOpen(item, false);
});
document.addEventListener('keydown', (e) => {
  if (e.key !== 'Escape') return;
  const open = items.find((i) => i.classList.contains('is-open'));
  if (open) {
    setOpen(open, false);
    open.querySelector('.nav-trigger').focus();
  } else if (header.classList.contains('menu-open')) {
    setMenu(false);
    menuToggle.focus();
  }
});

// Segment tabs (WAI-ARIA tabs pattern). Without JS every panel stays visible.
for (const root of document.querySelectorAll('[data-tabs]')) {
  const tabs = [...root.querySelectorAll('[role="tab"]')];
  const panels = tabs.map((t) => document.getElementById(t.getAttribute('aria-controls')));
  const select = (i, focus = false) => {
    tabs.forEach((t, j) => {
      const on = i === j;
      t.setAttribute('aria-selected', String(on));
      t.tabIndex = on ? 0 : -1;
      panels[j].hidden = !on;
    });
    if (focus) tabs[i].focus();
    tabs[i].scrollIntoView({ block: 'nearest', inline: 'nearest' });
  };
  tabs.forEach((tab, i) => {
    tab.addEventListener('click', () => select(i));
    tab.addEventListener('keydown', (e) => {
      const keys = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };
      if (e.key in keys) {
        e.preventDefault();
        select((i + keys[e.key] + tabs.length) % tabs.length, true);
      } else if (e.key === 'Home') {
        e.preventDefault();
        select(0, true);
      } else if (e.key === 'End') {
        e.preventDefault();
        select(tabs.length - 1, true);
      }
    });
  });
  panels.forEach((p, j) => (p.hidden = j !== 0));
}

// "Falar com um especialista em …" pre-selects the segment in the form.
const segmentSelect = document.getElementById('f-segmento');
document.querySelectorAll('[data-pick-segment]').forEach((a) =>
  a.addEventListener('click', () => {
    const value = a.closest('[data-segment]')?.dataset.segment;
    if (value && segmentSelect) segmentSelect.value = value;
  }),
);

// Contact form: prototype only, nothing is sent anywhere.
const form = document.getElementById('form-contato');
form?.addEventListener('submit', (e) => {
  e.preventDefault();
  const status = form.querySelector('.form-status');
  const name = (form.elements.nome.value || '').trim().split(/\s+/)[0];
  status.textContent = `Obrigado, ${name}! Este é um protótipo: o envio está desativado nesta versão.`;
  status.classList.add('is-visible');
});
