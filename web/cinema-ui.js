// The Cinema switch and its list of effects.
import { EFFECTS, ALL } from './gpu/core.js';

export function initCinema(engine, overlay) {
  const root = document.getElementById('cinema');
  if (!engine.canCinema) { root.remove(); return { allow() {}, remove() {} }; }
  const toggle = root.querySelector('#cinema-toggle'), more = root.querySelector('#cinema-more'), list = root.querySelector('#cinema-list');
  let wanted = new URLSearchParams(location.search).get('look') === 'cinema', allowed = true;
  try { wanted ||= localStorage.getItem('fringe-look') === 'cinema'; } catch (e) {}
  const show = () => {
    const on = wanted && allowed;
    engine.cinema = on; overlay.cinema = on;
    toggle.setAttribute('aria-pressed', on);
    more.hidden = !on;
    if (!on) { list.hidden = true; more.setAttribute('aria-expanded', false); }
  };
  toggle.onclick = () => {
    if (!allowed) return;
    wanted = !wanted; show();
    try { localStorage.setItem('fringe-look', wanted ? 'cinema' : 'flat'); } catch (e) {}
  };
  more.onclick = () => { list.hidden = !list.hidden; more.setAttribute('aria-expanded', !list.hidden); };
  EFFECTS.forEach((name, i) => {
    const b = document.createElement('button');
    b.type = 'button'; b.textContent = name; b.setAttribute('aria-pressed', true);
    b.onclick = () => { engine.fx ^= 1 << i; b.setAttribute('aria-pressed', !!((engine.fx >> i) & 1)); };
    list.append(b);
  });
  engine.fx = ALL;
  // Keys go to the instrument, not to a button that still has focus.
  root.addEventListener('pointerup', () => setTimeout(() => document.activeElement?.blur()));
  if (!matchMedia('(prefers-reduced-motion: reduce)').matches) window.addEventListener('pointermove', e => {
    engine.look = [e.clientX / innerWidth * 2 - 1, e.clientY / innerHeight * 2 - 1];
  });
  show();
  return {
    allow(ok) { allowed = ok; toggle.disabled = !ok; show(); },
    remove() { root.remove(); overlay.cinema = false; },
  };
}
