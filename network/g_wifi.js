// Wi-Fi Survey: place APs on a floor plan, pick channels, read the heat map
(() => {
const {esc, one, shuffle, pick, run, choose, rec, beep} = NET;
const MAT = {dry: [3, '#9fb6cf', 'drywall'], glass: [2, '#7fe0ff', 'glass'], brick: [8, '#c98b6b', 'brick'], conc: [12, '#d8d8d8', 'concrete'], metal: [20, '#facc15', 'metal']};
const CH24 = [1, 3, 6, 9, 11], CH5 = [36, 44, 149, 157];
const PLANS = [
  {name: 'Branch office', w: 30, h: 20, max: 2, mw: [27, 17], walls: [['dry', 0, 8, 12, 8], ['dry', 12, 0, 12, 6], ['glass', 12, 8, 30, 8], ['dry', 22, 12, 22, 20], ['dry', 22, 12, 30, 12]], rooms: [[2, 3, 'Office'], [18, 3, 'Conference'], [5, 14, 'Open desks'], [24, 16, 'Kitchen']]},
  {name: 'Headquarters floor', w: 42, h: 26, max: 4, mw: [4, 23], walls: [['conc', 18, 9, 24, 9], ['conc', 18, 9, 18, 17], ['conc', 24, 9, 24, 17], ['metal', 18, 17, 24, 17], ['dry', 0, 18, 12, 18], ['glass', 30, 0, 30, 10], ['dry', 30, 16, 42, 16], ['brick', 12, 18, 12, 26]], rooms: [[19, 13, 'Stairs + lift'], [3, 21, 'Break room'], [33, 5, 'Boardroom'], [33, 20, 'Lab'], [5, 6, 'Open plan']]},
  {name: 'Warehouse and offices', w: 50, h: 30, max: 5, mw: [46, 3], walls: [['brick', 0, 10, 16, 10], ['brick', 16, 0, 16, 10], ['metal', 22, 14, 32, 14], ['metal', 35, 14, 46, 14], ['metal', 22, 20, 32, 20], ['metal', 35, 20, 46, 20], ['metal', 22, 26, 32, 26], ['metal', 35, 26, 46, 26], ['glass', 40, 0, 40, 7], ['dry', 40, 7, 50, 7]], rooms: [[3, 5, 'Offices'], [30, 8, 'Loading dock'], [27, 17, 'Racks (metal)'], [42, 3, 'Canteen']]},
];
const segX = (ax, ay, bx, by, cx, cy, dx, dy) => { const d = (bx - ax) * (dy - cy) - (by - ay) * (dx - cx); if (!d) return false; const t = ((cx - ax) * (dy - cy) - (cy - ay) * (dx - cx)) / d, u = ((cx - ax) * (by - ay) - (cy - ay) * (bx - ax)) / d; return t > 0 && t < 1 && u >= 0 && u <= 1; };
const rssi = (ap, x, y, plan) => { const d = Math.max(1, Math.hypot(ap.x - x, ap.y - y)); let r = -38 - 25 * Math.log10(d) - (ap.ch > 14 ? 4 : 0); for (const w of plan.walls) if (segX(ap.x, ap.y, x, y, w[1], w[2], w[3], w[4])) r -= MAT[w[0]][0]; return r; };
const overl = (a, b) => (a.ch > 14) === (b.ch > 14) && (a.ch > 14 ? a.ch === b.ch : Math.abs(a.ch - b.ch) < 5);
function evalPlan(plan, aps, step = 1) {
  let cells = 0, cov = 0, conflict = null; const best = [];
  for (let y = step / 2; y < plan.h; y += step) for (let x = step / 2; x < plan.w; x += step) { cells++; const rs = aps.map(a => rssi(a, x, y, plan)); const m = Math.max(-200, ...rs); if (m >= -67) cov++;
    if (!conflict) for (let i = 0; i < aps.length; i++) for (let j = i + 1; j < aps.length; j++) if (overl(aps[i], aps[j]) && rs[i] >= -67 && rs[j] >= -67) conflict = [i, j]; }
  const mw = aps.findIndex(a => a.ch <= 14 && rssi(a, plan.mw[0], plan.mw[1], plan) >= -67);
  const bad24 = aps.findIndex(a => a.ch <= 14 && ![1, 6, 11].includes(a.ch));
  return {cov: cells ? cov / cells : 0, conflict, mw, bad24};
}
function survey(el, plan, fin) {
  const aps = []; let sel = -1, drag = -1, submitted = false;
  el.innerHTML = `<p class="q">${esc(plan.name)}: cover the floor with ${plan.max} access points or fewer.</p>
  <div class="grid2" style="grid-template-columns:minmax(0,2fr) minmax(0,1fr)"><div><canvas id="wf" width="${plan.w * 18}" height="${plan.h * 18}" style="width:100%;height:auto;border:1.5px solid var(--line2);border-radius:4px;touch-action:none;cursor:crosshair" aria-label="Floor plan. Click to place an access point, drag to move it."></canvas>
  <p class="pill">Click an empty spot to place an AP. Drag an AP to move it. Signal: <span style="color:#34d399">■ −55 or better</span> <span style="color:#b6e35a">■ to −67</span> <span style="color:#f39a4b">■ to −75</span> <span style="color:#f87171">■ weaker</span>. Walls: ${Object.values(MAT).map(m => `<span style="color:${m[1]}">${m[2]} −${m[0]} dB</span>`).join(', ')}.</p></div>
  <div><span class="tape">SURVEY GOALS</span><ul class="olist" id="wf-g" style="font-size:14px;margin-top:8px"></ul><div id="wf-ap" style="margin-top:10px"></div><button class="go" id="wf-go" style="width:100%;margin-top:10px">Submit survey</button></div></div><div class="fbx"></div>`;
  const cv = el.querySelector('#wf'), cx = cv.getContext('2d'), S = 18;
  const goals = () => { const r = evalPlan(plan, aps, 1);
    return [[`Coverage at −67 dBm or better on 90% of the floor (now ${Math.round(r.cov * 100)}%)`, r.cov >= .9, 'Voice and video want −67 dBm or better. Place APs so their cells overlap a little.'],
      ['No overlapping channels between neighbors', aps.length > 0 && !r.conflict, 'Neighbors on the same or overlapping channel cause co-channel interference. In 2.4 GHz only 1, 6 and 11 do not overlap.'],
      ['2.4 GHz APs use only channels 1, 6 or 11', aps.length > 0 && r.bad24 < 0, 'Channels like 3 or 9 overlap two of the clean channels at once.'],
      ['Microwave area served on 5 GHz, not 2.4 GHz', aps.length > 0 && r.mw < 0, 'Microwave ovens leak around 2.45 GHz. Serve that area from a 5 GHz AP.'],
      [`${plan.max} APs or fewer`, aps.length > 0 && aps.length <= plan.max]]; };
  const draw = () => { cx.clearRect(0, 0, cv.width, cv.height); cx.fillStyle = '#030812'; cx.fillRect(0, 0, cv.width, cv.height);
    if (aps.length) for (let y = 0; y < plan.h; y += .5) for (let x = 0; x < plan.w; x += .5) { const m = Math.max(...aps.map(a => rssi(a, x + .25, y + .25, plan))); cx.fillStyle = m >= -55 ? 'rgba(70,192,111,.55)' : m >= -67 ? 'rgba(182,227,90,.42)' : m >= -75 ? 'rgba(243,154,75,.35)' : 'rgba(255,107,107,.22)'; cx.fillRect(x * S, y * S, S / 2 + .5, S / 2 + .5); }
    cx.strokeStyle = 'rgba(220,235,255,.12)'; cx.lineWidth = 1; for (let x = 0; x <= plan.w; x += 2) { cx.beginPath(); cx.moveTo(x * S, 0); cx.lineTo(x * S, cv.height); cx.stroke(); } for (let y = 0; y <= plan.h; y += 2) { cx.beginPath(); cx.moveTo(0, y * S); cx.lineTo(cv.width, y * S); cx.stroke(); }
    plan.walls.forEach(w => { cx.strokeStyle = MAT[w[0]][1]; cx.lineWidth = w[0] === 'glass' ? 3 : 6; cx.beginPath(); cx.moveTo(w[1] * S, w[2] * S); cx.lineTo(w[3] * S, w[4] * S); cx.stroke(); });
    cx.strokeStyle = '#67e8f9'; cx.lineWidth = 4; cx.strokeRect(2, 2, cv.width - 4, cv.height - 4);
    cx.font = '600 13px Share Tech Mono'; cx.fillStyle = '#e6f1ff'; plan.rooms.forEach(r => cx.fillText(r[2].toUpperCase(), r[0] * S, r[1] * S));
    cx.fillStyle = '#facc15'; cx.fillRect(plan.mw[0] * S - 12, plan.mw[1] * S - 9, 24, 18); cx.fillStyle = '#1b1b1b'; cx.font = '700 11px Share Tech Mono'; cx.fillText('MW', plan.mw[0] * S - 9, plan.mw[1] * S + 4);
    aps.forEach((a, i) => { cx.beginPath(); cx.arc(a.x * S, a.y * S, 15, 0, 7); cx.fillStyle = i === sel ? '#facc15' : '#facc15'; cx.fill(); cx.lineWidth = 3; cx.strokeStyle = a.ch > 14 ? '#22d3ee' : '#f472b6'; cx.stroke(); cx.fillStyle = '#1b1b1b'; cx.font = '700 12px Share Tech Mono'; cx.textAlign = 'center'; cx.fillText(a.ch, a.x * S, a.y * S + 4); cx.textAlign = 'left'; });
    el.querySelector('#wf-g').innerHTML = goals().map(g => `<li style="grid-template-columns:24px minmax(0,1fr)"><b style="color:${g[1] ? 'var(--ok)' : 'var(--mute)'}">${g[1] ? '✓' : '○'}</b><span>${esc(g[0])}</span></li>`).join('');
    const ap = aps[sel]; el.querySelector('#wf-ap').innerHTML = ap ? `<p class="pill">AP ${sel + 1} channel · <span style="color:#f472b6">2.4 GHz</span> / <span style="color:#22d3ee">5 GHz</span></p><div class="chips">${[...CH24, ...CH5].map(c => `<button data-ch="${c}" class="${c === ap.ch ? 'sel' : ''}" style="min-height:38px;padding:4px 10px;border-color:${c > 14 ? '#22d3ee' : '#f472b6'}">${c}</button>`).join('')}</div><button class="no" id="wf-rm" style="min-height:38px">Remove AP ${sel + 1}</button>` : `<p class="pill">${aps.length < plan.max ? 'Place an AP on the plan.' : 'Select an AP to change its channel.'}</p>`;
    el.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { aps[sel].ch = +b.dataset.ch; beep('tick'); draw(); });
    const rm = el.querySelector('#wf-rm'); rm && (rm.onclick = () => { aps.splice(sel, 1); sel = -1; draw(); }); };
  const pos = e => { const r = cv.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * plan.w, (e.clientY - r.top) / r.height * plan.h]; };
  cv.onpointerdown = e => { if (submitted) return; const [x, y] = pos(e), hit = aps.findIndex(a => Math.hypot(a.x - x, a.y - y) < 1.4);
    if (hit >= 0) { sel = hit; drag = hit; cv.setPointerCapture(e.pointerId); }
    else if (aps.length < plan.max) { aps.push({x, y, ch: [1, 6, 11, 1][aps.length]}); sel = aps.length - 1; drag = sel; cv.setPointerCapture(e.pointerId); beep('tick'); }
    draw(); };
  let raf = 0; cv.onpointermove = e => { if (drag < 0) return; const [x, y] = pos(e); aps[drag].x = Math.max(.5, Math.min(plan.w - .5, x)); aps[drag].y = Math.max(.5, Math.min(plan.h - .5, y)); if (!raf) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  cv.onpointerup = () => { drag = -1; };
  el.querySelector('#wf-go').onclick = () => { if (!aps.length) return; submitted = true; const g = goals(), n = g.filter(x => x[1]).length; g.forEach(x => rec('2.3', x[1]));
    el.querySelector('#wf-go').disabled = true; beep(n === g.length ? 'ok' : 'no');
    el.querySelector('.fbx').innerHTML = `<div class="fb ${n === g.length ? '' : 'bad'} pop"><b>${n} of ${g.length} survey goals met.</b> ${g.filter(x => !x[1]).map(x => esc(x[2])).join(' ')}</div>`;
    fin(n / g.length, g.find(x => !x[1]) && g.find(x => !x[1])[2]); };
  draw();
}
const MC = [
  {obj: '2.3', q: 'Which 802.11 standard is Wi-Fi 6, adding OFDMA and BSS coloring on 2.4 and 5 GHz?', choices: ['802.11ax', '802.11ac', '802.11n', '802.11g'], expl: 'Wi-Fi 4 = n, Wi-Fi 5 = ac (5 GHz only), Wi-Fi 6 = ax, and Wi-Fi 6E adds 6 GHz.'},
  {obj: '2.3', q: 'Which security setting replaces the WPA2 pre-shared key handshake with SAE?', choices: ['WPA3-Personal', 'WPA2-Enterprise', 'WEP', 'Open with captive portal'], expl: 'WPA3 uses Simultaneous Authentication of Equals, which resists offline dictionary attacks against the passphrase.'},
  {obj: '2.3', q: 'Laptops cling to a distant AP instead of roaming to a closer one. Which setting helps most?', choices: ['Lower AP transmit power so cells are smaller and clients roam', 'Raise every AP to maximum power', 'Hide the SSID', 'Switch to channel 3'], expl: 'Sticky clients and big cells go together. Smaller cells and minimum RSSI settings push roaming.'},
  {obj: '2.3', q: 'What does band steering do?', choices: ['Nudges dual-band clients onto 5 GHz', 'Bonds two channels into one', 'Moves APs to new channels at night', 'Hides the 2.4 GHz SSID'], expl: 'Band steering delays 2.4 GHz responses so capable clients join the less crowded 5 GHz band.'},
  {obj: '5.4', q: 'Users near the break room drop off Wi-Fi at lunch time only. Likely cause?', choices: ['Microwave interference on 2.4 GHz', 'DHCP scope exhaustion', 'A DNS outage', 'An expired certificate'], expl: 'Microwaves emit near 2.45 GHz. Move nearby clients to 5 GHz or relocate the AP.'},
  {obj: '2.3', q: 'Wider channels give more throughput. Why avoid 80 MHz channels in a dense 5 GHz deployment?', choices: ['There are only a few non-overlapping 80 MHz channels, so neighbors collide', '80 MHz only works on 2.4 GHz', 'They require WEP', 'They disable MU-MIMO'], expl: 'Channel bonding eats spectrum. Dense sites usually stick to 20 or 40 MHz for more clean channels.'},
  {obj: '2.3', q: 'Which antenna would you use to link two buildings 300 m apart?', choices: ['Directional (Yagi or parabolic)', 'Omnidirectional dipole', 'The laptop internal antenna', 'A leaky coax'], expl: 'Directional antennas focus energy in one direction for point-to-point bridges.'},
  {obj: '5.4', q: 'Signal is strong (−50 dBm) but throughput is poor and retries are high. Which reading is most likely bad?', choices: ['Signal-to-noise ratio, because the noise floor is high', 'The SSID length', 'The DHCP lease time', 'The MAC address'], expl: 'Strong signal with a high noise floor still gives a low SNR, which forces low data rates and retries.'},
];
NET.reg({id: 'wifi', name: 'Wi-Fi Survey', room: 'HQ, top floor', sheet: 'NC-05', obj: '2.3 5.4',
  blurb: 'Run a predictive site survey. Place access points, choose channels and read a live signal heat map.',
  how: 'Click to place, drag to move, pick a channel for each AP. Hit the goals, then answer two wireless questions.',
  icon: `<svg viewBox="0 0 96 96"><circle cx="48" cy="60" r="6" fill="#f472b6"/>${[16, 28, 40].map(r => `<path d="M${48 - r} ${60 - r * .2}A${r} ${r} 0 0 1 ${48 + r} ${60 - r * .2}" fill="none" stroke="#67e8f9" stroke-width="4"/>`).join('')}</svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x},${y})"><circle cx="${w * .3}" cy="${h * .6}" r="26" fill="rgba(70,192,111,.35)"/><circle cx="${w * .7}" cy="${h * .55}" r="26" fill="rgba(91,155,255,.35)"/><circle cx="${w * .3}" cy="${h * .6}" r="5" fill="#facc15"/><circle cx="${w * .7}" cy="${h * .55}" r="5" fill="#facc15"/></g>`,
  levels: [['Branch office', '2 APs, drywall and glass'], ['Headquarters floor', '4 APs, concrete core and a lift'], ['Warehouse', '5 APs around metal racking']],
  play(lvl, ctx) { const q = pick(MC, 2); run(ctx, [(el, f) => survey(el, PLANS[lvl], f), (el, f) => choose(el, q[0], f), (el, f) => choose(el, q[1], f)]); },
});
NET._wifi = {PLANS, evalPlan};
})();
