// Training center: mock exam, flashcards, objective drills, review queue, glossary
(() => {
const {S, $, esc, shuffle, pick, one, hashKey, mcq, rec, revUpd, save, beep, back, every, OBJNAME, app} = NET;
const POOL = [...S.Q.map(([obj, q, choices, expl]) => ({obj, q, choices, expl})), ...S.TRIAGE.map(([obj, log, q, choices, expl]) => ({obj, log, q, choices, expl})), ...(S.MAIL || []).map(([obj, log, q, choices, expl]) => ({obj, log, q, choices, expl}))];
POOL.forEach(it => it.key = hashKey(it.q + (it.log || '')));
const BYKEY = Object.fromEntries(POOL.map(it => [it.key, it]));
const P = () => NET.P;
NET.dueCount = () => { const now = Date.now(); return Object.entries(P().review).filter(([k, v]) => v.due <= now && BYKEY[k]).length; };
const sheet = (title, inner, tb = '') => `${back()}<section class="sheet"><div class="tb"><span>TRAINING CENTER</span><span><b>${esc(title)}</b></span>${tb}</div>${inner}</section>`;

// ---------- hub ----------
NET.pages.study = () => { app.innerHTML = sheet('Study wing', `<h2>Training center</h2><p class="mute">Classroom tools that sit beside the labs.</p><ul class="rooms" style="margin-top:12px">
  <li class="room"><a href="#exam">Mock exam</a><p>90 questions, 90 minutes, scored out of 900.</p></li><li class="room"><a href="#cards">ExamAlert flashcards</a><p>${NET.CARDS.length} must-know facts by chapter.</p></li>
  <li class="room"><a href="#objectives">Objective drills</a><p>Briefing plus 10 questions per objective.</p></li><li class="room"><a href="#review">Review queue</a><p>${NET.dueCount()} due now.</p></li><li class="room"><a href="#glossary">Glossary</a><p>${S.ACR.length} acronyms.</p></li></ul>`); };

// ---------- mock exam ----------
const scaled = pct => Math.round(pct <= .77 ? 100 + 620 * pct / .77 : 720 + 180 * (pct - .77) / .23);
function buildExam() {
  const counts = S.DOMAINS.map(d => Math.round(90 * d[2] / 100)); counts[counts.length - 1] += 90 - counts.reduce((a, b) => a + b, 0);
  return shuffle(S.DOMAINS.flatMap((d, i) => pick(POOL.filter(it => it.obj.split('.')[0] === d[0]), counts[i]))).map(it => ({it, o: shuffle(it.choices.map((c, k) => ({c, ok: k === 0}))), a: -1, f: false}));
}
NET.pages.exam = () => {
  const last = P().exams.slice(-5).reverse();
  app.innerHTML = sheet('Mock exam', `<h2>N10-009 mock exam</h2><p>90 questions across the five domains, weighted like the real exam: ${S.DOMAINS.map(d => `${esc(d[1])} ${d[2]}%`).join(', ')}.</p>
  <p class="mute">You have 90 minutes${P().settings.relaxed ? ' (relaxed mode: the clock counts up and never stops you)' : ''}. No feedback until you submit. Flag questions to come back to. Passing is 720 on a 100 to 900 scale.</p>
  <button class="go" id="ex-go">Start the exam</button>${last.length ? `<h3 style="margin-top:18px">Recent attempts</h3><ul class="olist" style="margin-top:8px">${last.map(e => `<li style="grid-template-columns:90px minmax(0,1fr) auto"><b class="mono">${e.score}</b><span>${new Date(e.date).toLocaleDateString()} · ${Math.round(e.pct * 100)}% correct</span><span class="pill" style="color:${e.pass ? 'var(--ok)' : 'var(--bad)'}">${e.pass ? 'PASS' : 'BELOW 720'}</span></li>`).join('')}</ul>` : ''}`);
  $('#ex-go').onclick = () => runExam(buildExam());
};
function runExam(qs) {
  let i = 0, left = 90 * 60; const relaxed = P().settings.relaxed, t0 = Date.now();
  const draw = () => { const x = qs[i];
    app.innerHTML = `<div class="top"><button class="link" id="ex-quit">← Leave exam</button><span class="hud"><span>Q <b>${i + 1}</b>/90</span><span>Answered <b>${qs.filter(q => q.a >= 0).length}</b></span><span id="ex-t"></span></span></div>
    <section class="sheet"><div class="tb"><span>MOCK EXAM</span><span>OBJ <b>${esc(x.it.obj)}</b></span><span>${esc(OBJNAME[x.it.obj] || '')}</span></div>
    ${x.it.log ? `<div class="con">${esc(x.it.log)}</div>` : ''}<p class="q">${esc(x.it.q)}</p><div class="choices">${x.o.map((c, k) => `<button data-k="${k}" class="${x.a === k ? 'sel' : ''}" aria-pressed="${x.a === k}"><b class="mono" style="color:var(--or)">${'ABCD'[k]}</b>&nbsp; ${esc(c.c)}</button>`).join('')}</div>
    <div class="row"><button id="ex-p" ${i ? '' : 'disabled'}>← Previous</button><button id="ex-f" class="${x.f ? 'sel' : ''}">${x.f ? '⚑ Flagged' : '⚐ Flag'}</button><button id="ex-n">${i < 89 ? 'Next →' : 'Review all'}</button><button class="go" id="ex-s" style="margin-left:auto">Submit exam</button></div>
    <div class="grid-nav" aria-label="Question navigator">${qs.map((q, k) => `<button data-q="${k}" class="${[q.a >= 0 ? 'ans' : '', q.f ? 'flag' : '', k === i ? 'cur' : ''].join(' ')}" aria-label="Question ${k + 1}${q.f ? ', flagged' : ''}${q.a >= 0 ? ', answered' : ''}">${k + 1}</button>`).join('')}</div></section>`;
    tick();
    app.querySelectorAll('[data-k]').forEach(b => b.onclick = () => { x.a = +b.dataset.k; beep('tick'); draw(); });
    app.querySelectorAll('[data-q]').forEach(b => b.onclick = () => { i = +b.dataset.q; draw(); });
    $('#ex-p').onclick = () => { i--; draw(); }; $('#ex-n').onclick = () => { if (i < 89) { i++; draw(); } else $('#ex-s').focus(); };
    $('#ex-f').onclick = () => { x.f = !x.f; draw(); };
    $('#ex-s').onclick = () => { const un = qs.filter(q => q.a < 0).length, b = $('#ex-s'); if (un && b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = `${un} unanswered. Tap again to submit`; return; } finish(); };
    $('#ex-quit').onclick = () => { const b = $('#ex-quit'); if (b.dataset.arm !== '1') { b.dataset.arm = '1'; b.textContent = 'Tap again to abandon this attempt'; return; } NET.go('exam'); };
  };
  const tick = () => { const el = $('#ex-t'); if (!el) return; const s = relaxed ? Math.round((Date.now() - t0) / 1000) : left; el.innerHTML = `${relaxed ? 'Elapsed' : 'Left'} <b>${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}</b>`; if (!relaxed && left < 300) el.style.color = 'var(--bad)'; };
  every(() => { left--; tick(); if (!relaxed && left <= 0) finish(); }, 1000);
  let over = false;
  const finish = () => { if (over) return; over = true; NET.clearAll();
    const right = qs.filter(q => q.a >= 0 && q.o[q.a].ok).length, pct = right / qs.length, score = scaled(pct), pass = score >= 720;
    qs.forEach(q => { const ok = q.a >= 0 && q.o[q.a].ok; rec(q.it.obj, ok); revUpd(q.it.key, ok); });
    const p = P(); p.exams.push({score, pass, pct, date: Date.now()}); p.xp += 50 + right; save(); beep(pass ? 'star' : 'no');
    const dom = S.DOMAINS.map(d => { const qd = qs.filter(q => q.it.obj.split('.')[0] === d[0]), c = qd.filter(q => q.a >= 0 && q.o[q.a].ok).length; return [d, c, qd.length]; });
    const miss = qs.filter(q => !(q.a >= 0 && q.o[q.a].ok));
    app.innerHTML = sheet('Mock exam results', `<div style="text-align:center"><p class="big">${score}</p><h2 style="color:${pass ? 'var(--ok)' : 'var(--bad)'}">${pass ? 'Pass' : 'Below the 720 pass mark'}</h2><p class="mute">${right} of 90 correct (${Math.round(pct * 100)}%) · +${50 + right} XP · misses added to your review queue</p></div>
    <h3 style="margin-top:14px">By domain</h3><ul class="olist" style="margin-top:8px">${dom.map(([d, c, n]) => `<li><b class="mono">${d[0]}.0</b><span>${esc(d[1])}</span><div class="bar"><i style="width:${n ? c / n * 100 : 0}%;background:${n && c / n >= .77 ? 'var(--ok)' : 'var(--or)'}"></i></div><span class="mono">${c}/${n}</span></li>`).join('')}</ul>
    <div class="row" style="margin-top:14px"><button class="go" data-go="exam">Back to exam page</button><button data-go="review">Open review queue</button></div>
    ${miss.length ? `<details style="margin-top:16px"><summary style="cursor:pointer"><b>Review your ${miss.length} misses</b></summary>${miss.map(q => `<div style="border-top:1px solid var(--line2);padding:10px 0"><p class="pill">OBJ ${esc(q.it.obj)}</p>${q.it.log ? `<div class="con">${esc(q.it.log)}</div>` : ''}<p><b>${esc(q.it.q)}</b></p><p style="color:var(--ok)">✓ ${esc(q.it.choices[0])}</p>${q.a >= 0 ? `<p style="color:var(--bad)">✗ You chose: ${esc(q.o[q.a].c)}</p>` : '<p class="mute">Not answered</p>'}<p class="mute">${esc(q.it.expl)}</p></div>`).join('')}</details>` : ''}`);
  };
  draw();
}

// ---------- objective drills ----------
NET.pages.objectives = () => {
  const list = S.OBJ.map(([o, n]) => [o, n, NET.mastery(o)]);
  const weakest = list.slice().sort((a, b) => (a[2] ?? -1) - (b[2] ?? -1))[0];
  app.innerHTML = sheet('Objective drills', `<h2>Objective drills</h2><p class="mute">Each drill opens with a short briefing, then 10 questions. Mastery tracks every answer you give anywhere on campus.</p>
  <button class="go" data-o="${weakest[0]}" style="margin:8px 0">Drill my weakest: ${esc(weakest[0])} ${esc(weakest[1])}</button>
  ${S.DOMAINS.map(d => `<h3 style="margin-top:14px">${d[0]}.0 ${esc(d[1])} <span class="pill">${d[2]}%</span></h3><ul class="olist" style="margin-top:6px">${list.filter(x => x[0].startsWith(d[0] + '.')).map(([o, n, m]) => `<li><b class="mono">${o}</b><span>${esc(n)}</span><div class="bar"><i style="width:${m === null ? 0 : m * 100}%;background:${m === null ? 'transparent' : m >= .8 ? 'var(--ok)' : m >= .6 ? 'var(--warn)' : 'var(--bad)'}"></i></div><button data-o="${o}" style="min-height:36px;padding:4px 12px">${m === null ? 'Start' : Math.round(m * 100) + '%'}</button></li>`).join('')}</ul>`).join('')}`);
  app.querySelectorAll('[data-o]').forEach(b => b.onclick = () => drill(b.dataset.o));
};
function drill(o) {
  const br = (S.BRIEF && S.BRIEF[o]) || [];
  app.innerHTML = sheet(`Objective ${o}`, `<h2>${esc(o)} ${esc(OBJNAME[o])}</h2><span class="tape" style="margin-top:8px">BRIEFING</span><ul>${br.map(l => `<li>${esc(l)}</li>`).join('')}</ul><button class="go" id="dr-go">Start 10 questions</button>`, '');
  app.querySelector('.top button').dataset.go = 'objectives'; app.querySelector('.top button').textContent = '← Objective drills';
  $('#dr-go').onclick = () => { const p = P(); p.briefed[o] = 1; save();
    const qs = pick(POOL.filter(it => it.obj === o), 10); let i = 0, right = 0;
    const host = app.querySelector('section'); const step = () => {
      if (i >= qs.length) { p.xp += right * 2; save(); host.innerHTML = `<div class="tb"><span>OBJECTIVE <b>${esc(o)}</b></span></div><div style="text-align:center"><p class="big">${right}/${qs.length}</p><p class="mute">+${right * 2} XP · mastery ${Math.round((NET.mastery(o) || 0) * 100)}%</p><div class="row" style="justify-content:center"><button class="go" id="dr-again">Another 10</button><button data-go="objectives">All objectives</button></div></div>`; $('#dr-again').onclick = () => drill(o); return; }
      host.innerHTML = `<div class="tb"><span>OBJECTIVE <b>${esc(o)}</b></span><span>Q <b>${i + 1}</b>/${qs.length}</span></div><div id="dr-q"></div><div class="row" id="dr-n" style="margin-top:10px"></div>`;
      mcq($('#dr-q'), qs[i], ok => { if (ok) right++; save(); $('#dr-n').innerHTML = '<button class="go">Next →</button>'; $('#dr-n button').onclick = () => { i++; step(); }; $('#dr-n button').focus({preventScroll: true}); });
    }; step(); };
}

NET.drill = drill;
// ---------- review queue ----------
NET.pages.review = () => {
  const now = Date.now(), due = shuffle(Object.entries(P().review).filter(([k, v]) => v.due <= now && BYKEY[k]).map(([k]) => BYKEY[k])).slice(0, 20);
  const upcoming = Object.values(P().review).filter(v => v.due > now).length;
  if (!due.length) { app.innerHTML = sheet('Review queue', `<h2>Nothing due</h2><p class="mute">${upcoming ? `${upcoming} question${upcoming > 1 ? 's are' : ' is'} scheduled for later. ` : ''}Missed questions from the exam and drills return after 1, 3 and 7 days until you get them right three times.</p><button class="go" data-go="objectives">Do a drill instead</button>`); return; }
  let i = 0, right = 0;
  const step = () => { if (i >= due.length) { P().xp += right * 3; save(); app.innerHTML = sheet('Review queue', `<div style="text-align:center"><p class="big">${right}/${due.length}</p><p class="mute">+${right * 3} XP. Correct answers move to a longer gap; misses come back tomorrow.</p><button class="go" data-go="home">Back to the arcade</button></div>`); return; }
    app.innerHTML = sheet('Review queue', `<p class="pill">REVIEW ${i + 1} OF ${due.length}</p><div id="rv-q"></div><div class="row" id="rv-n" style="margin-top:10px"></div>`);
    mcq($('#rv-q'), due[i], ok => { if (ok) right++; save(); $('#rv-n').innerHTML = '<button class="go">Next →</button>'; $('#rv-n button').onclick = () => { i++; step(); }; }); };
  step();
};

// ---------- flashcards ----------
const CARD_GAP = [0, 1, 3, 7, 21];
NET.pages.cards = () => {
  let ch = 0; const cid = c => hashKey(c[1]);
  const deck = () => { const now = Date.now(); return NET.CARDS.filter(c => !ch || c[0] === ch).map(c => ({c, s: P().cards[cid(c)]})).filter(x => !x.s || x.s.due <= now).sort((a, b) => (a.s ? a.s.due : 0) - (b.s ? b.s.due : 0)); };
  const head = () => `<h2>ExamAlert flashcards</h2><p class="mute">Short must-know facts in the spirit of the Exam Cram ExamAlerts. Tap the card to flip it.</p><div class="chips"><button data-ch="0" class="${!ch ? 'sel' : ''}">All</button>${Object.entries(NET.CHAPTERS).map(([k, n]) => `<button data-ch="${k}" class="${+k === ch ? 'sel' : ''}" title="${esc(n)}">Ch ${k} · ${esc(n)}</button>`).join('')}</div>`;
  const draw = () => { const d = deck(), x = d[0], seen = NET.CARDS.filter(c => (!ch || c[0] === ch) && P().cards[cid(c)]).length, tot = NET.CARDS.filter(c => !ch || c[0] === ch).length;
    app.innerHTML = sheet('Flashcards', `${head()}<p class="pill">${d.length} due · ${seen} of ${tot} seen</p>${x ? `<div class="flash" id="fc" role="button" tabindex="0" aria-label="Flashcard. Press to flip."><div><span class="tape">CH ${x.c[0]} · ${esc(NET.CHAPTERS[x.c[0]])}</span><p style="font-family:var(--h);font-size:26px;margin-top:12px">${esc(x.c[1])}</p><p class="mute" style="font-size:14px">Tap or press space to reveal</p></div></div><div class="row" id="fc-b" style="margin-top:10px" hidden><button class="ok" id="fc-ok">Got it</button><button class="no" id="fc-no">Again</button></div>` : `<div class="flash"><div><p style="font-family:var(--h);font-size:24px">All caught up</p><p class="mute">Cards you know come back after 1, 3, 7 and 21 days.</p></div></div>`}`);
    app.querySelectorAll('[data-ch]').forEach(b => b.onclick = () => { ch = +b.dataset.ch; draw(); });
    if (!x) return; const fc = $('#fc');
    const flip = () => { fc.innerHTML = `<div><span class="tape">CH ${x.c[0]}</span><p style="font-weight:600;margin-top:10px">${esc(x.c[1])}</p><p style="font-size:19px">${esc(x.c[2])}</p></div>`; $('#fc-b').hidden = false; $('#fc-ok').focus({preventScroll: true}); };
    fc.onclick = flip; fc.onkeydown = e => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); flip(); } };
    const grade = ok => { const p = P(), k = cid(x.c), s = p.cards[k] || {b: 0}; s.b = ok ? Math.min(CARD_GAP.length - 1, s.b + 1) : 0; s.due = Date.now() + (ok ? CARD_GAP[s.b] * 864e5 : 6e4); p.cards[k] = s; if (ok) p.xp += 1; save(); beep(ok ? 'ok' : 'tick'); draw(); };
    $('#fc-ok').onclick = () => grade(true); $('#fc-no').onclick = () => grade(false); };
  draw();
};

// ---------- glossary ----------
NET.pages.glossary = () => {
  app.innerHTML = sheet('Glossary', `<h2>Acronym glossary</h2><input type="search" id="gl-s" placeholder="Search acronyms or meanings" aria-label="Search glossary" style="width:100%;max-width:480px;margin:10px 0"><p class="pill" id="gl-n"></p><ul class="gl" id="gl-l"></ul>`);
  const draw = () => { const q = $('#gl-s').value.trim().toLowerCase(), rows = S.ACR.filter(([a, e]) => !q || a.toLowerCase().includes(q) || e.toLowerCase().includes(q) || (S.CLUE[a] || '').toLowerCase().includes(q));
    $('#gl-n').textContent = `${rows.length} of ${S.ACR.length}`; $('#gl-l').innerHTML = rows.map(([a, e]) => `<li><b>${esc(a)}</b>${esc(e)}${S.CLUE[a] ? `<br><span class="mute" style="font-size:14px">${esc(S.CLUE[a])}</span>` : ''}</li>`).join(''); };
  $('#gl-s').oninput = draw; draw();
};
})();
