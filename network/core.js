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

// ---- sound (same cabinet sounds as the Security+ Arcade) ----
let ac = null;
const beep = kind => { if (!P.settings.sound) return; try { ac = ac || new AudioContext();
  const notes = {ok: [784, 1175], no: [210, 150], star: [523, 659, 784, 1047], tick: [1760], type: [1760]}[kind] || [440], peak = kind === 'type' ? .025 : .08;
  notes.forEach((f, i) => { const o = ac.createOscillator(), g = ac.createGain(), t = ac.currentTime + i * .09; o.type = kind === 'no' ? 'square' : 'triangle'; o.frequency.setValueAtTime(f, t); g.gain.setValueAtTime(.0001, t); g.gain.exponentialRampToValueAtTime(peak, t + .01); g.gain.exponentialRampToValueAtTime(.0001, t + (kind === 'type' ? .06 : .16)); o.connect(g); g.connect(ac.destination); o.start(t); o.stop(t + .18); }); } catch (e) {} };

// ---------- FX engine: cached glow sprites, additive particles, shake, parallax, post ----------
const rgba = (hex, a) => { const n = parseInt(hex.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
const lerp = (a, b, f) => a + (b - a) * f;
const reduced = () => !!P.settings.still || (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches);
const rand = (a, b) => a + Math.random() * (b - a);
const offscreen = (w, h) => { const c = document.createElement('canvas'); c.width = Math.max(1, Math.ceil(w)); c.height = Math.max(1, Math.ceil(h)); return c; };
const FX = (() => {
  const glows = new Map(); const bgs = new Map();
  let parts = [], floats = [], shakeA = 0, flashA = 0, flashC = '#ffffff';
  const glowImg = (col, r) => {
    const k = col + r; if (glows.has(k)) return glows.get(k);
    const cv = offscreen(r * 2, r * 2), c = cv.getContext('2d'), g = c.createRadialGradient(r, r, 0, r, r, r);
    g.addColorStop(0, rgba(col, 1)); g.addColorStop(.18, rgba(col, .55)); g.addColorStop(.5, rgba(col, .14)); g.addColorStop(1, rgba(col, 0));
    c.fillStyle = g; c.fillRect(0, 0, r * 2, r * 2); glows.set(k, cv); return cv;
  };
  const glow = (c, x, y, col, r, a = 1) => { c.save(); c.globalCompositeOperation = 'lighter'; c.globalAlpha = a; c.drawImage(glowImg(col, Math.round(r)), x - r, y - r); c.restore(); };
  const add = p => { if (parts.length < 900) parts.push(Object.assign({vx: 0, vy: 0, g: 0, drag: 1, size: 2, rot: 0, vr: 0}, p, {max: p.life})); };
  const burst = (x, y, col, n = 18, spd = 1) => { if (reduced()) n = Math.ceil(n / 3); for (let i = 0; i < n; i++) { const a = rand(0, 6.283), v = rand(60, 320) * spd; add({k: 'spark', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(.35, .8), col, size: rand(1.5, 3.2), drag: .06, g: 120}); } };
  const ring = (x, y, col, R = 70, life = .45, w = 4) => add({k: 'ring', x, y, life, col, R, w});
  const explode = (x, y, col, s = 1) => {
    add({k: 'flash', x, y, life: .28, col, R: 90 * s}); add({k: 'flash', x, y, life: .16, col: '#ffffff', R: 40 * s});
    burst(x, y, col, 26 * s, 1.1 * s); burst(x, y, '#ffffff', 8 * s, .6 * s); ring(x, y, col, 80 * s);
    if (!reduced()) for (let i = 0; i < 6 * s; i++) { const a = rand(0, 6.283), v = rand(40, 160) * s; add({k: 'smoke', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v - 20, life: rand(.6, 1.1), size: rand(10, 22) * s, drag: .2, col: '#334155'}); }
    for (let i = 0; i < 5 * s; i++) { const a = rand(0, 6.283), v = rand(120, 300) * s; add({k: 'chunk', x, y, vx: Math.cos(a) * v, vy: Math.sin(a) * v, life: rand(.5, .9), size: rand(3, 6), g: 500, drag: .3, col, vr: rand(-12, 12)}); }
  };
  const shards = (x, y, w, h, col, n = 14) => { for (let i = 0; i < n; i++) { const px = x + rand(-w / 2, w / 2), py = y + rand(-h / 2, h / 2), a = Math.atan2(py - y, px - x); add({k: 'shard', x: px, y: py, vx: Math.cos(a) * rand(120, 320), vy: Math.sin(a) * rand(120, 320) - 80, g: 700, life: rand(.5, .9), size: rand(8, 18), col, vr: rand(-10, 10), drag: .5}); } };
  const trail = (x, y, col, size = 6, life = .25) => add({k: 'dot', x, y, life, col, size});
  const text = (x, y, txt, col, size = 22) => floats.push({x, y, txt, col, size, life: 1});
  const shake = a => { if (!reduced()) shakeA = Math.max(shakeA, a); };
  const flash = (col, a = .35) => { flashC = col; flashA = Math.max(flashA, reduced() ? a / 2 : a); };
  const update = dt => {
    for (let i = parts.length - 1; i >= 0; i--) { const p = parts[i]; p.life -= dt; if (p.life <= 0) { parts.splice(i, 1); continue; } const d = Math.pow(p.drag, dt); p.vx *= d; p.vy *= d; p.vy += p.g * dt; p.x += p.vx * dt; p.y += p.vy * dt; p.rot += p.vr * dt; }
    for (let i = floats.length - 1; i >= 0; i--) { const f = floats[i]; f.life -= dt; f.y -= 46 * dt; if (f.life <= 0) floats.splice(i, 1); }
    shakeA *= Math.pow(.004, dt); flashA *= Math.pow(.02, dt);
  };
  const draw = c => {
    for (const p of parts) if (p.k === 'smoke') { const f = p.life / p.max; c.globalAlpha = f * .35; c.fillStyle = p.col; c.beginPath(); c.arc(p.x, p.y, p.size * (2 - f), 0, 6.283); c.fill(); }
    for (const p of parts) if (p.k === 'chunk' || p.k === 'shard') { const f = p.life / p.max; c.save(); c.globalAlpha = Math.min(1, f * 1.5); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.col; if (p.k === 'shard') { c.beginPath(); c.moveTo(-p.size / 2, -p.size / 3); c.lineTo(p.size / 2, -p.size / 4); c.lineTo(0, p.size / 2); c.closePath(); c.fill(); c.strokeStyle = 'rgba(255,255,255,.7)'; c.lineWidth = 1; c.stroke(); } else c.fillRect(-p.size / 2, -p.size / 2, p.size, p.size); c.restore(); }
    c.globalAlpha = 1; c.save(); c.globalCompositeOperation = 'lighter';
    for (const p of parts) {
      const f = p.life / p.max;
      if (p.k === 'spark') { c.globalAlpha = f; c.strokeStyle = p.col; c.lineWidth = p.size; c.beginPath(); c.moveTo(p.x, p.y); c.lineTo(p.x - p.vx * .035, p.y - p.vy * .035); c.stroke(); }
      else if (p.k === 'dot') { c.globalAlpha = f * .8; c.drawImage(glowImg(p.col, 16), p.x - p.size * f, p.y - p.size * f, p.size * 2 * f, p.size * 2 * f); }
      else if (p.k === 'flash') { c.globalAlpha = f; const r = p.R * (1.2 - f * .4); c.drawImage(glowImg(p.col, 64), p.x - r, p.y - r, r * 2, r * 2); }
      else if (p.k === 'ring') { c.globalAlpha = f; c.strokeStyle = p.col; c.lineWidth = p.w * f + .5; c.beginPath(); c.arc(p.x, p.y, p.R * (1 - f * f), 0, 6.283); c.stroke(); }
    }
    c.restore(); c.globalAlpha = 1;
    c.save(); c.textAlign = 'center'; c.textBaseline = 'middle';
    for (const f of floats) { c.globalAlpha = Math.min(1, f.life * 2); c.font = HEAD(f.size); c.shadowColor = f.col; c.shadowBlur = 14; c.fillStyle = f.col; c.fillText(f.txt, f.x, f.y); c.shadowBlur = 0; c.fillStyle = '#fff'; c.globalAlpha *= .5; c.fillText(f.txt, f.x, f.y); }
    c.restore();
  };
  const shakeOffset = () => shakeA < .3 ? [0, 0] : [rand(-shakeA, shakeA), rand(-shakeA, shakeA)];
  const post = (c, W, H) => {
    if (flashA > .01) { c.fillStyle = rgba(flashC, flashA); c.fillRect(0, 0, W, H); }
    const k = 'post' + W + 'x' + H;
    if (!bgs.has(k)) { const cv = offscreen(W, H), x = cv.getContext('2d'); const g = x.createRadialGradient(W / 2, H / 2, Math.min(W, H) * .35, W / 2, H / 2, Math.hypot(W, H) * .6); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,.6)'); x.fillStyle = g; x.fillRect(0, 0, W, H); x.fillStyle = 'rgba(0,0,0,.13)'; for (let y = 0; y < H; y += 3) x.fillRect(0, y, W, 1); bgs.set(k, cv); }
    c.drawImage(bgs.get(k), 0, 0);
  };
  // backgrounds
  const seeded = s => () => (s = s * 16807 % 2147483647) / 2147483647;
  const nebula = (W, H, hues) => {
    const k = 'neb' + W + 'x' + H + hues.join(); if (bgs.has(k)) return bgs.get(k);
    const cv = offscreen(W, H), c = cv.getContext('2d'), r = seeded(7 + W);
    const g = c.createLinearGradient(0, 0, 0, H); g.addColorStop(0, '#02040c'); g.addColorStop(1, '#071230'); c.fillStyle = g; c.fillRect(0, 0, W, H);
    for (let i = 0; i < 9; i++) { const x = r() * W, y = r() * H, R = (.25 + r() * .45) * Math.max(W, H), col = hues[i % hues.length]; const rg = c.createRadialGradient(x, y, 0, x, y, R); rg.addColorStop(0, rgba(col, .28)); rg.addColorStop(1, rgba(col, 0)); c.globalCompositeOperation = 'lighter'; c.fillStyle = rg; c.fillRect(0, 0, W, H); }
    c.globalCompositeOperation = 'source-over';
    for (let i = 0; i < 260; i++) { c.fillStyle = `rgba(200,230,255,${r() * .5})`; c.fillRect(r() * W, r() * H, 1, 1); }
    bgs.set(k, cv); return cv;
  };
  const STARS = Array.from({length: 120}, (_, i) => { const r = seeded(i + 11); r(); return {x: r(), y: r(), z: 1 + Math.floor(r() * 3), tw: r() * 6}; });
  const space = (c, W, H, t, hues = ['#7c3aed', '#0e7490', '#be185d', '#1d4ed8']) => {
    c.drawImage(nebula(W, H, hues), 0, 0);
    for (const s of STARS) { const y = (s.y * H + t * 14 * s.z) % H, a = .5 + .5 * Math.sin(t * 2 + s.tw); c.fillStyle = s.z === 3 ? `rgba(165,243,252,${a})` : `rgba(148,163,184,${.3 + a * .3})`; c.fillRect(s.x * W, y, s.z === 3 ? 2 : 1, s.z === 3 ? 2 : 1); if (s.z === 3 && a > .9) glow(c, s.x * W + 1, y + 1, '#67e8f9', 6, .6); }
  };
  const grid = (c, W, H, t) => {
    const hy = H * .3, k = 'grid' + W + 'x' + H;
    if (!bgs.has(k)) {
      const cv = offscreen(W, H), x = cv.getContext('2d');
      let g = x.createLinearGradient(0, 0, 0, hy); g.addColorStop(0, '#03020d'); g.addColorStop(1, '#2a0b45'); x.fillStyle = g; x.fillRect(0, 0, W, hy);
      g = x.createLinearGradient(0, hy, 0, H); g.addColorStop(0, '#12052a'); g.addColorStop(1, '#02040c'); x.fillStyle = g; x.fillRect(0, hy, W, H - hy);
      const sg = x.createRadialGradient(W / 2, hy, 0, W / 2, hy, W * .45); sg.addColorStop(0, 'rgba(244,114,182,.55)'); sg.addColorStop(.3, 'rgba(168,85,247,.2)'); sg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = sg; x.fillRect(0, 0, W, H);
      const r = seeded(99); x.fillStyle = '#0a0418'; let bx = 0; while (bx < W) { const bw = 20 + r() * 50, bh = 10 + r() * hy * .35; x.fillRect(bx, hy - bh, bw, bh); for (let wy = hy - bh + 4; wy < hy - 3; wy += 6) for (let wx = bx + 3; wx < bx + bw - 3; wx += 6) if (r() < .25) { x.fillStyle = r() < .5 ? 'rgba(103,232,249,.7)' : 'rgba(244,114,182,.6)'; x.fillRect(wx, wy, 2, 2); x.fillStyle = '#0a0418'; } bx += bw + 2; }
      x.fillStyle = 'rgba(244,114,182,.9)'; x.fillRect(0, hy - 1, W, 2);
      bgs.set(k, cv);
    }
    c.drawImage(bgs.get(k), 0, 0);
    c.save(); c.strokeStyle = 'rgba(34,211,238,.35)'; c.lineWidth = 1;
    for (let i = -16; i <= 16; i++) { c.beginPath(); c.moveTo(W / 2 + i * 14, hy); c.lineTo(W / 2 + i * W / 7, H); c.stroke(); }
    for (let k2 = 0; k2 < 14; k2++) { const p = ((k2 + t * .9) % 14) / 14, y = hy + (H - hy) * Math.pow(p, 2.3); c.globalAlpha = p; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); }
    c.restore();
  };
  const circuit = (c, W, H, t) => {
    const k = 'cir' + W + 'x' + H;
    if (!bgs.has(k)) {
      const cv = offscreen(W, H), x = cv.getContext('2d'), r = seeded(42);
      const g = x.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#030814'); g.addColorStop(1, '#0a1630'); x.fillStyle = g; x.fillRect(0, 0, W, H);
      const traces = [];
      for (let i = 0; i < 26; i++) { let px = Math.round(r() * W / 20) * 20, py = Math.round(r() * H / 20) * 20; const pts = [[px, py]]; for (let s = 0; s < 4; s++) { if (r() < .5) px += (r() < .5 ? -1 : 1) * (40 + Math.round(r() * 6) * 20); else py += (r() < .5 ? -1 : 1) * (40 + Math.round(r() * 6) * 20); pts.push([px, py]); } traces.push(pts); }
      x.strokeStyle = '#0f2a4a'; x.lineWidth = 2; for (const tr of traces) { x.beginPath(); tr.forEach(([a, b], j) => j ? x.lineTo(a, b) : x.moveTo(a, b)); x.stroke(); x.fillStyle = '#123a63'; for (const [a, b] of [tr[0], tr.at(-1)]) { x.beginPath(); x.arc(a, b, 4, 0, 6.283); x.fill(); } }
      const rg = x.createRadialGradient(W * .5, H * .4, 0, W * .5, H * .4, W * .7); rg.addColorStop(0, 'rgba(14,116,144,.18)'); rg.addColorStop(1, 'rgba(0,0,0,0)'); x.fillStyle = rg; x.fillRect(0, 0, W, H);
      cv.traces = traces; bgs.set(k, cv);
    }
    const cv = bgs.get(k); c.drawImage(cv, 0, 0);
    if (reduced()) return;
    cv.traces.forEach((tr, i) => { if (i % 2) return; const segs = tr.length - 1, f = ((t * .35 + i * .37) % 1) * segs, s = Math.floor(f), u = f - s; const [a, b] = tr[s], [c2, d] = tr[s + 1]; glow(c, lerp(a, c2, u), lerp(b, d, u), i % 4 ? '#22d3ee' : '#f472b6', 14, .8); });
  };
  const reset = () => { parts = []; floats = []; shakeA = 0; flashA = 0; };
  return {glow, glowImg, burst, ring, explode, shards, trail, text, shake, flash, update, draw, shakeOffset, post, space, grid, circuit, reset};
})();


const HEAD = px => `900 ${px}px Orbitron,system-ui,sans-serif`;
const pickOne = a => a[Math.floor(Math.random() * a.length)];
function heroScene() {
  const cv = document.getElementById('heroCv'); if (!cv) return;
  const W = Math.max(320, Math.round(cv.clientWidth)), H = Math.max(200, Math.round(cv.clientHeight)), dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; const c = cv.getContext('2d');
  const words = ['VLAN', 'OSPF', 'BGP', 'DHCP', 'DNS', 'NAT', 'STP', 'SNMP', 'LACP', 'QoS', 'VXLAN', 'ARP', 'SD-WAN', '802.1Q'];
  const cols = ['#22d3ee', '#f472b6', '#a78bfa', '#facc15', '#34d399'];
  const narrow = W < 640, yr = () => narrow ? H * (.07 + Math.random() * .17) : H * (.12 + Math.random() * .5);
  const pkts = Array.from({length: narrow ? 5 : 9}, (_, i) => ({x: Math.random() * W, y: yr(), z: .5 + Math.random(), w: words[i % words.length], c: cols[i % cols.length]}));
  let last = performance.now(), t = 0, nextBolt = 1; const bolts = [];
  const frame = now => {
    if (!document.body.contains(cv)) return;
    const dt = Math.min(.05, (now - last) / 1000); last = now; t += dt;
    c.setTransform(dpr, 0, 0, dpr, 0, 0);
    FX.grid(c, W, H, t);
    FX.glow(c, W * .72, H * .3, '#f472b6', H * .9, .25 + .08 * Math.sin(t * 1.3));
    for (const s of pkts) {
      s.x += 22 * s.z * dt; if (s.x > W + 80) { s.x = -80; s.y = yr(); }
      const bob = Math.sin(t * 2 + s.y) * 3, x = s.x, y = s.y + bob, sc = (narrow ? .45 : .6) + s.z * .4, vis = narrow ? 1 : Math.min(1, Math.max(0, (x / W - .4) / .15));
      if (vis <= 0) continue; c.globalAlpha = vis;
      FX.glow(c, x, y, s.c, 40 * sc, .55);
      c.save(); c.translate(x, y); c.scale(sc, sc);
      c.beginPath(); c.moveTo(-36, -12); c.lineTo(28, -12); c.lineTo(38, 0); c.lineTo(28, 12); c.lineTo(-36, 12); c.closePath(); // packet / envelope tag
      c.fillStyle = 'rgba(6,14,30,.85)'; c.fill(); c.strokeStyle = s.c; c.lineWidth = 2; c.stroke();
      c.font = HEAD(12); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(s.w, -2, 1);
      FX.glow(c, -40, 0, s.c, 12, .9);
      c.restore(); c.globalAlpha = 1;
    }
    nextBolt -= dt;
    if (nextBolt <= 0 && !reduced()) { nextBolt = 1.2 + Math.random() * 1.6; const cand = pkts.filter(q => narrow || q.x > W * .55); const s = cand.length ? pickOne(cand) : null; if (s) bolts.push({x: s.x, y: s.y, sx: W * (.15 + Math.random() * .7), t: 0, c: s.c}); }
    c.save(); c.globalCompositeOperation = 'lighter';
    for (const b of bolts) { b.t += dt * 3; const u = Math.min(1, b.t); c.strokeStyle = rgba(b.c, 1 - u * .5); c.lineWidth = 3; c.setLineDash([8, 6]); c.beginPath(); c.moveTo(b.sx, H); c.lineTo(lerp(b.sx, b.x, u), lerp(H, b.y, u)); c.stroke(); c.setLineDash([]); if (u >= 1 && !b.boom) { b.boom = 1; FX.burst(b.x, b.y, b.c, 16, .6); FX.ring(b.x, b.y, b.c, 50); } }
    c.restore();
    for (let i = bolts.length - 1; i >= 0; i--) if (bolts[i].t > 1.3) bolts.splice(i, 1);
    FX.update(dt); FX.draw(c);
    const fade = c.createLinearGradient(0, 0, W * .7, 0); fade.addColorStop(0, 'rgba(2,4,12,.75)'); fade.addColorStop(1, 'rgba(2,4,12,0)'); c.fillStyle = fade; c.fillRect(0, 0, W, H);
    FX.post(c, W, H);
    if (!reduced()) requestAnimationFrame(frame);
  };
  FX.reset(); requestAnimationFrame(frame);
}
// celebration burst on the results screen
function cheer(n) {
  const cv = document.getElementById('cheer'); if (!cv || reduced()) return;
  const W = cv.clientWidth, H = cv.clientHeight, dpr = Math.min(2, window.devicePixelRatio || 1); cv.width = W * dpr; cv.height = H * dpr; const c = cv.getContext('2d');
  FX.reset(); const cols = ['#22d3ee', '#facc15', '#f472b6', '#34d399'];
  for (let i = 0; i < Math.max(1, n) * 2; i++) setTimeout(() => { const x = W * (.2 + Math.random() * .6), y = H * (.25 + Math.random() * .4), col = pickOne(cols); FX.explode(x, y, col, n ? .8 : .4); }, i * 220);
  let last = performance.now(), life = 2.6;
  const frame = now => { if (!document.body.contains(cv)) return; const dt = Math.min(.05, (now - last) / 1000); last = now; life -= dt; c.setTransform(dpr, 0, 0, dpr, 0, 0); c.clearRect(0, 0, W, H); FX.update(dt); FX.draw(c); if (life > 0) requestAnimationFrame(frame); else c.clearRect(0, 0, W, H); };
  requestAnimationFrame(frame);
}
const insignia = i => `<svg width="64" height="64" viewBox="0 0 64 64" aria-hidden="true"><path d="M32 2 60 14v20c0 15-12 25-28 28C16 59 4 49 4 34V14z" fill="#3a2a05" stroke="#facc15" stroke-width="2"/>${Array.from({length: Math.min(i + 1, 7)}, (_, k) => `<path d="M16 ${46 - k * 5}l16-8 16 8" fill="none" stroke="#facc15" stroke-width="2.5"/>`).join('')}</svg>`;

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
const back = (to = 'home', label = '← Arcade') => `<div class="top"><button class="link" data-go="${to}">${label}</button><span class="hud"><span class="gold">${esc(rankOf(P.xp).title)}</span><span><b>${P.xp}</b> XP</span></span></div>`;
const art = g => g.icon.replace('<svg ', '<svg class="art" aria-hidden="true" ');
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
  app.innerHTML = `${back()}<section class="sheet">${titleBlock(g)}<div class="row" style="flex-wrap:nowrap;align-items:flex-start;gap:16px">${art(g)}<div><h2>${esc(g.name)}</h2><p class="mute">${esc(g.blurb)}</p><p class="mute" style="font-size:14px">${esc(g.how)}</p></div></div>
  <div class="levels">${g.levels.map((l, i) => { const locked = i > 0 && !(st[i - 1] > 0); return `<button data-l="${i}" ${locked ? 'disabled' : ''}><b>${i + 1}. ${esc(l[0])}</b><small>${locked ? 'Earn a star on the level before' : esc(l[1])}</small><span class="stars">${starStr(st[i] || 0)}</span></button>`; }).join('')}</div>
  <p class="mute" style="font-size:14px">Stars: 1 for 60%, 2 for 80%, 3 for 100%. ${P.settings.relaxed ? 'Relaxed mode is on, so there are no timers.' : 'Turn on relaxed mode on the home screen to remove timers.'}</p></section>`;
  app.querySelectorAll('[data-l]').forEach(b => b.onclick = () => { beep('tick'); play(g, +b.dataset.l); });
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
  app.innerHTML = `${back(g.id, '← ' + g.name + ' levels')}<section class="sheet" style="text-align:center"><canvas id="cheer" aria-hidden="true" style="position:absolute;inset:0;width:100%;height:100%;pointer-events:none"></canvas>${titleBlock(g, `<span>LEVEL <b>${lvl + 1}</b></span>`)}
  <h2>${n === 3 ? 'Signed off: flawless' : n === 2 ? 'Signed off' : n === 1 ? 'Passed inspection' : 'Failed inspection'}</h2><p class="big">${Math.round(pct * 100)}%</p><p class="stars pop" style="font-size:38px">${starStr(n)}</p>
  <p class="mute">${n > before ? 'New best. ' : ''}+${n * 20 + Math.round(pct * 20)} XP</p>
  ${notes.length ? `<div style="text-align:left;margin-top:12px"><span class="tape">REVIEW THESE</span><ul>${notes.map(x => `<li>${esc(x)}</li>`).join('')}</ul></div>` : ''}
  <div class="row" style="justify-content:center;margin-top:12px"><button class="go" id="again">Play again</button>${lvl < 2 && n ? '<button id="nxt">Next level</button>' : ''}<button data-go="${g.id}">Levels</button><button data-go="home">Arcade</button></div></section>`;
  cheer(n); $('#again').onclick = () => play(g, lvl); $('#nxt') && ($('#nxt').onclick = () => play(g, lvl + 1));
}

