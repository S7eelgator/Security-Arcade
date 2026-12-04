// Lockdown: attacks hit the topology; click where to defend and choose the control
(() => {
const {esc, one, shuffle, pick, run, rec, beep} = NET;
const DEV = {inet: ['Internet', 90, 190], fw: ['Edge firewall', 240, 190], web: ['Web server (DMZ)', 240, 60], core: ['Core switch', 420, 190], dhcp: ['DHCP server', 380, 60], dns: ['DNS server', 500, 60], acc: ['Access switch', 610, 190], ap: ['Wireless AP', 610, 315], pc: ['User PCs', 800, 190]};
const CTL = {ps: 'Port security (limit MACs per port)', snoop: 'DHCP snooping', dai: 'Dynamic ARP inspection', dot1x: '802.1X port-based NAC', bpdu: 'BPDU guard on edge ports', dtp: 'Disable DTP, unused native VLAN', acl: 'ACL: deny the port, allow only what is needed', rate: 'Rate limiting and DDoS protection', dnssec: 'DNSSEC', wips: 'Wireless IPS (rogue AP detection)', creds: 'Change default credentials', unused: 'Disable unused switch ports', url: 'URL and content filtering', train: 'Security awareness training', guest: 'Isolated guest network (separate VLAN and SSID)', ssh: 'Replace Telnet with SSH'};
const ATK = [
  {src: 'pc', dev: ['acc'], ctl: 'snoop', name: 'Rogue DHCP server', log: 'DHCP OFFER from 192.168.0.1 (unknown server) on Gi0/14\nClients receiving gateway 192.168.0.1 and DNS 192.168.0.1', why: 'DHCP snooping on the access switch trusts only the uplink for DHCP offers and drops offers from user ports.'},
  {src: 'pc', dev: ['acc'], ctl: 'dai', name: 'ARP poisoning (on-path)', log: 'Gateway 10.20.30.1 now maps to 00:0c:29:aa:bb:cc on three PCs\nGratuitous ARP storm from Gi0/9', why: 'Dynamic ARP inspection checks ARP replies against the DHCP snooping table and drops forged ones.'},
  {src: 'pc', dev: ['acc'], ctl: 'ps', name: 'MAC flooding', log: '%SW_MATM-4-MACFLAP / CAM table 8191 of 8192 entries used\n40,000 new MACs learned on Gi0/22 in 30 seconds', why: 'Port security caps how many MACs a port may learn, so the CAM table cannot overflow into flooding everything like a hub.'},
  {src: 'pc', dev: ['acc'], ctl: 'bpdu', name: 'Rogue switch claims STP root', log: '%SPANTREE-2-ROOTGUARD / Superior BPDU received on Gi0/5 (priority 0)\nTopology change notifications every few seconds', why: 'BPDU guard err-disables an edge port the moment a BPDU arrives, so a plugged-in switch cannot join or take over spanning tree.'},
  {src: 'pc', dev: ['acc', 'core'], ctl: 'dtp', name: 'VLAN hopping', log: 'DTP negotiation on Gi0/11: port became TRUNK\nDouble-tagged frames (outer VLAN 1, inner VLAN 50) seen', why: 'Hard-set access ports with "switchport nonegotiate", and use an unused native VLAN on trunks so double tagging goes nowhere.'},
  {src: 'pc', dev: ['acc'], ctl: 'dot1x', name: 'Unknown laptop on a meeting room jack', log: 'New MAC 8c:16:45:9a:00:12 on Gi0/31 (Conf Room B)\nDevice not in asset inventory', why: '802.1X makes the port authenticate the device against RADIUS before it gets network access.'},
  {src: 'acc', dev: ['acc'], ctl: 'unused', name: 'Live jacks in the lobby', log: 'Gi0/40 to Gi0/48 (lobby wall plates) are up in VLAN 1\nPhysical audit: lobby open to visitors', why: 'Shut down unused ports and park them in an unused VLAN. Easy and effective hardening.'},
  {src: 'ap', dev: ['ap'], ctl: 'wips', name: 'Evil twin access point', log: 'SSID "CorpWiFi" seen from unknown BSSID 7a:2f:11:00:9e:44\nStronger signal than our APs near the cafe', why: 'A wireless IPS spots rogue BSSIDs advertising our SSID and can alert or contain them. WPA3-Enterprise with certificate checks also helps.'},
  {src: 'ap', dev: ['ap'], ctl: 'creds', name: 'AP admin login brute-forced', log: 'Successful login "admin/admin" to AP-3 web UI from 10.20.30.77', why: 'Default usernames and passwords are published online. Change them on every device on day one.'},
  {src: 'ap', dev: ['ap'], ctl: 'guest', name: 'Guests on the corporate network', log: 'Visitor phones on VLAN 30 (staff) reaching file shares\nPSK shared on a whiteboard', why: 'Put guests on their own SSID and VLAN with internet-only access, often behind a captive portal.'},
  {src: 'inet', dev: ['fw'], ctl: 'rate', name: 'SYN flood against the web server', log: '1.2 million SYN/s to 203.0.113.80:443 from 40,000 sources\nWeb server half-open connections: 65,535', why: 'Rate limiting, SYN cookies and an upstream DDoS scrubbing service absorb a volumetric flood before it reaches the server.'},
  {src: 'inet', dev: ['fw'], ctl: 'acl', name: 'RDP exposed to the internet', log: 'Inbound TCP 3389 to 203.0.113.25 from 5,000 countries\n2,300 failed logins per minute', why: 'Block inbound 3389 at the edge. Remote admins should come in over a VPN or a jump host.'},
  {src: 'dns', dev: ['dns'], ctl: 'dnssec', name: 'DNS cache poisoning', log: 'portal.corp.example resolving to 45.33.x.x for some clients\nUnsolicited responses with matching transaction IDs', why: 'DNSSEC signs records so resolvers can verify they are genuine and reject forged answers.'},
  {src: 'pc', dev: ['pc'], ctl: 'train', name: 'Phishing campaign', log: '27 users clicked "Payroll update" link\n4 entered credentials on a look-alike page', why: 'People are the target. Awareness training (plus MFA) is the control that addresses this.'},
  {src: 'pc', dev: ['fw'], ctl: 'url', name: 'Malware downloads from risky sites', log: 'Proxy: 14 downloads of .exe from newly registered domains\nCategory: uncategorized / malicious', why: 'URL and content filtering at the edge blocks known-bad and risky categories.'},
  {src: 'core', dev: ['core', 'acc'], ctl: 'ssh', name: 'Switch passwords sniffed', log: 'Packet capture shows "login: netadmin / Password: ..." in cleartext on TCP 23', why: 'Telnet sends everything in plain text. Manage devices with SSH (TCP 22) instead.'},
];
function topo(src, fixed, sel) {
  const ln = (a, b) => `<path d="M${DEV[a][1]} ${DEV[a][2]}L${DEV[b][1]} ${DEV[b][2]}" stroke="#5b9bff" stroke-width="3"/>`;
  return `<svg viewBox="0 0 900 370" role="img" aria-label="Network topology. Click the device where you will apply a control." style="display:block;width:100%;height:auto">
  ${[['inet', 'fw'], ['fw', 'web'], ['fw', 'core'], ['core', 'dhcp'], ['core', 'dns'], ['core', 'acc'], ['acc', 'ap'], ['acc', 'pc']].map(([a, b]) => ln(a, b)).join('')}
  ${Object.entries(DEV).map(([k, [n, x, y]]) => `<g data-dev="${k}" tabindex="0" role="button" aria-label="${esc(n)}" style="cursor:pointer">${k === src ? `<circle cx="${x}" cy="${y}" r="44" fill="none" stroke="#ff6b6b" stroke-width="3"><animate attributeName="r" values="36;48;36" dur="1.4s" repeatCount="indefinite"/></circle>` : ''}
    <rect x="${x - 58}" y="${y - 26}" width="116" height="52" rx="6" fill="${sel === k ? '#1c5a8c' : '#082846'}" stroke="${sel === k ? '#ffd166' : '#dbe9ff'}" stroke-width="${sel === k ? 3 : 1.6}"/>
    <text x="${x}" y="${y + 4}" text-anchor="middle" font-family="Chakra Petch" font-weight="700" font-size="13" fill="#f3f8ff">${esc(n)}</text>
    ${fixed[k] ? `<g transform="translate(${x + 44},${y - 34})"><path d="M0 0l12 5v8c0 8-6 12-12 14-6-2-12-6-12-14V5z" fill="#46c06f" stroke="#fff"/><text y="16" text-anchor="middle" font-size="11" font-weight="700" fill="#1b1b1b">${fixed[k]}</text></g>` : ''}</g>`).join('')}</svg>`;
}
function incident(a, fixed) {
  return (el, fin) => {
    let dev = null, fired = false; const opts = shuffle([a.ctl, ...pick(Object.keys(CTL).filter(k => k !== a.ctl), 5)]);
    const draw = () => { el.querySelector('#ld-map').innerHTML = topo(a.src, fixed, dev); el.querySelectorAll('[data-dev]').forEach(g => { g.onclick = () => pickDev(g.dataset.dev); g.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); pickDev(g.dataset.dev); } }; }); };
    el.innerHTML = `<div class="row" style="gap:10px;align-items:flex-start"><span class="tape" style="background:#ff6b6b">ALERT</span><b style="font-family:var(--h);font-size:20px">${esc(a.name)}</b></div><div class="con" style="margin:8px 0">${esc(a.log)}</div>
    <div class="fig" id="ld-map"></div><p class="pill" id="ld-hint">1 · Click the device where you will apply the fix. The red ring is where the alert came from.</p><div id="ld-c"></div><div class="fbx"></div>`;
    const pickDev = k => { if (fired) return; dev = k; beep('tick'); draw(); el.querySelector('#ld-hint').textContent = `1 · Fix on: ${DEV[k][0]}. 2 · Choose the control.`;
      el.querySelector('#ld-c').innerHTML = `<div class="choices" style="grid-template-columns:repeat(auto-fill,minmax(240px,1fr))">${opts.map(c => `<button data-c="${c}">${esc(CTL[c])}</button>`).join('')}</div>`;
      el.querySelectorAll('[data-c]').forEach(b => b.onclick = () => { if (fired) return; fired = true; const c = b.dataset.c, okD = a.dev.includes(dev), okC = c === a.ctl, s = (okD ? .5 : 0) + (okC ? .5 : 0);
        el.querySelectorAll('[data-c]').forEach(x => { x.disabled = true; if (x.dataset.c === a.ctl) x.classList.add('ok'); }); if (!okC) b.classList.add('no');
        if (okC && okD) fixed[a.dev[0]] = (fixed[a.dev[0]] || 0) + 1; draw(); rec(a.ctl === 'train' || a.ctl === 'url' ? '4.3' : '4.2', okD && okC); beep(s === 1 ? 'ok' : 'no');
        el.querySelector('.fbx').innerHTML = `<div class="fb ${s === 1 ? '' : 'bad'} pop"><b>${s === 1 ? 'Contained.' : s ? 'Half right.' : 'Still exposed.'}</b> ${okD ? '' : `Apply it on the ${a.dev.map(d => DEV[d][0]).join(' or ')}. `}${esc(a.why)}</div>`;
        fin(s, `${a.name}: ${CTL[a.ctl]} on the ${DEV[a.dev[0]][0]}.`); }); };
    draw();
  };
}
NET.reg({id: 'lockdown', name: 'Lockdown', room: 'Data center, SOC', sheet: 'NC-08', obj: '4.1 4.2 4.3',
  blurb: 'Alerts are firing across the network. Click where to defend and pick the control that stops each attack.',
  how: 'Half credit for the right device, half for the right control. Shields stack up on the devices you harden.',
  icon: `<svg viewBox="0 0 96 96"><path d="M48 10l30 12v20c0 22-14 34-30 42-16-8-30-20-30-42V22z" fill="none" stroke="#dbe9ff" stroke-width="4"/><path d="M34 48l10 10 18-20" fill="none" stroke="#46c06f" stroke-width="6"/></svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x + w / 2},${y + 66})"><path d="M0 -26l20 8v13c0 15-9 22-20 27-11-5-20-12-20-27v-13z" fill="none" stroke="#46c06f" stroke-width="3"/><circle cx="-70" cy="0" r="6" fill="#ff6b6b"><animate attributeName="opacity" values="1;.2;1" dur="1.2s" repeatCount="indefinite"/></circle><circle cx="70" cy="-6" r="6" fill="#ff6b6b"><animate attributeName="opacity" values=".2;1;.2" dur="1.2s" repeatCount="indefinite"/></circle></g>`,
  levels: [['Quiet shift', '4 attacks'], ['Busy shift', '5 attacks'], ['Red alert', '6 attacks. Timed 5 min.']],
  play(lvl, ctx) { const fixed = {}, list = pick(ATK, 4 + lvl); run(ctx, list.map(a => incident(a, fixed)), {time: lvl === 2 ? 300 : 0}); },
});
})();
