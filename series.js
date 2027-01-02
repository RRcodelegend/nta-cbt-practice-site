/* The test series page: the list of mocks, the public ranking, and a student's analysis. */
{
const { $, esc, hms, ms, fmtM, span, LS, toast, ask, copy, loadScript, waLink } = UI, K = MockKit, { when } = K, main = $('main');
const many = (n, w) => `${n.toLocaleString('en-IN')} ${w}${n === 1 ? '' : 's'}`, one = n => fmtM(Math.round(n * 10) / 10), pc = n => n === null ? '–' : Math.round(n) + '%', width = (v, max) => Math.max(0, Math.min(100, 100 * v / (max || 1)));
const secret = () => K.who().secret, myName = () => LS.get('who')?.name || '', show5 = c => c.replace(/^(.{5})/, '$1-');
const fail = (e, again) => { main.innerHTML = `<div class="wrap"><h1>This page could not load</h1><p>${esc(e.message)}</p><div class="row" style="margin-top:14px"><button type="button" class="b blue" id="again">Try again</button><a href="#">See all mocks</a></div></div>`; $('again').onclick = again; };

/* ---------- names and codes ---------- */
const keepName = v => LS.set('who', { ...K.who(), name: v });
async function askName(first) {
  let now = myName();
  for (let msg = ''; ;) {
    const r = await ask(`<h2>Your name in the ranking</h2><p>Everyone can see it, so use a first name or nickname. Do not use your full name, phone number or email.</p><input type="text" id="nm" maxlength="24" autocomplete="nickname" aria-label="Name in the ranking" value="${esc(now)}"><p class="err" role="alert">${esc(msg)}</p>${first ? '<p class="note">Only this name, your answers and your times are saved.</p>' : ''}`, [['', 'Cancel', 'white'], ['ok', first ? 'Continue' : 'Save', 'green']]);
    if (!r) return false; const v = now = $('nm').value.trim().replace(/\s+/g, ' ');
    if (v.length < 2 || /[<>]/.test(v)) { msg = 'Enter at least 2 letters.'; continue; } if (/@/.test(v) || v.replace(/\D/g, '').length > 5) { msg = 'Do not use a phone number or email.'; continue; }
    if (keepName(v)) return true; msg = 'This browser is not saving anything, so it cannot take ranked mocks. Leave private browsing, or allow this site to save data.';
  }
}
/* One box for both kinds of code: a pass someone bought, or a student's own code from another browser. */
/* A mock that has ended, or was submitted, but has not reached the server. */
const unsent = () => { const a = LS.get('mAtt'); return a?.ser ? a.done || a.left - (Date.now() - a.ser.seen) / 1000 <= 0 ? 'ended' : 'going' : ''; };
async function useCode() {
  if (unsent()) return ask('<h2>Finish your mock first</h2><p>A mock in this browser has not been sent yet. Open it, submit it, then enter the code.</p>', [['', 'Close', 'blue']]);
  let was = '';
  for (let msg = ''; ;) {
    const r = await ask(`<h2>Enter a code</h2><p>Use your pass code, or your own code from another phone or browser to get your results back.</p><input type="text" id="cd" maxlength="16" autocomplete="off" autocapitalize="characters" spellcheck="false" aria-label="Code" placeholder="ABCDE-FGHJK" value="${esc(was)}"><p class="err" role="alert">${esc(msg)}</p>`, [['', 'Cancel', 'white'], ['ok', 'Use code', 'green']]);
    if (!r) return; was = $('cd').value.trim(); if (!was) { msg = 'Enter the code.'; continue; }
    if (!myName() && !await askName(true)) return;
    try { const x = await K.rpc('series_use', { p_secret: secret(), p_name: myName(), p_code: was }); if (x.back) { keepName(x.back); if (x.was) await ask(`<h2>Welcome back, ${esc(x.back)}</h2><p>Results taken in this browser before now are kept under another code. Save it if you want them back: <b class="code">${show5(x.was)}</b></p>`, [['', 'I have saved it', 'blue']]); else toast(x.same ? 'That code is already in use here.' : `Welcome back, ${x.back}. Your results are here.`); } else toast(`Your pass is active until ${new Date(x.pass).toLocaleDateString(undefined, { dateStyle: 'medium' })}.`); return route(); }
    catch (e) { msg = e.message; }
  }
}
async function buyPass() {
  const p = SERIES.pass, rs = `₹${p.price.toLocaleString('en-IN')}`, upi = p.upi && UI.upiLink(p), text = `Hello, I have paid ${rs} for the mock test series (${p.name}). Please send my pass code. Payment screenshot attached.`;
  if (!upi && !p.payLink || !p.whatsapp && !p.email) { if (await ask('<h2>This mock needs a pass</h2><p>Passes are not on sale yet. If you already have a code, you can enter it now.</p>', [['', 'Close', 'white'], ['code', 'Enter a code', 'blue']])) useCode(); return; }
  if (upi && !globalThis.qrcode) await loadScript('vendor/qrcode.js').catch(console.error);
  const r = await ask(`<h2>Series pass: ${rs}</h2><p>${esc(p.name)}.</p><ol class="payway"><li>${upi ? `Pay <b>${rs}</b> with any UPI app to <b>${esc(p.upi)}</b>${p.payee ? ` (${esc(p.payee)})` : ''}.` : `Pay <b>${rs}</b> on the secure payment page.`}
    <div class="qr2">${upi && globalThis.qrcode ? UI.qrSvg(upi, `UPI code to pay ${rs}`) : ''}<div class="row">${upi ? `<a class="b blue onphone" href="${esc(upi)}">Open my UPI app</a>` : ''}${p.payLink ? `<a class="b ${upi ? 'white' : 'blue'}" href="${esc(p.payLink)}" target="_blank" rel="noopener">Pay by card or net banking</a>` : ''}</div></div></li>
    <li><a href="${esc(p.whatsapp ? waLink(p.whatsapp, text) : `mailto:${p.email}?subject=${encodeURIComponent('Series pass')}&body=${encodeURIComponent(text)}`)}" target="_blank" rel="noopener">Send the payment screenshot</a> and you will get a pass code.</li><li>Enter the code here. Keep it: it also brings your results to another phone.</li></ol>`, [['', 'Close', 'white'], ['code', 'Enter my code', 'green']]);
  if (r) useCode();
}

/* ---------- the list ---------- */
const HERO = `<section class="hero"><div><h1>Full mock tests, ranked against everyone who takes them</h1><p>Sit the test on a TCS iON style exam screen. When you submit, see your rank, your percentile and where each mark went.</p><div class="row"><button type="button" class="b orange big" data-do="mocks">See the mocks</button><a class="ghost" href="#sample">See a sample analysis</a></div><p class="free">No sign-up. You choose the name others see.</p></div>
  <a class="peek" href="#sample" aria-label="See a sample analysis"><div class="ptop"><b>IAT full mock</b><span>Sample ranking of 347 students</span></div><div class="prank"><span><b>1</b>Diya H<em>224</em></span><span><b>2</b>Keerthi T<em>215</em></span><span><b>3</b>Diya J<em>203</em></span><i>…</i><span class="you"><b>41</b>You<em>161</em></span></div></a></section>`;
function card(m, pass) {
  const x = m.mine, lock = !m.free && !pass && !x.going, left = m.count ? `${many(m.count, 'student')} ranked. Top score ${fmtM(m.top)} of ${fmtM(m.n * m.cfg.pos)}.` : m.open && !m.closed ? 'Nobody has been ranked yet. Be the first.' : '';
  const time = !m.open ? `Opens ${when(m.opens)}.${m.closes ? ` Ranking closes ${when(m.closes)}.` : ''}` : m.closes ? m.closed ? 'The ranking has closed. You can still take this mock for practice.' : `Ranking closes ${when(m.closes)}. Solutions open ${when(m.solutions)}.` : '';
  const me = x.going ? 'In progress. The clock is running.' : x.rank ? `Your rank: ${x.rank} of ${m.count}${m.closes && !m.closed ? ' so far' : ''}, with ${fmtM(x.marks)} marks` : x.done ? `You scored ${fmtM(x.marks)} (not ranked)` : x.tries ? 'Started but not submitted' : '';
  return `<article class="mk"><div><h2>${esc(m.title)}</h2><p>${m.n} questions · ${span(m.cfg.minutes)} · ${m.cfg.secs.map(s => esc(s.name)).join(', ')}</p>${m.free || pass ? '' : '<p>Needs a series pass.</p>'}${left ? `<p>${left}</p>` : ''}${time ? `<p>${time}</p>` : ''}${me ? `<p class="me">${me}</p>` : ''}</div>
    <div class="row">${m.count ? `<a class="b white" href="#board=${m.id}">Ranking</a>` : ''}${x.done ? `<a class="b blue" href="#result=${m.id}">See analysis</a>` : ''}${!m.open ? '' : lock ? '<button type="button" class="b orange" data-do="buy">Get the pass</button>' : `<button type="button" class="b ${x.done && !x.going ? 'white' : 'orange'}" data-go="${m.id}">${x.going ? 'Resume' : x.tries || m.closed ? 'Take for practice' : 'Start mock'}</button>`}</div></article>`;
}
async function drawList(my) {
  const how = `<section><h2>How the ranking works</h2><p>Your first attempt at each mock is ranked, and later ones are practice. Marks are worked out on the server, not on your phone. With equal marks, fewer wrong answers ranks higher, then less time. Blank papers are not ranked.</p></section>`;
  if (!K.on()) { main.innerHTML = `${HERO}<div class="wrap"><section id="mocks"><h2>Mocks</h2><p class="say">${K.leak() ? '<b>The series is switched off: series-config.js holds a secret key.</b> Anyone can read that file. Put the publishable key there, then delete the secret key in Supabase and make a new one.' : 'The first mock opens soon.'}</p></section>${how}</div>`; }
  else {
    const l = await K.rpc('series_list', { p_secret: secret() }); if (my !== turn) return; if (l.name && l.name !== myName()) keepName(l.name);
    const old = l.mocks.some(m => m.mine.tries), done = l.mocks.filter(m => m.mine.rank), sell = l.mocks.some(m => !m.free) && !l.pass;
    main.innerHTML = `${old ? '' : HERO}<div class="wrap">${unsent() === 'ended' ? '<p class="say">Your last mock has not been sent yet. <a href="./">Send it now</a></p>' : ''}<section id="mocks"><${old ? 'h1' : 'h2'}>Mocks</${old ? 'h1' : 'h2'}>${l.pass ? `<p>Your pass is active until ${new Date(l.pass).toLocaleDateString(undefined, { dateStyle: 'medium' })}.</p>` : ''}<div class="mocks">${l.mocks.map(m => card(m, l.pass)).join('') || '<p class="say">The first mock opens soon.</p>'}</div></section>
      ${done.length > 1 ? `<section><h2>Your progress</h2><p>Percentile in each ranked mock: the share of students who scored the same as you or less.</p><div class="bars trend">${done.map(m => `<div class="hbar"><span>${esc(m.title)}</span><span class="track"><i style="width:${width(m.mine.pct, 100)}%"></i></span><b>${m.mine.pct}</b></div>`).join('')}</div></section>` : ''}
      <section><h2>${l.name ? 'You' : 'Been here before?'}</h2>${l.name ? `<p>Name in the ranking: <b>${esc(l.name)}</b> <button type="button" class="link" data-do="name">Change</button></p><p>Your code: <b class="code">${show5(l.code)}</b> <button type="button" class="link" data-do="copy" data-code="${show5(l.code)}">Copy</button></p><p>Save this code and keep it private. It brings your results back on another phone, or if this browser is cleared. iPhones can clear a site's data after 7 days without a visit.</p>` : '<p>If you took a mock on another phone or browser, enter your code to get your results back.</p>'}<p><button type="button" class="b white" data-do="code">Enter a code</button>${sell ? ' <button type="button" class="b white" data-do="buy">Get the series pass</button>' : ''}</p></section>${how}</div>`;
  }
  main.onclick = async e => {
    const b = e.target.closest('[data-go],[data-do]'); if (!b) return; const d = b.dataset;
    if (d.go) { if (myName() || await askName(true)) location.href = `./#mock=${d.go}`; }
    else if (d.do === 'mocks') $('mocks').scrollIntoView({ behavior: 'smooth' }); else if (d.do === 'code') useCode(); else if (d.do === 'buy') buyPass(); else if (d.do === 'copy') copy(d.code, 'Code copied. Keep it somewhere safe.');
    else if (d.do === 'name') { const was = myName(); if (await askName()) try { await K.rpc('series_name', { p_secret: secret(), p_name: myName() }); toast('Your name is changed in every ranking.'); route(); } catch (x) { keepName(was); toast(x.message); } }
  };
}

/* ---------- ranking ---------- */
function board(rows, cfg) {
  let last = 0, n = 0; const many1 = cfg.secs.length > 1;
  return `<div class="scroll"><table class="tbl rank"><thead><tr><th>Rank</th><th class="l">Name</th><th>Marks</th>${many1 ? cfg.secs.map(s => `<th class="hide-s">${esc(s.name)}</th>`).join('') : ''}<th class="hide-s">Correct</th><th>Wrong</th><th>Time</th></tr></thead><tbody>${rows.map(r => {
    const gap = last && r.rk > last && r.rk > n + 1 ? `<tr class="gap"><td colspan="${6 + (many1 ? cfg.secs.length : 0)}">…</td></tr>` : ''; if (r.rk !== last) n = r.rk - 1; last = r.rk; n++;
    return `${gap}<tr class="${r.me ? 'me' : ''}"><td>${r.rk}</td><td class="l">${esc(r.name)}${r.me ? ' (you)' : ''}</td><td><b>${fmtM(r.marks)}</b></td>${many1 ? r.secs.map(v => `<td class="hide-s">${fmtM(v)}</td>`).join('') : ''}<td class="hide-s">${r.ok}</td><td>${r.no}</td><td>${hms(r.used)}</td></tr>`;
  }).join('')}</tbody></table></div>`;
}
async function drawBoard(id, my) {
  const b = await K.rpc('series_board', { p_secret: secret(), p_mock: id }); if (my !== turn) return; if (!b) throw Error('This mock is not available.'); const shut = b.closes && new Date(b.closes) < new Date();
  main.innerHTML = `<div class="wrap"><p class="back"><a href="#">All mocks</a></p><h1>${esc(b.title)}: ranking</h1><p class="intro">${many(b.count, 'student')} ranked, by first attempt.${b.count > 100 ? ' This shows the top 100 and you.' : ''}${b.closes ? shut ? ' The ranking has closed.' : ` Ranking closes ${when(b.closes)}.` : ''}</p>${b.rows.length ? board(b.rows, b.cfg) : '<p class="say">Nobody has been ranked yet.</p>'}</div>`;
}

/* ---------- analysis ---------- */
function spread(r, max) {
  const all = r.spread || [], lo = Math.min(0, all[0]?.[0] ?? 0, r.marks), step = [5, 10, 20, 25, 40, 50, 100].find(s => (max - lo) / s <= 12) || 100, a = Math.floor(lo / step), n = Math.ceil((max + 1e-6) / step) - a, bin = v => Math.min(n - 1, Math.floor(v / step) - a), c = Array(n).fill(0);
  all.forEach(([v, k]) => c[bin(v)] += k); const top = Math.max(1, ...c), mine = bin(r.marks), t = (x, i) => `${fmtM((a + i) * step)} to ${fmtM((a + i + 1) * step)} marks: ${many(x, 'student')}`;
  return `<div class="cols">${c.map((x, i) => `<button type="button" class="${i === mine ? 'me' : ''}" title="${t(x, i)}" aria-label="${t(x, i)}${i === mine ? ', including your score' : ''}"><b>${x || ''}</b><i style="height:${78 * x / top}%"></i></button>`).join('')}</div><div class="edges">${Array.from({ length: n + 1 }, (_, i) => `<span><i>${n > 8 && i % 2 ? '' : fmtM((a + i) * step)}</i></span>`).join('')}</div><p class="note">The orange bar is the band with your score, ${fmtM(r.marks)}.</p>`;
}
const LAB = { 1: 'Correct', 0: 'Wrong', '-': 'Not answered' };
function qBody(r, q) {
  const Q = r.questions[q.i], key = r.answers[q.i], L = r.cfg.labels, mine = r.ans[q.i], tot = q.n;
  const opts = Q.o ? `<ol>${Q.o.map((o, i) => { const k = key === 'ABCD'[i], me = mine === String(i); return `<li class="${k ? 'key' : me ? 'bad' : ''}"><b>(${L[i]})</b><span>${K.rich(o)}</span><em>${[k ? 'Correct answer' : '', me ? 'Your answer' : '', tot ? `${Math.round(100 * q.picks[i] / tot)}% chose this` : ''].filter(Boolean).join('<br>')}</em></li>`; }).join('')}</ol>${key === '*' ? '<p>Everyone got full marks for this question.</p>' : ''}` : `<p>Your answer: <b>${esc(mine ?? '–')}</b>. Correct answer: <b>${esc(key === '*' ? 'full marks to everyone' : key.replace(':', ' to '))}</b>.</p>`;
  return `<div class="tq"><p>${K.rich(Q.t)}</p>${opts}</div><div class="facts"><span>Your time <b>${ms(q.mine)}</b></span><span>Average <b>${ms(q.avg)}</b></span>${q.tok !== null ? `<span>Average when correct <b>${ms(q.tok)}</b></span>` : ''}<span>Topper <b>${ms(q.top)}</b>, ${LAB[q.topg]?.toLowerCase() ?? '–'}</span><span>Got it right <b>${pc(q.rate)}</b></span></div><div class="sol"><b>Solution</b><br>${K.rich(r.notes[q.i].s)}</div>`;
}
const grid = (r, name, l, extra, cut) => `<div class="scroll"><table class="tbl${cut && l.length > cut ? ' cut' : ''}"><thead><tr><th class="l">${name}</th><th class="hide-s">Questions</th><th>Correct</th><th>Wrong</th><th class="hide-s">Not answered</th><th class="hide-s">Accuracy</th><th>Marks</th><th class="hide-s">Your time</th></tr></thead><tbody>${l.map((x, i) => `<tr${cut && i >= cut ? ' class="more"' : ''}><td class="l">${esc(x.name)}<small>${extra ? esc(r.cfg.secs[x.sec].name) : ''}<span class="show-s">${extra ? ', ' : ''}${ms(x.time)}</span></small></td><td class="hide-s">${x.n}</td><td>${x.ok}</td><td>${x.no}</td><td class="hide-s">${x.skip}</td><td class="hide-s">${pc(x.acc)}</td><td><b>${fmtM(x.marks)}</b> / ${fmtM(x.max)}</td><td class="hide-s">${ms(x.time)}</td></tr>`).join('')}</tbody></table></div>${cut && l.length > cut ? `<button type="button" class="link" data-more>Show all ${l.length} chapters</button>` : ''}`;
const FIL = { all: ['All', () => true], no: ['Wrong', q => q.g === '0'], skip: ['Not answered', q => q.g === '-'], easy: ['Missed easy ones', q => q.easy && q.g !== '1'], slow: ['Took too long', q => q.slow], ok: ['Correct', q => q.g === '1'] };
function deep(r, a, few) {
  const c = a.cost, low = Math.round(a.chapters.reduce((x, y) => x + y.lost, 0)), box = (b, t, k, l) => `<div><b>${b}</b><span>${t}</span>${k && a.qs.some(FIL[k][1]) ? `<button type="button" class="link" data-f="${k}">${l}</button>` : ''}</div>`, sunk = c.sunk.reduce((x, q) => x + q.mine, 0);
  /* The rank this paper would have with more marks. Ties are broken by wrong answers and time, so it is the best place for those marks. */
  const rankAt = m => 1 + (r.spread || []).reduce((x, [v, n]) => x + (v > m ? n : 0), 0), gain = n => { const k = rankAt(r.marks + n); return !few && n > 0 && k < r.rank ? ` With ${n === 1 ? 'it' : 'them'} you would rank about ${k}.` : ''; };
  return `<section><h2>Where your marks went</h2><p>You dropped ${fmtM(low)} of ${fmtM(a.max)} marks.</p><div class="costs">
      ${box(fmtM(c.neg), a.all.no ? `${c.neg === 1 ? 'mark' : 'marks'} lost to negative marking, on ${many(a.all.no, 'wrong answer')}.${gain(c.neg)}` : 'marks lost to negative marking', 'no', 'See wrong answers')}
      ${c.miss.length ? box(fmtM(c.missMarks), `marks lost on ${many(c.miss.length, 'easy question')}${few ? '' : `${c.miss.length > 1 ? ', each' : ','} answered correctly by at least 60% of students`}.${gain(c.missMarks)}`, 'easy', 'See missed easy questions') : box('None', `easy questions missed.${few ? '' : ' You got every question that at least 60% of students got right.'}`)}
      ${c.sunk.length ? box(ms(sunk), `spent on ${many(c.sunk.length, 'question')} that took you far longer than average and still earned nothing.`, 'slow', 'See slow questions') : box('None', 'questions where you spent far longer than average for nothing.')}</div></section>
    <section><h2>Time</h2><p>You spent ${ms(c.time.ok)} on questions you got right, ${ms(c.time.no)} on wrong answers and ${ms(c.time.skip)} on questions you left.${r.away ? ` You left the test screen ${many(r.away, 'time')}.` : ''}</p>
      <div class="scroll"><table class="tbl"><thead><tr><th class="l">Part of the test</th><th>Answers saved</th><th>Correct</th><th class="hide-s">Accuracy</th><th>Marks</th></tr></thead><tbody>${a.parts.map(x => `<tr><td class="l nw">${x.from} to ${x.to} min</td><td>${x.n}</td><td>${x.ok}</td><td class="hide-s">${pc(x.acc)}</td><td><b>${fmtM(x.marks)}</b></td></tr>`).join('')}</tbody></table></div></section>
    <section><h2>By section</h2>${grid(r, 'Section', a.secs)}</section>
    <section><h2>By chapter</h2><p>The chapters that cost you the most marks come first.</p>${grid(r, 'Chapter', a.chapters, true, 12)}</section>
    <section><h2>By difficulty</h2>${grid(r, 'Level', a.levels.map(x => ({ ...x, name: x.name[0].toUpperCase() + x.name.slice(1) })))}</section>
    <section id="qs"><h2>Questions and solutions</h2><div class="chips">${Object.entries(FIL).map(([k, [t, f]]) => `<button type="button" data-chip="${k}" aria-pressed="${k === 'all'}">${t} (${a.qs.filter(f).length})</button>`).join('')}</div><div id="ql"></div></section>`;
}
function drawResult(r, id, sample) {
  const c = r.cfg, few = r.count < 10, top = r.top, ranked = r.ranked, a = r.due ? null : K.analyse(r), max = c.secs.reduce((x, s) => x + s.n, 0) * c.pos, so = r.closes && !(new Date(r.closes) < new Date()) ? ' so far' : '';
  const vs = (name, you, t, av, mx, below) => `<div><h3>${esc(name)}${few ? '' : ` <span>Percentile ${K.pctl(below, r.count)}</span>`}</h3>${[['you', 'You', you], ['best', 'Topper', t], ['avg', 'Average', av]].map(([k, l, v]) => `<div class="ln ${k}"><span>${l}</span><span class="track"><i style="width:${width(v, mx)}%"></i></span><b>${one(v)} / ${fmtM(mx)}</b></div>`).join('')}</div>`;
  const why = r.nth > 1 ? `This is attempt ${r.nth}, for practice. Only your first attempt can be ranked.` : r.after ? 'This attempt is not ranked, because you started after the ranking closed.' : r.blank ? 'This attempt is not ranked, because no question was answered.' : r.late ? 'This attempt is not ranked, because it arrived more than 10 minutes after the test ended.' : 'This attempt was taken out of the ranking.';
  main.innerHTML = `<div class="wrap"><p class="back"><a href="#">All mocks</a></p><h1>${esc(r.title)}: your analysis</h1>
    ${sample ? '<p class="say">This is a sample. The students and their marks are made up.</p>' : ''}
    <div class="rankcard"><div class="big1"><b>${r.rank.toLocaleString('en-IN')}<small> of ${(ranked ? r.count : r.count + 1).toLocaleString('en-IN')}</small></b>${ranked ? 'Your rank' + so : 'Where this attempt would rank'}</div>${few ? '' : `<div><b>${K.pctl(r.below, r.count)}</b>Percentile</div>`}<div><b>${fmtM(r.marks)}<small> / ${fmtM(max)}</small></b>Your marks</div><div><b>${top ? fmtM(top.marks) : '–'}</b>Topper</div><div><b>${r.avg ?? '–'}</b>Average</div><div><b>${r.ok + r.no ? pc(100 * r.ok / (r.ok + r.no)) : '–'}</b>Accuracy</div><div><b>${hms(r.used)}</b>Time taken</div></div>
    ${ranked ? '' : `<p class="say">${why}</p>`}${few ? '<p class="note" style="margin-top:12px">Your percentile appears once 10 students are ranked.</p>' : ''}
    ${r.due ? `<p class="say"><b>Solutions open ${when(r.due)}.</b> They wait until everyone has finished, so that nobody can use them in the ranking. Come back to this page then for the answer key, your chapters and every question.</p>` : ''}
    <div class="row" style="margin-top:16px">${ranked ? '<button type="button" class="b green" id="share">Share my rank</button>' : ''}${sample ? '' : `<a class="b white" href="#board=${id}">Full ranking</a>`}${(r.tries || []).length > 1 ? `<label class="inline">Attempt <select id="tries">${r.tries.map(n => `<option ${n === r.nth ? 'selected' : ''}>${n}</option>`).join('')}</select></label>` : ''}</div>
    <section><h2>Ranking</h2><p>${many(r.count, 'student')} ranked${so}.${r.closes && !so ? '' : ' Your rank can change as more students attempt.'}</p>${r.rows ? board(r.rows, c) : '<p class="say">Nobody has been ranked yet.</p>'}</section>
    ${r.spread ? `<section class="hist"><h2>Where you stand</h2><p>How many students scored in each band of marks.</p>${spread(r, max)}</section>` : ''}
    ${top ? `<section><h2>You, the topper and the average</h2><div class="vs">${c.secs.map((s, k) => vs(s.name, r.secs[k], top.secs[k], r.avgsecs[k], s.n * c.pos, r.belowsecs[k])).join('')}</div></section>` : ''}
    ${a ? deep(r, a, few) : ''}</div>`;
  const list = k => { document.querySelectorAll('[data-chip]').forEach(b => b.setAttribute('aria-pressed', b.dataset.chip === k)); $('ql').innerHTML = a.qs.filter(FIL[k][1]).map(q => `<details class="qr" data-q="${q.i}"><summary><span class="no">Q${q.i + 1}</span><span class="tag g${q.g === '-' ? 's' : q.g}">${LAB[q.g]}</span><span>${esc(q.ch)}</span><span>${ms(q.mine)}, average ${ms(q.avg)}</span><span>${pc(q.rate)} got it right</span></summary></details>`).join('') || '<p>None here.</p>'; };
  if (a) { list('all'); $('ql').addEventListener('toggle', e => { const d = e.target; if (d.open && !d.querySelector('.qbody')) d.insertAdjacentHTML('beforeend', `<div class="qbody">${qBody(r, a.qs[+d.dataset.q])}</div>`); }, true); }
  main.onclick = e => { const k = e.target.closest('[data-chip]')?.dataset.chip, f = e.target.closest('[data-f]')?.dataset.f, m = e.target.closest('[data-more]'); if (k) list(k); if (f) { list(f); $('qs').scrollIntoView(); } if (m) { m.previousElementSibling.querySelector('.cut').classList.remove('cut'); m.remove(); } };
  if ($('tries')) $('tries').onchange = e => location.hash = `#result=${id}&n=${e.target.value}`;
  if ($('share')) $('share').onclick = async () => { const text = `I ranked ${r.rank} of ${r.count}${so} in ${r.title}, with ${fmtM(r.marks)} of ${fmtM(max)} marks.${sample ? '' : ` Try it: ${UI.home}series.html`}`; if (navigator.share) try { return await navigator.share({ text }); } catch (e) { if (e.name === 'AbortError') return; } copy(text, 'Copied. Paste it anywhere.'); };
}

/* ---------- which page ---------- */
let turn = 0;
async function route() {
  const my = ++turn, h = location.hash, b = h.match(/^#board=([a-z0-9-]+)$/), x = h.match(/^#result=([a-z0-9-]+)(?:&n=(\d+))?$/); main.onclick = null; main.innerHTML = '<p class="wrap" role="status">Loading…</p>'; scrollTo(0, 0);
  try {
    if (h === '#sample') { await Promise.all([K.loadMaths(), globalThis.hasSample ||= loadScript('series-sample.js')]); if (my === turn) drawResult(SERIES_SAMPLE, '', true); }
    else if (x) { const [r] = await Promise.all([K.rpc('series_result', { p_secret: secret(), p_mock: x[1], p_nth: x[2] ? +x[2] : null }), K.loadMaths()]); if (my === turn) drawResult(r, x[1]); }
    else if (b) await drawBoard(b[1], my); else await drawList(my);
  } catch (e) { console.error(e); if (my === turn) fail(e, route); }
}
addEventListener('hashchange', route); route();
}
