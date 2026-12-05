// Packet Journey: an arcade runner. You ARE the packet. Steer between lanes to take the right
// path at each device gate, dodge line noise, and make it to the server and back.
(() => {
const {esc, one, rint, shuffle, ip2n, n2ip, maskOf, blockOf, rec, beep, FX, rgba, HEAD} = NET;
const MONO = px => `${px}px "Share Tech Mono",ui-monospace,monospace`;
const mac = () => Array.from({length: 6}, (_, i) => (i === 0 ? rint(0, 127) * 2 : rint(0, 255)).toString(16).padStart(2, '0')).join(':');
const shortMac = m => m.slice(0, 2) + '…' + m.slice(-5);
const APPS = [['HTTPS', 'TCP', 443], ['HTTP', 'TCP', 80], ['SSH', 'TCP', 22], ['DNS', 'UDP', 53], ['RDP', 'TCP', 3389], ['SMTP', 'TCP', 25], ['NTP', 'UDP', 123], ['SNMP', 'UDP', 161], ['LDAPS', 'TCP', 636], ['SIP', 'TCP', 5060], ['TFTP', 'UDP', 69], ['IMAPS', 'TCP', 993], ['SQL Server', 'TCP', 1433], ['Syslog', 'UDP', 514]];
function scen() {
  const p = one([24, 24, 25, 26]), net = blockOf(ip2n(`${one(['192.168', '10.' + rint(1, 200), '172.' + rint(16, 31)])}.${rint(0, 250)}.0`), p).net, sz = 2 ** (32 - p);
  return {p, net, sz, pc: net + rint(10, sz - 6), gw: net + 1, vlan: rint(10, 90), pcMac: mac(), gwMac: mac(), srvMac: mac(), pub: ip2n(`198.51.100.${rint(2, 250)}`), srv: ip2n(`203.0.113.${rint(2, 250)}`),
    dns: one(['8.8.8.8', '1.1.1.1', '9.9.9.9']), sport: rint(49152, 65000), nport: rint(1024, 40000), ttl: one([64, 128]), host: one(['portal', 'shop', 'docs', 'status']) + '.example.com', app: one(APPS)};
}
// each gate: where (device), ctx lines, q, lanes [correct, wrong, wrong], why, obj, optional stack/ttl change
const GATES = {
  dns: s => ({where: 'PC · DNS RESOLVER', ctx: [`Browser wants ${s.host}`, `No cached answer. Resolver: ${s.dns}`], q: 'Which query leaves first?', lanes: ['UDP 53 → A record', 'TCP 443 → server', 'ARP for the name'], why: 'Name lookups go to the DNS server on UDP 53 (TCP 53 for zone transfers). An A record maps a name to IPv4.', obj: '3.4'}),
  app: s => { const w = one(APPS.filter(a => a[2] !== s.app[2])); return {where: 'PC · TRANSPORT LAYER', ctx: [`Application: ${s.app[0]}`, 'Choose the Layer 4 protocol and destination port'], q: `${s.app[0]} rides on…`, lanes: [`${s.app[1]} ${s.app[2]}`, `${s.app[1] === 'TCP' ? 'UDP' : 'TCP'} ${s.app[2]}`, `${w[1]} ${w[2]}`], why: `${s.app[0]} = ${s.app[1]} ${s.app[2]}. The source port is a random ephemeral port, 49152 and up.`, obj: '1.4', stack: `${s.app[1]}|DATA`}; },
  e3: s => ({where: 'PC · ENCAPSULATION', ctx: ['Segment built: [L4 | DATA]', 'Wrap it in the next header down'], q: 'Next header?', lanes: ['IP header', 'Ethernet header', 'TCP header'], why: 'Encapsulation goes data → L4 segment → L3 packet → L2 frame.', obj: '1.1', stack: `IP|${s.app[1]}|DATA`}),
  e2: s => ({where: 'PC · ENCAPSULATION', ctx: ['Packet built: [IP | L4 | DATA]', 'One more wrap before the wire'], q: 'Last wrap?', lanes: ['Ethernet + FCS', 'Another IP header', 'Session header'], why: 'The frame adds a MAC header and an FCS trailer at Layer 2. Then Layer 1 turns it into bits.', obj: '1.1', stack: `ETH|IP|${s.app[1]}|DATA`}),
  local: s => { const isLocal = Math.random() < .4; s.isLocal = isLocal; s.dst = isLocal ? s.net + rint(2, s.sz - 2) : (Math.random() < .5 ? s.net + s.sz + rint(1, 20) : s.srv); if (s.dst === s.pc) s.dst++;
    return {where: 'PC · ROUTING DECISION', ctx: [`Me: ${n2ip(s.pc)} / ${maskOf(s.p)}`, `Destination: ${n2ip(s.dst)}`], q: 'Same subnet?', lanes: isLocal ? ['DIRECT to host', 'To GATEWAY', 'To DNS server'] : ['To GATEWAY', 'DIRECT to host', 'To DNS server'], why: `/${s.p} covers ${n2ip(s.net)} to ${n2ip(s.net + s.sz - 1)}. ${isLocal ? 'Inside: deliver directly.' : 'Outside: send it to the default gateway.'}`, obj: '1.7'}; },
  remote: s => { s.isLocal = false; s.dst = s.srv; return {where: 'PC · ROUTING DECISION', ctx: [`Me: ${n2ip(s.pc)} / ${maskOf(s.p)}`, `Web server: ${n2ip(s.srv)}`], q: 'Where does the frame go?', lanes: ['To GATEWAY', 'DIRECT to server', 'BROADCAST it'], why: 'Anything off the local subnet goes to the default gateway.', obj: '1.7'}; },
  arp: s => ({where: 'PC · ARP', ctx: [`Need the MAC for ${n2ip(s.isLocal ? s.dst : s.gw)}`, 'ARP cache is empty'], q: 'ARP request goes to…', lanes: ['ff:ff:ff:ff:ff:ff', shortMac(s.gwMac), '224.0.0.1'], why: 'ARP requests are Layer 2 broadcasts. The owner replies by unicast.', obj: '3.4'}),
  dmac: s => ({where: 'PC · FRAMING', ctx: [`IP destination: ${n2ip(s.dst || s.srv)}`, `Gateway MAC ${shortMac(s.gwMac)} · host MAC ${shortMac(s.srvMac)}`], q: 'Destination MAC?', lanes: s.isLocal ? [`HOST ${shortMac(s.srvMac)}`, `GW ${shortMac(s.gwMac)}`, 'BROADCAST'] : [`GW ${shortMac(s.gwMac)}`, `HOST ${shortMac(s.srvMac)}`, 'BROADCAST'], why: s.isLocal ? 'Same subnet: frame straight to the host MAC.' : 'Remote: the IP header points at the server, the frame points at the gateway MAC. MACs only last one hop.', obj: '1.1'}),
  sw: s => { const ports = shuffle([1, 2, 3, 4, 5, 6, 7, 8]).slice(0, 3), known = Math.random() < .7, t = s.isLocal ? s.srvMac : s.gwMac;
    return {where: 'ACCESS SWITCH', ctx: [`Frame in on Gi0/${ports[0]} to ${shortMac(t)}`, known ? `MAC table: ${shortMac(t)} → Gi0/${ports[1]}` : `MAC table: no entry for ${shortMac(t)}`], q: 'Out which port?', lanes: known ? [`Gi0/${ports[1]}`, 'FLOOD all', `Gi0/${ports[0]}`] : [`FLOOD (not Gi0/${ports[0]})`, `Gi0/${ports[2]}`, 'DROP'], why: known ? 'Known unicast: forward out the one port in the MAC table.' : 'Unknown unicast: flood within the VLAN, never back out the ingress port.', obj: '2.2'}; },
  tag: s => ({where: 'SWITCH · TRUNK UPLINK', ctx: [`You are in VLAN ${s.vlan}. Uplink is an 802.1Q trunk`, 'Native VLAN: 1'], q: 'On the trunk you are…', lanes: [`TAGGED ${s.vlan}`, 'UNTAGGED', 'TAGGED 1'], why: 'Trunks add a 4-byte 802.1Q tag for every VLAN except the native one.', obj: '2.2', stack: `ETH|Q${s.vlan}|IP|${s.app[1]}|DATA`}),
  ttl: s => ({where: 'ROUTER · TTL CHECK', ctx: [`TTL on arrival: ${s.ttl}`, 'The router forwards you'], q: 'TTL leaving?', lanes: [String(s.ttl - 1), String(s.ttl), String(s.ttl + 1)], why: 'Every router hop subtracts 1. At 0 the packet dies and an ICMP Time Exceeded goes back.', obj: '2.1', ttl: -1, stack: `ETH|IP|${s.app[1]}|DATA`}),
  rt: s => { const a = blockOf(s.srv, 24).net, b = blockOf(s.srv, 16).net;
    return {where: 'ROUTER · ROUTING TABLE', ctx: [`Destination ${n2ip(s.srv)}`, `${n2ip(b)}/16 via .5 · ${n2ip(a)}/24 via .9 · 0.0.0.0/0 via .1`], q: 'Which route?', lanes: ['/24 via .9', '/16 via .5', '0/0 via .1'], why: 'All three match. Longest prefix (/24) wins; the default route is the last resort.', obj: '2.1'}; },
  hop: s => ({where: 'ROUTER · REWRITE', ctx: ['New link, new frame', 'Which addresses change at this hop (no NAT)?'], q: 'Rewritten:', lanes: ['MACs', 'IPs', 'Nothing'], why: 'Routers build a fresh frame per link, so MACs change every hop. IPs stay end to end unless NAT changes them.', obj: '1.1'}),
  nat: s => ({where: 'EDGE ROUTER · PAT', ctx: [`Inside: ${n2ip(s.pc)}:${s.sport}`, `Public address: ${n2ip(s.pub)}`], q: 'Source after PAT?', lanes: [`${n2ip(s.pub)}:${s.nport}`, `${n2ip(s.pc)}:${s.sport}`, `${n2ip(s.pub)}:443`], why: 'PAT swaps in the public IP and a unique port it tracks in its table. RFC 1918 addresses never cross the internet.', obj: '1.7'}),
  reply: s => ({where: 'WEB SERVER · REPLY', ctx: [`Request came from ${n2ip(s.pub)}:${s.nport}`, 'Server answers from TCP 443'], q: 'Reply goes to…', lanes: [`${n2ip(s.pub)}:${s.nport}`, `${n2ip(s.pc)}:${s.sport}`, `${n2ip(s.pub)}:443`], why: 'The reply swaps the pair. The server only ever saw the public address and PAT port.', obj: '1.4'}),
  back: s => ({where: 'EDGE ROUTER · UN-NAT', ctx: [`Reply to ${n2ip(s.pub)}:${s.nport}`, 'Look it up in the PAT table'], q: 'Translate to…', lanes: [`${n2ip(s.pc)}:${s.sport}`, `${n2ip(s.gw)}:${s.sport}`, `${n2ip(s.pc)}:${s.nport}`], why: 'The PAT table maps the public port back to the inside host and its original port.', obj: '1.7'}),
};
const PLAN = [['app', 'e3', 'e2', 'local', 'arp', 'dmac', 'sw'], ['remote', 'dmac', 'sw', 'ttl', 'rt', 'hop', 'nat', 'reply', 'back'], ['dns', 'app', 'e3', 'e2', 'remote', 'dmac', 'sw', 'tag', 'ttl', 'rt', 'nat', 'reply', 'back']];
const HAZ = ['CRC', 'EMI', 'COLLISION', 'JITTER', 'BCAST STORM'];
function game(lvl, ctx) {
  const host = ctx.host, s = scen(), plan = PLAN[lvl].map(k => GATES[k](s)).map(g => { const order = shuffle([0, 1, 2]); return Object.assign(g, {order, right: order.indexOf(0)}); });
  host.innerHTML = `<div class="hud" id="pj-h"></div>
  <div class="sheet" style="padding:10px 14px;margin:8px 0" aria-live="polite"><div class="row" style="justify-content:space-between"><span class="tape" id="pj-w">BOOTING</span><span class="pill" id="pj-n"></span></div><div class="con" id="pj-c" style="margin:8px 0 4px;min-height:52px"></div><b id="pj-q" style="font-family:var(--head);letter-spacing:.04em;color:var(--gold)"></b></div>
  <div id="pj-wrap" style="position:relative;touch-action:none"><canvas id="pj-cv" style="display:block;width:100%;background:#02040c;border:1px solid var(--edge);box-shadow:0 0 40px #22d3ee22;touch-action:none" aria-label="Packet run play field. Use left and right to change lanes."></canvas>
  <div id="pj-cover" style="position:absolute;inset:0;display:grid;place-items:center;background:radial-gradient(ellipse at center,#030710cc,#030710f2);padding:16px"></div></div>
  <div class="row" style="justify-content:center;margin-top:8px"><button id="pj-l" aria-label="Move left" style="min-width:90px;text-align:center">◀</button><button id="pj-p">Pause</button><button id="pj-r" aria-label="Move right" style="min-width:90px;text-align:center">▶</button></div>
  <p class="mute" style="font-size:14px;text-align:center">← → or A D to switch lanes · tap a lane · P to pause. Read the device panel, then line up with the right exit before the gate hits.</p>`;
  const $h = q => host.querySelector(q);
  const cv = $h('#pj-cv'), c = cv.getContext('2d'), wrap = $h('#pj-wrap');
  const narrow = wrap.clientWidth < 620, W = narrow ? 600 : 960, H = narrow ? 760 : 560, dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.aspectRatio = `${W}/${H}`;
  const LX = i => W * (i + .5) / 3, PY = H - 90;
  const speed = (ctx.relaxed ? .62 : 1) * [85, 100, 125][lvl] * (H / 560);
  let lane = 1, lx = LX(1), gi = 0, gate = null, gap = 1.2, objs = [], shields = 3, got = 0, ttl = s.ttl, stack = 'DATA', t = 0, running = false, paused = false, over = false, raf = 0, last = 0, toast = null, hazT = 2.5;
  const notes = [];
  const hud = () => { $h('#pj-h').innerHTML = `<span>Gates <b>${got}/${plan.length}</b></span><span>Integrity <b style="color:${shields > 1 ? 'var(--good)' : 'var(--bad)'}">${'■'.repeat(Math.max(0, shields))}${'□'.repeat(3 - Math.max(0, shields))}</b></span><span>TTL <b>${ttl}</b></span><span>Packet <b class="mono">${esc(stack)}</b></span>`; };
  const panel = g => { $h('#pj-w').textContent = g ? g.where : 'IN TRANSIT'; $h('#pj-n').textContent = g ? `GATE ${gi} OF ${plan.length}` : ''; $h('#pj-c').textContent = g ? g.ctx.join('\n') : 'Line is clear. Dodge the noise.'; $h('#pj-q').textContent = g ? g.q : ''; };
  const spawnGate = () => { const g = plan[gi]; gi++; gate = {g, y: -70}; panel(g); beep('tick'); };
  const cover = (html, btn, fn) => { const cvr = $h('#pj-cover'); cvr.hidden = false; cvr.innerHTML = `<div style="max-width:540px;text-align:center">${html}${btn ? `<button class="go" id="pj-b" style="margin-top:14px">${btn}</button>` : ''}</div>`; if (btn) { $h('#pj-b').onclick = fn; $h('#pj-b').focus({preventScroll: true}); } };
  const finish = () => { if (over) return; over = true; running = false; const pct = got / plan.length; beep(shields > 0 ? 'star' : 'no');
    cover(`<h2 style="font-size:28px;text-shadow:0 0 20px ${shields > 0 ? '#22d3ee' : '#f87171'}">${shields > 0 ? (lvl === 0 ? 'Frame on the wire' : 'Round trip complete') : 'Packet dropped'}</h2><p class="big" style="margin:10px 0">${got}/${plan.length}</p><p class="mute">${shields > 0 ? 'You made it through the network.' : 'Out of integrity. The rest of the path is lost.'}</p>`, 'See results', () => ctx.done(pct, notes)); };
  let streak = 0;
  const hit = (ok, g) => { const x = lx, y = PY; if (g.ttl) ttl += g.ttl;
    if (ok) { got++; rec(g.obj, true); beep('ok'); FX.burst(x, y, '#34d399', 24, 1); FX.ring(x, y, '#34d399', 80); FX.text(x, y - 50, 'PASS', '#34d399', 24); if (g.stack) stack = g.stack; streak++; const heal = streak % 3 === 0 && shields < 3; if (heal) { shields++; FX.text(x, y - 80, '+1 INTEGRITY', '#facc15', 20); } toast = {txt: '✓ ' + g.why + (heal ? '  Three clean gates: +1 integrity.' : ''), col: '#34d399', life: 3.2}; }
    else { shields--; streak = 0; rec(g.obj, false); beep('no'); FX.explode(x, y, '#f87171', 1); FX.shake(10); FX.flash('#f87171', .25); FX.text(x, y - 50, 'WRONG EXIT', '#f87171', 24); if (g.stack) stack = g.stack; notes.push(`${g.where}: ${g.why}`); toast = {txt: '✗ ' + g.why, col: '#f87171', life: 4.5}; }
    hud(); };
  const step = dt => {
    t += dt; lx += (LX(lane) - lx) * Math.min(1, dt * 14);
    if (!gate) { gap -= dt; if (gap <= 0) { if (gi < plan.length) spawnGate(); else return finish(); } }
    if (gate) { gate.y += speed * dt; if (gate.y >= PY) { const g = gate.g; hit(lane === g.right, g); gate = null; gap = 1.4; panel(null); if (shields <= 0) return finish(); } }
    hazT -= dt;
    if (hazT <= 0) { hazT = (ctx.relaxed ? 4 : [3.4, 2.5, 1.8][lvl]) * (.7 + Math.random() * .6); const gy = gate ? gate.y : 9999; if (gy > 170 || gy < -20) objs.push({lane: rint(0, 2), y: -40, k: one(HAZ)}); }
    for (const o of objs) { o.y += speed * 1.15 * dt; if (!o.done && Math.abs(o.y - PY) < 26 && o.lane === lane) { o.done = true; shields--; beep('no'); FX.explode(lx, PY, '#fb923c', .7); FX.shake(8); FX.text(lx, PY - 46, o.k, '#fb923c', 20); toast = {txt: `${o.k} hit. Integrity lost. Dodge the noise between gates.`, col: '#fb923c', life: 2.4}; hud(); if (shields <= 0) return finish(); } }
    objs = objs.filter(o => o.y < H + 40 && !o.done);
    if (toast) toast.life -= dt;
    if (Math.random() < dt * 30) FX.trail(lx + rint(-6, 6), PY + 22, '#22d3ee', 7, .35);
  };
  const box = (x, y, w, h, edge, fill) => { c.beginPath(); c.moveTo(x + 8, y); c.lineTo(x + w, y); c.lineTo(x + w, y + h - 8); c.lineTo(x + w - 8, y + h); c.lineTo(x, y + h); c.lineTo(x, y + 8); c.closePath(); c.fillStyle = fill; c.fill(); c.save(); c.shadowColor = edge; c.shadowBlur = 12; c.strokeStyle = edge; c.lineWidth = 2; c.stroke(); c.restore(); };
  const draw = () => {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.save(); const [sx, sy] = FX.shakeOffset(); c.translate(sx, sy);
    FX.circuit(c, W, H, t);
    for (let i = 0; i < 3; i++) { const x = LX(i); c.save(); c.globalCompositeOperation = 'lighter'; c.strokeStyle = rgba(i === lane && running ? '#22d3ee' : '#0e7490', i === lane && running ? .16 : .1); c.lineWidth = W / 3 - 26; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); c.restore();
      c.strokeStyle = rgba('#67e8f9', .45); c.lineWidth = 2; c.setLineDash([18, 22]); c.lineDashOffset = -t * speed; c.beginPath(); c.moveTo(x, 0); c.lineTo(x, H); c.stroke(); c.setLineDash([]); }
    for (let i = 1; i < 3; i++) { c.strokeStyle = 'rgba(30,58,95,.9)'; c.lineWidth = 3; c.beginPath(); c.moveTo(W * i / 3, 0); c.lineTo(W * i / 3, H); c.stroke(); }
    for (const o of objs) { const x = LX(o.lane), w = W / 3 - 70; FX.glow(c, x, o.y, '#fb923c', 50, .5); box(x - w / 2, o.y - 18, w, 36, '#fb923c', 'rgba(40,12,4,.9)'); c.font = HEAD(narrow ? 13 : 15); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fed7aa'; c.fillText('⚡ ' + o.k, x, o.y + 1); }
    if (gate) { const g = gate.g, y = gate.y; c.save(); c.strokeStyle = rgba('#facc15', .6); c.lineWidth = 3; c.beginPath(); c.moveTo(0, y); c.lineTo(W, y); c.stroke(); c.restore();
      for (let i = 0; i < 3; i++) { const lab = g.lanes[g.order[i]], x = LX(i), w = W / 3 - 24; box(x - w / 2, y - 26, w, 52, '#facc15', 'rgba(32,24,4,.92)'); c.font = MONO(narrow ? 17 : 19); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#fff'; c.fillText(lab, x, y + 1, w - 16); }
      const eta = Math.max(0, (PY - y) / speed); c.font = HEAD(12); c.fillStyle = '#facc15'; c.textAlign = 'right'; c.textBaseline = 'alphabetic'; c.fillText(`GATE IN ${eta.toFixed(1)}s`, W - 12, Math.max(18, y - 36)); }
    const px = lx; FX.glow(c, px, PY, '#22d3ee', 70, .7); const pw = narrow ? 170 : 210; box(px - pw / 2, PY - 22, pw, 44, '#67e8f9', 'rgba(3,10,24,.95)'); c.font = MONO(narrow ? 14 : 16); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#c7f9ff'; c.fillText(stack, px, PY + 1, pw - 14);
    FX.draw(c); c.restore();
    if (toast && toast.life > 0) { c.save(); c.globalAlpha = Math.min(1, toast.life); c.font = '700 15px "Atkinson Hyperlegible",system-ui'; c.textAlign = 'center'; c.textBaseline = 'top'; const words = toast.txt.split(' '), lines = []; let ln = ''; for (const w of words) { const tt = ln ? ln + ' ' + w : w; if (c.measureText(tt).width > W - 80 && ln) { lines.push(ln); ln = w; } else ln = tt; } lines.push(ln); c.fillStyle = 'rgba(3,7,16,.88)'; c.fillRect(20, 10, W - 40, lines.length * 20 + 14); c.fillStyle = toast.col; lines.forEach((l, k) => c.fillText(l, W / 2, 17 + k * 20)); c.restore(); }
    FX.post(c, W, H);
  };
  const frame = now => { if (!document.body.contains(cv)) return off(); const dt = Math.min(.05, (now - last) / 1000); last = now; if (running && !paused) step(dt); if (!paused) FX.update(dt); draw(); if (running) hud(); raf = requestAnimationFrame(frame); };
  const move = d => { if (!running || paused) return; lane = Math.max(0, Math.min(2, lane + d)); beep('type'); };
  const kd = e => { if (!document.body.contains(cv)) return off(); if (!running) return; const k = e.key; if (k === 'ArrowLeft' || k === 'a' || k === 'A') { move(-1); e.preventDefault(); } else if (k === 'ArrowRight' || k === 'd' || k === 'D') { move(1); e.preventDefault(); } else if (k === 'p' || k === 'P' || k === 'Escape') togglePause(); };
  const off = () => { document.removeEventListener('keydown', kd); cancelAnimationFrame(raf); running = false; };
  document.addEventListener('keydown', kd); NET.onLeave = off;
  NET._pj = () => ({right: gate ? gate.g.right : null, gy: gate ? gate.y : null, lane, PY, objs: objs.map(o => [o.lane, o.y]), shields, got, n: plan.length});
  cv.addEventListener('pointerdown', e => { if (!running || paused) return; const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W; lane = Math.max(0, Math.min(2, Math.floor(x / (W / 3)))); beep('type'); });
  const togglePause = () => { if (over || !running) return; paused = !paused; $h('#pj-p').textContent = paused ? 'Resume' : 'Pause'; if (paused) cover('<h2>Paused</h2>', 'Resume', togglePause); else $h('#pj-cover').hidden = true; };
  $h('#pj-l').onclick = () => move(-1); $h('#pj-r').onclick = () => move(1); $h('#pj-p').onclick = togglePause;
  FX.reset(); hud(); panel(null); $h('#pj-c').textContent = `PC ${n2ip(s.pc)}/${s.p} · gateway ${n2ip(s.gw)}\nWeb server ${n2ip(s.srv)} · ${plan.length} gates ahead`;
  cover(`<h2 style="font-size:28px;text-shadow:0 0 22px #22d3ee">You are the packet</h2><p class="gold" style="font-family:var(--head);letter-spacing:.1em;text-transform:uppercase;font-size:13px">${esc(['Leave the PC', 'Cross the router', 'Full journey'][lvl])}</p><p>Every device you reach drops a gate across the three lanes. Read its panel above the screen, then slide into the lane the network would really send you down before the gate hits. Between gates, dodge line noise. Three hits and you are dropped, but every three clean gates repair one.</p>`, 'Start', () => { $h('#pj-cover').hidden = true; running = true; });
  last = performance.now(); raf = requestAnimationFrame(frame);
}
NET.reg({id: 'packet', name: 'Packet Journey', room: 'Across campus', sheet: 'NC-01', obj: '1.1 1.4 1.7 2.1',
  blurb: 'An arcade runner where you are the packet. Steer through switch, router and NAT gates at speed, dodge line noise, and make the round trip.',
  how: 'Switch lanes to pick each exit the network would take. Wrong exits and noise hits cost integrity; three and you are dropped.',
  icon: `<svg viewBox="0 0 96 96"><path d="M16 0v96M48 0v96M80 0v96" stroke="#1e3a5f" stroke-width="2"/><rect x="2" y="26" width="28" height="14" fill="#3a2a05" stroke="#facc15" stroke-width="2"/><rect x="34" y="26" width="28" height="14" fill="#3a2a05" stroke="#facc15" stroke-width="2"/><rect x="66" y="26" width="28" height="14" fill="#3a2a05" stroke="#facc15" stroke-width="2"/><rect x="62" y="6" width="24" height="10" fill="#2a1004" stroke="#fb923c" stroke-width="2"/><rect x="30" y="66" width="36" height="18" fill="#030812" stroke="#67e8f9" stroke-width="2.5"/><path d="M48 84v10" stroke="#22d3ee" stroke-width="3" stroke-dasharray="3 3"/></svg>`,
  levels: [['Leave the PC', 'Encapsulate, decide local or remote, ARP, switch'], ['Cross the router', 'TTL, routing, NAT and the reply'], ['Full journey', 'DNS to reply with a trunk. Faster, more noise.']],
  play: game});
})();
