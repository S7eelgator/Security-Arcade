// NetOps Campus core: progress, routing, hub map, shared helpers
window.NET = (() => {
const S = window.SEC, app = document.getElementById('app');
const $ = s => document.querySelector(s);
const esc = v => String(v).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const shuffle = a => { a = a.slice(); for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const pick = (a, n) => shuffle(a).slice(0, n);
const one = a => a[Math.floor(Math.random() * a.length)];
const rint = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
// ---- IPv4 helpers ----
const ip2n = s => s.split('.').reduce((a, o) => a * 256 + +o, 0);
const n2ip = n => [24, 16, 8, 0].map(b => Math.floor(n / 2 ** b) % 256).join('.');
const maskOf = p => n2ip(2 ** 32 - 2 ** (32 - p));
const blockOf = (n, p) => { const sz = 2 ** (32 - p), net = Math.floor(n / sz) * sz; return {net, bc: net + sz - 1, sz}; };
const inNet = (n, net, p) => blockOf(n, p).net === net;
const randNet = p => { const b = one([[10, rint(0, 254)], [172, rint(16, 31)], [192, 168]]); const lo = ip2n(`${b[0]}.${b[1]}.0.0`); return blockOf(lo + rint(0, 2 ** 16 - 1), Math.max(p, 16)).net; };
const OBJNAME = Object.fromEntries(S.OBJ);

// ---- progress ----
const KEY = 'netops-campus-v1';
const fresh = () => ({xp: 0, stars: {}, mastery: {}, review: {}, cards: {}, exams: [], briefed: {}, settings: {relaxed: false, still: false, sound: true, space: false}});
let P = fresh(), canSave = true;
try { const r = localStorage.getItem(KEY); if (r) P = Object.assign(fresh(), JSON.parse(r)); } catch (e) { canSave = false; }
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(P)); canSave = true; } catch (e) { canSave = false; } };
const rec = (obj, ok) => { if (!obj) return; const m = P.mastery[obj] || (P.mastery[obj] = {c: 0, n: 0}); m.n++; if (ok) m.c++; };
const mastery = o => { const m = P.mastery[o]; return m && m.n ? m.c / m.n : null; };
const DAY = 864e5, GAPS = [1, 3, 7];
const hashKey = t => { let h = 5381; for (let i = 0; i < t.length; i++) h = (h * 33 + t.charCodeAt(i)) >>> 0; return h.toString(36); };
const revUpd = (key, ok) => { if (!key) return; const r = P.review, e = r[key], now = Date.now();
  if (!ok) { r[key] = {s: 0, due: now + DAY}; return; }
  if (!e || e.due - now > 36e5) return;
  const s2 = e.s + 1; if (s2 >= GAPS.length) delete r[key]; else r[key] = {s: s2, due: now + GAPS[s2] * DAY}; };
const RANKS = [[0, 'Cable Tech'], [150, 'Help Desk Tech'], [400, 'NOC Technician'], [800, 'Network Administrator'], [1400, 'Network Engineer'], [2200, 'Senior Engineer'], [3200, 'Network Architect']];
const rankOf = xp => { let i = 0; RANKS.forEach((r, k) => { if (xp >= r[0]) i = k; }); const nx = RANKS[i + 1]; return {i, title: RANKS[i][1], next: nx, pct: nx ? Math.round((xp - RANKS[i][0]) / (nx[0] - RANKS[i][0]) * 100) : 100}; };
const starsOf = id => Object.values(P.stars[id] || {}).reduce((a, b) => a + b, 0);
const starStr = n => '★'.repeat(n) + '<span style="opacity:.3">' + '☆'.repeat(3 - n) + '</span>';
const bodyCls = () => { document.body.classList.toggle('still', !!P.settings.still); document.body.classList.toggle('space', !!P.settings.space); };

// ---- sound ----
let ac = null;
const beep = kind => { if (!P.settings.sound) return; try { ac = ac || new AudioContext();
  const notes = {ok: [660, 990], no: [220, 160], star: [523, 659, 784, 1047], tick: [1400], type: [1800]}[kind] || [440];
  notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .08; o.type = kind === 'no' ? 'sawtooth' : 'square'; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(kind === 'type' ? .02 : .05, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + .13); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .15); }); } catch (e) {} };

