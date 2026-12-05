// Troubleshooter: a small simulated network. Type real commands, find the fault, fix it, then have the user test.
(() => {
const {esc, one, rint, shuffle, pick, run, rec, beep, ip2n, n2ip, maskOf, blockOf, inNet} = NET;
const N = ip2n;
const isIp = s => /^\d{1,3}(\.\d{1,3}){3}$/.test(s) && s.split('.').every(o => +o < 256);
const bits = m => isIp(m) ? m.split('.').reduce((a, o) => a + (+o).toString(2).split('').filter(c => c === '1').length, 0) : 0;
const cmac = m => { const h = m.replace(/-/g, ''); return `${h.slice(0, 4)}.${h.slice(4, 8)}.${h.slice(8)}`; };
const pad = (s, n) => String(s).padEnd(n);

const VL = {30: {name: 'STAFF', net: '10.20.30.0', gw: '10.20.30.1', dns: '10.20.1.10', sfx: 'corp.example'}, 99: {name: 'GUEST', net: '172.31.99.0', gw: '172.31.99.1', dns: '1.1.1.1', sfx: ''}};
const HOSTS = {'files.corp.example': '10.20.1.40', 'intranet.corp.example': '10.20.1.30', 'dns1.corp.example': '10.20.1.10', 'portal.example.com': '198.51.100.20', 'dns.google': '8.8.8.8', 'one.one.one.one': '1.1.1.1', 'www.example.com': '198.51.100.80'};
const INT = {'10.20.1.10': [53, 22], '10.20.1.30': [80, 443], '10.20.1.40': [445], '10.20.1.1': [], '10.20.30.1': [], '172.31.99.1': []};
const EXT = {'8.8.8.8': [53, 443], '1.1.1.1': [53, 443], '198.51.100.20': [80, 443], '198.51.100.80': [80, 443], '100.64.0.1': [], '203.0.113.9': []};
const PORTN = {www: 80, http: 80, https: 443, domain: 53, dns: 53, ntp: 123, smb: 445, ssh: 22};
const USERS = [['Priya', 'Accounts'], ['Marcus', 'Front desk'], ['Dana', 'Sales'], ['Leo', 'Design'], ['Sam', 'HR'], ['Ana', 'Legal'], ['Tomas', 'Payroll'], ['Kim', 'Marketing']];

function baseState() {
  const u = one(USERS), pn = rint(3, 23), host = rint(60, 190);
  return {
    user: u[0], dept: u[1], desk: `3F-${pn}`, pcName: `PC-3F-${pn}`,
    pc: {dhcp: true, dnsDhcp: true, ip: '', mask: '', gw: '', dns: '', lease: null, dupFlag: false, plugged: true, mac: `3c-52-82-${rint(10, 99)}-${rint(10, 99)}-${rint(10, 99)}`},
    port: {id: `Gi0/${pn}`, vlan: 30, shut: false, err: false, swDuplex: 'auto', swSpeed: 'auto', cable: 'good', rogue: false, crc: 0, runts: 0},
    pool: {size: 200, leased: 87, stale: false, next: `10.20.30.${host}`},
    excl: [], dup: null, printer: '10.20.30.20',
    dns: {up: true, full: false},
    rt: {def: '100.64.0.1'},
    acl: [[10, 'permit', 'tcp', 80], [20, 'permit', 'tcp', 443], [30, 'permit', 'udp', 53], [40, 'permit', 'icmp', null], [50, 'permit', 'udp', 123]],
    swlog: [], rlog: [], dnsLog: [],
    dev: 'pc', mode: 'exec', acts: 0, hints: 0, fails: 0, seen: {}
  };
}

// ---------- the network model ----------
const linkUp = st => st.pc.plugged && !st.port.shut && !st.port.err;
const mismatch = st => st.port.swDuplex !== 'auto';
const lossOf = st => (st.port.cable === 'bad' ? .45 : 0) + (mismatch(st) ? .2 : 0);
function renew(st) {
  const pc = st.pc;
  if (!linkUp(st)) return 'media';
  if (!pc.dhcp) return 'static';
  const v = VL[st.port.vlan];
  pc.dupFlag = false;
  let lease;
  if (st.port.vlan === 99) lease = {ip: `172.31.99.${rint(20, 200)}`, mask: '255.255.255.0', gw: v.gw, dns: v.dns, sfx: ''};
  else if (st.pool.leased >= st.pool.size) lease = {ip: `169.254.${rint(1, 254)}.${rint(1, 254)}`, mask: '255.255.0.0', gw: '', dns: '', sfx: '', apipa: true};
  else {
    let ip = st.pool.next;
    while (st.excl.includes(ip) || (st.dup && ip === st.dup && st.excl.includes(st.dup))) ip = n2ip(N(ip) + 1);
    lease = {ip, mask: '255.255.255.0', gw: v.gw, dns: v.dns, sfx: v.sfx};
    if (st.dup && ip === st.dup) pc.dupFlag = true;
  }
  pc.lease = lease; pc.ip = lease.ip; pc.mask = lease.mask; pc.gw = lease.gw; if (pc.dnsDhcp) pc.dns = lease.dns;
  return lease.apipa ? 'apipa' : 'ok';
}
const bounce = st => { if (linkUp(st) && st.pc.dhcp) renew(st); };
function aclAllows(st, proto, port) {
  for (const [, act, p, pt] of st.acl.slice().sort((a, b) => a[0] - b[0])) if ((p === 'ip' || p === proto) && (pt == null || pt === port)) return act === 'permit';
  return false;
}
// result kinds: ok, nolink, general, unreach (from self), netunreach, prohib, to (timeout), closed
function reach(st, dst, proto = 'icmp', port = 0) {
  const pc = st.pc;
  if (!linkUp(st)) return {k: 'nolink'};
  if (!pc.ip || pc.dupFlag) return {k: 'general'};
  if (dst === pc.ip || dst.startsWith('127.')) return {k: 'ok', ttl: 128, ms: 0, hops: [dst]};
  const mp = bits(pc.mask), me = N(pc.ip), myNet = blockOf(me, mp).net, seg = VL[st.port.vlan], d = N(dst);
  const onLink = inNet(d, myNet, mp);
  let nh = dst;
  if (!onLink) { if (!pc.gw || !inNet(N(pc.gw), myNet, mp)) return {k: 'general'}; nh = pc.gw; }
  const segHosts = [seg.gw].concat(st.port.vlan === 30 ? [st.dup || st.printer] : []);
  if (!inNet(me, N(seg.net), 24) || !segHosts.includes(nh)) return {k: 'unreach', from: pc.ip};
  const loss = lossOf(st), slow = mismatch(st);
  const ms = a => slow ? rint(60, 340) : a;
  if (onLink) return {k: 'ok', ttl: nh === seg.gw ? 255 : 64, ms: ms(1), loss, hops: [dst]};
  if (st.port.vlan === 99 && inNet(d, N('10.0.0.0'), 8)) return {k: 'prohib', from: seg.gw, hops: [seg.gw]};
  if (inNet(d, N('10.20.0.0'), 16)) {
    if (!(dst in INT)) return {k: 'to', hops: [seg.gw]};
    if (proto !== 'icmp' && !INT[dst].includes(port)) return {k: 'closed', hops: [seg.gw, dst]};
    if (dst === '10.20.1.10' && proto === 'udp' && port === 53 && !st.dns.up) return {k: 'closed', hops: [seg.gw, dst]};
    return {k: 'ok', ttl: 127, ms: ms(rint(1, 3)), loss, hops: [seg.gw, dst]};
  }
  if (!st.rt.def) return {k: 'netunreach', from: seg.gw, hops: [seg.gw]};
  if (st.rt.def !== '100.64.0.1' && !/^g/i.test(st.rt.def)) return {k: 'to', hops: [seg.gw]};
  if (st.port.vlan === 30 && !aclAllows(st, proto, port)) return {k: proto === 'icmp' ? 'prohib' : 'to', from: seg.gw, hops: [seg.gw]};
  if (!(dst in EXT)) return {k: 'to', hops: [seg.gw, '100.64.0.1', '203.0.113.9']};
  if (proto !== 'icmp' && !EXT[dst].includes(port)) return {k: 'closed', hops: [seg.gw, '100.64.0.1', '203.0.113.9', dst]};
  return {k: 'ok', ttl: 117, ms: ms(rint(9, 16)), loss, hops: [seg.gw, '100.64.0.1', '203.0.113.9', dst]};
}
const lossy = (r, n = 1) => r.k === 'ok' && r.loss && Math.random() < 1 - (1 - r.loss) ** n;
function resolve(st, name, server) {
  name = name.toLowerCase().replace(/\.$/, '');
  if (isIp(name)) return {ip: name};
  const pc = st.pc, srv = server || pc.dns;
  if (!linkUp(st) || !pc.ip) return {err: 'nonet'};
  if (!srv) return {err: 'noserver'};
  const r = reach(st, srv, 'udp', 53);
  if (r.k === 'closed') return {err: 'refused', srv};
  if (r.k !== 'ok' || lossy(r)) return {err: 'timeout', srv};
  const full = HOSTS[name] ? name : HOSTS[name + '.corp.example'] ? name + '.corp.example' : name;
  const internal = full.endsWith('corp.example');
  if (srv === '10.20.1.10') {
    if (!HOSTS[full]) return {err: 'nx', srv, name: full};
    if (!internal && (!st.rt.def || !aclAllows(st, 'udp', 53))) return {err: 'servfail', srv, name: full};
    return {ip: HOSTS[full], srv, name: full};
  }
  if (internal || !HOSTS[full]) return {err: 'nx', srv, name: full};
  return {ip: HOSTS[full], srv, name: full};
}
function tcp(st, target, port) {
  const d = resolve(st, target);
  if (d.err) return {ok: false, stage: 'dns', d};
  const r = reach(st, d.ip, 'tcp', port);
  const ok = r.k === 'ok' && !lossy(r, 2);
  return {ok, stage: ok ? '' : r.k === 'ok' ? 'loss' : 'net', ip: d.ip, r};
}
function userWorks(st) {
  const f = tcp(st, 'files.corp.example', 445), w = tcp(st, 'portal.example.com', 443);
  const slow = linkUp(st) && (st.port.cable === 'bad' || mismatch(st));
  return {ok: f.ok && w.ok && !slow && !st.pc.dupFlag, f, w, slow};
}
function complaint(st) {
  const u = userWorks(st), pc = st.pc;
  if (!linkUp(st)) return 'Still nothing. Windows shows a globe with a little "no network" icon.';
  if (pc.dupFlag) return 'Windows just popped up "IP address conflict" again and nothing loads.';
  if (pc.ip.startsWith('169.254')) return 'It says "No internet" and nothing at all opens.';
  if (u.slow && u.f.ok && u.w.ok) return 'It works, sort of. Pages crawl, the file share keeps freezing and my call dropped twice.';
  if (u.slow) return 'It is slow and some things time out completely.';
  if (!u.f.ok && !u.w.ok) return u.f.stage === 'dns' && u.w.stage === 'dns' ? 'Still broken. The S: drive says the network path was not found and the portal says it cannot find the server.' : 'Still broken. The S: drive and the portal both fail.';
  if (!u.f.ok) return 'The portal works now, but the S: drive still says "network path not found".';
  return 'The S: drive opens, but the portal still spins and then says "This site can\'t be reached".';
}

// ---------- PC (Windows) ----------
const ipStr = st => st.pc.dupFlag ? `${st.pc.ip}(Duplicate)` : `${st.pc.ip}(Preferred)`;
function ipconfig(st, all) {
  const pc = st.pc, L = ['', 'Windows IP Configuration', ''];
  if (all) L.push(`   Host Name . . . . . . . . . . . . : ${st.pcName}`, `   Primary Dns Suffix  . . . . . . . : corp.example`, '');
  L.push('Ethernet adapter Ethernet:', '');
  if (!linkUp(st)) { L.push('   Media State . . . . . . . . . . . : Media disconnected', '   Connection-specific DNS Suffix  . :'); if (all) L.push(`   Physical Address. . . . . . . . . : ${pc.mac.toUpperCase()}`, `   DHCP Enabled. . . . . . . . . . . : ${pc.dhcp ? 'Yes' : 'No'}`); return L.join('\n'); }
  const ap = pc.ip.startsWith('169.254');
  L.push(`   Connection-specific DNS Suffix  . : ${pc.dhcp && pc.lease ? pc.lease.sfx : ''}`);
  if (all) L.push(`   Description . . . . . . . . . . . : Intel(R) Ethernet Connection I219-LM`, `   Physical Address. . . . . . . . . : ${pc.mac.toUpperCase()}`, `   DHCP Enabled. . . . . . . . . . . : ${pc.dhcp ? 'Yes' : 'No'}`);
  if (pc.dupFlag) L.push(`   IPv4 Address. . . . . . . . . . . : ${ipStr(st)}`, `   Autoconfiguration IPv4 Address. . : 169.254.${rint(1, 254)}.${rint(1, 254)}(Preferred)`, '   Subnet Mask . . . . . . . . . . . : 255.255.0.0');
  else L.push(`   ${ap ? 'Autoconfiguration IPv4 Address. .' : 'IPv4 Address. . . . . . . . . . .'} : ${ipStr(st)}`, `   Subnet Mask . . . . . . . . . . . : ${pc.mask}`);
  if (all && pc.dhcp && !ap && pc.lease) L.push(`   Lease Obtained. . . . . . . . . . : Friday, December 4, 2026 8:02:11 AM`, `   Lease Expires . . . . . . . . . . : ${st.port.vlan === 99 ? 'Friday, December 4, 2026 12:02:11 PM' : 'Saturday, December 12, 2026 8:02:11 AM'}`);
  L.push(`   Default Gateway . . . . . . . . . : ${pc.gw}`);
  if (all) { if (pc.dhcp && !ap) L.push(`   DHCP Server . . . . . . . . . . . : ${st.port.vlan === 99 ? '172.31.99.1' : '10.20.30.1'}`); L.push(`   DNS Servers . . . . . . . . . . . : ${pc.dns}`); }
  return L.join('\n');
}
function pingOut(st, t) {
  if (!t) return 'Usage: ping <name or IP>';
  let ip = t, label = t;
  if (!isIp(t)) { const d = resolve(st, t); if (d.err) return `Ping request could not find host ${t}. Please check the name and try again.`; ip = d.ip; label = `${d.name} [${ip}]`; }
  if (!linkUp(st) || st.pc.dupFlag || !st.pc.ip) return 'PING: transmit failed. General failure.';
  const r = reach(st, ip, 'icmp');
  const L = [`Pinging ${label} with 32 bytes of data:`]; let got = 0;
  for (let i = 0; i < 4; i++) {
    let line;
    if (r.k === 'ok') line = (r.loss && (i === 1 || Math.random() < r.loss)) ? 'Request timed out.' : (got++, `Reply from ${ip}: bytes=32 time=${r.ms ? (mismatch(st) ? rint(60, 340) : r.ms) + 'ms' : '<1ms'} TTL=${r.ttl}`);
    else if (r.k === 'general') line = 'PING: transmit failed. General failure.';
    else if (r.k === 'unreach') { got++; line = `Reply from ${r.from}: Destination host unreachable.`; }
    else if (r.k === 'netunreach' || r.k === 'prohib') { got++; line = `Reply from ${r.from}: Destination net unreachable.`; }
    else line = 'Request timed out.';
    L.push(line);
  }
  L.push('', `Ping statistics for ${ip}:`, `    Packets: Sent = 4, Received = ${got}, Lost = ${4 - got} (${(4 - got) * 25}% loss),`);
  return L.join('\n');
}
function tracert(st, t) {
  if (!t) return 'Usage: tracert <name or IP>';
  let ip = t, label = t;
  if (!isIp(t)) { const d = resolve(st, t); if (d.err) return `Unable to resolve target system name ${t}.`; ip = d.ip; label = `${d.name} [${ip}]`; }
  if (!linkUp(st) || st.pc.dupFlag || !st.pc.ip) return 'Unable to contact IP driver. General failure.';
  const r = reach(st, ip, 'icmp'), L = [`Tracing route to ${label}`, 'over a maximum of 30 hops:', ''];
  const hop = (n, h) => `  ${n}    ${rint(1, 9)} ms    ${rint(1, 9)} ms    ${rint(1, 9)} ms  ${h}`, star = n => `  ${n}     *        *        *     Request timed out.`;
  if (r.k === 'general') return 'Unable to contact IP driver. General failure.';
  if (r.k === 'unreach') { L.push(`  1  ${r.from}  reports: Destination host unreachable.`, '', 'Trace complete.'); return L.join('\n'); }
  const hops = r.hops || [];
  hops.forEach((h, i) => L.push(r.k === 'ok' && r.loss && i === hops.length - 1 && Math.random() < .5 ? star(i + 1) : hop(i + 1, h)));
  if (r.k === 'netunreach' || r.k === 'prohib') L.push(`  ${hops.length + 1}  ${r.from}  reports: Destination net unreachable.`, '', 'Trace complete.');
  else if (r.k !== 'ok') { for (let i = hops.length + 1; i <= hops.length + 3; i++) L.push(star(i)); L.push('  ...', '(trace stopped by you)'); }
  else L.push('', 'Trace complete.');
  return L.join('\n');
}
const srvName = s => s === '10.20.1.10' ? 'dns1.corp.example' : s === '1.1.1.1' ? 'one.one.one.one' : s === '8.8.8.8' ? 'dns.google' : 'UnKnown';
function nslookup(st, name, server) {
  if (!name) return 'Usage: nslookup <name> [server]';
  if (!linkUp(st) || !st.pc.ip || st.pc.dupFlag) return '*** Default servers are not available\nServer:  UnKnown\nAddress:  127.0.0.1\n\n*** UnKnown can\'t find ' + name + ': No response from server';
  const srv = server || st.pc.dns;
  if (!srv) return '*** Default servers are not available';
  const d = resolve(st, name, srv), head = `Server:  ${srvName(srv)}\nAddress:  ${srv}\n`;
  if (d.err === 'timeout') return `DNS request timed out.\n    timeout was 2 seconds.\nServer:  UnKnown\nAddress:  ${srv}\n\nDNS request timed out.\n    timeout was 2 seconds.\n*** Request to UnKnown timed-out`;
  if (d.err === 'refused') return `*** Can't find server name for address ${srv}: No response from server\nServer:  UnKnown\nAddress:  ${srv}\n\n*** UnKnown can't find ${name}: No response from server`;
  if (d.err === 'servfail') return `${head}\n*** ${srvName(srv)} can't find ${name}: Server failed`;
  if (d.err === 'nx') return `${head}\n*** ${srvName(srv)} can't find ${name}: Non-existent domain`;
  if (isIp(name)) return `${head}\nName:    ${Object.keys(HOSTS).find(k => HOSTS[k] === name) || 'UnKnown'}\nAddress:  ${name}`;
  return `${head}\n${srv === '10.20.1.10' && !d.name.endsWith('corp.example') ? 'Non-authoritative answer:\n' : ''}Name:    ${d.name}\nAddress:  ${d.ip}`;
}
function tnc(st, t, port) {
  if (!t) return 'Usage: Test-NetConnection <name> -Port <n>';
  const d = resolve(st, t);
  if (d.err) return `WARNING: Name resolution of ${t} failed\n\nComputerName   : ${t}\nRemoteAddress  :\nInterfaceAlias :\nSourceAddress  :\nPingSucceeded  : False`;
  const p = reach(st, d.ip, 'icmp'), pingOk = p.k === 'ok';
  if (!port) return `ComputerName           : ${t}\nRemoteAddress          : ${d.ip}\nInterfaceAlias         : Ethernet\nSourceAddress          : ${st.pc.ip}\nPingSucceeded          : ${pingOk ? 'True' : 'False'}\nPingReplyDetails (RTT) : ${pingOk ? (p.ms || 1) + ' ms' : '0 ms'}`;
  const c = tcp(st, t, port);
  return `${c.ok ? '' : `WARNING: TCP connect to (${d.ip} : ${port}) failed\n${pingOk ? '' : `WARNING: Ping to ${d.ip} failed with status: TimedOut\n`}\n`}ComputerName     : ${t}\nRemoteAddress    : ${d.ip}\nRemotePort       : ${port}\nInterfaceAlias   : Ethernet\nSourceAddress    : ${st.pc.ip}\n${c.ok ? '' : `PingSucceeded    : ${pingOk ? 'True' : 'False'}\n`}TcpTestSucceeded : ${c.ok ? 'True' : 'False'}`;
}
function curl(st, url) {
  if (!url) return 'curl: try \'curl https://portal.example.com\'';
  const m = url.match(/^(?:(https?):\/\/)?([^\/:\s]+)(?::(\d+))?/i); if (!m) return 'curl: (3) URL using bad/illegal format';
  const port = m[3] ? +m[3] : (m[1] || 'http').toLowerCase() === 'https' ? 443 : 80, h = m[2];
  const d = resolve(st, h); if (d.err) return `curl: (6) Could not resolve host: ${h}`;
  const c = tcp(st, h, port);
  if (c.ok) return `HTTP/1.1 200 OK\nServer: nginx\nContent-Type: text/html\n\n<html><head><title>${esc(h)}</title></head>...</html>`;
  if (c.r && c.r.k === 'closed') return `curl: (7) Failed to connect to ${h} port ${port} after 12 ms: Connection refused`;
  return `curl: (28) Failed to connect to ${h} port ${port} after 21034 ms: Timed out`;
}
function arpA(st) {
  if (!linkUp(st) || !st.pc.ip) return 'No ARP Entries Found.';
  const seg = VL[st.port.vlan], L = [`Interface: ${st.pc.ip} --- 0x7`, '  Internet Address      Physical Address      Type'];
  if (inNet(N(st.pc.ip), N(seg.net), 24)) { L.push(`  ${pad(seg.gw, 22)}00-1a-2b-3c-0c-01     dynamic`); if (st.port.vlan === 30) L.push(`  ${pad(st.dup || st.printer, 22)}00-17-c8-5e-21-9a     dynamic`); }
  const bc = n2ip(blockOf(N(st.pc.ip), bits(st.pc.mask)).bc);
  L.push(`  ${pad(bc, 22)}ff-ff-ff-ff-ff-ff     static`, `  ${pad('224.0.0.22', 22)}01-00-5e-00-00-16     static`);
  return L.join('\n');
}
function netstat(st) {
  const L = ['', 'Active Connections', '', '  Proto  Local Address          Foreign Address        State'];
  [['files.corp.example', 445], ['portal.example.com', 443]].forEach(([h, p]) => { const d = resolve(st, h); if (d.err || !st.pc.ip) return; const c = tcp(st, h, p); L.push(`  TCP    ${pad(st.pc.ip + ':' + rint(50000, 64000), 23)}${pad(d.ip + ':' + p, 23)}${c.ok ? 'ESTABLISHED' : 'SYN_SENT'}`); });
  if (L.length === 4) L.push('  (no connections)');
  return L.join('\n');
}
function netAdapter(st) {
  const up = linkUp(st), half = mismatch(st);
  return `Name      InterfaceDescription                 Status       LinkSpeed  MediaDuplexState\n----      --------------------                 ------       ---------  ----------------\nEthernet  Intel(R) Ethernet Connection I219-LM ${up ? 'Up          ' : 'Disconnected'} ${up ? (st.port.swSpeed === '100' ? '100 Mbps ' : '1 Gbps   ') : '0 bps    '}  ${up ? (half ? 'HalfDuplex' : 'FullDuplex') : ''}`;
}
function netsh(st, raw) {
  const t = raw.toLowerCase(), ips = raw.match(/\d{1,3}(?:\.\d{1,3}){3}/g) || [], pc = st.pc;
  if (/set\s+(address|addr)\b/.test(t)) {
    if (/\bdhcp\b/.test(t)) { pc.dhcp = true; const r = renew(st); return r === 'media' ? 'Ok. (DHCP enabled. The media is disconnected, so no lease yet.)' : 'Ok.'; }
    if (ips.length < 2 || !ips.every(isIp)) return 'The syntax supplied for this command is not valid. Example:\nnetsh interface ip set address "Ethernet" static 10.20.30.88 255.255.255.0 10.20.30.1';
    if (!bits(ips[1]) || N(ips[1]).toString(2).replace(/^1+/, '').includes('1')) return `${ips[1]} is not a valid subnet mask.`;
    pc.dhcp = false; pc.ip = ips[0]; pc.mask = ips[1]; pc.gw = ips[2] || ''; pc.dupFlag = st.dup ? ips[0] === st.dup : false; pc.lease = null; return 'Ok.';
  }
  if (/set\s+(dns|dnsservers?)\b/.test(t)) {
    if (/\bdhcp\b/.test(t)) { pc.dnsDhcp = true; pc.dns = pc.lease ? pc.lease.dns : VL[st.port.vlan].dns; return 'Ok.'; }
    if (!ips.length) return 'The syntax supplied for this command is not valid. Example:\nnetsh interface ip set dns "Ethernet" static 10.20.1.10';
    pc.dnsDhcp = false; pc.dns = ips[0]; return 'Ok.';
  }
  if (/show\s+(config|address)/.test(t)) return ipconfig(st, true);
  return 'Try:\n  netsh interface ip set address "Ethernet" dhcp\n  netsh interface ip set address "Ethernet" static <ip> <mask> <gateway>\n  netsh interface ip set dns "Ethernet" dhcp\n  netsh interface ip set dns "Ethernet" static <dns ip>';
}
const PCHELP = `Commands on ${'the user\'s PC'}:
  ipconfig [/all | /release | /renew | /flushdns]
  ping <host>            tracert <host>         nslookup <name> [server]
  arp -a                 netstat                getmac
  Get-NetAdapter         hostname               cls
  Test-NetConnection <host> -Port <n>    (or tnc)
  curl https://<host>    net use S: \\\\files.corp.example\\share
  netsh interface ip set address|dns ...   (type netsh for syntax)
  ssh sw1 | ssh rtr1 | ssh dns1   (jump to the closet switch, the router, the DNS server)`;
function pcCmd(st, raw) {
  const t = raw.trim(), lo = t.toLowerCase(), a = t.split(/\s+/), c = a[0].toLowerCase(), arg = a[1] || '';
  if (c === 'help' || c === '?') return PCHELP;
  if (c === 'ipconfig') {
    const o = (arg || '').toLowerCase();
    if (!o) return ipconfig(st, false);
    if (o === '/all') return ipconfig(st, true);
    if (o === '/flushdns') return '\nWindows IP Configuration\n\nSuccessfully flushed the DNS Resolver Cache.';
    if (o === '/release') { if (!st.pc.dhcp) return 'The operation failed as no adapter is in the state permissible for this operation.'; if (!linkUp(st)) return 'An error occurred while releasing interface Ethernet : The media is disconnected.'; st.pc.ip = '0.0.0.0'; st.pc.mask = '0.0.0.0'; st.pc.gw = ''; st.pc.dupFlag = false; st.pc.lease = null; return '\nWindows IP Configuration\n\nEthernet adapter Ethernet:\n\n   IPv4 Address. . . . . . . . . . . : 0.0.0.0\n   Default Gateway . . . . . . . . . :'; }
    if (o === '/renew') { const r = renew(st); if (r === 'media') return 'An error occurred while renewing interface Ethernet : The media is disconnected.'; if (r === 'static') return 'The operation failed as no adapter is in the state permissible for this operation. (DHCP is not enabled on this adapter.)'; if (r === 'apipa') return 'An error occurred while renewing interface Ethernet : unable to contact your DHCP server. Request has timed out.\n\n' + ipconfig(st, false); return ipconfig(st, false); }
    return 'Error: unrecognized or incomplete command line.';
  }
  if (c === 'ping') return pingOut(st, a.slice(1).find(x => !x.startsWith('-') && !/^\d+$/.test(x)) || '');
  if (c === 'tracert' || c === 'traceroute') return tracert(st, a.slice(1).find(x => !x.startsWith('-')) || '');
  if (c === 'nslookup') return nslookup(st, a[1], a[2]);
  if (c === 'arp') return arpA(st);
  if (c === 'netstat') return netstat(st);
  if (c === 'hostname') return st.pcName;
  if (c === 'getmac') return `Physical Address    Transport Name\n=================== ==========================================================\n${st.pc.mac.toUpperCase()}   ${linkUp(st) ? '\\Device\\Tcpip_{7A1C9E2B}' : 'Media disconnected'}`;
  if (c === 'get-netadapter') return netAdapter(st);
  if (c === 'test-netconnection' || c === 'tnc') { const pi = a.findIndex(x => /^-p(ort)?$/i.test(x)); const port = pi > 0 ? +a[pi + 1] : (a[2] && /^\d+$/.test(a[2]) ? +a[2] : PORTN[(a[a.length - 1] || '').toLowerCase()] || 0); return tnc(st, a[1] && !a[1].startsWith('-') ? a[1] : '', port); }
  if (c === 'curl' || c === 'iwr' || c === 'invoke-webrequest') return curl(st, a.slice(1).find(x => !x.startsWith('-')) || '');
  if (c === 'net' && /^use$/i.test(arg) || c === 'dir' && /^\\\\/.test(arg)) {
    const m = t.match(/\\\\([^\\\s]+)/); if (!m) return 'The syntax of this command is:\nNET USE [devicename] \\\\computername\\sharename';
    const r = tcp(st, m[1], 445);
    if (r.ok) return c === 'net' ? 'The command completed successfully.' : ` Directory of \\\\${m[1]}\\share\n\n12/01/2026  09:14 AM    <DIR>          Budgets\n12/03/2026  04:51 PM    <DIR>          Contracts\n               0 File(s)              0 bytes`;
    return r.stage === 'dns' ? 'System error 53 has occurred.\n\nThe network path was not found.' : 'System error 64 has occurred.\n\nThe specified network name is no longer available.';
  }
  if (c === 'netsh') return netsh(st, t);
  if (c === 'ssh' || c === 'telnet') { const h = (arg.split('@').pop() || '').toLowerCase().replace(/\.corp\.example$/, ''); if (!DEVS[h]) return `ssh: Could not resolve hostname ${arg || '(none)'}. Try ssh sw1, ssh rtr1 or ssh dns1.`; return {jump: h}; }
  if (c === 'ip' || c === 'ifconfig') return `'${c}' is not recognized as an internal or external command. This is Windows: try ipconfig.`;
  if (c === 'dig') return `'dig' is not recognized as an internal or external command. On Windows use nslookup.`;
  if (c === 'exit') return 'This is the user\'s PC. Use the device buttons or ssh to go elsewhere.';
  return `'${a[0]}' is not recognized as an internal or external command,\noperable program or batch file. Type help for the commands this PC supports.`;
}

// ---------- IOS helpers ----------
const words = s => s.trim().toLowerCase().split(/\s+/).filter(Boolean);
function ab(tok, pat) {
  const p = pat.split(' ');
  if (tok.length < p.length) return null;
  for (let i = 0; i < p.length; i++) if (!(p[i].startsWith(tok[i]) && tok[i].length >= Math.min(2, p[i].length))) return null;
  return tok.slice(p.length);
}
const ifName = rest => { const m = rest.join('').match(/^g\w*?(\d+\/\d+)$/) || rest.join('').match(/^fa?\w*?(\d+\/\d+)$/); return m ? 'Gi' + m[1] : null; };
const BAD = '% Invalid input detected at \'^\' marker.';

// ---------- switch ----------
const swStatus = st => { const p = st.port; return p.err ? 'err-disabled' : p.shut ? 'disabled' : !st.pc.plugged ? 'notconnect' : 'connected'; };
const dpx = st => st.port.swDuplex === 'auto' ? 'a-full' : st.port.swDuplex;
const spd = st => st.port.swSpeed === 'auto' ? (mismatch(st) ? '100' : 'a-1000') : st.port.swSpeed;
function tick(st) { if (!linkUp(st)) return; if (st.port.cable === 'bad') st.port.crc += rint(40, 160); if (mismatch(st)) { st.port.crc += rint(20, 60); st.port.runts += rint(10, 40); } }
function swShow(st, rest) {
  const p = st.port, me = p.id;
  let r;
  if ((r = ab(rest, 'interfaces status'))) {
    const rows = [['Gi0/1', 'UPLINK-RTR1', 'connected', 'trunk', 'a-full', 'a-1000'], ['Gi0/2', 'PRINTER-3F', 'connected', '30', 'a-full', 'a-100']];
    for (const n of [5, 9, 12, 17, 21]) if ('Gi0/' + n !== me) rows.push([`Gi0/${n}`, `DESK-3F-${n}`, n === 12 ? 'notconnect' : 'connected', n === 21 ? '99' : '30', n === 12 ? 'auto' : 'a-full', n === 12 ? 'auto' : 'a-1000']);
    rows.push([me, `DESK-${st.desk}`, swStatus(st), String(p.vlan), dpx(st), spd(st)]);
    rows.sort((x, y) => +x[0].split('/')[1] - +y[0].split('/')[1]);
    return 'Port      Name               Status       Vlan       Duplex  Speed  Type\n' + rows.map(x => `${pad(x[0], 10)}${pad(x[1], 19)}${pad(x[2], 13)}${pad(x[3], 11)}${pad(x[4], 8)}${pad(x[5], 7)}10/100/1000BaseTX`).join('\n');
  }
  if ((r = ab(rest, 'interfaces')) && r.length) {
    const n = ifName(r); if (!n) return BAD;
    if (n !== me) return `${n.replace('Gi', 'GigabitEthernet')} is up, line protocol is up (connected)\n  (Healthy. Not part of this ticket.)`;
    tick(st);
    const state = p.err ? 'down, line protocol is down (err-disabled)' : p.shut ? 'administratively down, line protocol is down (disabled)' : !st.pc.plugged ? 'down, line protocol is down (notconnect)' : 'up, line protocol is up (connected)';
    const up = linkUp(st);
    return `GigabitEthernet${me.slice(2)} is ${state}\n  Hardware is Gigabit Ethernet, address is 0c1a.2b3c.4d${me.split('/')[1].padStart(2, '0')}\n  Description: DESK-${st.desk}\n  ${up ? (mismatch(st) ? `${p.swDuplex === 'half' ? 'Half' : 'Full'}-duplex, 100Mb/s` : `Full-duplex, ${p.swSpeed === '100' ? '100' : '1000'}Mb/s`) : 'Auto-duplex, Auto-speed'}, media type is 10/100/1000BaseTX\n  Last clearing of "show interface" counters ${st.seen.clr ? '00:01:12' : 'never'}\n  5 minute input rate ${up ? rint(20, 900) : 0}000 bits/sec\n     ${p.crc + p.runts} input errors, ${p.crc} CRC, 0 frame, 0 overrun, 0 ignored\n     ${p.runts} runts, 0 giants\n     0 output errors, 0 collisions, 0 interface resets\n     0 late collision, 0 deferred`;
  }
  if ((r = ab(rest, 'vlan'))) {
    const at = v => [`Gi0/2`, ...[5, 9, 12, 17].filter(n => 'Gi0/' + n !== me).map(n => 'Gi0/' + n), ...(p.vlan === v ? [me] : [])].filter(x => v === 30 || x === me);
    const g = [...(p.vlan === 99 ? [me] : []), ...('Gi0/21' !== me ? ['Gi0/21'] : [])];
    return `VLAN Name                             Status    Ports\n---- -------------------------------- --------- -------------------------------\n1    default                          active    \n10   SERVERS                          active    \n30   STAFF                            active    ${at(30).join(', ')}\n99   GUEST                            active    ${g.join(', ')}`;
  }
  if ((r = ab(rest, 'logging'))) return `Log Buffer (8192 bytes):\n*Dec  4 06:58:01: %SYS-5-RESTART: System restarted\n${st.swlog.join('\n')}${st.swlog.length ? '' : '*Dec  4 07:10:44: %LINK-3-UPDOWN: Interface ' + me + ', changed state to up'}`;
  if ((r = ab(rest, 'mac address-table')) || (r = ab(rest, 'mac-address-table'))) {
    const L = ['          Mac Address Table', '-------------------------------------------', 'Vlan    Mac Address       Type        Ports', '----    -----------       --------    -----', '  30    0017.c85e.219a    DYNAMIC     Gi0/2', '  30    001a.2b3c.0c01    DYNAMIC     Gi0/1'];
    if (linkUp(st)) L.push(`  ${String(p.vlan).padStart(2)}    ${cmac(st.pc.mac)}    ${'STATIC  '}    ${me}`);
    return L.join('\n');
  }
  if ((r = ab(rest, 'port-security'))) {
    if (r.length && ifName(r.slice(r[0] && r[0].startsWith('int') ? 1 : 0)) && ifName(r.slice(r[0] && r[0].startsWith('int') ? 1 : 0)) !== me) return 'Port Security              : Enabled\nPort Status                : Secure-up\nSecurity Violation Count   : 0';
    return `Port Security              : Enabled\nPort Status                : ${p.err ? 'Secure-shutdown' : linkUp(st) ? 'Secure-up' : 'Secure-down'}\nViolation Mode             : Shutdown\nMaximum MAC Addresses      : 1\nTotal MAC Addresses        : 1\nSticky MAC Addresses       : 1\nLast Source Address:Vlan   : ${p.rogue || st.seen.rogueMac ? 'a4c3.f0aa.1234' : cmac(st.pc.mac)}:${p.vlan}\nSecurity Violation Count   : ${st.seen.viol || 0}`;
  }
  if ((r = ab(rest, 'running-config')) || (r = ab(rest, 'run'))) {
    return `interface ${me.replace('Gi', 'GigabitEthernet')}\n description DESK-${st.desk}\n switchport access vlan ${p.vlan}\n switchport mode access\n switchport port-security\n switchport port-security mac-address sticky\n switchport port-security mac-address sticky ${cmac(st.pc.mac)}\n${p.swSpeed !== 'auto' ? ` speed ${p.swSpeed}\n` : ''}${p.swDuplex !== 'auto' ? ` duplex ${p.swDuplex}\n` : ''}${p.shut ? ' shutdown\n' : ''} spanning-tree portfast\n!`;
  }
  if ((r = ab(rest, 'cdp neighbors'))) return 'Device ID        Local Intrfce     Holdtme    Capability  Platform  Port ID\nrtr1             Gi 0/1            162          R B S I   ISR4331   Gi 0/0';
  return BAD + '\nTry: show interfaces status | show interfaces ' + me + ' | show vlan brief | show logging | show mac address-table | show port-security interface ' + me + ' | show running-config';
}
const SWHELP = st => `sw1 (closet switch). Abbreviations work (sh int status).
  show interfaces status          show interfaces ${st.port.id}
  show vlan brief                 show logging
  show mac address-table          show port-security interface ${st.port.id}
  show running-config             clear counters
  configure terminal  ->  interface ${st.port.id}  ->  shutdown | no shutdown
      switchport access vlan <n> | duplex auto|full|half | speed auto|100|1000
  end | exit`;
function swCmd(st, raw) {
  let tok = words(raw); if (!tok.length) return '';
  if (tok[0] === 'do') tok = tok.slice(1);
  const p = st.port; let r;
  if (tok[0] === '?' || tok[0] === 'help') return SWHELP(st);
  if ((r = ab(tok, 'show'))) return swShow(st, r);
  if (ab(tok, 'clear counters')) { p.crc = 0; p.runts = 0; st.seen.clr = 1; return 'Clear "show interface" counters on all interfaces [confirm]\n*Dec  4 09:12:03: %CLEAR-5-COUNTERS: Clear counter on all interfaces'; }
  if (tok[0] === 'end') { st.mode = 'exec'; return ''; }
  if (tok[0] === 'exit' || tok[0] === 'logout' || tok[0] === 'quit') { if (st.mode === 'if') { st.mode = 'cfg'; return ''; } if (st.mode === 'cfg') { st.mode = 'exec'; return ''; } return {jump: 'pc'}; }
  if ((r = ab(tok, 'configure terminal')) || (r = ab(tok, 'configure'))) { st.mode = 'cfg'; return 'Enter configuration commands, one per line.  End with CNTL/Z.'; }
  if (st.mode === 'exec') return BAD + '\n(Type configure terminal to make changes, or ? for help.)';
  if ((r = ab(tok, 'interface'))) { const n = ifName(r); if (!n) return BAD; if (n !== p.id) return `% Change control: only ${p.id} (this user's desk port) is in scope for this ticket.`; st.mode = 'if'; return ''; }
  if (st.mode !== 'if') return BAD + `\n(Enter interface ${p.id} first.)`;
  const log = m => st.swlog.push(`*Dec  4 09:${rint(10, 59)}:${String(rint(10, 59))}: ${m}`);
  if (ab(tok, 'no shutdown')) {
    if (!p.shut && !p.err) return '';
    p.shut = false;
    if (p.rogue) { p.err = true; st.seen.viol = (st.seen.viol || 0) + 1; st.seen.rogueMac = 1; log(`%PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address a4c3.f0aa.1234 on port ${p.id}.`); log(`%PM-4-ERR_DISABLE: psecure-violation error detected on ${p.id}, putting ${p.id} in err-disable state`); return `*Dec  4 09:14:02: %LINK-3-UPDOWN: Interface ${p.id}, changed state to up\n*Dec  4 09:14:03: %PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address a4c3.f0aa.1234 on port ${p.id}.\n*Dec  4 09:14:03: %PM-4-ERR_DISABLE: psecure-violation error detected on ${p.id}, putting ${p.id} in err-disable state`; }
    p.err = false; bounce(st); log(`%LINK-3-UPDOWN: Interface ${p.id}, changed state to up`);
    return st.pc.plugged ? `*Dec  4 09:14:02: %LINK-3-UPDOWN: Interface ${p.id}, changed state to up\n*Dec  4 09:14:03: %LINEPROTO-5-UPDOWN: Line protocol on Interface ${p.id}, changed state to up` : '';
  }
  if (tok[0].length >= 3 && 'shutdown'.startsWith(tok[0])) { p.shut = true; log(`%LINK-5-CHANGED: Interface ${p.id}, changed state to administratively down`); return `*Dec  4 09:13:40: %LINK-5-CHANGED: Interface ${p.id}, changed state to administratively down`; }
  if ((r = ab(tok, 'switchport access vlan'))) { const v = +r[0]; if (![1, 10, 30, 99].includes(v)) return `% Access VLAN ${r[0] || '?'} does not exist. Existing: 1, 10, 30, 99.`; p.vlan = v; log('%SYS-5-CONFIG_I: Configured from console by you on vty0'); return ''; }
  if ((r = ab(tok, 'no switchport access vlan'))) { p.vlan = 1; return ''; }
  if ((r = ab(tok, 'duplex'))) { const v = r[0]; if (!['auto', 'full', 'half'].includes(v)) return BAD; p.swDuplex = v; if (v === 'auto' && p.swSpeed === '100') p.swSpeed = 'auto'; return ''; }
  if ((r = ab(tok, 'no duplex'))) { p.swDuplex = 'auto'; return ''; }
  if ((r = ab(tok, 'speed'))) { const v = r[0]; if (!['auto', '10', '100', '1000'].includes(v)) return BAD; p.swSpeed = v; return ''; }
  if ((r = ab(tok, 'no speed'))) { p.swSpeed = 'auto'; return ''; }
  if (ab(tok, 'description') || ab(tok, 'switchport') || ab(tok, 'spanning-tree')) return '(Accepted, but it does not change this ticket.)';
  return BAD;
}

// ---------- router ----------
const ACLW = {80: 'www', 443: '443', 53: 'domain', 123: 'ntp', 445: '445', 22: '22'};
function rtShow(st, rest) {
  let r;
  if ((r = ab(rest, 'ip route'))) return `Codes: L - local, C - connected, S - static, O - OSPF, * - candidate default\n\nGateway of last resort is ${st.rt.def ? `${st.rt.def} to network 0.0.0.0` : 'not set'}\n\n${st.rt.def ? `S*    0.0.0.0/0 [1/0] via ${st.rt.def}\n` : ''}      10.0.0.0/8 is variably subnetted, 4 subnets, 2 masks\nC        10.20.1.0/24 is directly connected, Gi0/0.10\nC        10.20.30.0/24 is directly connected, Gi0/0.30\n      100.0.0.0/8 is variably subnetted, 2 subnets, 2 masks\nC        100.64.0.0/30 is directly connected, Gi0/1\n      172.31.0.0/16 is variably subnetted, 2 subnets, 2 masks\nC        172.31.99.0/24 is directly connected, Gi0/0.99`;
  if ((r = ab(rest, 'ip interface brief'))) return `Interface        IP-Address      OK? Method Status   Protocol\nGi0/0.10         10.20.1.1       YES NVRAM  up       up\nGi0/0.30         10.20.30.1      YES NVRAM  up       up\nGi0/0.99         172.31.99.1     YES NVRAM  up       up\nGi0/1            100.64.0.2      YES NVRAM  up       up`;
  if ((r = ab(rest, 'access-lists')) || (r = ab(rest, 'ip access-lists'))) return `Extended IP access list GUEST-IN\n    10 deny ip any 10.0.0.0 0.255.255.255 (${rint(200, 900)} matches)\n    20 permit ip any any\nExtended IP access list OUTSIDE-OUT   (applied out on Gi0/1)\n${st.acl.slice().sort((a, b) => a[0] - b[0]).map(([s, a, p, pt]) => `    ${s} ${a} ${p} any any${pt ? ' eq ' + (ACLW[pt] || pt) : ''} (${rint(40, 9000)} matches)`).join('\n')}\n    (implicit deny ip any any)`;
  if ((r = ab(rest, 'ip dhcp pool'))) { const pl = st.pool; return `Pool STAFF :\n Utilization mark (high/low)    : 100 / 0\n Total addresses                : 254\n Leased addresses               : ${pl.leased}\n Excluded addresses             : ${54 + st.excl.length}\n Lease time                     : 8 days\n Current index        IP address range                    Leased/Excluded/Total\n ${pad(pl.leased >= pl.size ? '0.0.0.0' : pl.next, 21)}10.20.30.1       - 10.20.30.254      ${pl.leased} / ${54 + st.excl.length} / 254\n\nPool GUEST :\n Total addresses                : 254\n Leased addresses               : ${rint(9, 30)}\n Lease time                     : 4 hours`; }
  if ((r = ab(rest, 'ip dhcp binding'))) { const pl = st.pool, L = ['Bindings from all pools not associated with VRF:', 'IP address      Client-ID/Hardware address   Lease expiration          Type   State']; for (let i = 0; i < Math.min(6, pl.leased); i++) L.push(`10.20.30.${50 + i}${' '.repeat(6 - String(50 + i).length)}     01${['a4', '58', 'f0', 'dc', '3c', '88'][i]}.${rint(1000, 9999)}.${rint(1000, 9999)}.${rint(10, 99)}       Dec ${rint(5, 12)} 2026 0${rint(1, 9)}:${rint(10, 59)} AM   Automatic  Active`); if (pl.leased > 6) L.push(`... ${pl.leased - 6} more bindings ...`); L.push(`Total bindings: ${pl.leased}${pl.stale ? '   (most have not been seen on the network for days)' : ''}`); return L.join('\n'); }
  if ((r = ab(rest, 'ip dhcp conflict'))) return st.dup && !st.excl.includes(st.dup) ? `IP address        Detection method   Detection time          VRF\n${pad(st.dup, 18)}Gratuitous ARP     Dec 04 2026 08:02 AM` : 'IP address        Detection method   Detection time          VRF';
  if ((r = ab(rest, 'logging'))) return `Log Buffer (16384 bytes):\n*Dec  4 06:58:12: %SYS-5-RESTART: System restarted\n${st.rlog.join('\n')}`;
  if ((r = ab(rest, 'running-config')) || (r = ab(rest, 'run'))) return `hostname rtr1\n!\nip dhcp excluded-address 10.20.30.1 10.20.30.49\nip dhcp excluded-address 10.20.30.250 10.20.30.254\n${st.excl.map(x => `ip dhcp excluded-address ${x}\n`).join('')}!\nip dhcp pool STAFF\n network 10.20.30.0 255.255.255.0\n default-router 10.20.30.1\n dns-server 10.20.1.10\n domain-name corp.example\n lease 8\n!\ninterface GigabitEthernet0/1\n description OUTSIDE\n ip address 100.64.0.2 255.255.255.252\n ip access-group OUTSIDE-OUT out\n ip nat outside\n!\n${st.rt.def ? `ip route 0.0.0.0 0.0.0.0 ${st.rt.def}\n` : ''}!\nip access-list extended OUTSIDE-OUT\n${st.acl.slice().sort((a, b) => a[0] - b[0]).map(([s, a, p, pt]) => ` ${s} ${a} ${p} any any${pt ? ' eq ' + (ACLW[pt] || pt) : ''}`).join('\n')}\n!`;
  return BAD + '\nTry: show ip route | show ip interface brief | show access-lists | show ip dhcp pool | show ip dhcp binding | show ip dhcp conflict | show logging | show running-config';
}
const RTHELP = `rtr1 (gateway for every VLAN, DHCP server, Internet edge). Abbreviations work.
  show ip route            show ip interface brief     show access-lists
  show ip dhcp pool        show ip dhcp binding        show ip dhcp conflict
  show logging             show running-config         ping <ip>
  clear ip dhcp binding *  clear ip dhcp conflict *
  configure terminal, then:
    ip route 0.0.0.0 0.0.0.0 <next hop>
    ip dhcp excluded-address <ip> [<ip>]
    ip access-list extended OUTSIDE-OUT  ->  no <seq> | <seq> permit|deny tcp|udp|icmp any any [eq <port>]
  end | exit`;
function rtrCmd(st, raw) {
  let tok = words(raw); if (!tok.length) return '';
  if (tok[0] === 'do') tok = tok.slice(1);
  let r;
  if (tok[0] === '?' || tok[0] === 'help') return RTHELP;
  if ((r = ab(tok, 'show'))) return rtShow(st, r);
  if (tok[0] === 'end') { st.mode = 'exec'; return ''; }
  if (tok[0] === 'exit' || tok[0] === 'logout' || tok[0] === 'quit') { if (st.mode === 'acl' || st.mode === 'pool') { st.mode = 'cfg'; return ''; } if (st.mode === 'cfg') { st.mode = 'exec'; return ''; } return {jump: 'pc'}; }
  if ((r = ab(tok, 'ping'))) {
    const ip = r[0]; if (!ip || !isIp(ip)) return '% Unrecognized host or address.';
    const d = N(ip), okk = ip in INT || (ip === st.pc.ip && linkUp(st) && inNet(d, N(VL[st.port.vlan].net), 24)) || (ip in EXT && st.rt.def === '100.64.0.1') || ip === (st.dup || st.printer);
    return `Type escape sequence to abort.\nSending 5, 100-byte ICMP Echos to ${ip}, timeout is 2 seconds:\n${okk ? '!!!!!' : '.....'}\nSuccess rate is ${okk ? 100 : 0} percent (${okk ? 5 : 0}/5)`;
  }
  if ((r = ab(tok, 'clear ip dhcp binding'))) { if (r[0] !== '*') return '% Incomplete command. (clear ip dhcp binding *)'; st.pool.leased = st.pool.stale ? rint(18, 30) : Math.min(st.pool.leased, rint(18, 30)); st.pool.stale = false; st.rlog.push('*Dec  4 09:15:30: %DHCPD-6-CLEAR: all bindings cleared by you'); return ''; }
  if ((r = ab(tok, 'clear ip dhcp conflict'))) { return '(Conflict table cleared. The router will log it again if the address is still in use.)'; }
  if ((r = ab(tok, 'configure terminal')) || (r = ab(tok, 'configure'))) { st.mode = 'cfg'; return 'Enter configuration commands, one per line.  End with CNTL/Z.'; }
  if (st.mode === 'exec') return BAD + '\n(Type configure terminal to make changes, or ? for help.)';
  if (st.mode === 'acl') {
    if (tok[0] === 'no' && /^\d+$/.test(tok[1] || '')) { const s = +tok[1], n = st.acl.length; st.acl = st.acl.filter(x => x[0] !== s); return n === st.acl.length ? `% Entry ${s} not found` : ''; }
    if (/^\d+$/.test(tok[0]) && ['permit', 'deny'].includes(tok[1])) {
      const proto = tok[2]; if (!['tcp', 'udp', 'icmp', 'ip'].includes(proto)) return BAD;
      const ei = tok.indexOf('eq'); const port = ei > 0 ? (PORTN[tok[ei + 1]] || +tok[ei + 1] || null) : null;
      st.acl = st.acl.filter(x => x[0] !== +tok[0]); st.acl.push([+tok[0], tok[1], proto, port]); return '';
    }
    if (tok[0] === 'permit' || tok[0] === 'deny') return '% Give a sequence number so the entry lands where you want it, e.g. 25 permit tcp any any eq 443';
    return BAD;
  }
  if (st.mode === 'pool') { if (ab(tok, 'lease')) return '(Lease time changed. It applies to new leases; existing bindings stay until they expire or you clear them.)'; return '(Accepted.)'; }
  if ((r = ab(tok, 'ip access-list extended'))) { if ((r[0] || '').toUpperCase() !== 'OUTSIDE-OUT') return '% Only OUTSIDE-OUT is in scope for this ticket.'; st.mode = 'acl'; return ''; }
  if ((r = ab(tok, 'ip dhcp excluded-address'))) { if (!r[0] || !isIp(r[0])) return '% Incomplete command.'; const a = N(r[0]), b = r[1] && isIp(r[1]) ? N(r[1]) : a; for (let x = a; x <= Math.min(b, a + 20); x++) { const s = n2ip(x); if (!st.excl.includes(s)) st.excl.push(s); } return ''; }
  if ((r = ab(tok, 'ip dhcp pool'))) { st.mode = 'pool'; return ''; }
  if ((r = ab(tok, 'no ip route'))) { st.rt.def = ''; return ''; }
  if ((r = ab(tok, 'ip route'))) {
    if (r[0] !== '0.0.0.0' || r[1] !== '0.0.0.0' || !r[2]) return r.length >= 3 ? '(Accepted, but that route does not cover the destinations this ticket is about.)' : '% Incomplete command.';
    if (r[2] === '100.64.0.2') return '%Invalid next hop address (it\'s this router)';
    st.rt.def = /^g/.test(r[2]) ? 'Gi0/1' : r[2]; st.rlog.push('*Dec  4 09:16:02: %SYS-5-CONFIG_I: Configured from console by you on vty0'); return '';
  }
  return BAD;
}

// ---------- DNS server (Linux) ----------
const DNSHELP = `dns1 (Ubuntu, BIND9 "named"). sudo is optional here.
  systemctl status named        systemctl restart named
  journalctl -u named           df -h
  du -sh /var/log/named/*       ls -lh /var/log/named
  rm <file> | truncate -s 0 <file>
  dig <name> @127.0.0.1         exit`;
function dnsCmd(st, raw) {
  const t = raw.trim().replace(/^sudo\s+/, ''), lo = t.toLowerCase(), d = st.dns;
  if (!t) return '';
  if (lo === 'help' || lo === '?') return DNSHELP;
  if (lo === 'exit' || lo === 'logout') return {jump: 'pc'};
  if (/^systemctl\s+status\s+(named|bind9)/.test(lo)) return d.up ? '● named.service - BIND Domain Name Server\n     Loaded: loaded (/lib/systemd/system/named.service; enabled)\n     Active: active (running) since Fri 2026-12-04 09:17:44 UTC\n   Main PID: 2291 (named)' : '● named.service - BIND Domain Name Server\n     Loaded: loaded (/lib/systemd/system/named.service; enabled)\n     Active: failed (Result: exit-code) since Fri 2026-12-04 07:41:09 UTC\n    Process: 812 ExecStart=/usr/sbin/named -f -u bind (code=exited, status=1/FAILURE)\n\nDec 04 07:41:09 dns1 named[812]: /var/cache/bind/managed-keys.bind.jnl: create: No space left on device\nDec 04 07:41:09 dns1 named[812]: exiting (due to fatal error)';
  if (/^systemctl\s+(restart|start)\s+(named|bind9)/.test(lo)) { if (d.full) return 'Job for named.service failed because the control process exited with error code.\nSee "systemctl status named.service" and "journalctl -xeu named.service" for details.'; d.up = true; return ''; }
  if (/^systemctl/.test(lo)) return 'Try: systemctl status named | systemctl restart named';
  if (/^journalctl\s+--vacuum/.test(lo)) return 'Vacuuming done, freed 0B of archived journals from /var/log/journal.\n(The journal is tiny. Something else filled the disk.)';
  if (/^(journalctl|tail)/.test(lo)) return `Dec 04 07:41:08 dns1 named[812]: starting BIND 9.18.28\nDec 04 07:41:09 dns1 named[812]: loading configuration from '/etc/bind/named.conf'\nDec 04 07:41:09 dns1 named[812]: ${d.full ? '/var/log/named/query.log: write failed: No space left on device' : 'all zones loaded'}\nDec 04 07:41:09 dns1 named[812]: ${d.full ? 'managed-keys.bind.jnl: create: No space left on device' : 'running'}${d.full ? '\nDec 04 07:41:09 dns1 named[812]: exiting (due to fatal error)\nDec 04 07:41:09 dns1 systemd[1]: named.service: Failed with result \'exit-code\'.' : ''}`;
  if (/^df\b/.test(lo)) return `Filesystem      Size  Used Avail Use% Mounted on\n/dev/sda1        20G  4.1G   15G  22% /\n/dev/sdb1        20G  ${d.full ? '20G     0 100%' : '1.6G   18G   9%'} /var`;
  if (/^(du|ls)\b/.test(lo)) return d.full ? '18G\t/var/log/named/query.log\n2.1M\t/var/log/named/default.log\n512K\t/var/log/named/security.log\n(query logging was left on after last month\'s troubleshooting)' : '1.1M\t/var/log/named/query.log\n2.1M\t/var/log/named/default.log\n512K\t/var/log/named/security.log';
  if (/^(rm|truncate|>|:\s*>|logrotate)/.test(lo)) { if (/query/.test(lo) || /logrotate/.test(lo)) { d.full = false; return /^rm/.test(lo) ? '' : '(query.log emptied)'; } if (/^rm/.test(lo) && /\/(etc|var\/cache|usr)|-rf\s+\/\s*$/.test(lo)) return 'rm: refusing. That would break the server. Target the oversized log file.'; return '(Nothing big there. Check what is filling /var.)'; }
  if (/^rndc\s+querylog/.test(lo)) return 'query logging is now off';
  if (/^(dig|nslookup|host)\b/.test(lo)) { const name = t.split(/\s+/).find((x, i) => i && !x.startsWith('@') && !x.startsWith('+')) || 'files.corp.example'; if (!d.up) return ';; communications error to 127.0.0.1#53: connection refused\n;; no servers could be reached'; const ip = HOSTS[name.toLowerCase()]; return ip ? `;; ANSWER SECTION:\n${name}.\t3600\tIN\tA\t${ip}` : `;; ->>HEADER<<- opcode: QUERY, status: NXDOMAIN`; }
  if (/^(uptime|whoami|hostname|ip|ping)/.test(lo)) return lo.startsWith('uptime') ? ' 09:18:02 up 41 days,  3:12,  1 user,  load average: 0.02, 0.03, 0.00' : lo.startsWith('whoami') ? 'admin' : lo.startsWith('hostname') ? 'dns1' : '(dns1 itself is up and reachable on 10.20.1.10.)';
  return `${t.split(/\s+/)[0]}: command not found. Type help.`;
}
const DEVS = {
  pc: {label: st => st.pcName, prompt: st => `C:\\Users\\${st.user.toLowerCase()}>`, run: pcCmd, banner: st => `Remote session to ${st.pcName} (${st.user}'s PC). Type help for commands.`, chips: ['ipconfig /all', 'ping 10.20.30.1', 'nslookup files.corp.example', 'tracert 8.8.8.8', 'tnc portal.example.com -port 443', 'ipconfig /renew']},
  sw1: {label: () => 'sw1 closet', prompt: st => `sw1${st.mode === 'cfg' ? '(config)' : st.mode === 'if' ? '(config-if)' : ''}#`, run: swCmd, banner: () => 'sw1 · Catalyst 2960X · 3rd floor closet. Type ? for help.', chips: ['show interfaces status', 'show logging', 'show vlan brief', 'show port-security', 'configure terminal']},
  rtr1: {label: () => 'rtr1 core', prompt: st => `rtr1${st.mode === 'cfg' ? '(config)' : st.mode === 'acl' ? '(config-ext-nacl)' : st.mode === 'pool' ? '(dhcp-config)' : ''}#`, run: rtrCmd, banner: () => 'rtr1 · ISR 4331 · gateway, DHCP and Internet edge. Type ? for help.', chips: ['show ip route', 'show access-lists', 'show ip dhcp pool', 'show logging', 'configure terminal']},
  dns1: {label: () => 'dns1 server', prompt: () => 'admin@dns1:~$', run: dnsCmd, banner: () => 'dns1 · Ubuntu 24.04 · BIND9. Type help.', chips: ['systemctl status named', 'journalctl -u named', 'df -h', 'du -sh /var/log/named/*']}
};

// ---------- scenarios ----------
const SC = {
  gw: {lvl: 0, obj: '5.3', par: 5, ticket: st => `New PC was set up this morning with the settings from the build sheet. The printer next to me works, but the S: drive and every website fail.`,
    setup: st => { st.pc.dhcp = false; st.pc.dnsDhcp = false; st.pc.ip = st.pool.next; st.pc.mask = '255.255.255.0'; st.pc.gw = '10.20.30.254'; st.pc.dns = '10.20.1.10'; },
    hints: ['Local works (the printer), anything off the subnet fails. What does a host use to leave its own subnet?', 'Compare ipconfig /all with the router: the STAFF VLAN gateway is 10.20.30.1. Check arp -a and ping the configured gateway.', 'Fix the gateway: netsh interface ip set address "Ethernet" dhcp (or static with gateway 10.20.30.1).'],
    cause: 'The static default gateway was 10.20.30.254, an address nothing answers on. Same-subnet traffic (the printer) still worked because it never uses the gateway. Ping showing "Destination host unreachable" from your own IP means ARP for the next hop failed.'},
  mask: {lvl: 0, obj: '5.3', par: 5, ticket: st => `I typed my network settings in by hand from a sticky note. Pinging 8.8.8.8 works for me, but nothing opens by name and the S: drive is dead.`,
    setup: st => { st.pc.dhcp = false; st.pc.dnsDhcp = false; st.pc.ip = st.pool.next; st.pc.mask = '255.255.0.0'; st.pc.gw = '10.20.30.1'; st.pc.dns = '10.20.1.10'; },
    hints: ['Internet by IP works, internal servers on 10.20.1.x do not. Why would the PC treat 10.20.1.x differently?', 'Look at the subnet mask in ipconfig. With /16 the PC thinks 10.20.1.10 and 10.20.1.40 are on its own wire, so it ARPs for them instead of using the gateway.', 'Set the mask to 255.255.255.0, or switch the adapter back to DHCP: netsh interface ip set address "Ethernet" dhcp'],
    cause: 'The mask was 255.255.0.0 instead of 255.255.255.0. The PC believed the server subnet 10.20.1.0/24 was local, ARPed for it directly and got nothing, so DNS and the file server were unreachable while Internet IPs went via the gateway.'},
  dnspc: {lvl: 0, obj: '5.3', par: 4, ticket: st => `Since a "speed-up tool" ran on my PC nothing loads by name. A coworker says I can still ping 8.8.8.8.`,
    setup: st => { st.pc.dnsDhcp = false; st.pc.dns = '10.20.1.99'; },
    hints: ['IP connectivity works but names do not. Which setting decides who answers name lookups?', 'ipconfig /all shows the DNS server. Try nslookup files.corp.example and then nslookup files.corp.example 10.20.1.10.', 'Put DNS back to DHCP: netsh interface ip set dns "Ethernet" dhcp'],
    cause: 'A tool set the DNS server to 10.20.1.99, which does not exist, so every lookup timed out. nslookup against the real server (10.20.1.10) worked, proving the network and server were fine.'},
  shut: {lvl: 0, obj: '5.2', par: 5, ticket: st => `My PC says no network since this morning. The desk neighbour is fine. Facilities did "closet cleanup" last night.`,
    setup: st => { st.port.shut = true; st.pc.ip = ''; st.swlog.push(`*Dec  4 01:12:40: %SYS-5-CONFIG_I: Configured from console by tech2 on vty0`, `*Dec  4 01:12:41: %LINK-5-CHANGED: Interface ${st.port.id}, changed state to administratively down`); },
    hints: ['"Media disconnected" means no link at Layer 1. Check the other end of the cable.', `ssh sw1 and run show interfaces status. Look at ${st => ''}the user's port.`, 'The port is administratively down: configure terminal, interface <port>, no shutdown. Windows will pull a new DHCP lease when the link comes up.'],
    cause: 'The desk port was shut down during the closet cleanup ("disabled" in show interfaces status, "administratively down" in the log). no shutdown brought the link up and the PC got a lease.'},
  vlan: {lvl: 1, obj: '2.2', par: 6, ticket: st => `The Internet works but the S: drive and the intranet are gone. My IP looks weird, it starts with 172. The guest Wi-Fi project was rolled out yesterday.`,
    setup: st => { st.port.vlan = 99; st.swlog.push(`*Dec  3 18:40:11: %SYS-5-CONFIG_I: Configured from console by contractor on vty0`); },
    hints: ['A 172.31.99.x address and DNS 1.1.1.1 come from the GUEST network. How did a staff desk land there?', 'On sw1: show interfaces status or show vlan brief. Which VLAN is this desk port in?', 'interface <port>, switchport access vlan 30. The PC keeps its old lease until it renews: ipconfig /release then ipconfig /renew (or bounce the port).'],
    cause: 'The desk port was moved to the GUEST VLAN 99 during the guest rollout. Guest gets Internet only, and an ACL blocks 10.0.0.0/8. Putting the port back in VLAN 30 and renewing DHCP restored staff access.'},
  errdis: {lvl: 1, obj: '2.2', par: 6, ticket: st => `My network died right after I set up a little hub so my laptop and PC can both be wired. Now neither works.`,
    setup: st => { st.port.err = true; st.port.rogue = true; st.pc.ip = ''; st.seen.viol = 1; st.seen.rogueMac = 1; st.swlog.push(`*Dec  4 08:31:02: %PORT_SECURITY-2-PSECURE_VIOLATION: Security violation occurred, caused by MAC address a4c3.f0aa.1234 on port ${st.port.id}.`, `*Dec  4 08:31:02: %PM-4-ERR_DISABLE: psecure-violation error detected on ${st.port.id}, putting ${st.port.id} in err-disable state`); },
    hints: ['No link. Look at what the switch thinks of this port, and at its log.', 'show interfaces status shows err-disabled and show logging shows a port-security violation from a second MAC. Bringing the port up while the extra device is still there just trips it again.', 'Use Desk visit: remove the extra switch. Then on sw1: interface <port>, shutdown, then no shutdown.'],
    cause: 'Port security allows one MAC on desk ports. The user\'s unmanaged switch let a second device (a4c3.f0aa.1234) appear, so the port went err-disabled. Removing the hub and bouncing the port (shutdown / no shutdown) recovered it.'},
  crc: {lvl: 1, obj: '5.2', par: 6, ticket: st => `Things load, then freeze. Calls on my headset are choppy. It has been bad since the desks were moved.`,
    setup: st => { st.port.cable = 'bad'; st.port.crc = rint(3000, 9000); },
    hints: ['Intermittent loss on a working link points at Layer 1. Ping the gateway a few times and watch for timeouts.', 'On sw1: show interfaces <port>. Clear counters, run it again and watch the CRC count climb.', 'Rising CRC errors with matching duplex means a bad cable or jack. Desk visit: replace the patch cable.'],
    cause: 'The patch cable was crushed when the desks moved. CRC errors kept climbing on the switch port and pings dropped packets. A new cable stopped the errors.'},
  duplex: {lvl: 1, obj: '5.2', par: 6, ticket: st => `Since last night's closet work my PC is painfully slow. Big files take forever and it sometimes times out.`,
    setup: st => { st.port.swDuplex = 'full'; st.port.swSpeed = '100'; st.port.runts = rint(500, 2000); st.port.crc = rint(800, 3000); st.swlog.push(`*Dec  4 01:20:13: %SYS-5-CONFIG_I: Configured from console by tech2 on vty0`); },
    hints: ['Slow with errors but the cable was just checked. Compare what each end negotiated.', 'Get-NetAdapter on the PC says Half Duplex at 100 Mbps. show interfaces <port> on sw1 says Full-duplex forced, and show running-config has hard-coded speed and duplex.', 'Make both ends agree: interface <port>, duplex auto, speed auto.'],
    cause: 'The switch port was hard-coded to 100/full. With autonegotiation off on one side the PC fell back to half duplex. The full side logs CRC errors and runts, the half side sees late collisions. Setting the port back to auto fixed it.'},
  dnssrv: {lvl: 2, obj: '5.3', par: 7, ticket: st => `Everybody on the floor says "websites and the S: drive are down". Pinging IP addresses still works. (${st.user} is the one who called it in.)`,
    setup: st => { st.dns.up = false; st.dns.full = true; },
    hints: ['Names fail, IPs work, and it is everybody. Test the DNS server itself rather than each PC.', 'nslookup says the server does not respond, yet ping 10.20.1.10 works. ssh dns1 and check the named service and its logs.', 'The /var disk is 100% full from query.log. Remove or truncate /var/log/named/query.log, then systemctl restart named.'],
    cause: 'Query logging was left on and query.log filled /var, so BIND (named) could not write its journal and crashed. The host still pinged, which is why "ping works" was misleading. Freeing the disk and restarting named restored DNS for everyone.'},
  scope: {lvl: 2, obj: '5.3', par: 7, ticket: st => `My laptop just came back from repair and says "No internet". Nobody else has a problem.`,
    setup: st => { st.pool.leased = st.pool.size; st.pool.stale = true; },
    hints: ['A 169.254 address means the PC never heard back from a DHCP server. Is the server out of addresses?', 'ssh rtr1, show ip dhcp pool and show ip dhcp binding. 200 of 200 are leased with an 8 day lease, most for devices that left long ago.', 'Free the stale leases: clear ip dhcp binding *, then ipconfig /renew on the PC. (Shortening the lease stops it happening again.)'],
    cause: 'The STAFF DHCP scope was exhausted by stale 8-day leases from visitors and retired devices, so the returning laptop fell back to APIPA (169.254.x.x). Clearing the bindings freed addresses and the renew succeeded.'},
  dup: {lvl: 2, obj: '5.3', par: 8, ticket: st => `Windows keeps saying "There is an IP address conflict with another system on the network" and then nothing works.`,
    setup: st => { st.dup = st.pool.next; st.rlog.push(`*Dec  4 08:02:09: %DHCPD-4-PING_CONFLICT: DHCP address conflict: server pinged ${st.dup}.`); },
    hints: ['Look at ipconfig /all: the address is marked (Duplicate). Something else uses it.', `On rtr1: show ip dhcp conflict and show logging. Someone gave a printer the static address ${'the PC was offered'}.`, 'Stop DHCP handing it out: configure terminal, ip dhcp excluded-address <that ip>. Then on the PC ipconfig /release and ipconfig /renew.'],
    cause: 'A printer was given a static IP inside the DHCP range, so the PC was leased an address already in use and Windows flagged a duplicate. Excluding that address from the scope (and renewing) gave the PC a clean address. Long term, static devices belong outside the pool.'},
  acl: {lvl: 2, obj: '5.3', par: 7, ticket: st => `The customer portal just spins and times out. Google pings fine and the S: drive works. Others say the same about secure sites since the firewall change window.`,
    setup: st => { st.acl.push([15, 'deny', 'tcp', 443]); st.rlog.push(`*Dec  4 02:03:11: %PARSER-5-CFGLOG_LOGGEDCMD: User:netops logged command: 15 deny tcp any any eq 443`); },
    hints: ['Ping works but the web app does not. Test the actual service port: tnc portal.example.com -port 443, and try curl on http vs https.', 'netstat shows SYN_SENT to :443. On rtr1: show access-lists. Access lists are read top down and the first match wins.', 'configure terminal, ip access-list extended OUTSIDE-OUT, no 15.'],
    cause: 'A change window added "15 deny tcp any any eq 443" above the HTTPS permit at line 20. ACLs stop at the first match, so all outbound HTTPS was dropped while ICMP and DNS still passed. Removing line 15 fixed it.'},
  route: {lvl: 2, obj: '2.1', par: 7, ticket: st => `The whole office lost the Internet after the router was rebooted. The S: drive and intranet still work.`,
    setup: st => { st.rt.def = ''; st.rlog.push('*Dec  4 06:58:12: %SYS-5-RESTART: System restarted', '*Dec  4 06:58:20: %SYS-4-CONFIG_NOT_SAVED: last running-config changes were not saved before reload'); },
    hints: ['Internal works, external fails for everyone. Trace toward 8.8.8.8 and see where it stops.', 'tracert ends with the gateway reporting "Destination net unreachable". ssh rtr1, show ip route: is there a gateway of last resort?', 'The ISP is 100.64.0.1 on Gi0/1. configure terminal, ip route 0.0.0.0 0.0.0.0 100.64.0.1'],
    cause: 'The default route had been added live but never saved, so the reboot dropped it. Without a gateway of last resort the router answered every Internet-bound packet with "net unreachable". Adding the static default route restored the Internet (and remember: copy run start).'}
};
// fix late-bound strings in hints
SC.shut.hints[1] = 'ssh sw1 and run show interfaces status. Find the user\'s desk port.';

function newTicket(key) {
  const st = baseState(), sc = SC[key];
  sc.setup(st);
  if (st.pc.dhcp && linkUp(st)) renew(st);
  return st;
}

// ---------- the ticket screen ----------
function ticket(key, lvl) {
  return (el, fin) => {
    const sc = SC[key], st = newTicket(key), hist = [];
    let hi = -1, over = false, giveArm = false;
    const inc = 'INC' + rint(40000, 49999);
    el.innerHTML = `<div class="sheet" style="padding:12px 14px;margin-bottom:10px">
      <div class="row" style="justify-content:space-between"><span class="tape">${inc} · ${esc(st.user)}, ${esc(st.dept)} · desk ${esc(st.desk)}</span><span class="pill" id="tr-a">ACTIONS 0 · PAR ${sc.par}</span></div>
      <p style="margin:8px 0 0">“${esc(sc.ticket(st))}”</p><p class="pill" id="tr-u" style="margin:6px 0 0"></p></div>
      <div class="row" id="tr-dv" role="tablist" aria-label="Device"></div>
      <div class="con" id="tr-o" aria-live="polite" style="min-height:220px;max-height:420px"></div>
      <div class="con-in"><span class="mono" id="tr-p" style="color:var(--gold)"></span><input id="tr-i" autocomplete="off" autocapitalize="off" spellcheck="false" aria-label="Command"><button class="go" id="tr-x" style="min-height:36px;padding:4px 14px">Run</button></div>
      <div class="row" id="tr-ch" style="margin:8px 0;gap:6px"></div>
      <div class="row" style="margin:6px 0"><span class="pill">DESK VISIT</span><button data-d="look">Look at the desk</button><button data-d="cable">Replace patch cable</button><button data-d="hub">Remove extra device</button><button data-d="reboot">Reboot PC</button></div>
      <div class="row" style="margin:10px 0"><button class="go" id="tr-c">Ask ${esc(st.user)} to test and close</button><button id="tr-h">Hint (−15%)</button><button id="tr-g">Give up</button></div>
      <div id="tr-r"></div>`;
    const $ = s => el.querySelector(s), out = $('#tr-o'), inp = $('#tr-i');
    const print = (html) => { out.insertAdjacentHTML('beforeend', html); out.scrollTop = out.scrollHeight; };
    const line = (t, cls) => print(`<span${cls ? ` class="${cls}"` : ''}>${esc(t)}</span>\n`);
    const act = () => { st.acts++; $('#tr-a').textContent = `ACTIONS ${st.acts} · PAR ${sc.par}`; };
    const tabs = () => { $('#tr-dv').innerHTML = Object.keys(DEVS).map(k => `<button data-v="${k}" role="tab" aria-selected="${st.dev === k}" class="${st.dev === k ? 'sel' : ''}" style="min-height:34px;padding:4px 12px">${esc(DEVS[k].label(st))}</button>`).join(''); $('#tr-dv').querySelectorAll('[data-v]').forEach(b => b.onclick = () => jump(b.dataset.v)); $('#tr-p').textContent = DEVS[st.dev].prompt(st);
      $('#tr-ch').innerHTML = DEVS[st.dev].chips.map(c => `<button data-q="${esc(c)}" class="mono" style="min-height:30px;padding:2px 10px;font-size:13px">${esc(c)}</button>`).join(''); $('#tr-ch').querySelectorAll('[data-q]').forEach(b => b.onclick = () => { inp.value = b.dataset.q; inp.focus(); }); };
    const jump = v => { if (v === st.dev) return; st.dev = v; st.mode = 'exec'; print(`\n<span class="u">── ${esc(DEVS[v].label(st))} ──</span>\n`); line(DEVS[v].banner(st)); tabs(); beep('tick'); inp.focus({preventScroll: true}); };
    const exec = raw => {
      if (over) return;
      const t = raw.trim(); line(`${DEVS[st.dev].prompt(st)} ${t}`, 'u');
      if (!t) return;
      hist.push(t); hi = hist.length;
      if (/^(cls|clear)$/i.test(t)) { out.innerHTML = ''; return; }
      act(); beep('type');
      let r; try { r = DEVS[st.dev].run(st, t); } catch (e) { r = '% Error: ' + e.message; }
      if (r && typeof r === 'object' && r.jump) { if (r.jump === 'pc') line('Connection closed.'); jump(r.jump); return; }
      if (r) line(r, /^(%|'|.*not recognized|.*command not found)/.test(r) ? 'e' : '');
      $('#tr-p').textContent = DEVS[st.dev].prompt(st);
    };
    inp.addEventListener('keydown', e => {
      if (e.key === 'Enter') { exec(inp.value); inp.value = ''; e.preventDefault(); }
      else if (e.key === 'ArrowUp') { if (hi > 0) { hi--; inp.value = hist[hi]; } e.preventDefault(); }
      else if (e.key === 'ArrowDown') { if (hi < hist.length - 1) { hi++; inp.value = hist[hi]; } else { hi = hist.length; inp.value = ''; } e.preventDefault(); }
    });
    $('#tr-x').onclick = () => { exec(inp.value); inp.value = ''; inp.focus({preventScroll: true}); };
    const desk = k => {
      if (over) return; act(); beep('tick'); const p = st.port; print(`\n<span class="u">── desk ${esc(st.desk)} ──</span>\n`);
      if (k === 'look') {
        const light = !st.pc.plugged ? 'off' : p.err || p.shut ? 'off on the PC and amber on the wall jack side' : 'green and blinking';
        line(`The PC is plugged into ${p.rogue ? 'a small 5-port unmanaged switch under the desk. Her personal laptop is plugged into it too, and the switch feeds the wall jack' : `wall jack ${st.desk}`}. Link light: ${light}.${p.cable === 'bad' ? ' The patch cable is flattened where a chair wheel has been rolling over it.' : ' The patch cable looks fine.'}`);
      } else if (k === 'cable') { p.cable = 'good'; bounce(st); line('You swap in a new certified patch cable. The link light goes off, then green.'); }
      else if (k === 'hub') { if (!p.rogue) line('There is nothing extra plugged in here.'); else { p.rogue = false; line('You remove the unmanaged switch and plug the PC straight into the wall jack. The jack light stays amber.'); if (linkUp(st)) bounce(st); } }
      else if (k === 'reboot') { bounce(st); line(`${st.pcName} restarts. ${linkUp(st) ? (st.pc.dhcp ? 'It asks DHCP for an address on the way up.' : 'It comes back with its static settings.') : 'Windows still shows no network.'}`); }
    };
    el.querySelectorAll('[data-d]').forEach(b => b.onclick = () => desk(b.dataset.d));
    $('#tr-h').onclick = () => { if (over || st.hints >= sc.hints.length) return; print(`\n<span class="u">HINT ${st.hints + 1}/${sc.hints.length}:</span> ${esc(sc.hints[st.hints])}\n`); st.hints++; beep('tick'); if (st.hints >= sc.hints.length) $('#tr-h').disabled = true; };
    const done = (ok, msg) => {
      over = true; el.querySelectorAll('button').forEach(b => { if (!b.closest('#tr-r')) b.disabled = true; }); inp.disabled = true;
      const score = ok ? Math.max(.3, 1 - .2 * st.fails - .15 * st.hints - (st.acts > 2 * sc.par ? .1 : 0)) : 0;
      rec(sc.obj, ok && score >= .6);
      $('#tr-r').innerHTML = `<div class="fb ${ok ? '' : 'bad'} pop"><b>${ok ? `Ticket closed. ${Math.round(score * 100)}%` : 'Ticket escalated.'}</b> ${esc(msg)}<p style="margin:8px 0 0"><span class="tape">ROOT CAUSE</span> ${esc(sc.cause)}</p><p class="pill" style="margin:6px 0 0">Objective ${esc(sc.obj)} · ${st.acts} actions (par ${sc.par}) · ${st.hints} hint${st.hints === 1 ? '' : 's'} · ${st.fails} failed close${st.fails === 1 ? '' : 's'}</p></div>`;
      fin(score, ok && score >= .8 ? null : `${inc}: ${sc.cause.split('. ')[0]}.`);
    };
    $('#tr-c').onclick = () => {
      if (over) return; act();
      const u = userWorks(st);
      if (u.ok) { beep('ok'); print(`\n<span class="u">${esc(st.user)}:</span> The S: drive opens and the portal loads. Thanks!\n`); done(true, 'Verified with the user. Document the fix in the ticket.'); return; }
      st.fails++; beep('no'); $('#tr-u').textContent = `Failed closes: ${st.fails}`;
      print(`\n<span class="e">${esc(st.user)}: ${esc(complaint(st))}</span>\n`);
    };
    $('#tr-g').onclick = () => { if (over) return; if (!giveArm) { giveArm = true; $('#tr-g').textContent = 'Tap again to give up'; return; } beep('no'); done(false, 'No credit for this one. Read the cause, then try it again later.'); };
    tabs(); line(DEVS.pc.banner(st)); line(`Type help for commands. Gather facts, form a theory, test it, fix it, then have ${st.user} verify.`);
    inp.focus({preventScroll: true});
  };
}

const LV = [['gw', 'mask', 'dnspc', 'shut'], ['vlan', 'errdis', 'crc', 'duplex', 'shut'], ['dnssrv', 'scope', 'dup', 'acl', 'route']];
NET.reg({id: 'trouble', name: 'Troubleshooter', room: 'HQ, help desk', sheet: 'NC-07', obj: '5.1 5.2 5.3 5.5',
  blurb: 'A live ticket queue on a simulated network. Type real commands on the PC, the closet switch, the router and the DNS server, then fix it.',
  how: 'No multiple choice. Investigate with real commands (ipconfig, ping, nslookup, tracert, show interfaces, show ip route and more), make the fix, then ask the user to test. Hints, failed closes and wandering past 2x par cost points.',
  icon: `<svg viewBox="0 0 96 96"><rect x="10" y="16" width="76" height="54" rx="4" fill="#030812" stroke="#34d399" stroke-width="2"/><text x="18" y="38" font-family="Share Tech Mono" font-size="11" fill="#67e8f9">&gt;ping gw</text><text x="18" y="56" font-family="Share Tech Mono" font-size="11" fill="#f87171">timed out</text><path d="M30 80h36" stroke="#67e8f9" stroke-width="4"/></svg>`,
  levels: [['Desk-side', '3 PC tickets: addressing, DNS, a dead port'], ['Wiring closet', '3 switch and cable tickets'], ['Escalations', '3 server, DHCP, ACL and routing tickets. Timed 15 min.']],
  play(lvl, ctx) {
    const keys = pick(LV[lvl], 3);
    run(ctx, keys.map(k => ticket(k, lvl)), {time: lvl === 2 ? 900 : 0});
  }});
NET._trouble = {SC, baseState, newTicket, pcCmd, swCmd, rtrCmd, dnsCmd, userWorks, complaint, renew, resolve, reach};
})();
