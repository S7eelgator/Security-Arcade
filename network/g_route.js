// Route Table Rush: forward packets by longest prefix, then AD, then metric
(() => {
const {esc, one, rint, shuffle, pick, ip2n, n2ip, blockOf, inNet, run, choose, rec, beep} = NET;
const AD = {C: 0, S: 1, 'S*': 1, B: 20, D: 90, O: 110, R: 120, i: 200};
const NAME = {C: 'connected', S: 'static', 'S*': 'static default', B: 'eBGP', D: 'EIGRP', O: 'OSPF', R: 'RIP', i: 'iBGP'};
const best = (rt, ip) => { const m = rt.filter(r => inNet(ip, r.net, r.p)); if (!m.length) return null; m.sort((a, b) => b.p - a.p || a.ad - b.ad || a.metric - b.metric); return m[0]; };
function table(lvl) {
  const a = rint(1, 200), b = rint(1, 120), N = s => ip2n(s), R = (code, net, p, metric, via) => ({code, net: N(net), p, ad: AD[code], metric: code === 'C' || code.startsWith('S') ? 0 : metric, via, ifc: 'Gi0/' + rint(0, 3)});
  const rt = [R('O', `10.${a}.0.0`, 16, 20, '10.0.0.2'), R('S', `10.${a}.4.0`, 22, 0, '10.0.0.6'), R('D', `10.${a}.5.0`, 24, 3072, '10.0.0.10'), R('O', `10.${a}.5.128`, 25, 30, '10.0.0.14'), R('B', '172.16.0.0', 12, 0, '203.0.113.1'), R('C', `192.168.${b}.0`, 24, 0, '—')];
  if (lvl >= 1) rt.push(R('S', `10.${a}.8.0`, 24, 0, '10.0.0.18'), R('O', `10.${a}.8.0`, 24, 40, '10.0.0.2'), R('D', `10.${a}.9.0`, 24, 2816, '10.0.0.10'), R('O', `10.${a}.9.0`, 24, 20, '10.0.0.14'), R('R', `10.${a}.12.0`, 22, 2, '10.0.0.22'), R('O', `10.${a}.12.0`, 22, 65, '10.0.0.2'), R('i', '172.20.0.0', 16, 0, '10.255.0.1'));
  if (lvl >= 2) rt.push(R('O', `10.${a}.16.0`, 20, 50, '10.0.0.2'), R('O', `10.${a}.16.0`, 20, 15, '10.0.0.14'), R('D', `10.${a}.32.0`, 21, 30720, '10.0.0.10'), R('D', `10.${a}.32.0`, 21, 2816, '10.0.0.26'), R('S*', '0.0.0.0', 0, 0, '198.51.100.1'));
  rt.forEach(r => { if (r.code === 'B') r.ad = 20; if (r.code === 'C') r.via = 'directly connected'; });
  return rt.sort((x, y) => x.net - y.net || y.p - x.p || x.ad - y.ad);
}
const rowTxt = r => `${r.code.padEnd(3)}${(n2ip(r.net) + '/' + r.p).padEnd(19)}${r.code === 'C' ? '' : `[${r.ad}/${r.metric}]`.padEnd(11)}${r.code === 'C' ? 'is directly connected, ' + r.ifc : 'via ' + r.via}`;
function packet(rt, lvl, target) {
  return (el, fin) => {
    const ip = target ? target.net + rint(0, 2 ** (32 - target.p) - 1) : ip2n(one(['8.8.8.8', '1.1.1.1', `100.${rint(64, 127)}.${rint(0, 255)}.${rint(1, 254)}`, `192.0.2.${rint(1, 254)}`, `10.${rint(201, 254)}.${rint(0, 255)}.9`]));
    const w = best(rt, ip), cands = rt.filter(r => inNet(ip, r.net, r.p));
    el.innerHTML = `<p class="q">Packet for <span class="mono" style="color:var(--or)">${n2ip(ip)}</span>. Tap the route the router uses${lvl === 0 ? ', or drop it' : ''}.</p>
    <div class="choices" style="gap:4px">${rt.map((r, k) => `<button data-k="${k}" class="mono" style="font-size:13px;padding:6px 10px;min-height:36px;white-space:pre">${esc(rowTxt(r))}</button>`).join('')}<button data-k="-1" class="mono" style="font-size:13px;min-height:36px">✕ No route: drop it and send ICMP unreachable</button></div><div class="fbx"></div>`;
    el.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { const k = +b.dataset.k, pickd = k < 0 ? null : rt[k], ok = pickd === w;
      el.querySelectorAll('[data-k]').forEach(x => { x.disabled = true; const r = +x.dataset.k < 0 ? null : rt[+x.dataset.k]; if (r === w) x.classList.add('ok'); else if (cands.includes(r)) x.classList.add('sel'); });
      if (!ok) b.classList.add('no'); rec('2.1', ok); beep(ok ? 'ok' : 'no');
      let why, lesson = 'Only one route matches.'; if (!w) lesson = 'No match and no default route = drop.', why = 'Nothing in the table matches and there is no default route, so the router drops it.';
      else { const sameP = cands.filter(c => c.p === w.p); why = `${cands.length} route${cands.length > 1 ? 's' : ''} match (highlighted). `;
        if (cands.length > 1 && sameP.length === 1) lesson = 'Longest prefix match comes first; the default route is the last resort.', why += `Longest prefix wins: /${w.p}${w.p === 0 ? ' is only the default, used when nothing else matches' : ''}.`;
        else if (sameP.some(c => c.ad !== w.ad)) lesson = 'Same prefix: lowest administrative distance wins (C 0, S 1, eBGP 20, EIGRP 90, OSPF 110, RIP 120, iBGP 200).', why += `Same prefix length, so the lowest administrative distance wins: ${NAME[w.code]} (${w.ad}) beats ${sameP.filter(c => c !== w).map(c => `${NAME[c.code]} (${c.ad})`).join(', ')}.`;
        else if (sameP.length > 1) lesson = 'Same prefix and protocol: lowest metric wins.', why += `Same prefix and same protocol, so the lower metric wins: ${w.metric} beats ${sameP.filter(c => c !== w).map(c => c.metric).join(', ')}.`;
        else why += 'Only one route matches.'; }
      el.querySelector('.fbx').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'Forwarded.' : 'Wrong route.'}</b> ${esc(why)}</div>`;
      fin(ok, lesson); });
  };
}
const MC = [
  {obj: '2.1', q: 'Which protocol is a path-vector protocol used between autonomous systems on the internet?', choices: ['BGP', 'OSPF', 'RIP', 'EIGRP'], expl: 'BGP picks paths by attributes such as AS path. OSPF is link state, RIP distance vector, EIGRP advanced distance vector.'},
  {obj: '2.1', q: 'What does a first hop redundancy protocol such as VRRP or HSRP provide?', choices: ['A virtual gateway IP shared by two routers, so hosts keep a working gateway if one fails', 'Faster OSPF convergence', 'Load balancing across ISPs by BGP', 'Encryption between routers'], expl: 'Hosts point at the virtual IP. If the active router dies, the standby takes the virtual IP and MAC.'},
  {obj: '2.1', q: 'RIP marks a route unreachable at what hop count?', choices: ['16', '15', '255', '100'], expl: 'RIP allows a maximum of 15 hops. 16 means infinity.'},
  {obj: '2.1', q: 'OSPF calculates its metric (cost) mainly from what?', choices: ['Interface bandwidth', 'Hop count', 'AS path length', 'Delay only'], expl: 'OSPF cost = reference bandwidth / interface bandwidth. Lower cost is better.'},
  {obj: '2.1', q: 'Why might an admin add a static route with an AD of 250 next to an OSPF route for the same network?', choices: ['As a floating static backup that is only used if OSPF loses the route', 'To force traffic off OSPF immediately', 'To summarize routes', 'To advertise the route into BGP'], expl: 'A floating static has a higher AD than the dynamic route, so it stays out of the table until the dynamic route disappears.'},
  {obj: '2.1', q: 'What is route summarization?', choices: ['Advertising several contiguous networks as one shorter prefix', 'Removing all static routes', 'Converting IPv4 routes to IPv6', 'Using NAT on every route'], expl: 'For example 10.1.0.0/24 through 10.1.3.0/24 can be advertised as 10.1.0.0/22, shrinking routing tables.'},
];
NET.reg({id: 'route', name: 'Route Table Rush', room: 'Data center, core', sheet: 'NC-06', obj: '2.1',
  blurb: 'You are the core router. Packets keep arriving. Pick the route each one takes, or drop it.',
  how: 'Longest prefix first. If prefixes tie, lowest administrative distance. If that ties, lowest metric.',
  icon: `<svg viewBox="0 0 96 96"><circle cx="48" cy="48" r="30" fill="none" stroke="#67e8f9" stroke-width="3"/><path d="M48 22v52M22 48h52" stroke="#f472b6" stroke-width="4"/><path d="M48 22l-7 9h14zM48 74l-7-9h14zM22 48l9-7v14zM74 48l-9-7v14z" fill="#f472b6"/></svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x + 14},${y + 36})">${[0, 1, 2, 3].map(i => `<rect y="${i * 15}" width="${w - 28}" height="11" fill="none" stroke="#67e8f9" stroke-opacity=".6"/><rect y="${i * 15}" width="${[60, 110, 80, 140][i]}" height="11" fill="${i === 1 ? '#facc15' : '#22d3ee'}" fill-opacity=".7"/>`).join('')}</g>`,
  levels: [['Longest prefix', 'Pick the most specific route, or drop'], ['Administrative distance', 'Same prefix from several sources'], ['Rush hour', 'Metrics and a default route. Timed 3 min.']],
  play(lvl, ctx) {
    const rt = table(lvl), n = [7, 8, 10][lvl], tg = [];
    const pool = rt.filter(r => r.p > 0); for (let i = 0; i < n; i++) tg.push(i === 2 || i === 6 ? null : pool[(i * 3 + rint(0, pool.length - 1)) % pool.length]);
    const steps = shuffle(tg).map(t => packet(rt, lvl, t)); pick(MC, 2).forEach((q, i) => steps.splice(3 + i * 3, 0, (el, f) => choose(el, q, f)));
    run(ctx, steps, {time: lvl === 2 ? 180 : 0, top: () => lvl === 1 ? `<p class="pill">Administrative distance: connected 0 · static 1 · eBGP 20 · EIGRP 90 · OSPF 110 · RIP 120 · iBGP 200. Lower is more trusted.</p>` : ''});
  }});
})();