// ---- timers ----
let timers = [];
const later = (fn, ms) => { const t = setTimeout(fn, ms); timers.push(t); return t; };
const every = (fn, ms) => { const t = setInterval(fn, ms); timers.push(t); return t; };
const clearAll = () => { timers.forEach(t => { clearTimeout(t); clearInterval(t); }); timers = []; NET.onLeave && NET.onLeave(); NET.onLeave = null; };

// ---- games registry ----
const games = [];
const reg = g => games.push(g);
const G = id => games.find(g => g.id === id);

// ---- shared bits ----
const back = (to = 'home', label = '← Campus map') => `<div class="top"><button class="link" data-go="${to}">${label}</button><span class="hud"><span>${esc(rankOf(P.xp).title)}</span><span><b>${P.xp}</b> XP</span></span></div>`;
const titleBlock = (g, extra = '') => `<div class="tb"><span>SHEET <b>${esc(g.sheet)}</b></span><span>${esc(g.room)}</span><span>OBJ <b>${esc(g.obj)}</b></span>${extra}</div>`;
app.addEventListener('click', e => { const b = e.target.closest('[data-go]'); if (b) { e.preventDefault(); go(b.dataset.go); } });
const go = h => { if (location.hash === '#' + h) route(); else location.hash = h; };

// multiple-choice item (used by study wing and some games)
function mcq(host, it, done, opts = {}) {
  const o = shuffle(it.choices.map((c, k) => ({c, ok: k === 0})));
  host.innerHTML = `${opts.head || `<p class="pill">Objective ${esc(it.obj)} · ${esc(OBJNAME[it.obj] || '')}</p>`}${it.log ? `<div class="con">${esc(it.log)}</div>` : ''}<p class="q">${esc(it.q)}</p><div class="choices">${o.map((x, k) => `<button data-k="${k}"><b class="mono" style="color:var(--or)">${'ABCD'[k]}</b>&nbsp; ${esc(x.c)}</button>`).join('')}</div><div class="fbx"></div>`;
  let over = false;
  const answer = k => { if (over) return; over = true; const ok = k >= 0 && o[k].ok;
    host.querySelectorAll('[data-k]').forEach(b => { b.disabled = true; const x = o[+b.dataset.k]; if (x.ok) b.classList.add('ok'); else if (+b.dataset.k === k) b.classList.add('no'); });
    rec(it.obj, ok); revUpd(it.key, ok); beep(ok ? 'ok' : 'no');
    host.querySelector('.fbx').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'Correct.' : k < 0 ? 'Time is up.' : 'Not quite.'}</b> ${esc(it.expl)}</div>`;
    done(ok); };
  host.querySelectorAll('[data-k]').forEach(b => b.onclick = () => answer(+b.dataset.k));
  return answer;
}


// step runner shared by the labs: steps are (el, fin(ok, note)) => void
function run(ctx, steps, opts = {}) {
  const host = ctx.host; let i = 0, got = 0, notes = [], left = opts.time && !ctx.relaxed ? opts.time : 0, over = false;
  host.innerHTML = `<div class="row" style="justify-content:space-between"><span class="pill" id="rs-n"></span><span class="pill" id="rs-t"></span></div><div class="bar" style="margin:4px 0 10px"><i id="rs-b" style="width:0"></i></div><div id="rs-top"></div><div id="rs-el"></div><div id="rs-nx" class="row" style="margin-top:10px"></div>`;
  const finish = () => { if (over) return; over = true; ctx.done(got / steps.length, [...new Set(notes)]); };
  if (left) { const t = $('#rs-t'); t.textContent = `⏱ ${left}s`; every(() => { left--; t.textContent = `⏱ ${left}s`; if (left <= 10) t.style.color = 'var(--bad)'; if (left <= 0) { const rest = steps.length - i; notes.push(`Time ran out with ${rest} step${rest === 1 ? '' : 's'} left.`); finish(); } }, 1000); }
  const show = () => { if (over) return; if (i >= steps.length) return finish();
    $('#rs-n').textContent = `STEP ${i + 1} OF ${steps.length}`; $('#rs-b').style.width = (i / steps.length * 100) + '%';
    if (opts.top) $('#rs-top').innerHTML = opts.top(i); const el = $('#rs-el'), nx = $('#rs-nx'); nx.innerHTML = ''; el.innerHTML = ''; let fired = false;
    steps[i](el, (ok, note) => { if (fired || over) return; fired = true; const v = ok === true ? 1 : ok === false || ok == null ? 0 : Math.max(0, Math.min(1, +ok)); got += v; if (v < 1) { note && notes.push(note); ctx.shake(); } opts.after && opts.after(i, ok);
      nx.innerHTML = `<button class="go" id="rs-go">${i + 1 < steps.length ? 'Next step →' : 'Finish'}</button>`; const b = $('#rs-go'); b.focus({preventScroll: true}); b.onclick = () => { i++; show(); }; }); };
  show();
}
// multiple-choice step (first choice correct)
const choose = (el, it, fin, head = ' ') => mcq(el, it, ok => fin(ok, it.note || it.q), {head});
// typed-answer step
function typed(el, {q, ans, expl, obj, note, hint = '', check}, fin) {
  el.innerHTML = `<p class="q">${q}</p><form class="row" autocomplete="off"><input type="text" aria-label="Answer" placeholder="${esc(hint)}" style="flex:1;max-width:340px" spellcheck="false"><button class="go">Check</button></form><div class="fbx"></div>`;
  const f = el.querySelector('form'), inp = f.querySelector('input'); inp.focus({preventScroll: true});
  f.onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (!v) return; const ok = check ? check(v) : v.toLowerCase().replace(/\s+/g, '') === String(ans).toLowerCase().replace(/\s+/g, '');
    inp.disabled = true; f.querySelector('button').disabled = true; rec(obj, ok); beep(ok ? 'ok' : 'no');
    el.querySelector('.fbx').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'Correct.' : `Answer: <span class="mono">${esc(ans)}</span>.`}</b> ${expl ? esc(expl) : ''}</div>`; fin(ok, note || q.replace(/<[^>]+>/g, '')); };
}