// ---- hub ----
function home() {
  const r = rankOf(P.xp), total = games.reduce((a, g) => a + starsOf(g.id), 0), last = P.exams.at(-1);
  const w = S.OBJ.map(([id]) => ({id, m: mastery(id), n: (P.mastery[id] || {}).n || 0})).sort((a, b) => (a.m === null ? -1 : a.m) - (b.m === null ? -1 : b.m) || a.n - b.n)[0];
  const due = NET.dueCount ? NET.dueCount() : 0, inQ = Object.keys(P.review).length;
  app.innerHTML = `
  <header class="hero"><canvas id="heroCv" aria-hidden="true"></canvas><div><span class="kicker">Insert coin · N10-009</span><h1>Network+ Arcade</h1><p>NetOps Campus: nine hands-on labs for CompTIA Network+. Ride a packet, punch down cable, carve subnets, drive a switch CLI, survey Wi-Fi, route, troubleshoot, defend and survive the night shift.</p></div></header>
  ${canSave ? '' : '<p class="fb bad">This browser is not saving progress. Copy a backup code before you close the tab.</p>'}
  <section class="sheet player" aria-label="Your rank">${insignia(r.i)}
    <div><h2 class="gold" style="font-size:20px">${esc(r.title)}</h2><div class="mute" style="font-family:var(--mono);font-size:14px">${P.xp} XP${r.next ? ` · ${r.next[0] - P.xp} to ${esc(r.next[1])}` : ' · top rank'}</div><div class="bar" style="max-width:300px"><i style="width:${r.pct}%"></i></div></div>
    <div class="tiles"><div class="tile"><b>${total}</b><span>of ${games.length * 9} stars</span></div><div class="tile"><b>${Object.keys(P.cards).length}</b><span>cards seen</span></div><div class="tile"><b>${last ? last.score : '—'}</b><span>last mock</span></div></div></section>
  <h2 class="plate">Labs</h2>
  <ul class="games">${games.map((g, k) => `<li class="card${k === games.length - 1 && games.length % 2 ? ' wide' : ''}">${art(g)}<div><h3><a href="#${g.id}">${esc(g.name)}</a></h3><p>${esc(g.blurb)}</p><p class="meta">${esc(g.room)} · OBJ ${esc(g.obj)}</p><p class="st">${starsOf(g.id) ? `${starsOf(g.id)} of 9 stars` : 'New game'}</p></div></li>`).join('')}</ul>
  <h2 class="plate">Exam prep</h2>
  <section class="sheet next"><div><span class="plate" style="margin:0 0 4px">Next up</span><p><b>${esc(w.id)} ${esc(OBJNAME[w.id])}</b> <span class="mute">${w.m === null ? 'is your least practiced objective.' : `is your weakest objective at ${Math.round(w.m * 100)}%.`} A briefing and 10 questions take about 5 minutes.</span></p></div><button class="go" id="drillNext">Drill ${esc(w.id)}</button></section>
  <section class="sheet next"><div><span class="plate" style="margin:0 0 4px">Review queue</span><p>${inQ ? (due ? `<b>${due} missed question${due > 1 ? 's' : ''} due today.</b>` : '<b>Nothing due.</b>') : ''} <span class="mute">Questions you miss in drills and mock exams come back after 1, 3 and 7 days.</span></p></div>${due ? `<button class="go" data-go="review">Review ${Math.min(due, 20)}</button>` : ''}</section>
  <ul class="games"><li class="card wide">${EXAMART}<div><h3><a href="#exam">Mock exam</a></h3><p>Timed practice in the N10-009 format: 90 questions in 90 minutes, weighted by domain, scored out of 900. Pass mark 720.</p><p class="st">${last ? `Last: ${last.score} (${last.pass ? 'pass' : 'below 720'})` : 'Not taken yet'}</p></div></li></ul>
  <h2 class="plate">Study tools</h2>
  <ul class="games"><li class="card" style="grid-template-columns:1fr"><div><h3><a href="#cards">ExamAlert flashcards</a></h3><p>${NET.CARDS ? NET.CARDS.length : ''} must-know facts by Exam Cram chapter, with spaced repetition.</p></div></li>
    <li class="card" style="grid-template-columns:1fr"><div><h3><a href="#objectives">Exam objectives</a></h3><p>All ${S.OBJ.length} objectives with your mastery. Briefing plus a drill for any one.</p></div></li>
    <li class="card wide" style="grid-template-columns:1fr"><div><h3><a href="#glossary">Glossary</a></h3><p>${S.ACR.length} Network+ acronyms with plain-English clues, searchable.</p></div></li></ul>
  <h2 class="plate">Settings</h2>
  <div class="settings">${[['relaxed', 'Relaxed mode', 'Turns off every countdown. Good for learning new material.'], ['still', 'Reduce motion', 'Stops the animations, pop and shake effects.'], ['sound', 'Sound', 'Short beeps for right and wrong answers.'], ['space', 'Extra spacing', 'Wider letter and line spacing for easier reading.']].map(([k, l, d]) => `<div><button class="switch" aria-pressed="${!!P.settings[k]}" data-set="${k}"><span class="mk"></span>${l}</button><p>${d}</p></div>`).join('')}</div>
  <details style="margin-top:24px"><summary class="mute" style="cursor:pointer">Save and restore progress</summary><p class="mute" style="font-size:15px">Progress lives in this browser. Copy a backup code to move it to another device.</p>
    <div class="row"><button id="exp">Copy backup code</button><button id="imp">Restore from code</button><button class="no" id="reset">Reset progress</button></div><textarea id="bk" rows="3" style="width:100%;margin-top:8px;font:14px var(--mono);background:#0f1c33;color:var(--ink);border:1px solid var(--edge2)" placeholder="Paste a backup code here, then press Restore"></textarea><p id="bst" class="gold" role="status"></p></details>`;
  heroScene();
  $('#drillNext').onclick = () => NET.drill ? NET.drill(w.id) : go('objectives');
  app.querySelectorAll('[data-set]').forEach(b => b.onclick = () => { const k = b.dataset.set; P.settings[k] = !P.settings[k]; save(); bodyCls(); b.setAttribute('aria-pressed', P.settings[k]); beep('tick'); if (k === 'still') heroScene(); });
  $('#exp').onclick = async () => { const code = btoa(unescape(encodeURIComponent(JSON.stringify(P)))); $('#bk').value = code; try { await navigator.clipboard.writeText(code); $('#bst').textContent = 'Backup code copied.'; } catch (e) { $('#bst').textContent = 'Select the code above and copy it.'; } };
  $('#imp').onclick = () => { try { const d = JSON.parse(decodeURIComponent(escape(atob($('#bk').value.trim())))); if (typeof d.xp !== 'number') throw 0; P = Object.assign(fresh(), d); save(); home(); } catch (e) { $('#bst').textContent = 'That is not a valid backup code.'; } };
  let armed = false; $('#reset').onclick = () => { if (!armed) { armed = true; $('#reset').textContent = 'Tap again to erase everything'; return; } P = fresh(); save(); home(); };
}
const EXAMART = `<svg viewBox="0 0 88 88" class="art" aria-hidden="true"><rect x="16" y="10" width="56" height="72" rx="4" fill="#0e2142" stroke="#22d3ee" stroke-width="2.5"/><rect x="32" y="4" width="24" height="12" rx="2" fill="#facc15"/><path d="M26 32l5 5 9-10M26 52l5 5 9-10" fill="none" stroke="#34d399" stroke-width="3"/><path d="M46 34h18M46 54h18M26 70h38" stroke="#a9bfdc" stroke-width="3"/></svg>`;
function route() {
  clearAll(); window.scrollTo(0, 0);
  const h = (location.hash || '#home').slice(1), g = G(h);
  if (g) return gameMenu(g);
  if (NET.pages[h]) return NET.pages[h]();
  home();
}
const NET = {S, $, esc, shuffle, pick, one, rint, ip2n, n2ip, maskOf, blockOf, inNet, randNet, OBJNAME, get P() { return P; }, set P(v) { P = v; }, save, rec, mastery, revUpd, hashKey, beep, later, every, clearAll, reg, G, games, back, titleBlock, mcq, go, app, pages: {}, starStr, rankOf, run, choose, typed, order, match, FX, rgba, lerp, reduced, HEAD,
  boot() { bodyCls(); window.addEventListener('hashchange', route); route(); }};
return NET;
})();
