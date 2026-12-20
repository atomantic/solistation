// Keyboard focus management for modal overlays (role="dialog", aria-modal).
// trapFocus() records where focus was, moves it into the overlay and keeps
// Tab / Shift+Tab cycling inside it; releaseFocus() hands focus back. Open
// overlays stack, so the most recently opened one owns Tab.

const FOCUSABLE = 'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

export function isVisible(el) {
  if (!el?.isConnected) return false;
  if (el.checkVisibility) return el.checkVisibility({ visibilityProperty: true });
  return el.getClientRects().length > 0;
}

// The overlay's tabbable elements in document order. Roving-tabindex widgets
// (the Codex tablist) keep their inactive members at tabindex -1, so those stay out.
export function focusableIn(root) {
  return [...root.querySelectorAll(FOCUSABLE)]
    .filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') && !el.closest('[inert]') && isVisible(el));
}

function keyboardFocused(el) {
  try { return el.matches(':focus-visible'); } catch { return false; }
}

const traps = []; // { root, returnTo }

function focusEl(el) {
  if (!el) return;
  if (el.tabIndex < 0 && !el.hasAttribute('tabindex')) el.setAttribute('tabindex', '-1');
  el.focus({ preventScroll: true });
}

// The innermost overlay still on screen; entries whose overlay was hidden
// without releaseFocus() are dropped here.
function activeTrap() {
  while (traps.length) {
    const top = traps[traps.length - 1];
    if (isVisible(top.root)) return top;
    traps.pop();
  }
  return null;
}

function onKeydown(e) {
  // Gamepad buttons arrive as synthetic key events (gamepad.js maps View to
  // Tab to toggle the Codex); those never move focus, so leave them alone.
  if (e.key !== 'Tab' || !e.isTrusted || e.altKey || e.ctrlKey || e.metaKey) return;
  const trap = activeTrap();
  if (!trap) return;
  e.preventDefault();
  const items = focusableIn(trap.root);
  if (!items.length) { focusEl(trap.root); return; }
  const idx = items.indexOf(document.activeElement);
  const dir = e.shiftKey ? -1 : 1;
  const next = idx < 0 ? (dir > 0 ? 0 : items.length - 1) : (idx + dir + items.length) % items.length;
  items[next].focus(); // scrolls a control below the fold of a long overlay into view
}

if (typeof window !== 'undefined') window.addEventListener('keydown', onKeydown, true);

// initial: the element to focus (default: the overlay's first tabbable
// element, else the overlay itself); pass false to leave focus where it is.
// returnTo: where releaseFocus() sends focus (default: the element focused
// now, if the keyboard focused it).
export function trapFocus(root, { initial, returnTo } = {}) {
  if (!root) return;
  const existing = traps.findIndex((t) => t.root === root);
  let saved = returnTo;
  if (existing >= 0) {
    saved ??= traps[existing].returnTo;
    traps.splice(existing, 1);
  } else if (saved === undefined) {
    // Only a keyboard-focused trigger is worth returning to. A HUD button the
    // mouse clicked would otherwise keep focus after the overlay closes and
    // swallow Space / Enter meant for the world (util.js keyBlockedByTarget).
    const active = document.activeElement;
    saved = active && active !== document.body && !root.contains(active) && keyboardFocused(active) ? active : null;
  }
  traps.push({ root, returnTo: saved });
  if (initial === false) return;
  focusEl(initial || focusableIn(root)[0] || root);
}

// Forget the overlay's trap and, unless restore is false, focus the element
// recorded when it opened, or the world canvas when that element is gone or
// hidden. Focus that already moved somewhere else (another overlay) is left
// alone. Returns the recorded element so a replacement overlay can inherit it.
export function releaseFocus(root, { restore = true } = {}) {
  const idx = traps.findIndex((t) => t.root === root);
  if (idx < 0) return null;
  const [{ returnTo }] = traps.splice(idx, 1);
  const active = document.activeElement;
  if (restore && (!active || active === document.body || root.contains(active))) {
    if (isVisible(returnTo)) returnTo.focus({ preventScroll: true });
    // A trigger that became disabled or inert meanwhile refuses focus silently.
    if (document.activeElement !== returnTo) document.getElementById('scene')?.focus({ preventScroll: true });
  }
  return returnTo;
}