// ordering step: tap items in the right order
function order(el, {q, items, expl, obj, note}, fin) {
  const sh = shuffle(items.map((t, k) => ({t, k}))); let pos = 0, bad = false;
  el.innerHTML = `<p class="q">${q}</p><ol class="mono" id="od-got" style="min-height:24px;margin:6px 0"></ol><div class="chips">${sh.map((x, j) => `<button data-j="${j}">${esc(x.t)}</button>`).join('')}</div><div class="fbx"></div>`;
  const end = () => { el.querySelectorAll('[data-j]').forEach(b => b.disabled = true); rec(obj, !bad); beep(bad ? 'no' : 'ok');
    el.querySelector('.fbx').innerHTML = `<div class="fb ${bad ? 'bad' : ''} pop"><b>${bad ? 'Out of order.' : 'Correct order.'}</b> ${bad ? 'Right order: ' + items.map(esc).join(' → ') + '. ' : ''}${esc(expl || '')}</div>`; fin(!bad, note || q); };
  el.querySelectorAll('[data-j]').forEach(b => b.onclick = () => { const x = sh[+b.dataset.j]; b.disabled = true;
    const ok = x.k === pos; el.querySelector('#od-got').insertAdjacentHTML('beforeend', `<li style="color:${ok ? 'var(--ok)' : 'var(--bad)'}">${esc(x.t)}</li>`);
    if (!ok) { bad = true; return end(); } beep('tick'); pos++; if (pos === items.length) end(); });
}


