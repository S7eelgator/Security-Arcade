// Switch Room: a simulated switch CLI with VLANs, trunks, voice VLAN and STP
(() => {
const {esc, one, rint, shuffle, pick, run, choose, rec, beep} = NET;
const PORTS = ['Gi0/1', 'Gi0/2', 'Gi0/3', 'Gi0/4', 'Gi0/5', 'Gi0/6', 'Gi0/7', 'Gi0/8', 'Gi0/24'];
const newSw = () => ({vlans: {1: 'default'}, ports: Object.fromEntries(PORTS.map(p => [p, {mode: 'access', vlan: 1, voice: null, native: 1, allowed: null, shut: false}])), prio: 32768, mac: '0c1a.' + rint(4096, 65535).toString(16) + '.' + rint(4096, 65535).toString(16)});
const normIf = s => { const m = /^(?:g|gi|gig|giga|gigabit|gigabitethernet)\s*(\d)\/(\d+)$/i.exec(s.replace(/\s+/g, '')); return m && PORTS.includes(`Gi${m[1]}/${m[2]}`) ? `Gi${m[1]}/${m[2]}` : null; };
const kw = (t, word, min = 1) => t && t.length >= min && word.startsWith(t.toLowerCase());
const parseList = s => { const out = new Set(); for (const part of s.split(',')) { const m = /^(\d+)(?:-(\d+))?$/.exec(part.trim()); if (!m) return null; for (let v = +m[1]; v <= +(m[2] || m[1]); v++) out.add(v); } return out; };
const fmtList = set => { const a = [...set].sort((x, y) => x - y), out = []; let i = 0; while (i < a.length) { let j = i; while (j + 1 < a.length && a[j + 1] === a[j] + 1) j++; out.push(j > i ? `${a[i]}-${a[j]}` : `${a[i]}`); i = j + 1; } return out.join(','); };
function shows(sw, rest, name) {
  if (kw(rest[0], 'vlan') && kw(rest[1] || 'brief', 'brief')) {
    const rows = Object.keys(sw.vlans).map(Number).sort((a, b) => a - b).map(v => { const ps = PORTS.filter(p => sw.ports[p].mode === 'access' && sw.ports[p].vlan === v || sw.ports[p].voice === v); return `${String(v).padEnd(5)}${sw.vlans[v].padEnd(33)}active    ${ps.join(', ')}`; });
    return `VLAN Name                             Status    Ports\n---- -------------------------------- --------- ------------------------------\n${rows.join('\n')}`; }
  if (kw(rest[0], 'interfaces', 3) && kw(rest[1], 'trunk')) { const tr = PORTS.filter(p => sw.ports[p].mode === 'trunk' && !sw.ports[p].shut);
    if (!tr.length) return '(no trunking ports)';
    return `Port      Mode   Encapsulation  Status    Native vlan\n${tr.map(p => `${p.padEnd(10)}on     802.1q         trunking  ${sw.ports[p].native}`).join('\n')}\n\nPort      Vlans allowed on trunk\n${tr.map(p => `${p.padEnd(10)}${sw.ports[p].allowed ? fmtList(sw.ports[p].allowed) : '1-4094'}`).join('\n')}`; }
  if (kw(rest[0], 'interfaces', 3) && kw(rest[1], 'status')) return `Port      Status        Vlan    Mode\n${PORTS.map(p => { const x = sw.ports[p]; return `${p.padEnd(10)}${(x.shut ? 'disabled' : 'connected').padEnd(14)}${String(x.mode === 'trunk' ? 'trunk' : x.vlan).padEnd(8)}${x.mode}`; }).join('\n')}`;
  if (kw(rest[0], 'interfaces', 3) && rest[1]) { const p = normIf(rest.slice(1).join('')); if (!p) return '% Invalid interface'; const x = sw.ports[p];
    return `GigabitEthernet${p.slice(2)} is ${x.shut ? 'administratively down' : 'up'}, line protocol is ${x.shut ? 'down' : 'up (connected)'}\n  Switchport mode ${x.mode}${x.mode === 'access' ? `, access VLAN ${x.vlan}${x.voice ? `, voice VLAN ${x.voice}` : ''}` : `, native VLAN ${x.native}`}\n  Full-duplex, 1000Mb/s, media type is 10/100/1000BaseTX\n  0 input errors, 0 CRC, 0 runts, 0 giants`; }
  if (kw(rest[0], 'spanning-tree', 2)) { const root = sw.peers ? [...sw.peers, {name, prio: sw.prio, mac: sw.mac}].sort((a, b) => a.prio - b.prio || a.mac.localeCompare(b.mac))[0] : {name, prio: sw.prio, mac: sw.mac};
    return `VLAN0001\n  Spanning tree enabled protocol rstp\n  Root ID    Priority    ${root.prio + 1}\n             Address     ${root.mac}${root.name === name ? '\n             This bridge is the root' : `\n             (root is ${root.name})`}\n  Bridge ID  Priority    ${sw.prio + 1}  (priority ${sw.prio} sys-id-ext 1)\n             Address     ${sw.mac}\n\nInterface  Role Sts Cost\nGi0/23     ${root.name === name ? 'Desg FWD' : 'Root FWD'} 4\nGi0/24     Desg FWD 4`; }
  if (kw(rest[0], 'running-config', 2)) return PORTS.map(p => { const x = sw.ports[p]; return `interface GigabitEthernet${p.slice(2)}\n switchport mode ${x.mode}${x.mode === 'access' && x.vlan !== 1 ? `\n switchport access vlan ${x.vlan}` : ''}${x.voice ? `\n switchport voice vlan ${x.voice}` : ''}${x.mode === 'trunk' && x.native !== 1 ? `\n switchport trunk native vlan ${x.native}` : ''}${x.mode === 'trunk' && x.allowed ? `\n switchport trunk allowed vlan ${fmtList(x.allowed)}` : ''}${x.shut ? '\n shutdown' : ''}\n!`; }).join('\n') + (sw.prio !== 32768 ? `\nspanning-tree vlan 1 priority ${sw.prio}` : '');
  return '% Try: show vlan brief | show interfaces trunk | show interfaces status | show interfaces gi0/1 | show spanning-tree | show running-config';
}
function cli(sw, name, line, st) { // st: {mode, vlan, ifs}
  let t = line.trim().split(/\s+/).filter(Boolean); if (!t.length) return '';
  if (t[0] === '?') return {exec: 'show ...  configure terminal  exit', config: 'vlan <id>  interface <name>  spanning-tree vlan <id> priority <n>  do show ...  exit  end', vlan: 'name <word>  exit  end', if: 'switchport mode access|trunk  switchport access vlan <id>  switchport voice vlan <id>\nswitchport trunk native vlan <id>  switchport trunk allowed vlan <list>|add <id>\nshutdown  no shutdown  exit  end'}[st.mode];
  if (kw(t[0], 'do') && st.mode !== 'exec') t = t.slice(1);
  if (kw(t[0], 'show', 2)) return shows(sw, t.slice(1), name);
  if (kw(t[0], 'end') || (kw(t[0], 'exit', 2) && st.mode === 'config')) { st.mode = st.mode === 'exec' ? 'exec' : (kw(t[0], 'end') ? 'exec' : 'exec'); return ''; }
  if (kw(t[0], 'exit', 2)) { st.mode = st.mode === 'exec' ? 'exec' : 'config'; return ''; }
  if (st.mode === 'exec') { if (kw(t[0], 'configure', 4) && kw(t[1] || 't', 'terminal')) { st.mode = 'config'; return 'Enter configuration commands, one per line. End with CNTL/Z.'; } if (kw(t[0], 'enable', 2)) return ''; return '% Unknown command in exec mode. Type "conf t" to configure.'; }
  // global config (also accepted from sub-modes, like real IOS)
  if (kw(t[0], 'vlan') && /^\d+$/.test(t[1] || '')) { const v = +t[1]; if (v < 1 || v > 4094) return '% VLAN must be 1-4094'; if (!sw.vlans[v]) sw.vlans[v] = 'VLAN' + String(v).padStart(4, '0'); st.mode = 'vlan'; st.vlan = v; return ''; }
  if (kw(t[0], 'interface', 3)) { const p = normIf(t.slice(1).join('')); if (!p) return '% Invalid interface. Example: interface gi0/3'; st.mode = 'if'; st.ifs = p; return ''; }
  if (kw(t[0], 'spanning-tree', 2) && kw(t[1], 'vlan') && kw(t[3], 'priority')) { const n = +t[4]; if (!(n >= 0 && n <= 61440 && n % 4096 === 0)) return '% Bridge priority must be 0 to 61440 in steps of 4096'; sw.prio = n; return ''; }
  if (st.mode === 'vlan' && kw(t[0], 'name')) { if (!t[1]) return '% Incomplete command'; sw.vlans[st.vlan] = t.slice(1).join('_').toUpperCase().slice(0, 32); return ''; }
  if (st.mode === 'if') { const x = sw.ports[st.ifs];
    if (kw(t[0], 'shutdown', 2)) { x.shut = true; return `%LINK-5-CHANGED: Interface ${st.ifs}, changed state to administratively down`; }
    if (kw(t[0], 'no') && kw(t[1], 'shutdown', 2)) { x.shut = false; return `%LINK-3-UPDOWN: Interface ${st.ifs}, changed state to up`; }
    if (kw(t[0], 'switchport', 2)) {
      if (kw(t[1], 'mode') && kw(t[2], 'access')) { x.mode = 'access'; return ''; }
      if (kw(t[1], 'mode') && kw(t[2], 'trunk')) { x.mode = 'trunk'; return ''; }
      if (kw(t[1], 'access') && kw(t[2], 'vlan') && /^\d+$/.test(t[3] || '')) { const v = +t[3]; if (!sw.vlans[v]) { sw.vlans[v] = 'VLAN' + String(v).padStart(4, '0'); x.vlan = v; return `% Access VLAN does not exist. Creating vlan ${v}`; } x.vlan = v; return ''; }
      if (kw(t[1], 'voice') && kw(t[2], 'vlan') && /^\d+$/.test(t[3] || '')) { x.voice = +t[3]; if (!sw.vlans[x.voice]) sw.vlans[x.voice] = 'VLAN' + String(x.voice).padStart(4, '0'); return ''; }
      if (kw(t[1], 'trunk') && kw(t[2], 'native') && kw(t[3], 'vlan') && /^\d+$/.test(t[4] || '')) { x.native = +t[4]; return ''; }
      if (kw(t[1], 'trunk') && kw(t[2], 'allowed') && kw(t[3], 'vlan') && t[4]) {
        if (kw(t[4], 'add') && t[5]) { const add = parseList(t[5]); if (!add) return '% Bad VLAN list'; x.allowed = x.allowed || new Set(Array.from({length: 4094}, (_, i) => i + 1)); add.forEach(v => x.allowed.add(v)); return ''; }
        if (kw(t[4], 'remove') && t[5]) { const rm = parseList(t[5]); if (!rm) return '% Bad VLAN list'; x.allowed = x.allowed || new Set(Array.from({length: 4094}, (_, i) => i + 1)); rm.forEach(v => x.allowed.delete(v)); return ''; }
        if (kw(t[4], 'all')) { x.allowed = null; return ''; }
        const l = parseList(t[4]); if (!l) return '% Bad VLAN list'; x.allowed = l; return ''; }
    } }
  return `% Invalid input: "${line.trim()}". Type ? for help.`;
}
const allows = (x, v) => !x.allowed || x.allowed.has(v);
function console_(el, task, onSubmit) {
  const sw = task.sw, st = {mode: 'exec'}, hist = []; let hi = 0;
  const prompt = () => `${task.name}${{exec: '#', config: '(config)#', vlan: '(config-vlan)#', if: '(config-if)#'}[st.mode]}`;
  el.innerHTML = `<div class="grid2" style="grid-template-columns:minmax(0,1.6fr) minmax(0,1fr)"><div><div class="con" id="sw-out" aria-live="polite" style="height:340px;max-height:none"></div><form class="con-in" autocomplete="off"><span class="mono" id="sw-p" style="color:var(--conInk);font-size:14px"></span><input aria-label="Switch command" spellcheck="false" autocapitalize="off"></form></div>
  <div><span class="tape">WORK ORDER</span><p style="font-size:15px">${task.brief}</p><ul class="olist" id="sw-ck" style="font-size:14px"></ul><div class="row" style="margin-top:10px"><button id="sw-hint" class="link">Show a hint</button></div><p id="sw-h" class="mono" style="font-size:13px;color:var(--warn)"></p><button class="go" id="sw-done" style="width:100%;margin-top:8px">Submit for sign-off</button></div></div><div class="fbx"></div>`;
  const out = el.querySelector('#sw-out'), inp = el.querySelector('input'), ck = el.querySelector('#sw-ck');
  const print = (s, cls = '') => { out.insertAdjacentHTML('beforeend', `<span class="${cls}">${esc(s)}</span>\n`); out.scrollTop = out.scrollHeight; };
  const draw = () => { el.querySelector('#sw-p').textContent = prompt(); ck.innerHTML = task.checks.map(c => { const ok = c[1](sw); return `<li style="grid-template-columns:24px minmax(0,1fr)"><b style="color:${ok ? 'var(--ok)' : 'var(--mute)'}">${ok ? '✓' : '○'}</b><span>${esc(c[0])}</span></li>`; }).join(''); };
  (task.boot || []).forEach(l => print(l, 'e')); print('Type ? for help. Commands can be abbreviated, like "sh vl br" or "int gi0/3".'); draw(); inp.focus({preventScroll: true});
  el.querySelector('form').onsubmit = e => { e.preventDefault(); const v = inp.value; inp.value = ''; print(prompt() + ' ' + v, 'u'); if (v.trim()) { hist.push(v); hi = hist.length; } const r = cli(sw, task.name, v, st); if (r) print(r, r.startsWith('%') && !r.startsWith('%LINK') ? 'e' : ''); beep('type'); draw(); };
  inp.onkeydown = e => { if (e.key === 'ArrowUp' && hi > 0) { hi--; inp.value = hist[hi]; e.preventDefault(); } if (e.key === 'ArrowDown') { hi = Math.min(hist.length, hi + 1); inp.value = hist[hi] || ''; e.preventDefault(); } };
  let hn = 0; el.querySelector('#sw-hint').onclick = () => { el.querySelector('#sw-h').textContent = task.hints[hn % task.hints.length]; hn++; };
  el.querySelector('#sw-done').onclick = () => { const res = task.checks.map(c => [c[0], c[1](sw), c[2]]), n = res.filter(r => r[1]).length;
    el.querySelector('#sw-done').disabled = true; inp.disabled = true; res.forEach(r => rec(task.obj || '2.2', r[1])); beep(n === res.length ? 'ok' : 'no');
    el.querySelector('.fbx').innerHTML = `<div class="fb ${n === res.length ? '' : 'bad'} pop"><b>${n} of ${res.length} work-order items done.</b> ${esc(task.wrap || '')}</div>`;
    onSubmit(n, res.length, res.filter(r => !r[1]).map(r => r[2] || r[0])); };
}
function tBuild() {
  const sw = newSw(), [a, b] = shuffle([10, 20, 30, 40, 50]).slice(0, 2).sort((x, y) => x - y), [na, nb] = pick(['SALES', 'ENG', 'HR', 'FINANCE', 'LAB', 'GUEST'], 2);
  return {sw, name: 'SW-FLOOR2', obj: '2.2', brief: `Floor 2 is getting new VLANs. Create VLAN ${a} named ${na} and VLAN ${b} named ${nb}. Put Gi0/1 and Gi0/2 in VLAN ${a}, Gi0/3 in VLAN ${b}, and make Gi0/24 an 802.1Q trunk to the core.`,
    checks: [[`VLAN ${a} exists, named ${na}`, s => s.vlans[a] === na, 'Create a VLAN with "vlan <id>" then "name <word>".'], [`VLAN ${b} exists, named ${nb}`, s => s.vlans[b] === nb], [`Gi0/1 access, VLAN ${a}`, s => s.ports['Gi0/1'].mode === 'access' && s.ports['Gi0/1'].vlan === a, 'Access port: "switchport mode access" + "switchport access vlan <id>".'], [`Gi0/2 access, VLAN ${a}`, s => s.ports['Gi0/2'].mode === 'access' && s.ports['Gi0/2'].vlan === a], [`Gi0/3 access, VLAN ${b}`, s => s.ports['Gi0/3'].mode === 'access' && s.ports['Gi0/3'].vlan === b], ['Gi0/24 is a trunk', s => s.ports['Gi0/24'].mode === 'trunk', 'Uplinks carrying several VLANs are 802.1Q trunks: "switchport mode trunk".'], ['Gi0/1 to Gi0/3 still up', s => ['Gi0/1', 'Gi0/2', 'Gi0/3'].every(p => !s.ports[p].shut)]],
    hints: ['conf t', `vlan ${a}`, `name ${na}`, 'exit', 'interface gi0/1', 'switchport mode access', `switchport access vlan ${a}`, 'interface gi0/24', 'switchport mode trunk', 'end', 'show vlan brief'], wrap: 'Access ports carry one untagged VLAN. Trunks tag frames with 802.1Q so one link carries many VLANs.'};
}
function tFix() {
  const sw = newSw(), data = one([10, 20]), extra = one([30, 40, 60]), voice = one([150, 200, 110]), nat = one([99, 999, 666]), down = one(['Gi0/5', 'Gi0/6']);
  sw.vlans[data] = 'STAFF'; sw.vlans[extra] = 'PRINTERS'; sw.vlans[voice] = 'VOICE';
  ['Gi0/1', 'Gi0/2', 'Gi0/4', 'Gi0/5', 'Gi0/6'].forEach(p => sw.ports[p].vlan = data); sw.ports['Gi0/3'].vlan = extra; sw.ports[down].shut = true;
  Object.assign(sw.ports['Gi0/24'], {mode: 'trunk', native: 1, allowed: new Set([1, data, voice])});
  return {sw, name: 'SW-FLOOR3', obj: '2.2', brief: `Ticket: printers in VLAN ${extra} on this floor cannot reach the print server across the uplink. The IP phone on Gi0/4 is not getting VLAN ${voice}. A user on ${down} has no link. The log is complaining about the trunk. Fix all of it.`,
    boot: [`%CDP-4-NATIVE_VLAN_MISMATCH: Native VLAN mismatch discovered on GigabitEthernet0/24 (1), with SW-CORE GigabitEthernet0/1 (${nat}).`],
    checks: [['Gi0/24 native VLAN matches the core switch', s => s.ports['Gi0/24'].native === nat, 'Native VLAN must match on both ends of a trunk. Read the CDP message for the far side.'], [`VLAN ${extra} allowed on the trunk`, s => allows(s.ports['Gi0/24'], extra), 'A VLAN missing from the allowed list is silently dropped on the trunk. "switchport trunk allowed vlan add <id>".'], [`VLANs ${data} and ${voice} still allowed`, s => allows(s.ports['Gi0/24'], data) && allows(s.ports['Gi0/24'], voice), 'Replacing the allowed list (instead of "add") can cut off VLANs that were working.'], [`Gi0/4 voice VLAN ${voice}`, s => s.ports['Gi0/4'].voice === voice && s.ports['Gi0/4'].vlan === data, 'Phones: "switchport voice vlan <id>" on the access port, data VLAN stays the same.'], [`${down} enabled`, s => !s.ports[down].shut, '"administratively down" means someone typed shutdown. Fix it with "no shutdown".'], ['Gi0/24 still a trunk', s => s.ports['Gi0/24'].mode === 'trunk']],
    hints: ['show interfaces trunk', 'show interfaces status', 'conf t', 'interface gi0/24', `switchport trunk native vlan ${nat}`, `switchport trunk allowed vlan add ${extra}`, 'interface gi0/4', `switchport voice vlan ${voice}`, `interface ${down.toLowerCase()}`, 'no shutdown'], wrap: 'Native VLAN mismatches leak traffic between VLANs and are a VLAN hopping risk, so many teams set the native VLAN to an unused ID.'};
}
function stp(el, fin, kind, sc) {
  const svg = `<div class="fig"><svg viewBox="0 0 600 230" role="img" aria-label="Three switches in a triangle"><path d="M300 50L120 180L480 180Z" fill="none" stroke="#22d3ee" stroke-width="3"/>
  ${sc.sw.map((s, i) => { const [x, y] = [[300, 50], [120, 180], [480, 180]][i]; return `<rect x="${x - 70}" y="${y - 24}" width="140" height="48" rx="4" fill="#0b1730" stroke="#67e8f9" stroke-width="2"/><text x="${x}" y="${y - 4}" text-anchor="middle" font-family="Orbitron" font-weight="700" font-size="15" fill="#e6f1ff">${s.name}</text><text x="${x}" y="${y + 14}" text-anchor="middle" font-family="Share Tech Mono" font-size="11" fill="#a9bfdc">prio ${s.prio} · ${s.mac}</text>`; }).join('')}
  <text x="300" y="214" text-anchor="middle" font-family="Share Tech Mono" font-size="11" fill="#a9bfdc">All links 1 Gbps, equal cost</text></svg></div>`;
  const sorted = sc.sw.slice().sort((a, b) => a.prio - b.prio || a.mac.localeCompare(b.mac)), root = sorted[0], worst = sorted[2];
  if (kind === 'root') return choose(el, {obj: '2.2', q: 'Which switch becomes the STP root bridge?', choices: [root.name, ...sc.sw.filter(s => s !== root).map(s => s.name), 'All three share the role'], expl: `Lowest bridge ID wins: priority first, then the lowest MAC address as the tie-breaker. ${root.name} has ${sc.tie ? 'the same priority but the lowest MAC' : 'the lowest priority'}.`, note: 'Root bridge = lowest priority, then lowest MAC.'}, fin, svg);
  return choose(el, {obj: '2.2', q: `The link between the two non-root switches must be blocked on one end. Which switch's port goes to blocking?`, choices: [`${worst.name}, the switch with the higher bridge ID`, `${sorted[1].name}, the switch with the lower bridge ID`, `${root.name}, the root`, 'Neither: STP blocks the root ports'], expl: 'On the link between the non-root switches, the switch with the better (lower) bridge ID gets the designated port. The other side blocks to break the loop.', note: 'Blocked port sits on the switch with the higher bridge ID.'}, fin, svg);
}
NET.reg({id: 'switch', name: 'Switch Room', room: 'HQ, floor 2 closet', sheet: 'NC-04', obj: '2.2 5.3',
  blurb: 'A working switch command line. Build VLANs, fix a broken trunk and voice VLAN, then take control of spanning tree.',
  how: 'Type IOS-style commands. Abbreviations work, ? lists commands, and the up arrow repeats. The work order ticks off as you go.',
  icon: `<svg viewBox="0 0 96 96"><rect x="8" y="30" width="80" height="36" rx="4" fill="#030812" stroke="#34d399" stroke-width="2"/><text x="16" y="54" font-family="Share Tech Mono" font-size="14" fill="#67e8f9">#conf t_</text></svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x + 14},${y + 36})"><rect width="${w - 28}" height="30" rx="3" fill="#030812" stroke="#34d399"/>${Array.from({length: 12}, (_, i) => `<rect x="${10 + i * ((w - 48) / 12)}" y="10" width="10" height="10" fill="${i % 5 === 2 ? '#facc15' : '#34d399'}"/>`).join('')}</g>`,
  levels: [['Build VLANs', 'VLANs, access ports and a trunk'], ['Fix the closet', 'Native VLAN, allowed list, voice VLAN, shutdown'], ['Spanning tree', 'Find the root and blocked port, then take root']],
  play(lvl, ctx) {
    if (lvl < 2) { const host = ctx.host; host.innerHTML = '<div id="sw"></div>'; return console_(host.querySelector('#sw'), lvl === 0 ? tBuild() : tFix(), (n, t, notes) => { const b = document.createElement('div'); b.className = 'row'; b.style.marginTop = '10px'; b.innerHTML = '<button class="go">See results →</button>'; host.appendChild(b); b.firstChild.onclick = () => ctx.done(n / t, notes); }); }
    const tie = Math.random() < .5, macs = shuffle(['0011.2233.4401', '0011.2233.44a0', '00a0.1b2c.3d01']), pr = tie ? [32768, 32768, 32768] : shuffle([32768, 28672, 32768]);
    const sc = {tie, sw: ['SW-A', 'SW-B', 'SW-C'].map((n, i) => ({name: n, prio: pr[i], mac: macs[i]}))};
    const core = newSw(); core.peers = sc.sw.map(s => ({name: s.name, prio: s.prio, mac: s.mac})); core.mac = 'aabb.cc00.0100';
    const best = Math.min(...sc.sw.map(s => s.prio));
    const task = {sw: core, name: 'SW-CORE', obj: '2.2', brief: `A new core switch, SW-CORE, joins the triangle. Its MAC is high, so it will never win an election by MAC. Make SW-CORE the root bridge for VLAN 1 by lowering its priority, then confirm with show spanning-tree.`,
      checks: [['SW-CORE priority beats every other switch', s => s.prio < best, `Priority must be lower than ${best}. Use a multiple of 4096, such as 4096 or 8192.`], ['Priority is a valid multiple of 4096', s => s.prio % 4096 === 0]], hints: ['show spanning-tree', 'conf t', 'spanning-tree vlan 1 priority 4096', 'end', 'show spanning-tree'], wrap: 'Always pin the root on purpose. Pair it with root guard on downstream ports, and BPDU guard on edge (PortFast) ports.'};
    run(ctx, [(el, f) => stp(el, f, 'root', sc), (el, f) => stp(el, f, 'block', sc), (el, f) => console_(el, task, (n, t, notes) => f(n === t, notes[0])),
      (el, f) => choose(el, {obj: '2.2', q: 'Which feature lets a port facing a single PC skip the STP listening and learning states?', choices: ['PortFast', 'Root guard', 'Link aggregation', 'Port mirroring'], expl: 'PortFast puts edge ports straight into forwarding. Pair it with BPDU guard so a rogue switch plugged in there shuts the port.'}, f),
      (el, f) => choose(el, {obj: '5.3', q: 'Users report the network crawling, switch CPUs are pinned, and MAC tables keep flapping between ports. What is the most likely cause?', choices: ['A switching loop: STP is disabled or misconfigured', 'A DNS outage', 'An exhausted DHCP scope', 'An expired TLS certificate'], expl: 'Broadcast storms and MAC flapping are the signature of a Layer 2 loop. STP exists to prevent it.'}, f)]);
  }});
})();
