// Address Planner: speed subnetting and VLSM plans on an address bar
(() => {
const {esc, one, rint, shuffle, pick, ip2n, n2ip, maskOf, blockOf, run, choose, rec, beep} = NET;
const hostsOf = p => p >= 31 ? (p === 31 ? 2 : 1) : 2 ** (32 - p) - 2;
const COLS = ['#f472b6', '#34d399', '#22d3ee', '#b98257', '#facc15', '#c38bff'];
// bar showing blocks inside a base range
function bar(base, p, blocks, label) {
  const sz = 2 ** (32 - p), W = 860, sc = W / sz;
  return `<div class="fig"><svg viewBox="0 0 900 92" role="img" aria-label="${esc(label || 'Address bar')}"><rect x="20" y="26" width="${W}" height="34" fill="#030812" stroke="#67e8f9"/>
  ${blocks.map((b, i) => { const x = 20 + (b.net - base) * sc, w = Math.max(2, b.sz * sc); return `<rect x="${x}" y="26" width="${w}" height="34" fill="${b.col || COLS[i % COLS.length]}" fill-opacity=".8" stroke="#fff" stroke-width="1"/>${w > 54 ? `<text x="${x + 4}" y="48" font-family="Share Tech Mono" font-size="11" font-weight="600" fill="#1b1b1b">${esc(b.name || '/' + b.p)}</text>` : ''}<text x="${x}" y="76" font-family="Share Tech Mono" font-size="10" fill="#a9bfdc">.${b.net % 256}${p < 24 ? '' : ''}</text>`; }).join('')}
  <text x="20" y="18" font-family="Share Tech Mono" font-size="11" fill="#e6f1ff">${n2ip(base)}/${p}</text><text x="880" y="18" text-anchor="end" font-family="Share Tech Mono" font-size="11" fill="#e6f1ff">${n2ip(base + sz - 1)}</text></svg></div>`;
}
function speed(el, fin) {
  const p = one([25, 26, 27, 28, 29, 30, 23, 22, 20]), base = ip2n(one(['10.' + rint(0, 250) + '.' + rint(0, 250) + '.0', '192.168.' + rint(0, 250) + '.0', '172.' + rint(16, 31) + '.' + rint(0, 250) + '.0'])), b = blockOf(base + rint(1, 2 ** (32 - Math.min(p, 24)) - 2), p);
  const ip = b.net + rint(1, b.sz - 2), want = {net: n2ip(b.net), bc: n2ip(b.bc), first: n2ip(b.net + 1), last: n2ip(b.bc - 1), hosts: String(hostsOf(p))};
  const outer = blockOf(b.net, Math.min(p - 2, 24));
  el.innerHTML = `<p class="q">Host <span class="mono" style="color:var(--or)">${n2ip(ip)}/${p}</span> <span class="mute" style="font-size:15px">(mask ${maskOf(p)})</span></p>
  <form class="grid2" autocomplete="off" style="max-width:640px">${[['net', 'Network address'], ['bc', 'Broadcast address'], ['first', 'First usable host'], ['last', 'Last usable host'], ['hosts', 'Usable hosts']].map(([k, l]) => `<label class="pill" style="display:grid;gap:4px">${l}<input type="text" data-f="${k}" spellcheck="false" inputmode="decimal"></label>`).join('')}<div style="display:flex;align-items:end"><button class="go" style="width:100%">Check</button></div></form><div class="fbx"></div>`;
  const f = el.querySelector('form'); f.querySelector('input').focus({preventScroll: true});
  f.onsubmit = e => { e.preventDefault(); let ok = true;
    f.querySelectorAll('input').forEach(i => { const good = i.value.trim() === want[i.dataset.f]; if (!good) ok = false; i.style.borderColor = good ? 'var(--ok)' : 'var(--bad)'; if (!good) i.value += `  → ${want[i.dataset.f]}`; i.disabled = true; });
    f.querySelector('button').disabled = true; rec('1.7', ok); beep(ok ? 'ok' : 'no');
    el.querySelector('.fbx').innerHTML = `${bar(outer.net, Math.min(p - 2, 24), [{net: b.net, sz: b.sz, p, name: '/' + p, col: '#f472b6'}], 'Your subnet inside the larger block')}<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'All five right.' : 'Check the marked fields.'}</b> /${p} blocks are ${b.sz} addresses. ${n2ip(ip)} falls in ${want.net} to ${want.bc}. Usable hosts = 2^${32 - p} − 2 = ${want.hosts}.</div>`;
    fin(ok, `/${p}: block size ${b.sz}, ${want.hosts} hosts.`); };
}
const DEPTS = ['Sales', 'Engineering', 'HR', 'Finance', 'Guest Wi-Fi', 'Voice', 'Servers', 'Cameras', 'Lab', 'Printers'];
function plan(base, p, needs) { // returns step functions for a VLSM plan
  const sz = 2 ** (32 - p), used = [], depts = pick(DEPTS, needs.length - 1).map((n, i) => ({name: n, need: needs[i]})).concat([{name: 'WAN link', need: 2}]).sort((a, b) => b.need - a.need);
  const fitP = n => { let q = 30; while (hostsOf(q) < n) q--; return q; };
  const top = () => bar(base, p, used, 'Allocated blocks') + `<p class="pill">${depts.map(d => `${d.name}: ${d.need} hosts`).join(' · ')}</p>`;
  const steps = depts.map(d => (el, fin) => {
    const want = fitP(d.need), opts = [want - 2, want - 1, want, want + 1].filter(q => q >= p && q <= 30);
    el.innerHTML = `<p class="q">${esc(d.name)} needs <b>${d.need}</b> usable hosts. Pick the smallest prefix that fits, then type its network address.</p><div class="chips">${opts.map(q => `<button data-q="${q}">/${q} · ${hostsOf(q)} hosts</button>`).join('')}</div><form class="row" autocomplete="off" hidden><input type="text" aria-label="Network address" placeholder="network address" spellcheck="false"><button class="go">Allocate</button></form><div class="fbx"></div>`;
    let pq = 0; const f = el.querySelector('form'), inp = f.querySelector('input');
    el.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { pq = +b.dataset.q; el.querySelectorAll('[data-q]').forEach(x => { x.disabled = true; x.classList.toggle(+x.dataset.q === want ? 'ok' : 'x', true); }); if (pq !== want) b.classList.add('no'); f.hidden = false; inp.focus({preventScroll: true}); beep(pq === want ? 'tick' : 'no'); });
    // canonical next block: first aligned free block of the right size
    const bs = 2 ** (32 - want); let next = base; while (used.some(u => next < u.net + u.sz && u.net < next + bs)) next += bs;
    f.onsubmit = e => { e.preventDefault(); const v = inp.value.trim(); if (!/^\d+\.\d+\.\d+\.\d+$/.test(v)) return; const n = ip2n(v);
      const valid = n % bs === 0 && n >= base && n + bs <= base + sz && !used.some(u => n < u.net + u.sz && u.net < n + bs);
      const ok = pq === want && valid, at = valid ? n : next; used.push({net: at, sz: bs, p: want, name: d.name});
      inp.disabled = true; f.querySelector('button').disabled = true; rec('1.7', ok); beep(ok ? 'ok' : 'no'); $top();
      el.querySelector('.fbx').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? 'Allocated.' : 'Not quite.'}</b> ${d.need} hosts needs /${want} (${hostsOf(want)} usable, block of ${bs}). ${valid ? `${n2ip(at)}/${want} is aligned and free.` : `${esc(v)} is not a free /${want} boundary; the next free one was ${n2ip(next)}.`} Allocating largest first keeps every block aligned.</div>`;
      fin(ok, `VLSM: ${d.need} hosts → /${want}; blocks start on multiples of their size.`); };
  });
  const $top = () => { const t = document.getElementById('rs-top'); if (t) t.innerHTML = top(); };
  return {steps, top};
}
const MC = [
  {obj: '1.7', q: 'Which address is a private RFC 1918 address?', choices: ['172.20.14.9', '172.32.14.9', '192.169.1.1', '11.0.0.1'], expl: 'Private ranges: 10.0.0.0/8, 172.16.0.0/12 (172.16 to 172.31) and 192.168.0.0/16.'},
  {obj: '1.7', q: 'A PC shows 169.254.40.7. What does that tell you?', choices: ['APIPA: it never got a DHCP lease', 'It has a static public address', 'It is on the loopback interface', 'It is a multicast group'], expl: '169.254.0.0/16 is link-local (APIPA), self-assigned when DHCP fails.'},
  {obj: '1.7', q: 'Which prefix is used for point-to-point links because it has exactly two usable hosts (the classic way)?', choices: ['/30', '/29', '/28', '/24'], expl: '/30 is 4 addresses: network, two hosts, broadcast. /31 is also allowed on point-to-point links per RFC 3021.'},
  {obj: '1.7', q: 'What is 127.0.0.1?', choices: ['Loopback: traffic to it never leaves the host', 'The default gateway on most networks', 'A private DHCP address', 'An IPv4 multicast address'], expl: '127.0.0.0/8 is loopback. Pinging it tests the local TCP/IP stack.'},
  {obj: '1.7', q: 'Which range is Class D, used for multicast?', choices: ['224.0.0.0 to 239.255.255.255', '192.0.0.0 to 223.255.255.255', '240.0.0.0 to 255.255.255.255', '128.0.0.0 to 191.255.255.255'], expl: 'Class D is multicast. Class E (240 and up) is experimental.'},
  {obj: '1.7', q: 'Which mask matches /27?', choices: ['255.255.255.224', '255.255.255.240', '255.255.255.192', '255.255.255.248'], expl: '/27 leaves 5 host bits: 32 addresses, so the last octet is 256 − 32 = 224.'},
  {obj: '1.7', q: 'What does CIDR replace?', choices: ['Fixed classful boundaries, so prefixes can be any length', 'IPv4 with IPv6', 'DHCP with static addressing', 'NAT with PAT'], expl: 'Classless inter-domain routing lets masks fall anywhere, which enables subnetting and route summarization.'},
];
NET.reg({id: 'address', name: 'Address Planner', room: 'HQ, IT office', sheet: 'NC-03', obj: '1.7',
  blurb: 'Speed-subnet real addresses, then carve a /24 and a /22 into department subnets with VLSM.',
  how: 'Type addresses in dotted decimal. The address bar fills in as you allocate.',
  icon: `<svg viewBox="0 0 96 96"><rect x="6" y="38" width="84" height="22" fill="none" stroke="#67e8f9" stroke-width="2"/><rect x="6" y="38" width="42" height="22" fill="#f472b6"/><rect x="48" y="38" width="21" height="22" fill="#34d399"/><rect x="69" y="38" width="10" height="22" fill="#22d3ee"/><text x="48" y="28" text-anchor="middle" font-family="Share Tech Mono" font-size="12" fill="#e6f1ff">/24</text></svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x + 12},${y + 44})"><rect width="${w - 24}" height="16" fill="none" stroke="#67e8f9"/><rect width="${(w - 24) / 2}" height="16" fill="#f472b6"/><rect x="${(w - 24) / 2}" width="${(w - 24) / 4}" height="16" fill="#34d399"/><rect x="${(w - 24) * .75}" width="${(w - 24) / 8}" height="16" fill="#22d3ee"/></g>`,
  levels: [['Speed subnetting', 'Network, broadcast, hosts for 6 addresses'], ['VLSM a /24', 'Four departments in one /24'], ['VLSM a /22', 'Six subnets in a /22. Timed 6 min.']],
  play(lvl, ctx) {
    if (lvl === 0) { const mc = pick(MC, 2); return run(ctx, [speed, speed, (el, f) => choose(el, mc[0], f), speed, speed, (el, f) => choose(el, mc[1], f), speed, speed]); }
    const base = lvl === 1 ? ip2n(`192.168.${rint(1, 250)}.0`) : blockOf(ip2n(`10.${rint(0, 250)}.${rint(0, 252)}.0`), 22).net;
    const needs = lvl === 1 ? [one([90, 100, 110, 60]), one([50, 40, 30]), one([20, 14, 12, 25])] : [one([250, 200, 300]), one([120, 100, 90]), one([60, 50, 40]), one([28, 25, 20]), one([12, 10, 6])];
    const pl = plan(base, lvl === 1 ? 24 : 22, needs);
    run(ctx, [...pl.steps, (el, f) => choose(el, one(MC), f)], {top: pl.top, time: lvl === 2 ? 360 : 0});
  }});
})();
