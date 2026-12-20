// Boot -> Title -> save -> reload -> Continue -> Pause -> Reset all, driven through the real DOM.
// The speedrun boots with ?debug=1 and never shows the Title, so this phase navigates the same
// Chrome to ?title=1 (plus debug=1 only to read state back through window.__lilac).
const SETTINGS_KEY = 'lilac-frontier-settings-v1';
const SAVE_KEY = 'solistation-save-v1';
const CODEX_KEY = 'solistation-codex-v1';
// A reset codex persists as a pristine record (the bay is logged once the world runs) rather than disappearing.
const pristineCodex = (raw) => {
  if (raw === null) return true;
  const c = JSON.parse(raw);
  return c.crystals.length === 0 && c.logs.length === 0 && c.milestones.length === 0 && c.zones.length <= 1;
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function runLifecycle(cdp, baseUrl, { loadMs = 120000 } = {}) {
  const checks = [];
  const check = (name, ok, detail = '') => checks.push({ name, ok: Boolean(ok), detail: ok ? '' : String(detail) });
  const ev = async (expression) => {
    const r = await cdp.send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result?.value;
  };
  const waitFor = async (expression, label, ms = 20000) => {
    const t0 = Date.now();
    while (Date.now() - t0 < ms) {
      if (await ev(expression).catch(() => false)) return true;
      await sleep(100);
    }
    throw new Error(`lifecycle: timed out waiting for ${label}`);
  };
  const boot = async () => {
    const nav = await cdp.send('Page.navigate', { url: baseUrl });
    if (nav.errorText) throw new Error(`lifecycle navigation failed: ${nav.errorText}`);
    await waitFor('Boolean(window.__lilac?.menu?.titleOpen)', 'Title screen', loadMs);
  };
  const press = (code) => ev(`window.dispatchEvent(new KeyboardEvent('keydown', { code: ${JSON.stringify(code)}, bubbles: true, cancelable: true }))`);
  const click = (id) => ev(`document.getElementById(${JSON.stringify(id)}).click()`);
  const visible = (id) => ev(`(() => { const e = document.getElementById(${JSON.stringify(id)}); return Boolean(e) && !e.hidden && e.offsetParent !== null; })()`);
  const text = (id) => ev(`document.getElementById(${JSON.stringify(id)}).textContent`);
  const store = (key) => ev(`localStorage.getItem(${JSON.stringify(key)})`);

  // Land on the app origin, then wipe storage so the next boot is a cold one.
  await cdp.send('Page.navigate', { url: baseUrl });
  await sleep(500);
  await ev('localStorage.clear(), sessionStorage.clear(), true');

  // 1. Cold Title boot
  await boot();
  check('lifecycle: cold boot shows Title', await visible('titleScreen'));
  check('lifecycle: Continue hidden on empty storage', !(await visible('titleContinue')));
  check('lifecycle: New reads "Begin expedition"', (await text('titleNew')) === 'Begin expedition', await text('titleNew'));
  // The title opens before the first frame, so no expedition tick logs the bay.
  check('lifecycle: cold Title boot writes no codex', (await store(CODEX_KEY)) === null, await store(CODEX_KEY));
  await click('titleHow');
  check('lifecycle: Controls overlay opens', await ev(`document.getElementById('titleScreen').classList.contains('show-controls')`));
  await click('titleClose');
  check('lifecycle: Close hides Controls', !(await ev(`document.getElementById('titleScreen').classList.contains('show-controls')`)));
  await click('titleHow');
  await ev(`document.getElementById('titleClose').dispatchEvent(new KeyboardEvent('keydown', { code: 'Escape', bubbles: true }))`);
  check('lifecycle: Escape hides Controls', !(await ev(`document.getElementById('titleScreen').classList.contains('show-controls')`)));

  // 2. Begin, change settings, save position, reload
  await click('titleNew');
  await waitFor(`!window.__lilac.menu.titleOpen`, 'Title to close');
  check('lifecycle: Begin closes Title', !(await visible('titleScreen')));
  await ev(`(() => { const f = document.getElementById('fov'); f.value = '85'; f.dispatchEvent(new Event('input', { bubbles: true }));
    const m = document.getElementById('muted'); m.checked = true; m.dispatchEvent(new Event('input', { bubbles: true })); m.dispatchEvent(new Event('change', { bubbles: true })); })()`);
  const saved = JSON.parse((await store(SETTINGS_KEY)) || 'null');
  check('lifecycle: settings persisted', saved && saved.fov === 85 && saved.muted === true, JSON.stringify(saved));
  await waitFor(`window.__lilac.controls.grounded && window.__lilac.controls.mode === 'walk'`, 'player grounded');
  await press('Escape');
  await waitFor(`window.__lilac.menu.pauseOpen`, 'Pause menu');
  check('lifecycle: Escape opens Pause and saves position', (await store(SAVE_KEY)) !== null);
  await boot();

  // 3. Reload: Continue, restored settings
  check('lifecycle: Continue visible after reload', await visible('titleContinue'));
  const status = await text('titleStatus');
  check('lifecycle: Title status summarises progress', /Chapter \d+ ·/.test(status), status);
  const ui = await ev(`({ fov: window.__lilac.settings.fov, muted: window.__lilac.settings.muted, fovInput: document.getElementById('fov').value, mutedInput: document.getElementById('muted').checked })`);
  check('lifecycle: settings restored into state and controls', ui.fov === 85 && ui.muted === true && ui.fovInput === '85' && ui.mutedInput === true, JSON.stringify(ui));
  await click('titleContinue');
  await waitFor(`!window.__lilac.menu.titleOpen`, 'Title to close after Continue');
  check('lifecycle: Continue enters the world', !(await visible('titleScreen')));

  // Pause menu: open, resume, return to Title, two-click erase guard
  await waitFor(`window.__lilac.controls.grounded`, 'player grounded after Continue');
  await press('Escape');
  await waitFor(`window.__lilac.menu.pauseOpen`, 'Pause menu after Continue');
  check('lifecycle: Pause menu visible', await visible('pauseMenu'));
  await click('pauseResume');
  check('lifecycle: Resume closes Pause', !(await visible('pauseMenu')));
  await press('Escape');
  await waitFor(`window.__lilac.menu.pauseOpen`, 'Pause menu again');
  await click('pauseTitle');
  await waitFor(`window.__lilac.menu.titleOpen`, 'Title from Pause');
  await click('titleNew');
  check('lifecycle: first New click asks for confirmation', (await text('titleNew')) === 'Erase progress and start over?' && await ev(`document.getElementById('titleNew').classList.contains('danger')`), await text('titleNew'));
  check('lifecycle: confirmation keeps progress and Title', (await store(SAVE_KEY)) !== null && await visible('titleScreen'));

  // 4. Reset all
  await click('titleContinue');
  await waitFor(`!window.__lilac.menu.titleOpen`, 'Title to close before reset');
  await ev(`window.__lilac.ui.togglePanel(true)`);
  // Reset all is ignored while a screen fade is running (slow CI), so retry until it lands.
  // The button is a two-click confirmation: the first click only arms it.
  await click('resetAll');
  const armed = await ev(`document.getElementById('resetAll').classList.contains('danger')`);
  check('lifecycle: Reset all asks for confirmation first', armed && (await ev('window.__lilac.settings.fov')) === 85);
  for (let i = 0; i < 100 && (await ev('window.__lilac.settings.fov')) !== 70; i++) {
    await click('resetAll');
    await sleep(200);
  }
  const after = await ev(`({ settings: JSON.stringify(window.__lilac.settings) })`);
  const defaults = await ev(`import('/src/ui.js').then((m) => JSON.stringify(m.DEFAULTS))`);
  const live = JSON.parse(after.settings);
  const want = JSON.parse(defaults);
  check('lifecycle: Reset all restores DEFAULTS', Object.keys(want).every((k) => live[k] === want[k]), after.settings);
  // apply() re-persists the (now default) settings, so the key may hold DEFAULTS rather than be absent.
  const leftover = JSON.parse((await store(SETTINGS_KEY)) || 'null');
  const keys = { settings: leftover, save: await store(SAVE_KEY), codex: await store(CODEX_KEY) };
  check('lifecycle: Reset all clears persisted storage',
    (leftover === null || Object.keys(want).every((k) => leftover[k] === want[k])) && keys.save === null && pristineCodex(keys.codex), JSON.stringify(keys));
  await boot();
  // Leaving the world saves the player's position (pagehide), so Continue may legitimately
  // reappear after the reload; what must be gone is the survey progress.
  const fresh = await ev(`window.__lilac.codex.summary().score`);
  check('lifecycle: reload after Reset all starts with no survey progress', fresh <= 1, fresh);

  return checks;
}
