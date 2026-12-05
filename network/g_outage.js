// Outage Night: a live NOC shift. Alarms stream in over a real-time clock; you triage, act, and live with the consequences.
(() => {
const {esc, rint, shuffle, beep, rec, FX, rgba, HEAD} = NET;
const MONO = px => `${px}px "Share Tech Mono",ui-monospace,monospace`;
const clock = m => { const t = (22 * 60 + Math.floor(m)) % 1440; return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`; };
const NODES = {
  inet: {x: 70, y: 150, label: 'INTERNET', decor: 1},
  branch: {x: 220, y: 46, label: 'branch-12'},
  wan: {x: 220, y: 150, label: 'rtr-edge'},
  dr: {x: 220, y: 254, label: 'DR / hot site'},
  fw: {x: 375, y: 150, label: 'fw1 · fw2'},
  phone: {x: 375, y: 254, label: 'help desk'},
  core: {x: 530, y: 150, label: 'core-sw'},
  srv: {x: 690, y: 70, label: 'servers'},
  san: {x: 860, y: 70, label: 'san1'},
  nms: {x: 690, y: 230, label: 'NMS · SIEM'},
  env: {x: 860, y: 150, label: 'CRAC · sensors'},
  power: {x: 860, y: 240, label: 'UPS · generator'}
};
const LINKS = [['inet', 'wan'], ['wan', 'branch'], ['wan', 'dr'], ['wan', 'fw'], ['fw', 'core'], ['phone', 'core'], ['core', 'srv'], ['srv', 'san'], ['core', 'nms'], ['nms', 'env'], ['nms', 'power'], ['core', 'env']];
const IDLE = {wan: 'WAN1 fiber 500 Mb · WAN2 LTE 20 Mb (backup) · BGP up', fw: 'HA pair, fw1 active · state sync green', core: 'core-sw1 + core-sw2 · HSRP · Po1 2x10G', srv: 'fs01, vm-app07, ERP cluster · all services up', san: 'san1 RAID 5 · 6 disks · healthy', nms: 'SNMP polling 214 devices · syslog collector · NetFlow', env: 'CRAC-1 and CRAC-2 running · inlet 22 °C · humidity 45%', power: 'Utility feed OK · UPS-A charged · generator on auto', dr: 'Hot site: replicated every 5 min · warm site on standby', phone: 'Help desk queue quiet', branch: 'branch-12 router up · 18 users'};
const NOISE = [[6, 'sw7', '%LINK-3-UPDOWN: Interface Gi0/{n}, changed state to up'], [5, 'ap-3f-{n}', 'Client roam: 7c:2a:{n}:… associated'], [6, 'fw1', 'Built TCP connection for outside:203.0.113.{n}/443'], [7, 'core-sw2', 'DEBUG: HSRP hello Vl30 from 10.20.30.2'], [5, 'nms', 'Poll cycle complete: 214/214 devices'], [6, 'dhcp', 'DHCPACK 10.20.30.{n} to a4:5e:{n}:…'], [5, 'sw3', '%SYS-5-CONFIG_I: Configured from console by backup-bot'], [6, 'vpn1', 'User {n}@corp connected (AnyConnect)'], [4, 'wlc1', 'AP ap-2f-{n}: channel changed 36 → 44 (DCA)'], [6, 'ntp', 'Clock synchronized to 10.20.1.5 stratum 2'], [5, 'srv-{n}', 'Windows Update check completed'], [7, 'rtr-edge1', 'DEBUG: BGP keepalive to 203.0.113.1']];
const SEVN = ['EMERG', 'ALERT', 'CRIT', 'ERR', 'WARN', 'NOTICE', 'INFO', 'DEBUG'];
const SEVC = ['#f87171', '#f87171', '#f87171', '#fb923c', '#facc15', '#a9bfdc', '#7d93b5', '#5b6f8f'];

// Incident definitions. Each is built per game with access to G (outage, log, data).
const DEFS = G => ({
  // ---------- Night 1 ----------
  lacp: {node: 'core', at: 12, obj: '3.2', title: 'Port-channel member down',
    lines: [[3, 'core-sw1', '%LINK-3-UPDOWN: Interface Te1/0/1, changed state to down'], [5, 'core-sw1', '%EC-5-UNBUNDLE: Te1/0/1 left the port-channel Po1'], [4, 'TRAP', 'linkDown ifIndex=10101 core-sw1 Te1/0/1']],
    meter: I => [['Po1 members up', '1 of 2', .5, 1], ['Load on surviving link', '46%', .46, 0]],
    acts: I => [
      ['Check Po1 is passing traffic on the surviving member', 2, () => { I.done = 1; return [true, 'Po1 is up on Te1/0/2 at 46%. Link aggregation absorbed the failure. Ticket opened to swap the optic in daylight.']; }],
      ['Reboot core-sw1 to clear the alarm', 3, () => { G.outage(10, 3, 'core-sw1 reloading'); return [false, 'The whole core reloaded: ten minutes of total outage, and the optic is still dead. Redundant-link alarms never justify a core reboot.']; }],
      ['Disable linkDown traps on Te1/0/1', 1, () => [false, 'The alarm is quiet but the link is still down. You just blinded your own monitoring.']]],
    lesson: 'With LACP, one dead member is a capacity warning, not an outage: verify the bundle, fix the optic in daylight.'},
  fwha: {node: 'fw', at: 70, obj: '3.3', title: 'Firewall HA peer lost',
    lines: [[2, 'fw1', '%HA-2-PEER: HA peer unreachable, heartbeat lost on ha0'], [6, 'sw7', '%LINK-3-UPDOWN: Interface Gi0/3, changed state to up']],
    init: I => { I.checked = 0; },
    meter: I => [['HA roles', I.checked ? 'fw2 ACTIVE · fw1 STANDBY' : 'unknown, check it', I.checked ? 1 : .2, !I.checked], ['Redundancy', 'NONE until the heartbeat is back', .1, 1]],
    acts: I => [
      ['Check HA state on both firewalls', 2, () => { I.checked = 1; return [null, 'fw2 took over as active and traffic is fine. fw1 lost its heartbeat link ha0, so you have no failover left.']; }, () => !I.checked],
      ['Replace the HA heartbeat cable and resync', 5, () => { I.done = 1; return [true, 'Heartbeat restored, state sync green. The pair is redundant again.']; }],
      ['Force failover back to fw1 right now', 2, () => { G.outage(6, 2, 'sessions dropped'); return [false, 'fw1 had no synced state. Every session dropped for six minutes, and the pair still has no heartbeat.']; }]],
    lesson: 'An HA alarm means you lost redundancy, not service. Check which unit is active, then repair the heartbeat. Never fail over blind.'},
  power: {node: 'power', at: 150, obj: '3.3', title: 'Utility power lost',
    lines: [[1, 'UPS-A', 'On battery: utility input lost. Runtime 12 min'], [5, 'facilities', 'Storm: power out across the block'], [1, 'ATS-1', 'Generator start FAILED (crank timeout). Load still on UPS', 1.5]],
    init: I => { I.bat = 12; I.shed = 0; I.black = 0; },
    tick: (I, dt) => { if (I.done) return; I.bat -= dt * (I.shed ? .5 : 1); if (I.bat <= 0 && !I.black) { I.black = 1; G.log(0, 'UPS-A', 'Battery exhausted. Output OFF. Data center is dark'); G.boom('power'); } },
    burn: I => I.black && !I.done ? 4 : 0, data: I => I.black && !I.done ? 3 : 0,
    meter: I => [['UPS runtime left', `${Math.max(0, I.bat).toFixed(1)} min${I.shed ? ' (load shed)' : ''}`, Math.max(0, I.bat) / 12, I.bat < 5], ['Generator', I.done ? 'RUNNING · on ATS' : 'OFF · auto-start failed', I.done ? 1 : 0, !I.done]],
    acts: I => [
      ['Start the generator by hand and transfer the ATS', 4, () => { I.done = 1; if (I.black) { G.outage(20, 2, 'servers rebooting'); I.bad++; return [false, 'Power is back, but the data center already went dark: 20 more minutes while everything boots, plus lost writes.']; } return [true, 'Generator running, load transferred. The UPS did its job: bridge the gap until the generator takes over.']; }],
      ['Shed non-essential load (lab and dev racks)', 2, () => { I.shed = 1; return [null, 'Lab and dev racks off. Battery drain halved, which buys time.']; }, () => !I.shed],
      ['Wait for the utility to restore power', 5, () => [false, 'The utility has no estimate. Five minutes of battery gone for nothing.']],
      ['Gracefully shut down the whole data center', 3, () => { I.done = 1; G.outage(45, 3, 'planned shutdown'); return [false, 'Clean, but you turned a 12-minute bridge into a 45-minute outage. The generator exists exactly for this.']; }]],
    lesson: 'A UPS bridges minutes; the generator covers hours. If the auto-start fails, start it by hand and shed load to stretch the battery.'},
  snmp: {node: 'nms', at: 240, obj: '3.2', title: 'SNMP walk with "public"',
    lines: [[2, 'ids1', 'ALERT SNMP GetBulk walk from 10.66.0.9 with community "public"'], [5, 'nms', '10.66.0.9 is not a registered poller']],
    init: I => { I.oids = 0; I.blk = 0; },
    tick: (I, dt) => { if (!I.done && !I.blk) I.oids += dt * 900; },
    burn: I => !I.done && !I.blk ? .5 : 0,
    meter: I => [['OIDs leaked', Math.round(I.oids).toLocaleString(), Math.min(1, I.oids / 40000), !I.blk], ['SNMP', 'v2c · community "public" · cleartext', .2, 1]],
    acts: I => [
      ['Move devices to SNMPv3 authPriv and delete "public"', 6, () => { I.done = 1; return [true, 'SNMPv3 with authentication and encryption. No more cleartext community strings to sniff or guess.']; }],
      ['Change the community string to "private"', 2, () => [false, 'Still v2c in cleartext, and "private" is the second string every scanner tries.']],
      ['Block 10.66.0.9 on the management ACL', 1, () => { I.blk = 1; return [null, 'The walk stopped. Everyone else can still sniff v2c, so finish the real fix.']; }, () => !I.blk],
      ['Turn off syslog to cut the noise', 1, () => [false, 'You removed your own evidence trail. The walk continues.']]],
    lesson: 'SNMPv1/v2c send community strings in cleartext. SNMPv3 adds users, authentication and encryption (authPriv).'},
  wanq: {node: 'wan', at: 300, obj: '3.2', title: 'WAN saturated, calls breaking up',
    lines: [[4, 'netflow', 'WAN1 98% for 30 min. Top talker 10.20.5.14 → offsite-backup:443 (88%)'], [3, 'voice-gw', 'MOS 2.9 on 14 calls · jitter 48 ms · 24-hour call center']],
    init: I => { I.lte = 0; },
    burn: I => I.done ? 0 : I.lte ? 2.4 : 1.2,
    meter: I => [['WAN1 utilization', I.lte ? '12% (traffic moved)' : '98%', I.lte ? .12 : .98, !I.lte], ['Voice MOS', I.lte ? '2.1' : '2.9', I.lte ? .3 : .45, 1], ['WAN2 LTE 20 Mb', I.lte ? '100% · saturated' : 'idle', I.lte ? 1 : 0, I.lte]],
    acts: I => [
      ['Apply QoS: voice in the EF priority queue, shape backup to 30%', 4, () => { I.done = 1; return [true, 'MOS back to 4.3. The backup still finishes, just slower. Flow data found the talker, QoS fixed the priority.']; }],
      ['Kill the offsite backup job', 1, () => { I.done = 1; G.data(120); return [false, 'Calls recover, but tonight\'s offsite copy is gone. Your recovery point is now yesterday.']; }],
      ['Move all traffic to WAN2 (LTE)', 2, () => { I.lte = 1; return [false, 'WAN2 is a 20 Mb backup. Now everything is congested, not just voice.']; }, () => !I.lte],
      ['Move traffic back to WAN1', 1, () => { I.lte = 0; return [null, 'Back on WAN1. Still congested by the backup.']; }, () => I.lte]],
    lesson: 'Use NetFlow to find the top talker, then QoS: prioritize voice (DSCP EF) and shape bulk transfers instead of killing them.'},
  crac: {node: 'env', at: 355, obj: '3.2', title: 'Cooling failure',
    lines: [[2, 'CRAC-2', 'Compressor fault. Unit stopped'], [4, 'sensor', 'rack-12 inlet 27.4 °C (threshold 27 °C) · humidity 18%']],
    init: I => { I.temp = 26; I.eta = -1; I.shed = 0; I.hot = 0; },
    tick: (I, dt) => { if (I.done) return; if (I.eta > 0) { I.eta -= dt; if (I.eta <= 0) { I.done = 1; G.log(5, 'hvac', 'CRAC-2 repaired. Inlet temperature falling'); if (!I.hot) G.win(I); } } I.temp += dt * (I.shed ? .13 : .27); if (I.temp >= 38 && !I.hot) { I.hot = 1; I.bad++; G.log(1, 'esx-04', 'THERMAL SHUTDOWN: CPU over temperature'); G.boom('env'); } },
    burn: I => I.hot && !I.done ? 3 : 0,
    meter: I => [['Rack inlet', `${I.temp.toFixed(1)} °C · shutdown at 38`, Math.min(1, (I.temp - 20) / 18), I.temp > 32], ['HVAC technician', I.eta > 0 ? `arrives in ${Math.ceil(I.eta)} min` : I.done ? 'on site, fixed' : 'not called', I.eta > 0 ? 1 - I.eta / 35 : I.done ? 1 : 0, I.eta < 0 && !I.done]],
    acts: I => [
      ['Call the HVAC on-call technician', 2, () => { I.eta = 35; return [null, 'HVAC is on the way, ETA 35 minutes. Will the room hold that long?']; }, () => I.eta < 0],
      ['Shut down non-essential servers to cut heat', 2, () => { I.shed = 1; return [null, 'Heat load down. Temperature rise roughly halved.']; }, () => !I.shed],
      ['Prop the data hall doors open', 1, () => [false, 'That breaks hot/cold aisle containment and mixes hot exhaust back in. No help.']],
      ['Raise the alarm threshold to 35 °C', 1, () => [false, 'The alarm stops. The room keeps heating.']]],
    lesson: 'Environmental monitoring buys you time: call repair at once, cut heat load, and protect the critical systems.'},
  // ---------- Night 2 ----------
  ransom: {node: 'srv', at: 15, obj: '3.3', title: 'Ransomware on fs01',
    lines: [[1, 'edr', 'fs01: mass rename to *.lockd (2,600 files/min). Probable ransomware'], [3, 'fs01', 'SMB write IO 40x baseline · 312 sessions']],
    init: I => { I.files = 0; I.iso = 0; I.pick = 0; I.sel = {}; },
    tick: (I, dt) => { if (!I.iso) I.files += dt * 2600; },
    burn: I => I.done ? 0 : 1, data: I => I.iso ? 0 : 1,
    meter: I => [['Files encrypted', Math.round(I.files).toLocaleString(), Math.min(1, I.files / 120000), !I.iso], ['fs01', I.iso ? 'ISOLATED' : 'ONLINE · spreading', I.iso ? 1 : 0, !I.iso], ['Backups', 'Sun full · Mon, Tue, Wed incremental · today is Thu', 1, 0]],
    acts: I => [
      ['Isolate fs01 from the network (EDR quarantine)', 1, () => { I.iso = 1; return [null, `Isolated. Encryption stopped at ${Math.round(I.files).toLocaleString()} files.`]; }, () => !I.iso],
      ['Restore fs01 from backup…', 0, () => { if (!I.iso) return [false, 'Restoring onto a host that is still encrypting just feeds it more files. Isolate first.']; I.pick = 1; return null; }, () => !I.pick],
      ['Pay the ransom', 1, () => [false, 'No guarantee of a key, it funds the attacker, and it ignores the backups you already have.']],
      ['Reboot fs01', 2, () => [false, 'The malware starts again on boot. Encryption continues.']]],
    lesson: 'Contain first (isolate), then restore. Incrementals need the last full plus every incremental since, in order.'},
  patch: {node: 'srv', at: 120, obj: '3.3', title: 'Patch broke the ERP app server',
    lines: [[2, 'vm-app07', 'Service ERPApp failed to start after patch KB50311 (error 1067)'], [6, 'vcenter', 'Snapshot "pre-patch" of vm-app07 taken 23:55']],
    burn: I => I.done ? 0 : 1.2,
    meter: I => [['ERP app', 'DOWN', 0, 1], ['Snapshot', '"pre-patch" 23:55', 1, 0]],
    acts: I => [
      ['Revert vm-app07 to the "pre-patch" snapshot', 2, () => { I.done = 1; return [true, 'Reverted in seconds. Service is back; the patch goes back to testing.']; }],
      ['Restore last Sunday\'s full backup', 30, () => { I.done = 1; G.data(90); return [false, 'It works, after 30 minutes, and you lost four days of changes the snapshot still had.']; }],
      ['Rebuild the server from scratch', 60, () => { I.done = 1; return [false, 'An hour of downtime for a problem a snapshot revert fixes in seconds.']; }],
      ['Leave it down until the morning shift', 5, () => [false, 'The ERP stays down all night.']]],
    lesson: 'Take a snapshot before a change, and revert to it when the change fails. Snapshots are for rollback, backups are for recovery.'},
  cfg: {node: 'wan', at: 185, obj: '3.1', title: 'Edge router config wiped',
    lines: [[5, 'rtr-edge2', '%SYS-5-CONFIG_I: Configured from vty0 by tmp-admin'], [3, 'rtr-edge2', '%BGP-3-NOTIFICATION: neighbor 203.0.113.1 down'], [4, 'nms', 'rtr-edge2 config is 38 lines (baseline 412)']],
    init: I => { I.acct = 0; },
    burn: I => I.done ? 0 : .8,
    meter: I => [['rtr-edge2 config', '38 of 412 lines', .09, 1], ['Internet paths', '1 of 2 (no redundancy)', .5, 1], ['tmp-admin account', I.acct ? 'disabled' : 'ACTIVE', I.acct ? 1 : 0, !I.acct]],
    acts: I => [
      ['Restore the golden config from config backup and diff it', 5, () => { I.done = 1; return [true, `Baseline restored and BGP is up. The diff shows exactly what tmp-admin removed.${I.acct ? '' : ' (Next time also lock that account.)'}`]; }],
      ['Disable the tmp-admin account', 1, () => { I.acct = 1; return [null, 'Account disabled. Now put the configuration back.']; }, () => !I.acct],
      ['Reload the router', 6, () => { G.outage(6, 1, 'rtr-edge2 reloading'); return [false, 'tmp-admin also saved to startup-config. It reloaded into the same broken config.']; }],
      ['Retype the config from memory', 25, () => { I.done = 1; return [false, '25 minutes later BGP is up, but three ACL lines and the SNMP config are missing.']; }]],
    lesson: 'Configuration management means baselines and automatic backups: restore the golden config, then diff to see what changed.'},
  raid: {node: 'san', at: 240, obj: '3.3', title: 'SAN disk failure',
    lines: [[3, 'san1', 'Disk 4 FAILED. RAID 5 array DEGRADED'], [5, 'san1', 'No hot spare assigned']],
    init: I => { I.lost = 0; },
    tick: (I, dt) => { if (!I.done && !I.lost && I.t > 70) { I.lost = 1; I.bad++; G.log(0, 'san1', 'Disk 2 FAILED. RAID 5 array OFFLINE (2 disks lost)'); G.boom('san'); } },
    burn: I => I.lost && !I.done ? 3 : 0, data: I => I.lost && !I.done ? 2 : 0,
    meter: I => [['Array', I.lost ? 'OFFLINE · 2 disks lost' : 'DEGRADED · no redundancy left', I.lost ? 0 : .5, 1], ['Second failure risk', I.lost ? 'happened' : `${Math.min(99, Math.round(I.t * 1.2))}% and climbing`, Math.min(1, I.t / 70), 1]],
    acts: I => I.lost ? [
      ['Restore the volumes from backup', 60, () => { I.done = 1; return [false, 'Restored after an hour, minus everything written since last night.']; }]] : [
      ['Hot-swap disk 4 and start the rebuild', 8, () => { I.done = 1; return [true, 'Rebuild running, array redundant again by morning. Add a hot spare and the next one rebuilds itself.']; }],
      ['Reboot the SAN to clear the fault', 3, () => { G.outage(15, 3, 'SAN rebooting'); return [false, 'Every VM lost its storage for 15 minutes and disk 4 is still dead.']; }],
      ['Leave it: RAID is our backup anyway', 1, () => [false, 'RAID is redundancy, not backup. One more failure and the array is gone.']]],
    lesson: 'RAID 5 survives one disk failure. Replace the disk fast, keep a hot spare, and remember that RAID is not a backup.'},
  flood: {node: 'dr', at: 300, obj: '3.3', title: 'Flooding at the primary DC',
    lines: [[1, 'bms', 'Water detected in primary DC basement: 2 cm and rising'], [4, 'bcp', 'ERP: RTO 60 min · RPO 15 min. Hot site replicated every 5 min']],
    init: I => { I.w = 2; I.down = 0; I.warm = 0; },
    tick: (I, dt) => { if (I.done) return; I.w += dt * .3; if (I.w >= 15 && !I.down) { I.down = 1; G.log(0, 'bms', 'Switchgear tripped: primary DC power lost'); G.boom('dr'); } if (I.warm) { I.warm -= dt; if (I.warm <= 0) { I.done = 1; G.log(5, 'dr', 'Warm site online, data loaded'); } } },
    burn: I => I.down && !I.done ? 5 : 0, data: I => I.down && !I.done ? 1 : 0,
    meter: I => [['Basement water', `${I.w.toFixed(1)} cm · switchgear trips at 15`, Math.min(1, I.w / 15), I.w > 9], ['Primary DC', I.down ? 'DOWN' : 'running', I.down ? 0 : 1, I.down], ['ERP RTO', '60 min', 1, 0]],
    acts: I => I.warm ? [] : [
      ['Fail the ERP over to the hot site', 10, () => { I.done = 1; if (I.down) I.bad++; return [!I.down, I.down ? 'Running at the hot site, but only after the primary went dark. Declare earlier next time.' : 'Running from the hot site within minutes and inside the RPO. That is what a hot site is for.']; }],
      ['Fail over to the warm site (data load takes hours)', 5, () => { I.warm = 180; return [false, 'The warm site has hardware but needs data loaded: hours, not minutes. The RTO is blown.']; }],
      ['Fail over to the cold site', 5, () => [false, 'A cold site is power and space only. Weeks, not minutes.']],
      ['Wait and watch the water level', 5, () => [false, 'The water keeps rising.']]],
    lesson: 'Hot site: minutes. Warm site: hours to days. Cold site: weeks. Match the site to the RTO and declare the disaster early.'},
  offsite: {node: 'nms', at: 395, obj: '3.3', title: 'Backups all in one room',
    lines: [[4, 'backup', 'Audit: every backup copy is on nas1, in the same room as the servers'], [5, 'backup', 'Tonight\'s flood came within 3 m of nas1']],
    meter: I => [['Backup copies', '1 location', .33, 1]],
    acts: I => [
      ['Add an offsite / cloud copy (3-2-1 rule)', 5, () => { I.done = 1; return [true, 'Three copies, two media, one offsite. A flood or fire can no longer take both production and backups.']; }],
      ['Rebuild nas1 as RAID 10', 3, () => [false, 'Still one room. RAID does not protect against flood, fire or theft.']],
      ['Run the backup twice a night', 2, () => [false, 'Two copies in the same room still drown together.']]],
    lesson: '3-2-1 backups: three copies, on two kinds of media, with one offsite.'},
  // ---------- Night 3 ----------
  change: {node: 'core', at: 25, obj: '3.1', title: 'CHG-4471: core-sw2 firmware',
    lines: [[5, 'change', 'CHG-4471 window open: firmware upgrade on core-sw2 (CAB approved, rollback plan attached)']],
    init: I => { I.bk = 0; I.dr = 0; I.up = 0; },
    meter: I => [['Config backup', I.bk ? 'saved' : 'not taken', I.bk ? 1 : 0, !I.bk], ['Traffic on sw2', I.dr ? 'drained to sw1' : 'ACTIVE gateway for 6 VLANs', I.dr ? 1 : 0, !I.dr], ['Firmware', I.up ? '17.9.4 (new)' : '17.6.1', I.up ? 1 : 0, 0]],
    acts: I => [
      ['Back up the core-sw2 running config', 2, () => { I.bk = 1; return [null, 'Config saved to the config server.']; }, () => !I.bk && !I.up],
      ['Make core-sw1 HSRP active and drain sw2', 2, () => { I.dr = 1; return [null, 'sw1 is active for every VLAN. sw2 carries nothing.']; }, () => !I.dr && !I.up],
      ['Upgrade core-sw2 firmware and reload', 10, () => { I.up = 1; const m = []; if (!I.dr) { G.outage(8, 2, 'sw2 reloading while active'); I.bad++; m.push('sw2 was still the active gateway for six VLANs: eight minutes of outage'); } if (!I.bk) { G.outage(25, 1, 'rebuilding sw2 config'); I.bad++; m.push('the upgrade reset the config and there was no backup: 25 minutes rebuilding'); } return [m.length ? false : null, m.length ? 'Upgraded, but ' + m.join(', and ') + '.' : 'Upgrade done with zero impact. Now close out the change.']; }, () => !I.up],
      ['Upgrade core-sw1 too while you are in there', 10, () => [false, 'Not on the change record. Scope creep is how change windows turn into outages.'], () => !I.up],
      ['Verify, document results and close CHG-4471', 1, () => { I.done = 1; return [I.bad ? null : true, 'Change documented and closed.']; }, () => I.up]],
    lesson: 'Change management: back up first, drain traffic, follow the approved scope and rollback plan, then document and close.'},
  vp: {node: 'phone', at: 95, obj: '3.1', title: 'VP demands an emergency rule',
    lines: [[3, 'helpdesk', 'VP of Sales on line 2: "Open RDP to my office PC from the Internet. Now. No ticket."']],
    init: I => { I.open = 0; },
    tick: (I, dt) => { if (I.open && !I.hit && I.t > 40) { I.hit = 1; G.log(1, 'ids1', 'RDP brute force against 10.20.30.77:3389 from 400 IPs'); } },
    burn: I => I.hit ? .6 : 0,
    meter: I => [['Request', 'firewall rule, no change ticket', .2, 1]],
    acts: I => I.open ? [['Remove the RDP rule and offer the VPN instead', 2, () => { I.done = 1; I.hit = 0; return [null, 'Rule removed. The VP uses the VPN like everyone else.']; }]] : [
      ['Decline: offer the VPN, log an emergency change for the CAB', 2, () => { I.done = 1; return [true, 'He gets in over the VPN in five minutes. If he still needs the rule, the emergency change process decides.']; }],
      ['Open TCP 3389 from the Internet to his PC', 2, () => { I.open = 1; I.t = 0; return [false, 'Done. Exposed RDP gets found by scanners within the hour.']; }],
      ['Put him on hold and ignore it', 1, () => [false, 'He calls your manager. Say no with an alternative, do not stonewall.']]],
    lesson: 'Even urgent requests go through change control. Offer a secure alternative (VPN) and use the emergency change process.'},
  oob: {node: 'branch', at: 180, obj: '3.5', title: 'Branch locked out by an ACL',
    lines: [[2, 'nms', 'branch-12 rtr unreachable (ICMP, SSH, SNMP)'], [5, 'change', 'CHG-4480: ACL pushed to branch-12 at {t} by netops']],
    burn: I => I.done ? 0 : 1,
    meter: I => [['branch-12', 'OFFLINE · 18 users', 0, 1], ['In-band SSH', 'blocked by the new ACL', 0, 1], ['OOB console', 'cellular modem on console port', 1, 0]],
    acts: I => [
      ['Use the out-of-band console (cellular) and roll back the ACL', 5, () => { I.done = 1; return [true, 'In over the OOB modem, ACL rolled back, branch online. That is why OOB exists.']; }],
      ['Drive to the branch (2 hours)', 120, () => { I.done = 1; return [false, 'Fixed at 4 a.m. after two hours of outage. The OOB console was already there.']; }],
      ['Reload it from the NMS', 1, () => [false, 'The NMS cannot reach it either. In-band is dead.']],
      ['Wait for it to come back', 10, () => [false, 'Nobody scheduled a "reload in" rollback. It stays down.']]],
    lesson: 'Out-of-band management (console server, cellular modem) reaches a device when the in-band network cannot.'},
  vpn: {node: 'fw', at: 250, obj: '3.5', title: 'VPN concentrator overloaded',
    lines: [[3, 'vpn1', 'CPU 97% · 1,820 tunnels · new sessions failing'], [4, 'netflow', '71% of VPN traffic is Microsoft 365 and Zoom hairpinning through HQ']],
    burn: I => I.done ? 0 : 1,
    meter: I => [['vpn1 CPU', '97%', .97, 1], ['Tunnel mode', 'full tunnel for everyone', .3, 1]],
    acts: I => [
      ['Enable split tunnel for trusted SaaS', 4, () => { I.done = 1; return [true, 'SaaS goes direct, only corporate traffic tunnels. CPU drops to 40%.']; }],
      ['Reboot the VPN concentrator', 3, () => { G.outage(10, 2, 'vpn1 rebooting'); return [false, '1,820 users dropped, and they all reconnect into the same overload.']; }],
      ['Move everyone to clientless (browser) VPN', 5, () => [false, 'Clientless only covers web apps. Half the users lose their tools.']],
      ['Block Zoom at the firewall', 1, () => [false, 'Now the sales team cannot hold meetings.']]],
    lesson: 'Split tunnel sends trusted Internet traffic direct and only corporate traffic through the VPN. Full tunnel sends everything through HQ.'},
  mgmt: {node: 'core', at: 320, obj: '3.5', title: 'Brute force on switch management',
    lines: [[2, 'ids1', 'SSH brute force against core-sw1 vty from 172.31.99.0/24 (guest Wi-Fi)'], [4, 'core-sw1', '%SEC_LOGIN-4-LOGIN_FAILED x380 in 10 min']],
    burn: I => I.done ? 0 : .5,
    meter: I => [['Failed logins', '380 / 10 min', .8, 1], ['Management access', 'any VLAN can reach vty', .2, 1]],
    acts: I => [
      ['Allow vty only from the jump box on the management VLAN', 4, () => { I.done = 1; return [true, 'access-class on the vty lines: only the jump box can even try to log in.']; }],
      ['Change the admin password', 1, () => [false, 'Good hygiene, but the guest network can still hammer the switch.']],
      ['Switch the vty lines to Telnet', 1, () => [false, 'Now credentials cross the network in cleartext. Worse.']],
      ['Shut down the guest Wi-Fi', 2, () => { G.outage(5, .5, 'guest Wi-Fi off'); return [false, 'Visitors lose Wi-Fi and management is still open to every other VLAN.']; }]],
    lesson: 'Limit device management to a management VLAN and a jump box (bastion host), and use SSH, never Telnet.'}
});
const NIGHTS = [
  {name: 'Storm night', note: 'Monitoring, power and the environment', nodes: ['wan', 'fw', 'core', 'srv', 'nms', 'env', 'power'], inc: ['lacp', 'fwha', 'power', 'snmp', 'wanq', 'crac']},
  {name: 'Ransomware night', note: 'Backups, snapshots, RAID and DR sites', nodes: ['wan', 'fw', 'core', 'srv', 'san', 'nms', 'dr'], inc: ['ransom', 'patch', 'cfg', 'raid', 'flood', 'offsite']},
  {name: 'Change window night', note: 'Change control, HA and remote access', nodes: ['branch', 'wan', 'fw', 'core', 'srv', 'phone', 'nms'], inc: ['change', 'vp', 'oob', 'vpn', 'mgmt']}
];
const RESTORE = [['full', 'Sun 23:00 FULL'], ['mon', 'Mon 23:00 incremental'], ['tue', 'Tue 23:00 incremental'], ['wed', 'Wed 23:00 incremental'], ['snap', 'Thu 22:30 snapshot (after the attack began)']];

function game(lvl, ctx) {
  const host = ctx.host, night = NIGHTS[lvl], rate = ctx.relaxed ? 1.2 : 2;
  host.innerHTML = `<div class="hud" id="on-h"></div>
  <div id="on-wrap" style="position:relative;margin-top:8px"><canvas id="on-cv" style="display:block;width:100%;background:#02040c;border:1px solid var(--edge);box-shadow:0 0 40px #22d3ee22" aria-label="Network map. Devices with alarms pulse red."></canvas>
  <div id="on-cover" style="position:absolute;inset:0;display:grid;place-items:center;background:radial-gradient(ellipse at center,#030710cc,#030710f2);padding:16px;overflow:auto"></div></div>
  <div class="row" id="on-dv" style="margin:8px 0;gap:6px" aria-label="Devices"></div>
  <div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(320px,1fr));gap:12px;align-items:start">
    <div class="sheet" style="padding:12px 14px;margin:0" id="on-p" aria-live="polite"></div>
    <div><div class="row" style="justify-content:space-between"><span class="pill">EVENT FEED · syslog / SNMP traps</span><label class="pill" style="cursor:pointer"><input type="checkbox" id="on-f"> severity 0–4 only</label></div><div class="con" id="on-o" style="height:330px;max-height:330px;margin-top:4px;font-size:13px;line-height:1.45"></div></div>
  </div>
  <p class="mute" style="font-size:14px;text-align:center">The clock is live. Pick a device on the map or the buttons, read its alarms, then act. You can only do one thing at a time.</p>`;
  const $h = q => host.querySelector(q);
  const cv = $h('#on-cv'), c = cv.getContext('2d'), out = $h('#on-o');
  const W = 960, H = 300, dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = W * dpr; cv.height = H * dpr; cv.style.aspectRatio = `${W}/${H}`;
  if ($h('#on-wrap').clientWidth < 620) Object.assign($h('#on-cover').style, {position: 'fixed', zIndex: 60});
  let now = 0, sla = 100, dataLost = 0, sel = null, busy = null, running = false, paused = false, over = false, ff = false, raf = 0, last = 0, t = 0, noiseT = 1, toast = null, sevOnly = false, panelSig = '';
  const outs = [], pending = [], booms = {};
  const G = {
    outage: (mins, r, why) => { outs.push({left: mins, r, why}); G.log(2, 'nms', `Service impact: ${why}`); ctx.shake(); FX.shake(10); },
    log: (sev, src, msg) => { const line = document.createElement('div'); line.dataset.s = sev; line.style.color = SEVC[sev]; if (sev > 4 && sevOnly) line.hidden = true; line.textContent = `${clock(now)} <${sev}> ${src.padEnd(10)} ${msg}`; if (sev <= 2) line.style.fontWeight = '700'; out.appendChild(line); while (out.children.length > 160) out.firstChild.remove(); out.scrollTop = out.scrollHeight; },
    data: m => { dataLost += m; },
    boom: n => { booms[n] = 1.5; const p = NODES[n]; FX.explode(p.x, p.y, '#f87171', 1.2); FX.flash('#f87171', .3); FX.shake(14); beep('no'); },
    win: I => { I.good = 1; }
  };
  const D = DEFS(G);
  const incs = night.inc.map(k => { const d = D[k]; const I = Object.assign({k, t: 0, bad: 0, done: 0, on: 0, good: 0}, d); I.at = Math.max(4, d.at + rint(-10, 10)); return I; });
  incs.forEach(I => I.init && I.init(I));
  const active = () => incs.filter(I => I.on && !I.done);
  const nodeInc = n => incs.filter(I => I.on && I.node === n && (!I.done || now - I.doneAt < 6));
  const nodeState = n => { const a = incs.filter(I => I.on && !I.done && I.node === n); if (!a.length) return 'ok'; return a.some(I => (I.burn && I.burn(I) > 0) || (I.meter(I).some(m => m[3]))) ? 'bad' : 'warn'; };
  const hud = () => { const h = $h('#on-h'); if (!h.firstChild) { h.innerHTML = `<span id="on-hs"></span><span class="row" style="gap:6px"><button id="on-ff" style="min-height:30px;padding:2px 10px"></button><button id="on-pz" style="min-height:30px;padding:2px 10px">Pause</button></span>`; $h('#on-ff').onclick = () => { ff = !ff; hud(); }; $h('#on-pz').onclick = togglePause; }
    $h('#on-ff').textContent = ff ? 'Normal speed' : 'Fast forward ⏩';
    $h('#on-hs').innerHTML = `<span>CLOCK <b style="font-family:var(--head)">${clock(now)}</b> / 06:00</span> &nbsp; <span>SLA budget <b style="color:${sla > 50 ? 'var(--good)' : sla > 25 ? 'var(--gold)' : 'var(--bad)'}">${Math.max(0, sla).toFixed(0)}%</b></span> &nbsp; <span>Data lost <b style="color:${dataLost ? 'var(--bad)' : '#fff'}">${Math.round(dataLost)} min</b></span> &nbsp; <span>Open alarms <b>${active().length}</b></span> &nbsp; <span>${busy ? `Working: <b class="gold">${esc(busy.label)}</b> ${Math.ceil(busy.left)} min` : 'Engineer <b style="color:var(--good)">free</b>'}</span>`; };
  let devSig = '';
  const devs = () => { const sg = sel + night.nodes.map(nodeState).join(); if (sg === devSig) return; devSig = sg; $h('#on-dv').innerHTML = night.nodes.map(n => { const s = nodeState(n); return `<button data-n="${n}" class="${sel === n ? 'sel' : ''}" style="min-height:32px;padding:3px 12px"><span style="color:${s === 'ok' ? 'var(--good)' : s === 'warn' ? 'var(--gold)' : 'var(--bad)'}">●</span> ${esc(NODES[n].label)}</button>`; }).join(''); $h('#on-dv').querySelectorAll('[data-n]').forEach(b => b.onclick = () => select(b.dataset.n)); };
  const select = n => { sel = n; panelSig = ''; beep('tick'); devs(); panel(); };
  const start = (I, a) => {
    if (busy || over) return;
    const [label, mins, fn] = a;
    if (!mins) { const r = fn(); if (r) result(I, label, r); panelSig = ''; panel(); return; }
    busy = {label, left: mins, total: mins, I, fn}; beep('type'); G.log(6, 'you', `Started: ${label} (${mins} min)`); panelSig = ''; panel(); hud();
  };
  const result = (I, label, [ok, msg]) => {
    if (ok === false) { I.bad++; beep('no'); ctx.shake(); }
    else if (ok === true) { I.good = 1; beep('ok'); const p = NODES[I.node]; FX.burst(p.x, p.y, '#34d399', 26, 1); FX.ring(p.x, p.y, '#34d399', 70); }
    else beep('tick');
    if (I.done && !I.doneAt) I.doneAt = now;
    G.log(ok === false ? 3 : 5, 'you', `${label}: ${msg}`);
    toast = {txt: (ok === false ? '✗ ' : ok === true ? '✓ ' : '• ') + msg, col: ok === false ? '#f87171' : ok === true ? '#34d399' : '#67e8f9', life: 6};
  };
  const panel = () => {
    const p = $h('#on-p'); if (!p) return;
    if (!sel) { if (panelSig !== 'none') { panelSig = 'none'; p.innerHTML = `<span class="tape">NO DEVICE SELECTED</span><p class="mute" style="margin:8px 0 0">Watch the feed and the map. When something turns red or gold, select it to see its alarms and your options.</p>`; } return; }
    const list = nodeInc(sel);
    const acts = list.filter(I => !I.done).flatMap(I => I.pick ? [] : I.acts(I).filter(a => !a[3] || a[3]()).map(a => [I, a]));
    const sig = sel + '|' + list.map(I => I.k + I.done + (I.pick ? 'p' : '')).join() + '|' + acts.map(x => x[1][0]).join() + '|' + !!busy + (list.find(I => I.pick) ? JSON.stringify(list.find(I => I.pick).sel) : '');
    if (sig !== panelSig) {
      panelSig = sig;
      const pk = list.find(I => I.pick && !I.done);
      p.innerHTML = `<div class="row" style="justify-content:space-between"><span class="tape">${esc(NODES[sel].label)}</span><span class="pill">${list.filter(I => !I.done).length ? `${list.filter(I => !I.done).length} ALARM` : 'ALL GREEN'}</span></div>
        ${list.length ? list.map(I => `<div style="margin:10px 0 4px"><b style="font-family:var(--head);font-size:14px;letter-spacing:.04em;color:${I.done ? 'var(--good)' : 'var(--bad)'}">${I.done ? '✓ ' : '▲ '}${esc(I.title)}</b><span class="pill"> · since ${clock(I.at)} · obj ${esc(I.obj)}</span><div data-m="${I.k}"></div></div>`).join('') : `<p class="mute" style="margin:8px 0">${esc(IDLE[sel] || '')}</p>`}
        ${pk ? `<p style="margin:8px 0 4px"><b>Choose the backup sets to restore</b> (today is Thursday):</p><div class="row" style="gap:6px">${RESTORE.map(([k, l]) => `<button data-b="${k}" class="${pk.sel[k] ? 'sel' : ''}" style="min-height:32px;padding:3px 10px">${pk.sel[k] ? '☑' : '☐'} ${esc(l)}</button>`).join('')}</div><div class="row" style="margin-top:8px"><button class="go" id="on-rs" ${busy ? 'disabled' : ''}>Start restore (25 min)</button><button id="on-rx">Cancel</button></div>` : ''}
        <div class="choices" style="margin-top:8px">${acts.map(([I, a], i) => `<button data-a="${i}" ${busy ? 'disabled' : ''}>${esc(a[0])}${a[1] ? ` <span class="pill">· ${a[1]} min</span>` : ''}</button>`).join('')}</div>`;
      p.querySelectorAll('[data-a]').forEach(b => b.onclick = () => { const [I, a] = acts[+b.dataset.a]; start(I, a); });
      if (pk) {
        p.querySelectorAll('[data-b]').forEach(b => b.onclick = () => { pk.sel[b.dataset.b] = !pk.sel[b.dataset.b]; beep('tick'); panel(); });
        $h('#on-rx').onclick = () => { pk.pick = 0; panel(); };
        $h('#on-rs').onclick = () => start(pk, ['Restore fs01', 25, () => {
          const s = pk.sel; pk.pick = 0;
          if (s.snap) return [false, 'The 22:30 snapshot already held encrypted files. The restore put the ransomware\'s work right back. Leave it out.'];
          if (!s.full) return [false, 'Incrementals only hold changes since the previous backup. Without Sunday\'s full there is nothing to apply them to.'];
          if (!s.mon || !s.tue || !s.wed) { pk.done = 1; G.data(24 * ['mon', 'tue', 'wed'].filter(k => !s[k]).length * 6); return [false, 'fs01 is back, but every incremental is needed in order. The days you skipped are lost work.']; }
          pk.done = 1; return [true, 'Sunday full, then Monday, Tuesday and Wednesday incrementals in order. fs01 is back as of last night.'];
        }]);
      }
    }
    list.forEach(I => { const m = p.querySelector(`[data-m="${I.k}"]`); if (m) m.innerHTML = I.meter(I).map(([l, v, f, bad]) => `<div style="display:grid;grid-template-columns:150px 1fr;gap:8px;align-items:center;margin:4px 0;font-size:14px"><span class="mute">${esc(l)}</span><span><span class="mono" style="color:${bad && !I.done ? 'var(--bad)' : '#fff'}">${esc(v)}</span><span class="bar ${bad && !I.done ? '' : 'c'}" style="display:block;height:5px;margin-top:2px"><i style="width:${Math.round(Math.max(0, Math.min(1, f)) * 100)}%;${bad && !I.done ? 'background:linear-gradient(90deg,#7f1d1d,#f87171)' : ''}"></i></span></span></div>`).join(''); });
  };
  const cover = (html, btn, fn) => { const cvr = $h('#on-cover'); cvr.hidden = false; cvr.innerHTML = `<div style="max-width:560px;text-align:center">${html}${btn ? `<button class="go" id="on-b" style="margin-top:14px">${btn}</button>` : ''}</div>`; if (btn) { $h('#on-b').onclick = fn; $h('#on-b').focus({preventScroll: true}); } };
  const score = () => { const per = incs.map(I => I.done ? Math.max(0, (I.good || !I.bad ? 1 : .6) - .3 * I.bad) : 0); const mean = per.reduce((a, b) => a + b, 0) / incs.length; return Math.max(0, Math.min(1, .8 * mean + .2 * Math.min(1, Math.max(0, sla) / 80))); };
  const finish = why => {
    if (over) return; over = true; running = false; busy = null;
    const pct = score(), notes = [];
    incs.forEach(I => { rec(I.obj, I.done && !I.bad); if (!I.done || I.bad) notes.push(`${I.title}: ${I.lesson}`); });
    if (dataLost) notes.push(`You lost ${Math.round(dataLost)} minutes of data tonight. RPO is how much data loss is acceptable; protect backups and contain fast.`);
    beep(pct >= .6 ? 'star' : 'no');
    cover(`<h2 style="font-size:28px;text-shadow:0 0 20px ${pct >= .6 ? '#22d3ee' : '#f87171'}">${esc(why)}</h2><p class="big" style="margin:8px 0">${Math.round(pct * 100)}%</p><p class="mute">${incs.filter(I => I.done).length} of ${incs.length} incidents resolved · SLA budget ${Math.max(0, sla).toFixed(0)}% · data lost ${Math.round(dataLost)} min · ${incs.reduce((a, I) => a + I.bad, 0)} bad calls</p>`, 'See results', () => ctx.done(pct, notes));
  };
  const step = dt => {
    const m = dt * rate * (ff ? 5 : 1); now += m; t += dt;
    for (const I of incs) {
      if (!I.on && now >= I.at) { I.on = 1; I.lines.forEach(([s, src, msg, delay]) => { const txt = msg.replace('{t}', clock(I.at - 1)); if (delay) pending.push({at: now + delay, s, src, msg: txt}); else G.log(s, src, txt); }); beep('no'); const p = NODES[I.node]; FX.ring(p.x, p.y, '#f87171', 90); toast = {txt: `▲ NEW ALARM on ${p.label}: ${I.title}`, col: '#facc15', life: 4}; if (ff) ff = false; devs(); }
      if (I.on) { if (!I.done) I.t += m; I.tick && I.tick(I, m); if (!I.done) { sla -= (I.burn ? I.burn(I) : 0) * m * .5; dataLost += (I.data ? I.data(I) : 0) * m; } if (I.done && !I.doneAt) I.doneAt = now; }
    }
    for (let i = pending.length - 1; i >= 0; i--) if (now >= pending[i].at) { const q = pending.splice(i, 1)[0]; G.log(q.s, q.src, q.msg); beep('no'); }
    for (const o of outs) { if (o.left > 0) { o.left -= m; sla -= o.r * m * .5; } }
    if (busy) { busy.left -= m; if (busy.left <= 0) { const b = busy; busy = null; const r = b.fn(); if (r) result(b.I, b.label, r); panelSig = ''; devs(); } }
    noiseT -= dt * (ff ? 3 : 1); if (noiseT <= 0) { noiseT = [1.1, .8, .6][lvl] * (.5 + Math.random()); const n = NOISE[rint(0, NOISE.length - 1)]; G.log(n[0], n[1].replace('{n}', rint(2, 48)), n[2].replace(/\{n\}/g, rint(2, 250))); }
    for (const k in booms) booms[k] -= dt;
    if (toast) toast.life -= dt;
    if (sla <= 0) return finish('SLA breached');
    const allSeen = incs.every(I => I.on), allDone = incs.every(I => I.done);
    if (allSeen && allDone && !busy) return finish(`Shift handed over at ${clock(now)}`);
    if (now >= 480) return finish('Sunrise: 06:00');
  };
  const draw = () => {
    c.setTransform(dpr, 0, 0, dpr, 0, 0); c.save(); const [sx, sy] = FX.shakeOffset(); c.translate(sx, sy);
    FX.grid(c, W, H, t);
    const shown = ['inet', ...night.nodes];
    for (const [a, b] of LINKS) { if (!shown.includes(a) || !shown.includes(b)) continue; const A = NODES[a], B = NODES[b], bad = nodeState(a) === 'bad' || nodeState(b) === 'bad';
      c.strokeStyle = rgba(bad ? '#f87171' : '#22d3ee', bad ? .5 : .28); c.lineWidth = 2; c.beginPath(); c.moveTo(A.x, A.y); c.lineTo(B.x, B.y); c.stroke();
      for (let k = 0; k < 3; k++) { const f = ((t * (bad ? .12 : .35) + k / 3 + (A.x + B.y) / 977) % 1); const x = A.x + (B.x - A.x) * f, y = A.y + (B.y - A.y) * f; c.fillStyle = bad ? '#f87171' : '#67e8f9'; c.beginPath(); c.arc(x, y, 2.5, 0, 7); c.fill(); } }
    for (const n of shown) { const p = NODES[n], s = n === 'inet' ? 'ok' : nodeState(n), col = s === 'ok' ? '#22d3ee' : s === 'warn' ? '#facc15' : '#f87171', pulse = s === 'ok' ? 0 : (Math.sin(t * (s === 'bad' ? 8 : 4)) + 1) / 2;
      FX.glow(c, p.x, p.y, col, 46 + pulse * 26, .35 + pulse * .4);
      const w = 128, h = 40; c.beginPath(); c.moveTo(p.x - w / 2 + 8, p.y - h / 2); c.lineTo(p.x + w / 2, p.y - h / 2); c.lineTo(p.x + w / 2, p.y + h / 2 - 8); c.lineTo(p.x + w / 2 - 8, p.y + h / 2); c.lineTo(p.x - w / 2, p.y + h / 2); c.lineTo(p.x - w / 2, p.y - h / 2 + 8); c.closePath();
      c.fillStyle = 'rgba(3,10,24,.94)'; c.fill(); c.save(); c.shadowColor = col; c.shadowBlur = sel === n ? 20 : 10; c.strokeStyle = sel === n ? '#facc15' : col; c.lineWidth = sel === n ? 3 : 2; c.stroke(); c.restore();
      c.font = MONO(14); c.textAlign = 'center'; c.textBaseline = 'middle'; c.fillStyle = '#e6f1ff'; c.fillText(p.label, p.x, p.y + 1, w - 12);
      const cnt = incs.filter(I => I.on && !I.done && I.node === n).length; if (cnt) { c.fillStyle = col; c.beginPath(); c.arc(p.x + w / 2 - 2, p.y - h / 2 + 2, 10, 0, 7); c.fill(); c.fillStyle = '#030812'; c.font = HEAD(11); c.fillText(cnt, p.x + w / 2 - 2, p.y - h / 2 + 3); } }
    FX.draw(c); c.restore();
    if (toast && toast.life > 0) { c.save(); c.globalAlpha = Math.min(1, toast.life); c.font = '700 15px "Atkinson Hyperlegible",system-ui'; c.textAlign = 'center'; c.textBaseline = 'top'; const words = toast.txt.split(' '), lines = []; let ln = ''; for (const w of words) { const tt = ln ? ln + ' ' + w : w; if (c.measureText(tt).width > W - 100 && ln) { lines.push(ln); ln = w; } else ln = tt; } lines.push(ln); c.fillStyle = 'rgba(3,7,16,.9)'; c.fillRect(30, H - 18 - lines.length * 20, W - 60, lines.length * 20 + 12); c.fillStyle = toast.col; lines.forEach((l, k) => c.fillText(l, W / 2, H - 12 - lines.length * 20 + k * 20)); c.restore(); }
    FX.post(c, W, H);
  };
  let hudT = 0;
  const frame = tm => { if (!document.body.contains(cv)) return off(); const dt = Math.min(.05, (tm - last) / 1000); last = tm; if (running && !paused) step(dt); if (!paused) FX.update(dt); draw(); hudT -= dt; if (running && hudT <= 0) { hudT = .25; hud(); devs(); panel(); } raf = requestAnimationFrame(frame); };
  const togglePause = () => { if (over || !running) return; paused = !paused; if (paused) cover('<h2>Paused</h2><p class="mute">The night waits for you.</p>', 'Resume', togglePause); else $h('#on-cover').hidden = true; hud(); };
  const kd = e => { if (!document.body.contains(cv)) return off(); if (!running || e.target.tagName === 'INPUT') return; if (e.key === 'p' || e.key === 'P' || e.key === 'Escape') togglePause(); };
  const off = () => { document.removeEventListener('keydown', kd); cancelAnimationFrame(raf); running = false; };
  document.addEventListener('keydown', kd); NET.onLeave = off;
  cv.addEventListener('pointerdown', e => { if (!running || paused) return; const r = cv.getBoundingClientRect(), x = (e.clientX - r.left) / r.width * W, y = (e.clientY - r.top) / r.height * H; let best = null, bd = 1e9; night.nodes.forEach(n => { const p = NODES[n], d = Math.hypot(p.x - x, p.y - y); if (d < bd) { bd = d; best = n; } }); if (bd < 80) select(best); });
  $h('#on-f').onchange = e => { sevOnly = e.target.checked; out.querySelectorAll('[data-s]').forEach(l => l.hidden = sevOnly && +l.dataset.s > 4); out.scrollTop = out.scrollHeight; };
  NET._on = () => ({now, sla, busy: busy && busy.label, incs: incs.map(I => ({k: I.k, node: I.node, on: I.on, done: I.done, bad: I.bad, pick: I.pick, acts: I.on && !I.done ? I.acts(I).filter(a => !a[3] || a[3]()).map(a => a[0]) : []})), over});
  FX.reset(); hud(); devs(); panel(); G.log(5, 'nms', `Shift start. ${night.nodes.length} systems monitored. Quiet so far.`);
  cover(`<h2 style="font-size:28px;text-shadow:0 0 22px #facc15">${esc(night.name)}</h2><p class="gold" style="font-family:var(--head);letter-spacing:.1em;text-transform:uppercase;font-size:13px">On call · 22:00 to 06:00</p><p>The clock runs on its own (about ${rate * 60 | 0} minutes of night per real minute). Alarms will arrive in the feed and light up the map, often in the middle of routine noise and sometimes two at once. Select a device, read its live readings and act. Every action takes time, and you can only do one at a time. Outages burn your SLA budget, and bad calls make things worse.</p><p class="mute">Tip: tick "severity 0–4 only" to hide the noise. Syslog 0 is an emergency and 7 is debug.</p>`, 'Start shift', () => { $h('#on-cover').hidden = true; running = true; });
  last = performance.now(); raf = requestAnimationFrame(frame);
}

NET.reg({id: 'outage', name: 'Outage Night', room: 'Cloud and NOC', sheet: 'NC-09', obj: '3.1 3.2 3.3 3.5',
  blurb: 'A live on-call shift. Alarms stream in over a real clock: triage them, act under pressure, and protect the SLA until sunrise.',
  how: 'The clock runs in real time. Watch the feed and the map, select a device, act. Each action takes time and only one runs at once. Outages drain the SLA budget, wrong calls cause new ones.',
  icon: `<svg viewBox="0 0 96 96"><path d="M62 14a30 30 0 1 0 22 46A24 24 0 0 1 62 14z" fill="none" stroke="#facc15" stroke-width="4"/><path d="M20 76h56" stroke="#67e8f9" stroke-width="3"/><path d="M28 76l8-14 8 8 10-18 8 24" fill="none" stroke="#f87171" stroke-width="3"/></svg>`,
  levels: NIGHTS.map(n => [n.name, n.note]),
  play: game});
})();
