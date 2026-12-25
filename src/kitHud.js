// The field kit on screen: toolbelt, shield, pickup ticker, what the reticle
// is on, and the pack window (B) with its slots and workbench.
import { isTouch } from './touchText.js';
import { GEAR, ITEMS, STACK, TOOLS, UPGRADES } from './inventory.js';
import { TECH_RECIPES } from './baseBuild.js';

const $ = (id) => document.getElementById(id);
const BLOCKED = { built: 'Built', gear: 'Find the gear first', cost: 'Not enough resources' };

export class KitHud {
  // on: { select(id), pack(), build(id), drop(item, n) }
  constructor(pack, on) {
    this.pack = pack;
    this.on = on;
    this.belt = $('toolbelt');
    this.heat = $('toolHeat');
    this.shieldEl = $('shield');
    this.gains = $('gains');
    this.bossEl = $('bossBar');
    this.dmgPops = $('dmgPops');
    this.aimEl = $('gearAim');
    this.hurtEl = $('hurt');
    this.fire = $('fireBtn');
    this.body = $('packBody');
    this.aimText = document.createElement('span');
    this.aimBar = document.createElement('span');
    this.aimBar.className = 'aim-bar';
    this.aimBar.innerHTML = '<i></i>';
    this.aimBar.hidden = true;
    this.aimEl.replaceChildren(this.aimText, this.aimBar);
    this.belt.innerHTML = TOOLS.map((id) => `<button type="button" class="tool-slot" data-tool="${id}" tabindex="-1" title="${GEAR[id].name} (${GEAR[id].tool})"><kbd>${GEAR[id].tool}</kbd><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS[id]}</svg></button>`).join('')
      + `<button type="button" class="tool-slot bag" data-tool="bag" tabindex="-1" title="Field pack (B)"><kbd>B</kbd><svg viewBox="0 0 24 24" aria-hidden="true">${ICONS.bag}</svg><b id="bagFill"></b></button>`;
    this.belt.addEventListener('pointerdown', (e) => {
      const b = e.target.closest('[data-tool]');
      if (!b) return;
      e.preventDefault();
      if (b.dataset.tool === 'bag') on.pack(); else on.select(b.dataset.tool);
    });
    this.body.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.build) on.build(b.dataset.build);
      else if (b.dataset.deploy) on.deploy?.(b.dataset.deploy);
      else if (b.dataset.drop) on.drop(b.dataset.drop, Number(b.dataset.n));
      // The click redrew the list: keep keyboard and pad focus where it was.
      const again = b.dataset.build ? this.body.querySelector(`[data-build="${b.dataset.build}"]`) : null;
      (again && !again.disabled ? again : this.body.querySelector('button:not([disabled])') ?? $('packClose')).focus({ preventScroll: true });
    });
    this.state = {};
  }

  // Inventory changed.
  refresh() {
    const { pack } = this;
    for (const b of this.belt.querySelectorAll('.tool-slot')) if (b.dataset.tool !== 'bag') b.hidden = !pack.has(b.dataset.tool);
    $('bagFill').textContent = `${pack.slots.length}/${pack.capacity}`;
    this.anything = pack.codex.gear.size > 0 || pack.slots.length > 0;
    if (!$('packModal').hidden) this.render();
  }

  // Every frame; touches the DOM only for what changed.
  update(s) {
    const was = this.state, set = (k, v, fn) => { if (was[k] !== v) { was[k] = v; fn(v); } };
    set('belt', this.anything && s.allowed, (v) => { this.belt.hidden = !v; });
    set('tool', s.ready ? s.tool : null, (v) => {
      for (const b of this.belt.children) b.classList.toggle('on', b.dataset.tool === v);
      document.body.classList.toggle('tool-drawn', Boolean(v));
      this.fire.hidden = !isTouch || !v;
      this.fire.textContent = v === 'multitool' ? 'MINE' : v === 'grapple' ? 'HOOK' : 'FIRE';
    });
    const heat = s.ready && s.tool !== 'grapple' && s.heat > 0.01 ? Math.round(s.heat * 50) / 50 : 0;
    const oc = s.overclock > 0.01 ? Math.round(s.overclock * 50) / 50 : 0;
    set('heat', heat || oc, (v) => { this.heat.hidden = !v; this.heat.firstElementChild.style.transform = `scaleX(${v})`; });
    set('jam', s.jammed, (v) => this.heat.classList.toggle('jammed', v));
    set('sweet', Boolean(s.sweet), (v) => this.heat.classList.toggle('sweet', v));
    set('canVent', Boolean(s.canVent), (v) => this.heat.classList.toggle('can-vent', v));
    set('overclock', Boolean(oc), (v) => this.heat.classList.toggle('overclock', v));
    const shield = s.shield < 0.995 ? Math.max(0, Math.round(s.shield * 100)) : null;
    set('shield', shield, (v) => {
      this.shieldEl.hidden = v === null;
      if (v !== null) { this.shieldEl.firstElementChild.style.transform = `scaleX(${v / 100})`; this.shieldEl.classList.toggle('low', v < 35); }
    });
    const a = s.aim;
    const vs = s.visorScan;
    let text = '', color = '', bar = null;
    if (vs?.spec && (!vs.scanned || s.tool !== 'blaster' || !a?.warden)) {
      const pct = Math.round((vs.progress ?? 0) * 100);
      const dist = `${Math.round(vs.dist ?? 0)}m`;
      text = vs.scanned
        ? `✓ ${vs.spec.title} · ${vs.spec.stats} · ${dist}`
        : `SCANNING ${vs.spec.title} · ${pct}% · ${dist}`;
      color = vs.scanned ? '#7fffe0' : '#8ef4ff';
      bar = Math.max(0.02, Math.min(1, vs.progress ?? 0));
    } else if (a?.warden) {
      const dist = a.dist != null ? ` · ${a.dist}m` : '';
      const primeTag = a.primed ? ' · ⚡ PRIMED' : '';
      const visorTag = s.visor ? (s.lanceReady ? ' · LANCE READY' : ' · EYE ×1.75') : '';
      const label = a.charging ? 'CHARGING' : (a.name || 'WARDEN');
      text = `${label} · ${a.hp}/${a.maxHp}${dist}${primeTag}${visorTag}`;
      color = a.primed ? '#7ef6ff' : a.charging ? '#ffe07a' : a.boss ? '#ffd97a' : a.state === 'hostile' ? '#ff6a5a' : a.state === 'wary' ? '#ffc864' : '#8ef4ff';
      bar = Math.max(0, Math.min(1, a.hp / a.maxHp));
    } else if (s.canVent && !a?.deposit) {
      text = isTouch ? 'VENT READY' : 'THERMAL VENT READY · OVERCLOCK';
      color = '#7ef6ff';
    } else if (s.overclock > 0.02 && !a?.deposit) {
      text = `OVERCLOCK +40% · ${(s.overclock * 3.5).toFixed(1)}s`;
      color = '#7ef6ff';
    } else if (a?.deposit) {
      const dist = s.visor && a.dist != null ? ` · ${a.dist}m` : '';
      text = `${ITEMS[a.item].name} · ${a.deposit.left}${a.hot ? ' · HOT' : ''}${dist}`;
      color = a.hot ? '#ffd466' : ITEMS[a.item].color;
      bar = Math.max(0, Math.min(1, a.share ?? 1));
    } else if (a?.reach && a.dist != null) {
      text = `GRAPPLE · ${a.dist} m`;
      color = '#f5d27a';
    } else if (s.visor && s.tool === 'blaster') {
      text = s.lanceReady ? 'PLASMA LANCE · READY' : 'PLASMA LANCE · CHARGING';
      color = s.lanceReady ? '#ffe07a' : '#8ef4ff';
    }
    set('visor', Boolean(s.visor), (v) => { $('reticle')?.classList.toggle('visor-active', v); });
    const aimKey = `${text}|${color}|${bar === null ? '' : Math.round(bar * 50)}`;
    set('aim', aimKey, () => {
      this.aimEl.hidden = !text;
      if (!text) { this.aimText.textContent = ''; this.aimBar.hidden = true; return; }
      this.aimText.textContent = text;
      this.aimEl.style.color = color;
      this.aimBar.hidden = bar === null;
      if (bar !== null) this.aimBar.firstElementChild.style.transform = `scaleX(${bar})`;
    });
    set('reach', a?.reach ?? null, (v) => { $('reticle').classList.toggle('in-reach', v === true); $('reticle').classList.toggle('no-reach', v === false); });
    const boss = s.boss;
    const bossKey = boss ? `${Math.max(0, Math.ceil(boss.hp))}/${boss.maxHp}|${boss.site?.hostile ? 1 : 0}` : '';
    set('boss', bossKey, () => {
      if (!this.bossEl) return;
      this.bossEl.hidden = !boss;
      if (!boss) return;
      const pct = Math.max(0, Math.min(1, boss.hp / boss.maxHp));
      this.bossEl.querySelector('.boss-fill').style.transform = `scaleX(${pct})`;
      this.bossEl.querySelector('.boss-hp').textContent = `${Math.max(0, Math.ceil(boss.hp))} / ${boss.maxHp}`;
      this.bossEl.classList.toggle('hostile', Boolean(boss.site?.hostile));
    });
  }

  // Borderlands-style floating damage / crit / chain-arc popup near reticle.
  damagePop(amount, { crit = false, arc = false } = {}) {
    if (!this.dmgPops) return;
    const el = document.createElement('span');
    el.className = `dmg-pop${crit ? ' crit' : ''}${arc ? ' arc' : ''}`;
    el.textContent = arc ? `⚡${amount}` : crit ? `${amount}!` : String(amount);
    const ox = (Math.random() - 0.5) * 44;
    const oy = (Math.random() - 0.5) * 20;
    el.style.setProperty('--ox', `${ox.toFixed(0)}px`);
    el.style.setProperty('--oy', `${oy.toFixed(0)}px`);
    this.dmgPops.append(el);
    while (this.dmgPops.children.length > 8) this.dmgPops.firstElementChild.remove();
    setTimeout(() => el.remove(), 750);
  }

  // "+5 Ferrite", adding up while the same thing keeps coming.
  gain(item, n) {
    let row = this.gains.querySelector(`[data-item="${item}"]`);
    if (!row) {
      row = document.createElement('div');
      row.dataset.item = item;
      row.n = 0;
      row.style.color = ITEMS[item].color;
      this.gains.append(row);
    }
    row.n += n;
    row.textContent = `+${row.n} ${ITEMS[item].name}`;
    clearTimeout(row.timer);
    row.timer = setTimeout(() => row.remove(), 2600);
  }

  hitMark(crit = false) {
    const el = $('reticle');
    el.classList.remove('hit', 'crit');
    void el.offsetWidth;
    el.classList.add(crit ? 'crit' : 'hit');
  }
  hurt() { this._pulse(this.hurtEl, 'on'); }
  _pulse(el, cls) { el.classList.remove(cls); void el.offsetWidth; el.classList.add(cls); }

  render() {
    const { pack } = this, slots = pack.slots;
    const cells = Array.from({ length: pack.capacity }, (_, i) => {
      const s = slots[i];
      if (!s) return '<li class="empty"></li>';
      const it = ITEMS[s.id];
      return `<li style="--c:${it.color}"><i aria-hidden="true"></i><span>${it.name}</span><b>${s.n}<small>/${STACK}</small></b><button type="button" class="drop" data-drop="${s.id}" data-n="${s.n}" aria-label="Drop ${s.n} ${it.name}">Drop</button></li>`;
    }).join('');
    const gear = Object.entries(GEAR).map(([id, g]) => `<li class="${pack.has(id) ? 'has' : ''}"><b>${g.name}${g.tool && !isTouch ? ` <kbd>${g.tool}</kbd>` : ''}</b><span>${pack.has(id) ? g.desc : 'Not found yet. Its locker is on the survey map.'}</span></li>`).join('');
    const bench = Object.entries(UPGRADES).map(([id, u]) => {
      const why = pack.blocked(id);
      const cost = Object.entries(u.cost).map(([item, n]) => `<em class="${pack.count(item) >= n ? 'ok' : ''}" style="--c:${ITEMS[item].color}">${ITEMS[item].name} ${why === 'built' ? n : `${Math.min(pack.count(item), n)}/${n}`}</em>`).join('');
      return `<li class="${why === 'built' ? 'has' : ''}"><div><b>${u.name}</b><span>${u.desc}</span><div class="cost">${cost}</div></div>
        <button type="button" class="btn${why ? '' : ' accent'}" data-build="${id}" ${why ? 'disabled' : ''} title="${why ? BLOCKED[why] : 'Build'}">${why === 'built' ? 'Built' : 'Build'}</button></li>`;
    }).join('');
    const deployable = Object.values(TECH_RECIPES).map((r) => {
      const can = Object.entries(r.cost).every(([item, n]) => pack.count(item) >= n);
      const cost = Object.entries(r.cost).map(([item, n]) => `<em class="${pack.count(item) >= n ? 'ok' : ''}" style="--c:${ITEMS[item].color}">${ITEMS[item].name} ${Math.min(pack.count(item), n)}/${n}</em>`).join('');
      return `<li><div><b>${r.name}</b><span>${r.note}</span><div class="cost">${cost}</div></div>
        <button type="button" class="btn${can ? ' accent' : ''}" data-deploy="${r.id}" ${can ? '' : 'disabled'}>Deploy</button></li>`;
    }).join('');
    this.body.innerHTML = `
      <section><h3>Pack <small>${slots.length} of ${pack.capacity} slots</small></h3><ul class="pack-grid">${cells}</ul>
        <h3>Gear</h3><ul class="pack-gear">${gear}</ul></section>
      <section><h3>Workbench</h3><ul class="pack-bench">${bench}</ul>
        <h3>Deployable Field Tech <small>Place outdoors on Serath</small></h3><ul class="pack-bench">${deployable}</ul></section>`;
  }
}

const ICONS = {
  multitool: '<path d="M4 9h9v5H4zM6 14v5h3v-5M13 10.5h3M13 12.5h3M18 11.5l4-3M18 11.5h4M18 11.5l4 3"/>',
  blaster: '<path d="M2 8h17v5h-8l-1.5 6H5l1.5-6H2zM19 9.5h3v2h-3M8 8V5.5h5V8"/>',
  grapple: '<path d="M12 21v-9M12 12c-5 0-7-3-7-7M12 12c5 0 7-3 7-7M12 12V3M3 7l2-3 2 3M17 7l2-3 2 3"/>',
  bag: '<path d="M6 8h12v12H6zM9 8V5.5a3 3 0 0 1 6 0V8M9 13h6v3H9z"/>',
};
