// Patch Panel: terminate RJ45, match optics, read a cable certifier
(() => {
const {esc, one, rint, shuffle, pick, run, choose, match, rec, beep} = NET;
const W = {wo: ['White/orange', '#f39a4b', 1], o: ['Orange', '#f39a4b', 0], wg: ['White/green', '#46c06f', 1], g: ['Green', '#46c06f', 0], wb: ['White/blue', '#5b9bff', 1], b: ['Blue', '#5b9bff', 0], wbr: ['White/brown', '#b98257', 1], br: ['Brown', '#b98257', 0]};
const STD = {B: ['wo', 'o', 'wg', 'b', 'wb', 'g', 'wbr', 'br'], A: ['wg', 'g', 'wo', 'b', 'wb', 'o', 'wbr', 'br']};
const wire = (k, x, y, w = 14, h = 60) => { const [, c, st] = W[k]; return st ? `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="#f5f5f0"/><rect x="${x}" y="${y}" width="${w}" height="${h}" fill="url(#st-${k})"/>` : `<rect x="${x}" y="${y}" width="${w}" height="${h}" fill="${c}"/>`; };
const defs = `<defs>${Object.keys(W).filter(k => W[k][2]).map(k => `<pattern id="st-${k}" width="14" height="14" patternUnits="userSpaceOnUse" patternTransform="rotate(35)"><rect width="14" height="6" fill="${W[k][1]}"/></pattern>`).join('')}</defs>`;
const swatch = k => `<svg width="22" height="16" viewBox="0 0 22 16" aria-hidden="true">${defs}${wire(k, 0, 0, 22, 16)}</svg>`;
function plug(got, bad) {
  return `<div class="fig" style="max-width:420px"><svg viewBox="0 0 300 190" role="img" aria-label="RJ45 plug, clip down, pins 1 to 8 from left">${defs}
  <path d="M30 20h240v120h-60v30h-120v-30h-60z" fill="rgba(220,235,255,.08)" stroke="#67e8f9" stroke-width="2"/>
  ${Array.from({length: 8}, (_, i) => { const x = 46 + i * 27, k = got[i]; return `<rect x="${x}" y="30" width="18" height="12" fill="#facc15"/>${k ? wire(k, x + 2, 46, 14, 84) : `<rect x="${x + 2}" y="46" width="14" height="84" fill="none" stroke="#67e8f9" stroke-dasharray="3 3"/>`}${bad === i ? `<rect x="${x}" y="44" width="18" height="88" fill="none" stroke="#f87171" stroke-width="3"/>` : ''}<text x="${x + 9}" y="160" text-anchor="middle" font-family="Share Tech Mono" font-size="13" fill="#e6f1ff">${i + 1}</text>`; }).join('')}
  <text x="150" y="184" text-anchor="middle" font-family="Share Tech Mono" font-size="11" fill="#a9bfdc">CLIP FACING DOWN · PIN 1 ON THE LEFT</text></svg></div>`;
}
function terminate(el, std, fin, lead = '') {
  const want = STD[std], got = []; let bad = -1;
  const draw = () => { el.querySelector('#plug').innerHTML = plug(got, bad); };
  el.innerHTML = `<p class="q">${lead}Punch down a <b>T568${std}</b> termination. Tap the wires for pins 1 to 8 in order.</p><div id="plug"></div><div class="chips">${shuffle(Object.keys(W)).map(k => `<button data-w="${k}">${swatch(k)} ${W[k][0]}</button>`).join('')}</div><div class="fbx"></div>`;
  draw();
  el.querySelectorAll('[data-w]').forEach(b => b.onclick = () => { const k = b.dataset.w, i = got.length;
    if (k !== want[i]) { bad = i; want.forEach((w, j) => got[j] = w); draw(); el.querySelectorAll('[data-w]').forEach(x => x.disabled = true); rec('1.5', false); beep('no');
      el.querySelector('.fbx').innerHTML = `<div class="fb bad pop"><b>Pin ${i + 1} should be ${W[want[i]][0]}.</b> T568${std}: ${want.map(w => W[w][0]).join(', ')}. ${std === 'A' ? 'A is B with the orange and green pairs swapped.' : 'Memory aid for B: orange pair, then green-blue-blue-green split around pins 3 to 6, brown last.'}</div>`; return fin(false, `T568${std} pin order: ${want.map(w => W[w][0]).join(', ')}.`); }
    got.push(k); b.disabled = true; beep('tick'); draw();
    if (got.length === 8) { rec('1.5', true); beep('ok'); el.querySelector('.fbx').innerHTML = `<div class="fb pop"><b>Clean termination.</b> ${std === 'B' ? 'Pins 1-2 orange, 3-6 green, 4-5 blue, 7-8 brown. Pins 3 and 6 are one split pair.' : 'T568A: green on 1-2, orange on 3-6. A on one end and B on the other makes a crossover.'}</div>`; fin(true); } });
}
// cable certifier wiremap
const FAULTS = {
  pass: ['Pass: wired straight through correctly', m => m, 'All eight pins map 1 to 1, and the pairs are intact.'],
  open: ['Open: a conductor is broken or not seated', (m, f) => (m[f.p] = null, m), 'A missing line is an open. Re-terminate, or the cable is cut where the length reading stops.'],
  short: ['Short: two conductors touch each other', (m, f) => (m[f.p] = [f.p, f.q], m), 'One pin shows continuity to two pins. Usually a crushed jacket or a stray strand in the plug.'],
  rev: ['Reversed pair: the two wires of one pair are swapped', (m, f) => (m[f.a] = f.b, m[f.b] = f.a, m), 'Pins within one pair swap ends (for example 1 to 2 and 2 to 1). Fix the termination on one end.'],
  cross: ['Crossed (transposed) pairs: 1-2 and 3-6 trade places', m => (m[0] = 2, m[1] = 5, m[2] = 0, m[5] = 1, m), 'Pair 1-2 lands on 3-6 and the other way round. That is a crossover pinout: fine for a crossover cable, a fault on a straight-through run.'],
  split: ['Split pair: continuity is fine, but a pair is twisted with the wrong partner', m => m, 'Pins map 1 to 1, so a simple continuity tester passes it, but the twists are wrong. Crosstalk (NEXT) fails. Re-terminate both ends to a standard.'],
  long: ['Too long: the run exceeds the 100 m channel limit', m => m, 'Twisted pair copper is limited to 100 m. Past that, attenuation fails. Add a switch or move to fiber.'],
};
function wiremap(el, kind, fin) {
  const f = {p: rint(0, 7), q: 0, a: 0, b: 1}; f.q = (f.p + rint(1, 7)) % 8; const pr = one([[0, 1], [2, 5], [3, 4], [6, 7]]); f.a = pr[0]; f.b = pr[1];
  const m = FAULTS[kind][1]([0, 1, 2, 3, 4, 5, 6, 7], f), len = kind === 'long' ? rint(108, 140) : rint(12, 88);
  const next = kind === 'split' ? 'FAIL  pairs 3-6 / 4-5  -4.1 dB' : kind === 'long' ? 'FAIL  insertion loss' : 'PASS';
  const cols = ['#f39a4b', '#f39a4b', '#46c06f', '#5b9bff', '#5b9bff', '#46c06f', '#b98257', '#b98257'];
  const lines = m.map((t, i) => { const y1 = 30 + i * 22; if (t === null) return `<path d="M70 ${y1}h70" stroke="${cols[i]}" stroke-width="3"/><text x="150" y="${y1 + 4}" font-family="Share Tech Mono" font-size="12" fill="#f87171">open ${rint(3, len)} m</text>`;
    const ts = Array.isArray(t) ? t : [t]; return ts.map(tt => `<path d="M70 ${y1}L330 ${30 + tt * 22}" stroke="${cols[i]}" stroke-width="3"/>`).join(''); }).join('');
  const kinds = Object.keys(FAULTS).filter(k => k !== kind), ch = [FAULTS[kind][0], ...pick(kinds, 3).map(k => FAULTS[k][0])];
  el.innerHTML = `<div class="grid2"><div class="fig" style="background:#030812;border:1.5px solid #1e3a5f;border-radius:6px"><svg viewBox="0 0 400 210" role="img" aria-label="Cable certifier wiremap">
    <text x="10" y="16" font-family="Share Tech Mono" font-size="11" fill="#67e8f9">MAIN</text><text x="390" y="16" text-anchor="end" font-family="Share Tech Mono" font-size="11" fill="#67e8f9">REMOTE</text>
    ${Array.from({length: 8}, (_, i) => `<text x="52" y="${34 + i * 22}" text-anchor="end" font-family="Share Tech Mono" font-size="13" fill="#c7f9ff">${i + 1}</text><circle cx="64" cy="${30 + i * 22}" r="5" fill="#c7f9ff"/><circle cx="336" cy="${30 + i * 22}" r="5" fill="#c7f9ff"/><text x="348" y="${34 + i * 22}" font-family="Share Tech Mono" font-size="13" fill="#c7f9ff">${i + 1}</text>`).join('')}${lines}</svg></div>
    <div class="con" style="margin:0">CERTIFIER · Cat6 · T568B\nLength ........ ${len} m\nWiremap ....... ${['pass', 'split', 'long'].includes(kind) ? 'PASS' : 'FAIL'}\nNEXT .......... ${next}\nInsertion loss  ${kind === 'long' ? 'FAIL' : 'PASS'}\nResult ........ ${kind === 'pass' ? 'PASS' : 'FAIL'}</div></div><div id="wm-q"></div>`;
  choose(el.querySelector('#wm-q'), {obj: '5.2', q: 'Read the certifier. What is wrong with this cable?', choices: ch, expl: FAULTS[kind][2], note: FAULTS[kind][0] + '.'}, fin);
}
const XCVR = [['SFP', '1 Gbps, single lane, hot-swappable'], ['SFP+', '10 Gbps in the same small slot'], ['QSFP+', '40 Gbps over four 10G lanes'], ['QSFP28', '100 Gbps over four 25G lanes'], ['DAC (twinax)', 'Copper with transceivers built on, a few meters, rack to rack'], ['Media converter', 'Joins a copper run to a fiber run']];
const CONN = [['LC', 'Small form factor fiber, push-pull latch, duplex'], ['SC', 'Square fiber connector, push-pull'], ['ST', 'Round fiber connector with a bayonet twist'], ['MPO', 'One ferrule holding 12 or more fibers'], ['F-type', 'Threaded coax for cable modems and TV'], ['RJ11', '6-position phone jack'], ['BNC', 'Bayonet coax, older Ethernet and video']];
const MEDIA = [['Cat 5e', '1 Gbps to 100 m'], ['Cat 6', '10 Gbps but only to about 55 m'], ['Cat 6a', '10 Gbps to the full 100 m'], ['Cat 8', '25 or 40 Gbps to 30 m, data center'], ['Single-mode fiber', 'Laser, tiny core, tens of km'], ['Multimode fiber', 'Larger core, short runs inside a building']];
const ETH = [['10GBASE-SR', 'Multimode, short reach'], ['10GBASE-LR', 'Single-mode, about 10 km'], ['10GBASE-ER', 'Single-mode, about 40 km'], ['1000BASE-T', 'Gigabit over twisted pair copper'], ['1000BASE-LX', 'Gigabit over long-wave fiber'], ['10GBASE-T', '10 Gbps over Cat 6a copper']];
const mq = (pairs, q, obj, expl) => (el, fin) => match(el, {q, pairs: pick(pairs, 4), obj, expl, note: q}, fin);
const MCQ = [
  {obj: '1.5', q: 'Two older switches without auto-MDIX must be linked switch port to switch port. Which cable?', choices: ['Crossover: T568A on one end, T568B on the other', 'Straight-through: T568B on both ends', 'Rollover console cable', 'Coax with F-type ends'], expl: 'Like devices need a crossover unless auto-MDIX fixes it in software. PC to switch is straight-through.'},
  {obj: '1.5', q: 'A cable run passes through the air-handling space above a drop ceiling. What jacket does code require?', choices: ['Plenum-rated', 'PVC', 'Direct burial', 'Riser-rated only'], expl: 'Plenum jackets give off less toxic smoke. Riser is for vertical runs between floors.'},
  {obj: '2.4', q: 'Which tool seats wires into a 110 block or keystone jack?', choices: ['Punchdown tool', 'Crimper', 'Cable stripper', 'Tone generator'], expl: 'A punchdown tool presses and trims wires on blocks and keystones. A crimper is for plugs.'},
  {obj: '5.2', q: 'You must find which patch panel port a wall jack is cabled to. Which tool?', choices: ['Toner and probe', 'OTDR', 'Loopback plug', 'Spectrum analyzer'], expl: 'The tone generator goes on the jack; the probe beeps on the matching panel port.'},
  {obj: '5.2', q: 'A long fiber run has high loss and you need the distance to the bad splice. Which tool?', choices: ['OTDR', 'Cable certifier for copper', 'Multimeter', 'Toner'], expl: 'An optical time-domain reflectometer sends pulses and times reflections to locate breaks and splices.'},
  {obj: '1.5', q: 'Why does single-mode fiber reach farther than multimode?', choices: ['Its tiny core carries one light path, so there is far less modal dispersion', 'It uses LED light, which travels farther', 'It is always thicker glass', 'It carries electricity alongside light'], expl: 'One mode means pulses do not smear. Multimode has many paths that spread out over distance.'},
  {obj: '2.4', q: 'In a rack, what does an IDF connect to?', choices: ['The MDF, which is the main distribution frame for the building', 'The ISP demarc directly in every case', 'Only the wireless controller', 'The UPS bypass'], expl: 'IDFs serve floors or wings and uplink to the MDF, where the demarc and core usually sit.'},
  {obj: '5.2', q: 'An interface counter shows climbing CRC errors and the link light flickers. First thing to check?', choices: ['The cable and connectors for damage or a bad termination', 'The DNS server', 'The DHCP scope', 'The routing table'], expl: 'CRC errors mean frames arrive corrupted, almost always Layer 1: cable, connector, EMI or a bad transceiver.'},
];
const mc = i => (el, fin) => choose(el, MCQ[i], fin);
NET.reg({id: 'patch', name: 'Patch Panel', room: 'HQ basement', sheet: 'NC-02', obj: '1.5 2.4 5.2',
  blurb: 'Punch down RJ45 pinouts wire by wire, match optics and connectors, then read a cable certifier like a pro.',
  how: 'Tap wires in pin order. For matching, tap left then right. For the certifier, read the wiremap and the readout.',
  icon: `<svg viewBox="0 0 96 96"><rect x="10" y="22" width="76" height="52" rx="4" fill="none" stroke="#67e8f9" stroke-width="3"/>${['#f39a4b', '#f39a4b', '#46c06f', '#5b9bff', '#5b9bff', '#46c06f', '#b98257', '#b98257'].map((c, i) => `<rect x="${18 + i * 8}" y="30" width="5" height="34" fill="${c}"/>`).join('')}</svg>`,
  mini: (x, y, w, h) => `<g transform="translate(${x + 20},${y + 40})">${Array.from({length: 12}, (_, i) => `<rect x="${i * 22}" y="0" width="16" height="12" fill="none" stroke="#67e8f9"/><path d="M${i * 22 + 8} 12v${14 + (i % 3) * 6}" stroke="${['#f39a4b', '#46c06f', '#5b9bff', '#b98257'][i % 4]}" stroke-width="2.5"/>`).join('')}</g>`,
  levels: [['T568B and optics', 'Terminate B, match transceivers and connectors'], ['T568A and the certifier', 'Terminate A, read wiremap faults'], ['Crossover and faults', 'Mixed faults and tools. Timed 4 min.']],
  play(lvl, ctx) {
    const W3 = shuffle(['open', 'short', 'rev', 'cross', 'split', 'long', 'pass']);
    const steps = [
      [(el, f) => terminate(el, 'B', f), mq(XCVR, 'Match each transceiver to what it does.', '1.5', 'SFP 1G, SFP+ 10G, QSFP+ 40G, QSFP28 100G. DAC is copper twinax for short hops.'), mq(CONN, 'Match each connector to its description.', '1.5', 'LC is the common small fiber connector, SC is square, ST twists, MPO is multi-fiber.'), mc(5), mc(1), mc(0)],
      [(el, f) => terminate(el, 'A', f), (el, f) => wiremap(el, W3[0], f), (el, f) => wiremap(el, W3[1], f), mq(MEDIA, 'Match each cable to its speed and reach.', '1.5', 'Cat 6a is the 10G-at-100m answer. Cat 6 only manages 10G to about 55 m.'), (el, f) => wiremap(el, W3[2], f), mc(3), mc(2)],
      [(el, f) => terminate(el, 'A', f, 'You are building a <b>crossover</b>. The far end is already T568B. '), (el, f) => wiremap(el, W3[3], f), (el, f) => wiremap(el, W3[4], f), mq(ETH, 'Match each Ethernet standard to its medium.', '1.5', 'SR short multimode, LR long single-mode, ER extended. -T means twisted pair copper.'), (el, f) => wiremap(el, W3[5], f), mc(4), mc(7), (el, f) => wiremap(el, W3[6], f)]
    ][lvl];
    run(ctx, steps, {time: lvl === 2 ? 240 : 0});
  }});
})();