// matching step: pair each left item with its right item
function match(el, {q, pairs, expl, obj, note}, fin) {
  const L = shuffle(pairs.map((p, k) => ({t: p[0], k}))), R = shuffle(pairs.map((p, k) => ({t: p[1], k}))); let sel = null, miss = 0, done = 0;
  el.innerHTML = `<p class="q">${q}</p><div class="grid2"><div class="choices" id="mL">${L.map((x, j) => `<button data-l="${j}">${esc(x.t)}</button>`).join('')}</div><div class="choices" id="mR">${R.map((x, j) => `<button data-r="${j}">${esc(x.t)}</button>`).join('')}</div></div><p class="pill">Tap an item on the left, then its match on the right.</p><div class="fbx"></div>`;
  const bl = el.querySelectorAll('[data-l]'), br = el.querySelectorAll('[data-r]');
  bl.forEach(b => b.onclick = () => { bl.forEach(x => x.classList.remove('sel')); b.classList.add('sel'); sel = L[+b.dataset.l]; beep('tick'); });
  br.forEach(b => b.onclick = () => { if (!sel) return; const r = R[+b.dataset.r];
    if (r.k === sel.k) { b.classList.add('ok'); b.disabled = true; const lb = [...bl].find(x => L[+x.dataset.l] === sel); lb.classList.remove('sel'); lb.classList.add('ok'); lb.disabled = true; sel = null; done++; beep('ok');
      if (done === pairs.length) { const ok = miss === 0; rec(obj, ok); el.querySelector('.fbx').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'All matched first time.' : `Matched with ${miss} miss${miss > 1 ? 'es' : ''}.`}</b> ${esc(expl || '')}</div>`; fin(ok, note || q); } }
    else { miss++; beep('no'); b.classList.add('no'); setTimeout(() => b.classList.remove('no'), 400); } });
}

// level menu and results
function gameMenu(g) {
  const st = P.stars[g.id] || {};
  app.innerHTML = `${back()}<section class="sheet">${titleBlock(g)}<div class="row" style="flex-wrap:nowrap;align-items:flex-start;gap:16px"><div style="flex:none;width:96px">${g.icon}</div><div><h2>${esc(g.name)}</h2><p>${esc(g.blurb)}</p><p class="mute" style="font-size:14px">${esc(g.how)}</p></div></div>
  <div class="levels">${g.levels.map((l, i) => { const locked = i > 0 && !(st[i - 1] > 0); return `<button data-l="${i}" ${locked ? 'disabled' : ''}><b>${i + 1}. ${esc(l[0])}</b><small>${locked ? 'Earn a star on the level before' : esc(l[1])}</small><span class="stars">${starStr(st[i] || 0)}</span></button>`; }).join('')}</div>
  <p class="mute" style="font-size:14px">Stars: 1 for 60%, 2 for 80%, 3 for 100%.${P.settings.relaxed ? ' Relaxed mode is on: no timers.' : ''}</p></section>`;
  app.querySelectorAll('[data-l]').forEach(b => b.onclick = () => play(g, +b.dataset.l));
}
function play(g, lvl) {
  clearAll();
  app.innerHTML = `${back(g.id, '← ' + g.name + ' levels')}<section class="sheet" id="stage">${titleBlock(g, `<span>LEVEL <b>${lvl + 1}</b> ${esc(g.levels[lvl][0])}</span>`)}<div id="host"></div></section>`;
  const host = $('#host');
  g.play(lvl, {host, relaxed: !!P.settings.relaxed, done: (pct, notes = []) => results(g, lvl, pct, notes), shake: () => { if (!P.settings.still) { const s = $('#stage'); s && (s.classList.remove('shake'), void s.offsetWidth, s.classList.add('shake')); } }});
}
function results(g, lvl, pct, notes) {
  clearAll();
  const n = pct >= .999 ? 3 : pct >= .8 ? 2 : pct >= .6 ? 1 : 0, s = P.stars[g.id] || (P.stars[g.id] = {}), before = s[lvl] || 0;
  s[lvl] = Math.max(before, n); P.xp += n * 20 + Math.round(pct * 20); save(); if (n) beep('star');
  app.innerHTML = `${back(g.id, '← ' + g.name + ' levels')}<section class="sheet" style="text-align:center">${titleBlock(g, `<span>LEVEL <b>${lvl + 1}</b></span>`)}
  <h2>${n === 3 ? 'Signed off: flawless' : n === 2 ? 'Signed off' : n === 1 ? 'Passed inspection' : 'Failed inspection'}</h2><p class="big">${Math.round(pct * 100)}%</p><p class="stars pop" style="font-size:38px">${starStr(n)}</p>
  <p class="mute">${n > before ? 'New best. ' : ''}+${n * 20 + Math.round(pct * 20)} XP</p>
  ${notes.length ? `<div style="text-align:left;margin-top:12px"><span class="tape">REVIEW THESE</span><ul>${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
  <div class="row" style="justify-content:center;margin-top:12px"><button class="go" id="again">Play again</button>${lvl < 2 && n ? '<button id="nxt">Next level</button>' : ''}<button data-go="${g.id}">Levels</button><button data-go="home">Campus map</button></div></section>`;
  $('#again').onclick = () => play(g, lvl); $('#nxt') && ($('#nxt').onclick = () => play(g, lvl + 1));
}

// ---- hub ----
const ROOMS = { // x,y,w,h on a 1000 x 560 drawing
  wifi: [70, 92, 300, 92], switch: [70, 192, 300, 92], trouble: [70, 292, 145, 92], address: [225, 292, 145, 92], patch: [70, 402, 300, 92],
  route: [470, 262, 220, 112], lockdown: [470, 382, 220, 112], outage: [770, 56, 200, 96], study: [780, 382, 190, 112]
};
function campus() {
  const lbl = (id, g) => { const [x, y, w, h] = ROOMS[id], n = id === 'study' ? null : starsOf(id);
    return `<a href="#${id}" aria-label="${esc(g ? g.name : 'Study wing')}"><g class="rm"><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="rgba(8,40,70,.92)" stroke="#dbe9ff" stroke-width="1.6"/>
      ${g ? g.mini(x, y, w, h) : ''}
      <rect x="${x + 8}" y="${y + 8}" width="${Math.min(w - 16, 12 + (g ? g.name : 'Study wing').length * 8.6)}" height="20" fill="#f4efdc"/><text x="${x + 14}" y="${y + 22}" font-family="IBM Plex Mono" font-weight="600" font-size="13" fill="#1b1b1b">${esc((g ? g.name : 'Study wing').toUpperCase())}</text>
      ${n !== null ? `<text x="${x + w - 8}" y="${y + h - 8}" text-anchor="end" font-family="IBM Plex Mono" font-size="13" fill="#ffd166">★ ${n}/9</text>` : `<g transform="translate(${x + 24},${y + 40})" fill="none" stroke="#dbe9ff" stroke-width="2"><rect width="50" height="34" rx="3"/><rect x="8" y="-6" width="50" height="34" rx="3" fill="rgba(8,40,70,.95)"/><path d="M18 6h30M18 14h30M18 22h18"/><rect x="76" y="-2" width="60" height="34" rx="3"/><path d="M84 8l8 8 14-14" stroke="#46c06f"/><text x="72" y="52" stroke="none" fill="#b7cbe3" font-family="IBM Plex Mono" font-size="11" text-anchor="middle">EXAM · CARDS · DRILLS</text></g>`}</g></a>`; };
  const pk = G('packet');
  return `<svg viewBox="0 0 1000 560" role="img" aria-label="Campus map. Each room is a game." style="display:block;width:100%;height:auto">
  <defs><pattern id="hatch" width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="8" stroke="rgba(220,235,255,.18)" stroke-width="2"/></pattern>
  <marker id="arr" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto"><path d="M0 0L10 5L0 10z" fill="#f39a4b"/></marker></defs>
  <line x1="20" y1="508" x2="980" y2="508" stroke="#dbe9ff" stroke-width="2"/><rect x="20" y="508" width="960" height="30" fill="url(#hatch)"/>
  <!-- HQ -->
  <path d="M55 508V70h330v438" fill="rgba(10,47,82,.5)" stroke="#dbe9ff" stroke-width="2.5"/><path d="M45 70h350" stroke="#dbe9ff" stroke-width="3"/>
  <text x="220" y="56" text-anchor="middle" font-family="Chakra Petch" font-weight="700" font-size="18" fill="#f3f8ff">HQ BUILDING</text>
  <line x1="55" y1="396" x2="385" y2="396" stroke="#dbe9ff" stroke-dasharray="6 5"/><text x="380" y="500" text-anchor="end" font-family="IBM Plex Mono" font-size="11" fill="#b7cbe3">BASEMENT</text>
  <!-- data center -->
  <path d="M455 508V240h250v268" fill="rgba(10,47,82,.5)" stroke="#dbe9ff" stroke-width="2.5"/><text x="580" y="228" text-anchor="middle" font-family="Chakra Petch" font-weight="700" font-size="18" fill="#f3f8ff">DATA CENTER</text>
  <!-- training -->
  <path d="M765 508V360h220v148" fill="rgba(10,47,82,.5)" stroke="#dbe9ff" stroke-width="2.5"/><text x="875" y="350" text-anchor="middle" font-family="Chakra Petch" font-weight="700" font-size="18" fill="#f3f8ff">TRAINING CENTER</text>
  <!-- cloud -->
  <path d="M790 170c-40 0-46-52-6-58-4-40 52-56 74-28 18-30 78-24 80 14 40 0 46 66 2 72z" fill="none" stroke="#dbe9ff" stroke-width="2" stroke-dasharray="7 5" opacity=".7"/>
  <!-- links -->
  <path d="M385 440 C420 440 420 330 455 330" stroke="#5b9bff" stroke-width="3" fill="none"/><path d="M705 440 C740 440 740 300 870 170" stroke="#46c06f" stroke-width="3" fill="none" stroke-dasharray="2 6" stroke-linecap="round"/>
  <path d="M580 240 C580 170 700 120 770 110" stroke="#46c06f" stroke-width="3" fill="none"/>
  <!-- packet journey: an orange path across campus -->
  <a href="#packet" aria-label="Packet Journey"><path id="pj" d="M30 470 C40 400 30 330 60 250 S 200 210 250 190 S 420 300 470 320 S 640 460 720 430 S 800 300 840 220" fill="none" stroke="#f39a4b" stroke-width="5" stroke-dasharray="12 8" marker-end="url(#arr)" opacity=".95"/>
  <circle r="9" fill="#f39a4b" stroke="#fff" stroke-width="2"><animateMotion dur="9s" repeatCount="indefinite"><mpath href="#pj"/></animateMotion></circle>
  <rect x="16" y="508" width="${12 + 'PACKET JOURNEY'.length * 8.6}" height="20" fill="#f39a4b"/><text x="22" y="522" font-family="IBM Plex Mono" font-weight="600" font-size="13" fill="#1b1b1b">PACKET JOURNEY ${pk ? '★'.repeat(Math.min(9, starsOf('packet'))) : ''}</text></a>
  ${['wifi', 'switch', 'trouble', 'address', 'patch', 'route', 'lockdown', 'outage'].map(id => lbl(id, G(id))).join('')}${lbl('study', null)}
  <style>.rm{cursor:pointer}.rm:hover>rect:first-child{stroke:#ffd166;stroke-width:3}</style></svg>`;
}
function home() {
  const r = rankOf(P.xp), total = games.reduce((a, g) => a + starsOf(g.id), 0), last = P.exams.at(-1);
  app.innerHTML = `<header class="row" style="justify-content:space-between;align-items:flex-end;gap:14px;margin-bottom:4px">
    <div><span class="tape">N10-009 · CompTIA Network+</span><h1 style="margin-top:8px">NetOps Campus</h1><p class="mute" style="max-width:60ch">Nine hands-on labs, one per room. Build packets, punch down cable, carve subnets, run a switch CLI, survey Wi-Fi, route traffic, troubleshoot, lock down the network and survive a night of outages.</p></div>
    <div class="tb" style="margin:0"><span>RANK <b>${esc(r.title)}</b></span><span><b>${P.xp}</b> XP</span><span>★ <b>${total}</b>/${games.length * 9}</span><span>MOCK <b>${last ? last.score : '—'}</b></span></div></header>
  ${canSave ? '' : '<p class="fb bad">This browser is not saving progress. Export a backup before you close the tab.</p>'}
  <div class="bar" style="max-width:320px;margin:6px 0 2px"><i style="width:${r.pct}%"></i></div><p class="pill">${r.next ? `${r.next[0] - P.xp} XP to ${esc(r.next[1])}` : 'Top rank reached'}</p>
  <section class="sheet fig" style="padding:10px">${campus()}</section>
  <h2 style="margin-top:22px">Labs</h2>
  <ul class="rooms" style="margin-top:10px">${games.map(g => `<li class="room"><span class="pill">${esc(g.room)} · OBJ ${esc(g.obj)}</span><a href="#${g.id}">${esc(g.name)}</a><p>${esc(g.blurb)}</p><span class="st">${starsOf(g.id) ? `${starsOf(g.id)} of 9 ★` : 'Not started'}</span></li>`).join('')}</ul>
  <h2 style="margin-top:22px">Training center</h2>
  <ul class="rooms" style="margin-top:10px">
    <li class="room"><span class="pill">90 questions · 90 minutes</span><a href="#exam">Mock exam</a><p>Weighted like N10-009. Passing score 720.</p><span class="st">${last ? `Last ${last.score} (${last.pass ? 'pass' : 'below 720'})` : 'Not taken'}</span></li>
    <li class="room"><span class="pill">Spaced repetition</span><a href="#cards">ExamAlert flashcards</a><p>Must-know facts by Exam Cram chapter.</p><span class="st">${Object.keys(P.cards).length} cards seen</span></li>
    <li class="room"><span class="pill">${S.OBJ.length} objectives</span><a href="#objectives">Objective drills</a><p>Briefing plus a 10-question drill, weakest first.</p></li>
    <li class="room"><span class="pill">Missed questions</span><a href="#review">Review queue</a><p>Misses return after 1, 3 and 7 days.</p><span class="st">${NET.dueCount ? NET.dueCount() : 0} due</span></li>
    <li class="room"><span class="pill">${S.ACR.length} acronyms</span><a href="#glossary">Glossary</a><p>Searchable Network+ acronyms with plain-English clues.</p></li></ul>
  <h2 style="margin-top:22px">Settings</h2>
  <div class="row" style="margin-top:8px">${[['relaxed', 'Relaxed mode (no timers)'], ['still', 'Reduce motion'], ['sound', 'Sound'], ['space', 'Extra spacing']].map(([k, l]) => `<button data-set="${k}" aria-pressed="${!!P.settings[k]}" class="${P.settings[k] ? 'sel' : ''}">${P.settings[k] ? '☑' : '☐'} ${l}</button>`).join('')}</div>
  <details style="margin-top:18px"><summary class="mute" style="cursor:pointer">Save and restore progress</summary><p class="mute" style="font-size:15px">Progress lives in this browser. Copy a backup code to move it to another device.</p>
    <div class="row"><button id="exp">Copy backup code</button><button id="imp">Restore from code</button><button class="no" id="reset">Reset progress</button></div><textarea id="bk" rows="3" style="width:100%;margin-top:8px;font:13px var(--m);background:#082846;color:var(--ink);border:1.5px solid var(--line2)" placeholder="Paste a backup code here, then press Restore"></textarea><p id="bst" class="mute" role="status"></p></details>`;
  app.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const k = b.dataset.set; P.settings[k] = !P.settings[k]; save(); bodyCls(); home(); });
  $('#exp').onclick = async () => { const code = btoa(unescape(encodeURIComponent(JSON.stringify(P)))); $('#bk').value = code; try { await navigator.clipboard.writeText(code); $('#bst').textContent = 'Backup code copied.'; } catch (e) { $('#bst').textContent = 'Select the code above and copy it.'; } };
  $('#imp').onclick = () => { try { const d = JSON.parse(decodeURIComponent(escape(atob($('#bk').value.trim())))); if (typeof d.xp !== 'number') throw 0; P = Object.assign(fresh(), d); NET.P = P; save(); home(); } catch (e) { $('#bst').textContent = 'That is not a valid backup code.'; } };
  let armed = false; $('#reset').onclick = () => { if (!armed) { armed = true; $('#reset').textContent = 'Tap again to erase everything'; return; } P = fresh(); NET.P = P; save(); home(); };
}
function route() {
  clearAll(); window.scrollTo(0, 0);
  const h = (location.hash || '#home').slice(1), g = G(h);
  if (g) return gameMenu(g);
  if (NET.pages[h]) return NET.pages[h]();
  home();
}
const NET = {S, $, esc, shuffle, pick, one, rint, ip2n, n2ip, maskOf, blockOf, inNet, randNet, OBJNAME, get P() { return P; }, set P(v) { P = v; }, save, rec, mastery, revUpd, hashKey, beep, later, every, clearAll, reg, G, games, back, titleBlock, mcq, go, app, pages: {}, starStr, rankOf, run, choose, typed, order, match,
  boot() { bodyCls(); window.addEventListener('hashchange', route); route(); }};
return NET;
})();
