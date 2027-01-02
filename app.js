{
const { $, esc, hms, ms, fmtM, span, LS, toast, ask } = UI;      // shared with the test series, in ui.js
pdfjsLib.GlobalWorkerOptions.workerSrc = 'vendor/pdf.worker.min.js';

/* ---------- saved data: settings and progress in localStorage (LS), the PDF in IndexedDB ---------- */
const idb = (mode, fn) => new Promise(res => {
  try {
    const o = indexedDB.open('cbt-practice', 1);
    o.onupgradeneeded = () => o.result.createObjectStore('kv');
    o.onerror = () => res(null);
    o.onsuccess = () => { const db = o.result, t = db.transaction('kv', mode), r = fn(t.objectStore('kv')); t.oncomplete = () => { db.close(); res(r.result ?? true); }; t.onabort = t.onerror = () => { db.close(); res(null); }; };
  } catch { res(null); }
});

/* ---------- settings ---------- */
const PRESETS = {
  iat: { label: 'IAT', title: 'IISER Aptitude Test (mock)', secs: [['Biology', 15], ['Chemistry', 15], ['Mathematics', 15], ['Physics', 15]], min: 180, pos: 4, neg: 1, labels: 'ABCD', calc: true },
  jee: { label: 'JEE Main', title: 'JEE Main (mock)', secs: [['Mathematics', 25, 5], ['Physics', 25, 5], ['Chemistry', 25, 5]], min: 180, pos: 4, neg: 1, labels: '1234', calc: false },
  neet: { label: 'NEET', title: 'NEET (mock)', secs: [['Physics', 45], ['Chemistry', 45], ['Biology', 90]], min: 180, pos: 4, neg: 1, labels: '1234', calc: false },
  custom: { label: 'Custom', title: 'Practice test', secs: [['Questions', 30]], min: 120, pos: 4, neg: 1, labels: 'ABCD', calc: true },
};
const mkSecs = p => PRESETS[p].secs.map(([name, n, num = 0]) => ({ name, n, num }));
const fresh = p => { const q = PRESETS[p]; return { preset: p, minutes: q.min, custom: false, timer: true, auto: true, calc: q.calc, secs: mkSecs(p), pos: q.pos, neg: q.neg, labels: q.labels, cand: '' }; };
let cfg = { ...fresh('iat'), ...(LS.get('cfg') || {}) };
const total = c => c.secs.reduce((a, s) => a + s.n, 0);
const saveCfg = () => LS.set('cfg', cfg);

/* ---------- the paper ---------- */
let pdf = null, pages = [], paper = null;   // paper: {name, regions:{q:[rect]}, key, found, scan, ser}; ser is set for a mock from the test series
let att = null;                             // the attempt in progress or just finished

const calc = new Calculator(document.body);

const SCREENS = ['setup', 'review', 'instr', 'exam', 'result', 'history', 'sent'];
let screen = 'setup';
function show(id) { screen = id; SCREENS.forEach(s => $(s).hidden = s !== id); scrollTo(0, 0); }

const noPaper = () => { paper = pdf = null; pages = []; cache.clear(); };

async function openPdf(buf) {
  const task = pdfjsLib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false });
  task.onPassword = async (give, why) => {
    const r = await ask(`<h2>This PDF needs a password</h2><p>${why === 2 ? 'That password did not work. Try again.' : 'Enter the password to open it.'}</p><input type="text" id="pw" autocomplete="off" aria-label="PDF password">`, [['', 'Cancel', 'white'], ['ok', 'Open', 'blue']]);
    if (r) give($('pw').value); else task.destroy();
  };
  return task.promise;
}

/* ---------- set up screen ---------- */
function drawSetup() {
  $('seriesBar').hidden = !MockKit.on();
  $('presets').innerHTML = Object.entries(PRESETS).map(([k, p]) => `<label><input type="radio" name="preset" value="${k}" ${cfg.preset === k ? 'checked' : ''}><span>${p.label}</span></label>`).join('');
  $('times').innerHTML = [[120, '2 hours'], [150, '2 h 30 min'], [180, '3 hours'], ['c', 'Custom']].map(([v, t]) => `<label><input type="radio" name="time" value="${v}" ${(cfg.custom ? 'c' : cfg.minutes) === v ? 'checked' : ''}><span>${t}</span></label>`).join('');
  $('customWrap').hidden = !cfg.custom; $('customMin').value = cfg.minutes;
  $('timerOn').checked = cfg.timer; $('autoSubmit').checked = cfg.auto; $('autoSubmit').disabled = !cfg.timer; $('calcOn').checked = cfg.calc;
  $('pos').value = cfg.pos; $('neg').value = cfg.neg; $('labels').value = cfg.labels; $('cand').value = cfg.cand;
  drawSecs();
}
function drawSecs() {
  $('secs').innerHTML = cfg.secs.map((s, i) => `<div class="sec"><label>Section<input type="text" data-i="${i}" data-f="name" value="${esc(s.name)}" maxlength="30"></label><label>Questions<input type="number" min="1" max="300" data-i="${i}" data-f="n" value="${s.n}"></label><label>Numerical<input type="number" min="0" max="300" data-i="${i}" data-f="num" value="${s.num}" title="How many at the end of this section take a typed number"></label><button type="button" data-del="${i}" aria-label="Remove section">&#10005;</button></div>`).join('');
  sums();
}
function sums() {
  $('secSum').textContent = `(${total(cfg)} questions, +${cfg.pos} / ${cfg.neg ? '−' + cfg.neg : '0'})`;
  if (paper) {
    const n = paper.found, t = total(cfg), miss = Array.from({ length: t }, (_, i) => i + 1).filter(i => !paper.regions[i - 1]);
    $('foundText').innerHTML = !n
      ? `<b>${paper.scan ? 'This looks like a scanned paper, so the questions could not be separated automatically.' : 'Question numbers were not clear enough to separate automatically.'}</b> You can still start: the full paper will show beside the answer options. Or draw boxes around the questions yourself.`
      : `<b>${n} question${n > 1 ? 's' : ''} found.</b> ${n === t ? 'This matches your settings.' : `Your settings expect ${t}.${miss.length && miss.length < 12 ? ` Not found: question ${miss.join(', ')}.` : ''} Check the cuts, or change the number of questions under Sections and marking.`}${paper.key ? ' An answer key at the end was saved for your result.' : ''}`;
  }
  saveCfg();
}
$('presets').addEventListener('change', e => { cfg = { ...fresh(e.target.value), cand: cfg.cand, timer: cfg.timer, auto: cfg.auto }; if (pdf) detect(); drawSetup(); });
$('times').addEventListener('change', e => { cfg.custom = e.target.value === 'c'; if (!cfg.custom) cfg.minutes = +e.target.value; drawSetup(); if (cfg.custom) $('customMin').focus(); else $('times').querySelector(':checked').focus(); saveCfg(); });
$('customMin').addEventListener('input', e => { const v = +e.target.value; if (v >= 1 && v <= 600) { cfg.minutes = Math.round(v); saveCfg(); } });
$('timerOn').addEventListener('change', e => { cfg.timer = e.target.checked; $('autoSubmit').disabled = !cfg.timer; saveCfg(); });
$('autoSubmit').addEventListener('change', e => { cfg.auto = e.target.checked; saveCfg(); });
$('calcOn').addEventListener('change', e => { cfg.calc = e.target.checked; saveCfg(); });
$('cand').addEventListener('input', e => { cfg.cand = e.target.value; saveCfg(); });
for (const k of ['pos', 'neg']) $(k).addEventListener('input', e => { const v = Math.abs(+e.target.value); if (Number.isFinite(v)) { cfg[k] = v; sums(); } });
$('labels').addEventListener('change', e => { cfg.labels = e.target.value; saveCfg(); });
$('secs').addEventListener('input', e => {
  const s = cfg.secs[e.target.dataset.i], f = e.target.dataset.f; if (!s) return;
  if (f === 'name') s.name = e.target.value; else { const v = Math.floor(+e.target.value); if (v >= (f === 'n' ? 1 : 0) && v <= 300) s[f] = v; }
  sums();
});
$('secs').addEventListener('click', e => { const d = e.target.dataset.del; if (d !== undefined && cfg.secs.length > 1) { cfg.secs.splice(d, 1); drawSecs(); } });
$('addSec').addEventListener('click', () => { cfg.secs.push({ name: 'Section ' + (cfg.secs.length + 1), n: 15, num: 0 }); drawSecs(); });
$('tryCalc').addEventListener('click', () => calc.toggle());

const drop = $('drop');
$('file').addEventListener('change', e => { if (e.target.files[0]) loadFile(e.target.files[0]); e.target.value = ''; });
addEventListener('dragover', e => { e.preventDefault(); if (screen === 'setup') drop.classList.add('over'); });
addEventListener('dragleave', e => { if (!e.relatedTarget) drop.classList.remove('over'); });
addEventListener('drop', e => { e.preventDefault(); drop.classList.remove('over'); if (screen === 'setup' && e.dataTransfer.files[0]) loadFile(e.dataTransfer.files[0]); });

let loading = 0;
async function loadFile(file) {
  const my = ++loading;
  $('startErr').textContent = ''; $('dropTitle').textContent = 'Reading ' + file.name; $('dropSub').textContent = ''; $('prog').hidden = false; $('prog').value = 0; $('found').hidden = true;
  try {
    const buf = await file.arrayBuffer(), keep = buf.slice(0);
    const doc = await openPdf(buf);
    const pg = await PaperParser.readPages(doc, (a, b) => { if (my === loading) $('prog').value = a / b; });
    if (my !== loading) return;
    pdf = doc; pages = pg; cache.clear();
    paper = { name: file.name, regions: {}, key: null, found: 0 };
    att = null; LS.del('att'); LS.del('paper'); $('resume').hidden = true;
    idb('readwrite', s => s.put(keep, 'pdf'));
    $('layout').value = 'auto'; detect();
    dropText();
  } catch (e) {
    if (my !== loading) return;
    console.error(e);
    dropText();
    $('startErr').textContent = 'That file could not be opened. Check that it is a PDF and is not damaged.';
  } finally { if (my === loading) $('prog').hidden = true; }
}
function dropText() {
  drop.classList.toggle('has', !!paper); $('found').hidden = !paper;
  $('dropTitle').textContent = paper ? paper.name : 'Upload the question paper PDF';
  $('dropSub').textContent = paper ? `${pdf.numPages} page${pdf.numPages > 1 ? 's' : ''}. Choose another file to replace it.` : 'Click to choose a file, or drop it here. It stays on your device.';
}
function detect() {
  const mode = $('layout').value === 'auto' ? 'auto' : +$('layout').value;
  const want = cfg.preset === 'custom' ? 1e3 : PRESETS[cfg.preset].secs.reduce((a, s) => a + s[1], 0);
  const r = PaperParser.detect(pages, { want, mode });
  paper.regions = Object.fromEntries(r.regions.map((x, i) => [r.at[i], x]));
  paper.found = r.regions.length; paper.scan = !!r.textless;
  paper.key = r.key;
  if (r.regions.length) {
    if (cfg.preset === 'custom') cfg.secs = r.sections.length ? r.sections.map(s => ({ ...s, num: 0 })) : [{ name: 'Questions', n: Math.max(...r.at) + 1, num: 0 }];
    else if (r.sections.length && r.regions.length === total(cfg) && r.sections.length === cfg.secs.length) {
      const nums = cfg.secs[0].num; cfg.secs = r.sections.map(s => ({ ...s, num: Math.min(nums, s.n) }));   // follow the paper's own order
    }
  }
  drawSecs();
}
$('layout').addEventListener('change', detect);
$('start').addEventListener('click', () => {
  if (!paper) { $('startErr').textContent = 'Upload a question paper PDF first.'; $('file').focus(); return; }
  $('startErr').textContent = ''; calc.hide(); drawInstructions(false); show('instr');
});

/* ---------- drawing PDF pages ---------- */
const cache = new Map();
function pageCanvas(p, scale) {
  const k = p + '@' + scale.toFixed(3);
  if (cache.has(k)) { const v = cache.get(k); cache.delete(k); cache.set(k, v); return v; }
  const pr = (async () => {
    const page = await pdf.getPage(p), vp = page.getViewport({ scale }), c = document.createElement('canvas');
    c.width = Math.ceil(vp.width); c.height = Math.ceil(vp.height);
    await page.render({ canvasContext: c.getContext('2d', { willReadFrequently: true }), viewport: vp }).promise;
    return c;
  })();
  pr.catch(() => cache.delete(k));
  cache.set(k, pr); while (cache.size > 5) cache.delete(cache.keys().next().value);
  return pr;
}
/* Cut one box out of a page, dropping blank space above and below. */
async function cropCanvas(r, css) {
  const dpr = Math.min(devicePixelRatio || 1, 2), sc = Math.min(css * dpr, 4), src = await pageCanvas(r.p, sc);
  const x = Math.max(0, Math.floor(r.x0 * sc)), y = Math.max(0, Math.floor(r.y0 * sc));
  const w = Math.min(src.width - x, Math.ceil((r.x1 - r.x0) * sc)), h = Math.min(src.height - y, Math.ceil((r.y1 - r.y0) * sc));
  if (w < 2 || h < 2) return null;
  const d = src.getContext('2d').getImageData(x, y, w, h).data;
  const ink = row => { for (let i = row * w * 4, e = i + w * 4; i < e; i += 8) if (d[i] < 235 || d[i + 1] < 235 || d[i + 2] < 235) return true; return false; };
  let a = 0, b = h - 1; while (a < b && !ink(a)) a++; while (b > a && !ink(b)) b--;
  if (a >= b) return null;
  a = Math.max(0, a - 4); b = Math.min(h - 1, b + 4);
  const c = document.createElement('canvas'); c.width = w; c.height = b - a + 1;
  c.getContext('2d').drawImage(src, x, y + a, w, c.height, 0, 0, w, c.height);
  c.style.width = w / sc * css + 'px'; c.style.height = c.height / sc * css + 'px';
  return c;
}

/* ---------- check question cuts ---------- */
let rv = { q: 0, p: 1, draw: false, sc: 1 };
$('openReview').addEventListener('click', () => { calc.hide(); rv = { q: 0, p: paper.regions[0]?.[0]?.p || 1, draw: false, sc: 1 }; show('review'); drawReview(); });
$('revDone').addEventListener('click', () => { paper.found = Object.keys(paper.regions).length; if (cfg.preset === 'custom' && cfg.secs.length === 1 && paper.found) cfg.secs[0].n = Math.max(...Object.keys(paper.regions).map(Number)) + 1; drawSecs(); show('setup'); });
let revTok = 0;
async function drawReview() {
  const n = Math.max(total(cfg), ...Object.keys(paper.regions).map(k => +k + 1));
  $('revGrid').innerHTML = Array.from({ length: n }, (_, i) => `<button type="button" data-q="${i}" class="${paper.regions[i] ? 'has' : ''} ${i === rv.q ? 'on' : ''}" aria-label="Question ${i + 1}${paper.regions[i] ? '' : ', no box'}">${i + 1}</button>`).join('');
  $('drawBtn').setAttribute('aria-pressed', rv.draw); $('drawBtn').textContent = rv.draw ? 'Stop drawing' : `Draw box for Q${rv.q + 1}`;
  $('delBox').disabled = !paper.regions[rv.q]; $('pgBoxes').classList.toggle('draw', rv.draw);
  $('pgNo').textContent = `Page ${rv.p} of ${pdf.numPages}`; $('pgPrev').disabled = rv.p <= 1; $('pgNext').disabled = rv.p >= pdf.numPages;
  const my = ++revTok, page = await pdf.getPage(rv.p), vp = page.getViewport({ scale: 1 });
  const css = Math.min(1.5, ($('review').querySelector('.rpage').clientWidth - 4) / vp.width);
  const src = await pageCanvas(rv.p, css * Math.min(devicePixelRatio || 1, 2)); if (my !== revTok) return;
  const c = $('pgCanvas'); c.width = src.width; c.height = src.height; c.style.width = vp.width * css + 'px'; c.getContext('2d').drawImage(src, 0, 0);
  rv.sc = css; rv.w = vp.width; rv.h = vp.height; drawBoxes();
}
function drawBoxes() {
  $('pgBoxes').innerHTML = Object.entries(paper.regions).flatMap(([q, rs]) => rs.filter(r => r.p === rv.p).map(r => `<div data-q="${q}" class="${+q === rv.q ? 'on' : ''}" style="left:${r.x0 * rv.sc}px;top:${r.y0 * rv.sc}px;width:${(r.x1 - r.x0) * rv.sc}px;height:${(r.y1 - r.y0) * rv.sc}px"><b>Q${+q + 1}</b></div>`)).join('');
}
$('revGrid').addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; rv.q = +b.dataset.q; const r = paper.regions[rv.q]; if (r) rv.p = r[0].p; const t = $('revGrid').scrollTop; drawReview(); $('revGrid').scrollTop = t; });
$('pgBoxes').addEventListener('click', e => { const d = e.target.closest('div[data-q]'); if (d && !rv.draw) { rv.q = +d.dataset.q; drawReview(); } });
$('drawBtn').addEventListener('click', () => { rv.draw = !rv.draw; drawReview(); });
$('delBox').addEventListener('click', () => { delete paper.regions[rv.q]; drawReview(); });
$('pgPrev').addEventListener('click', () => { rv.p--; drawReview(); });
$('pgNext').addEventListener('click', () => { rv.p++; drawReview(); });
$('pgBoxes').addEventListener('pointerdown', e => {
  if (!rv.draw) return; e.preventDefault();
  const lay = $('pgBoxes'), b = lay.getBoundingClientRect(), g = document.createElement('div'); g.className = 'on'; lay.append(g); lay.setPointerCapture(e.pointerId);
  const at = ev => [Math.max(0, Math.min(b.width, ev.clientX - b.left)), Math.max(0, Math.min(b.height, ev.clientY - b.top))], [sx, sy] = at(e); let r = null;
  const mv = ev => { const [x, y] = at(ev); r = { x0: Math.min(x, sx), y0: Math.min(y, sy), x1: Math.max(x, sx), y1: Math.max(y, sy) }; Object.assign(g.style, { left: r.x0 + 'px', top: r.y0 + 'px', width: r.x1 - r.x0 + 'px', height: r.y1 - r.y0 + 'px' }); };
  const up = () => {
    lay.removeEventListener('pointermove', mv); lay.removeEventListener('pointerup', up); lay.removeEventListener('pointercancel', up);
    if (!r || r.x1 - r.x0 < 12 || r.y1 - r.y0 < 10) return g.remove();
    const k = b.width / rv.w, rect = { p: rv.p, x0: r.x0 / k, y0: r.y0 / k, x1: r.x1 / k, y1: r.y1 / k };
    const add = $('addPart').checked && paper.regions[rv.q];
    paper.regions[rv.q] = add ? [...add, rect] : [rect];
    if (!$('addPart').checked) rv.q++;
    const t = $('revGrid').scrollTop; drawReview(); $('revGrid').scrollTop = t;
  };
  lay.addEventListener('pointermove', mv); lay.addEventListener('pointerup', up); lay.addEventListener('pointercancel', up);
});

/* ---------- instructions ---------- */
const KEYS = [['nv', 'Not Visited', 'You have not visited the question yet.'], ['na', 'Not Answered', 'You have visited the question but not answered it.'], ['an', 'Answered', 'You have answered the question.'], ['mr', 'Marked for Review', 'You have not answered the question, but marked it for review.'], ['am', 'Answered & Marked for Review', 'You have answered the question and marked it for review. It will be evaluated.']];
/* k: the mock from the test series, or nothing for your own paper. */
function insHtml(c, k) {
  return `<h2>About this test</h2><ol>
    <li>${c.timer ? `Total time is <b>${span(c.minutes)}</b>. The countdown is at the top of the screen.${c.auto ? ' When it reaches zero the test submits itself.' : ' When it reaches zero you can keep working and submit when you are ready.'}` : 'The countdown is off. The screen shows how long you have been working.'}</li>
    <li>There are <b>${total(c)} questions</b>: ${c.secs.map(s => `${esc(s.name)} (${s.n})`).join(', ')}.</li>
    <li>Each correct answer earns <b>${c.pos}</b> marks. ${c.neg ? `Each wrong answer loses <b>${c.neg}</b>.` : 'There is no negative marking.'} Unanswered questions score 0.</li>
    ${c.calc ? '<li>Use the <b>Calculator</b> button at the top of the screen for the scientific calculator. It works by mouse or touch only.</li>' : ''}
    ${k ? `<li>The clock starts when you press Proceed and keeps running if you close this page. To carry on, open this site again on the same device.</li><li>${k.nth ? 'You have started this mock before, so this attempt is for practice and is not ranked.' : k.closed ? 'The ranking for this mock has closed, so this attempt is for practice.' : 'Only your <b>first attempt</b> is ranked, even if you do not finish it. With equal marks, fewer wrong answers ranks higher, then less time.'}</li><li>${k.due ? `Your marks and rank appear as soon as you submit. Solutions open on <b>${k.due}</b>, when everyone has finished.` : 'Your rank, full analysis and solutions appear as soon as you submit.'}</li>` : ''}</ol>
    <h2>Question palette</h2><ul class="keys">${KEYS.map(([k, , t], i) => `<li><span class="st ${k}">${i + 1}</span>${t}</li>`).join('')}</ul>
    <h2>Answering a question</h2><ol>
    <li>Choose an option, then press <b>Save &amp; Next</b>. Your choice is saved only when you press this or <b>Save &amp; Mark for Review</b>.</li>
    <li>Going to another question with <b>Next</b>, <b>Back</b> or the palette does not save a new choice.</li>
    <li>To change an answer, open the question, choose another option and save again. <b>Clear Response</b> removes the answer.</li>
    <li>Move between sections with the tabs above the question at any time.</li></ol>`;
}
function drawInstructions() { const k = paper.ser; $('ibar').textContent = k ? k.title : 'General instructions'; $('itext').innerHTML = insHtml(k ? k.cfg : cfg, k); $('itext').scrollTop = 0; $('agree').checked = false; $('begin').disabled = true; }
$('agree').addEventListener('change', e => $('begin').disabled = !e.target.checked);
$('insBack').addEventListener('click', () => { if (paper.ser) location.href = 'series.html'; else show('setup'); });
$('begin').addEventListener('click', () => {
  if (paper.ser) return beginMock();
  const c = structuredClone(cfg); c.secs.forEach(s => { s.name = s.name.trim() || 'Section'; s.num = Math.min(s.num, s.n); });
  att = { cfg: c, cur: 0, ans: {}, vis: {}, mark: {}, time: {}, left: c.minutes * 60, used: 0, key: paper.key || {}, done: false };
  LS.set('paper', { name: paper.name, regions: paper.regions, found: paper.found, scan: paper.scan, key: paper.key });
  calc.reset(); enterExam();
});

/* ---------- exam ---------- */
let draft = null, zoom = 1, fullView = false, viewing = false, qTok = 0, tick = null, lastT = 0, saveT = 0;
const secOf = i => { let a = 0; for (let s = 0; s < att.cfg.secs.length; s++) { const n = att.cfg.secs[s].n; if (i < a + n) return { s, from: a, k: i - a, ...att.cfg.secs[s] }; a += n; } return null; };
const isNum = i => { const s = secOf(i); return s.k >= s.n - s.num; };
const count = () => total(att.cfg);
const status = i => att.ans[i] !== undefined ? (att.mark[i] ? 'am' : 'an') : att.mark[i] ? 'mr' : att.vis[i] ? 'na' : 'nv';
const persist = () => { if (att) LS.set(att.ser ? 'mAtt' : 'att', att); };   // a mock never replaces your own unfinished paper

function enterExam(view = false) {
  viewing = view; show('exam');
  $('eName').textContent = att.cfg.cand.trim() || 'Candidate'; $('eExam').textContent = paper.ser ? paper.ser.title : PRESETS[att.cfg.preset].title;
  $('eTimeL').textContent = view ? 'Time Taken' : att.cfg.timer ? 'Remaining Time' : 'Time Taken';
  $('eCalc').hidden = !att.cfg.calc && !view; $('acts').hidden = view; $('nSubmit').textContent = view ? 'Back to result' : 'Submit';
  $('fPane').innerHTML = ''; fullView = false; built = false;
  if (!view) { lastT = Date.now(); clearInterval(tick); tick = setInterval(onTick, 250); }
  drawTime(); go(att.cur);
}
function onTick() {
  const now = Date.now(), d = (now - lastT) / 1000; lastT = now; if (!att || att.done) return;
  att.used += d; att.left -= d; att.time[att.cur] = (att.time[att.cur] || 0) + d; if (att.ser) att.ser.seen = now; drawTime();
  if (now - saveT > 4000) { saveT = now; persist(); }
  if (att.cfg.timer && att.left <= 0 && !att.over) {
    att.over = true;
    if (att.cfg.auto) { finish(); if (!att.ser) ask('<h2>Time is up</h2><p>Your test has been submitted with the answers you saved.</p>', [['ok', 'See result', 'blue']]); }
    else ask('<h2>Time is up</h2><p>Submit now, or keep working and submit when you are ready.</p>', [['', 'Keep working', 'white'], ['ok', 'Submit', 'green']]).then(r => r && finish());
  }
}
function drawTime() {
  const down = att.cfg.timer && !viewing, t = down ? att.left : att.used, e = $('eTime');
  const s = (down && t < 0 ? '+' : '') + hms(down ? Math.abs(t) : t); if (e.textContent !== s) e.textContent = s;
  e.classList.toggle('low', down && t < 300);
}
addEventListener('pagehide', persist);
/* A mock counts each time the student leaves the test screen for two seconds or more. */
function presence() {
  const k = att?.ser, here = !document.hidden && (document.hasFocus() || !matchMedia('(pointer:fine)').matches);
  if (k && !att.done && screen === 'exam') { if (!here) k.out ||= Date.now(); else if (k.out) { if (Date.now() - k.out >= 2000) k.left++; k.out = 0; } }
  if (document.hidden) persist();
}
document.addEventListener('visibilitychange', presence); addEventListener('blur', presence); addEventListener('focus', presence);

function go(i) {
  if (!viewing && draft !== null && draft !== (att.ans[att.cur] ?? '') && i !== att.cur) toast(`Question ${att.cur + 1}: your new choice was not saved. Use Save & Next to save it.`);
  att.cur = i; draft = null; if (!viewing) { att.vis[i] = 1; persist(); }
  drawQ(); drawPal(); $('pal').classList.remove('open');
}
function drawQ() {
  const i = att.cur, s = secOf(i);
  $('eSub').textContent = s.name;
  $('tabs').innerHTML = att.cfg.secs.map((x, k) => `<button type="button" data-s="${k}" aria-current="${k === s.s}">${esc(x.name)}</button>`).join('');
  $('tabs').querySelector('[aria-current=true]').scrollIntoView({ block: 'nearest', inline: 'nearest' });
  $('qTitle').textContent = `Question ${i + 1}`;
  $('qMarks').textContent = `${isNum(i) ? 'Numerical' : 'Single choice'}  ·  +${att.cfg.pos}${att.cfg.neg ? ` / −${att.cfg.neg}` : ''}`;
  $('nBack').disabled = i === 0; $('nNext').disabled = i === count() - 1;
  drawAns(); drawPane();
}
function drawAns() {
  const i = att.cur, saved = att.ans[i], v = draft ?? saved ?? '', L = att.cfg.labels, dis = viewing ? 'disabled' : '';
  const key = viewing ? att.key[i] : undefined;
  if (isNum(i)) {
    $('ansRow').innerHTML = `<div class="nat"><output aria-label="Your answer">${esc(v) || '&nbsp;'}</output>${viewing ? (key !== undefined ? `<span>Key: <b>${esc(key)}</b></span>` : '') : ['7', '8', '9', '4', '5', '6', '1', '2', '3', '0', '.', '-'].map(k => `<button type="button" data-n="${k}">${k}</button>`).join('') + '<button type="button" data-n="b">Backspace</button>'}</div>`;
  } else {
    const k = key !== undefined ? optOf(key) : -1;
    $('ansRow').innerHTML = `<div class="radios" role="radiogroup" aria-label="Answer">${[0, 1, 2, 3].map(o => `<label class="${o === k ? 'key' : key !== undefined && String(o) === v ? 'bad' : ''}"><input type="radio" name="opt" value="${o}" ${String(o) === v ? 'checked' : ''} ${dis}>(${L[o]})</label>`).join('')}</div>`;
  }
}
$('ansRow').addEventListener('change', e => { if (e.target.name === 'opt') draft = e.target.value; });
$('ansRow').addEventListener('click', e => {
  const k = e.target.dataset.n; if (!k) return; let v = draft ?? att.ans[att.cur] ?? '';
  if (k === 'b') v = v.slice(0, -1); else if (k === '-') v = v[0] === '-' ? v.slice(1) : '-' + v; else if ((k !== '.' || !v.includes('.')) && v.length < 14) v += k;
  draft = v; drawAns(); $('ansRow').querySelector(`[data-n="${k}"]`).focus();
});

let built = false, fObs = null;
async function drawPane() {
  const i = att.cur, rects = paper.regions[i], my = ++qTok, useFull = fullView || !rects;
  if (paper.ser) {
    $('vToggle').hidden = $('fPane').hidden = true; $('qPane').hidden = false; $('qCrops').innerHTML = `<div class="tq" style="font-size:${zoom}em">${MockKit.question(paper.ser.qs[i], att.cfg.labels)}</div>`; $('qPane').scrollTop = 0; return;
  }
  $('vToggle').hidden = !rects; $('vToggle').textContent = fullView ? 'Show question only' : 'Show full paper';
  $('qPane').hidden = useFull; $('fPane').hidden = !useFull;
  if (useFull) { buildFull(); if (rects && fullView) jumpFull(rects[0]); return; }
  const box = $('qCrops'); if (!box.firstChild) box.innerHTML = '<p class="wait">Loading question…</p>';
  try {
    const w = $('qPane').clientWidth - 32, out = [];
    const wide = Math.max(...rects.map(r => r.x1 - r.x0)), css = Math.max(Math.min(w / wide, 1.65), .85) * zoom;
    for (const r of rects) { const c = await cropCanvas(r, css); if (my !== qTok) return; if (c) { c.setAttribute('role', 'img'); c.setAttribute('aria-label', `Question ${i + 1}, page ${r.p}`); out.push(c); } }
    if (out.length) box.replaceChildren(...out); else box.innerHTML = '<p class="wait">This cut is blank. Press Show full paper to read the question.</p>';
    $('qPane').scrollTop = 0; $('qPane').scrollLeft = 0;
    const nx = paper.regions[i + 1]?.[0]; if (nx) pageCanvas(nx.p, Math.min(css * Math.min(devicePixelRatio || 1, 2), 4)).catch(() => {});
  } catch (e) { console.error(e); if (my === qTok) box.innerHTML = '<p class="wait">This question could not be drawn. Press Show full paper to read it.</p>'; }
}
async function buildFull() {
  if (built) return; built = true;
  const host = $('fPane'), w = host.clientWidth - 24, keep = host.scrollTop / (host.scrollHeight || 1);
  if (fObs) fObs.disconnect(); 
  host.innerHTML = pages.map((p, k) => { const s = Math.min(w / p.w, 1.6) * zoom; return `<div class="pg" data-p="${k + 1}" data-s="${s}" style="width:${p.w * s}px;height:${p.h * s}px"></div>`; }).join('');
  host.scrollTop = keep * host.scrollHeight;
  fObs = new IntersectionObserver(es => es.forEach(async e => {
    const d = e.target;
    if (!e.isIntersecting) { d.replaceChildren(); d.dataset.on = ''; return; }
    if (d.dataset.on) return; d.dataset.on = 1;
    const s = +d.dataset.s, src = await pageCanvas(+d.dataset.p, Math.min(s * Math.min(devicePixelRatio || 1, 2), 4));
    if (!d.dataset.on || !d.isConnected) return;
    const c = document.createElement('canvas'); c.width = src.width; c.height = src.height; c.style.width = '100%'; c.getContext('2d').drawImage(src, 0, 0); d.replaceChildren(c);
  }), { root: host, rootMargin: '400px' });
  host.querySelectorAll('.pg').forEach(d => fObs.observe(d));
}
function jumpFull(r) { const d = $('fPane').querySelector(`[data-p="${r.p}"]`); if (d) $('fPane').scrollTop = d.offsetTop - $('fPane').offsetTop + r.y0 * +d.dataset.s - 10; }
$('vToggle').addEventListener('click', () => { fullView = !fullView; drawPane(); });
const setZoom = z => { zoom = Math.max(.6, Math.min(2.4, z)); built = false; drawPane(); };
$('zIn').addEventListener('click', () => setZoom(zoom + .2)); $('zOut').addEventListener('click', () => setZoom(zoom - .2));
let rsT; addEventListener('resize', () => { clearTimeout(rsT); rsT = setTimeout(() => { if (screen === 'exam') { built = false; drawPane(); } else if (screen === 'review') drawReview(); }, 200); });

function counts(from = 0, n = count()) { const c = { nv: 0, na: 0, an: 0, mr: 0, am: 0 }; for (let i = from; i < from + n; i++) c[status(i)]++; return c; }
function drawPal() {
  const c = counts(), s = secOf(att.cur);
  $('legend').innerHTML = KEYS.map(([k, t]) => `<div><span class="st ${k}">${c[k]}</span>${esc(t)}</div>`).join('');
  $('palName').textContent = s.name;
  $('pgrid').innerHTML = Array.from({ length: s.n }, (_, k) => { const i = s.from + k, st = status(i); return `<button type="button" class="st ${st} ${i === att.cur ? 'cur' : ''}" data-q="${i}" aria-label="Question ${i + 1}, ${KEYS.find(x => x[0] === st)[1]}">${i + 1}</button>`; }).join('');
}
$('pgrid').addEventListener('click', e => { const b = e.target.closest('button'); if (b) go(+b.dataset.q); });
$('tabs').addEventListener('click', e => { const b = e.target.closest('button'); if (b) { let a = 0; for (let k = 0; k < +b.dataset.s; k++) a += att.cfg.secs[k].n; go(a); } });
$('ePalBtn').addEventListener('click', e => { e.stopPropagation(); $('pal').classList.toggle('open'); });
document.addEventListener('click', e => { if ($('pal').classList.contains('open') && !e.target.closest('#pal')) $('pal').classList.remove('open'); });
$('eCalc').addEventListener('click', () => calc.toggle());
$('eIns').addEventListener('click', () => ask(insHtml(att.cfg, paper.ser), [['', 'Close', 'blue']]));

function store() {   // save the current choice; false when there is nothing to save
  const v = draft ?? att.ans[att.cur] ?? '';
  if (v === '' || !Number.isFinite(+v)) { delete att.ans[att.cur]; draft = null; return false; }
  att.ans[att.cur] = v; if (att.ser) att.when[att.cur] = Math.round(att.used); draft = null; return true;
}
function next() { if (att.cur < count() - 1) go(att.cur + 1); else { toast('This is the last question.'); go(att.cur); } }
$('aSave').addEventListener('click', () => { store(); delete att.mark[att.cur]; next(); });
$('aSaveMark').addEventListener('click', () => { if (!store()) return toast('Choose an answer first, or use Mark for Review & Next.'); att.mark[att.cur] = 1; next(); });
$('aMark').addEventListener('click', () => { att.mark[att.cur] = 1; next(); });
$('aClear').addEventListener('click', () => { delete att.ans[att.cur]; delete att.mark[att.cur]; draft = null; persist(); drawAns(); drawPal(); });
$('nBack').addEventListener('click', () => go(att.cur - 1)); $('nNext').addEventListener('click', () => go(att.cur + 1));
$('nSubmit').addEventListener('click', async () => {
  if (viewing) { calc.hide(); return drawResult(); }
  let a = 0; const rows = att.cfg.secs.map(s => { const c = counts(a, s.n); a += s.n; return `<tr><td>${esc(s.name)}</td><td>${s.n}</td><td>${c.an}</td><td>${c.na}</td><td>${c.mr}</td><td>${c.am}</td><td>${c.nv}</td></tr>`; }).join('');
  const unsaved = draft !== null && draft !== (att.ans[att.cur] ?? '');
  const r = await ask(`<h2>Submit the test?</h2>${unsaved ? '<p class="err">Your choice on this question is not saved yet. Go back and press Save & Next to keep it.</p>' : ''}<div class="scroll"><table><thead><tr><th>Section</th><th>Questions</th><th>Answered</th><th>Not Answered</th><th>Marked</th><th>Answered &amp; Marked</th><th>Not Visited</th></tr></thead><tbody>${rows}</tbody></table></div><p>You cannot change answers after submitting.</p>`, [['', 'Go back', 'white'], ['ok', 'Submit test', 'green']]);
  if (r && !att.done) finish();
});
function finish() {
  const k = att.ser; clearInterval(tick); att.done = true; draft = null; att.id = att.at = Date.now(); if (k?.out && Date.now() - k.out >= 2000) k.left++;
  if (!k) record(paper.name, true); persist(); calc.hide(); if ($('dlg').open) $('dlg').close(); k ? sendMock() : drawResult();
}

/* ---------- test series: a ranked mock, marked on the server ---------- */
function say(h, t, ...btns) { show('sent'); $('sentH').textContent = h; $('sentT').textContent = t; $('sentGo').innerHTML = btns.map(([b], i) => `<button type="button" class="b ${i ? 'white' : 'blue'} big" data-i="${i}">${b}</button>`).join(''); $('sentGo').onclick = e => { const i = e.target.dataset.i; if (i) btns[i][1](); }; }
function leaveMock() { noPaper(); att = null; history.replaceState(null, '', location.pathname); dropText(); drawSetup(); show('setup'); ownPaper(); }
async function openMock(id) {
  const toList = () => location.href = 'series.html'; if (!LS.get('who')?.name) return toList();
  say('Opening the mock', 'One moment…');
  try {
    const [l] = await Promise.all([MockKit.rpc('series_list', { p_secret: MockKit.who().secret }), MockKit.loadMaths()]), m = l.mocks.find(x => x.id === id);
    if (!m) return say('This mock is not available', 'It may have been renamed or taken down.', ['See all mocks', toList]);
    if (!m.open) return say('This mock has not opened yet', `It opens on ${MockKit.when(m.opens)}.`, ['See all mocks', toList]);
    paper = { name: m.title, regions: {}, key: null, found: m.n, ser: { id, sid: '', title: m.title, cfg: { ...m.cfg, cand: LS.get('who').name }, nth: m.mine.going ? m.mine.tries - 1 : m.mine.tries, due: m.solutions && new Date(m.solutions) > new Date(l.now) ? MockKit.when(m.solutions) : '', closed: m.closed, qs: [] } };
    calc.hide(); drawInstructions(); show('instr');
  } catch (e) { say('The mock could not be opened', e.message, ['Try again', () => openMock(id)], ['See all mocks', toList]); }
}
async function beginMock() {
  const k = paper.ser, who = MockKit.who(), b = $('begin'); b.disabled = true; b.textContent = 'Starting…';
  try {
    const r = await MockKit.rpc('series_start', { p_secret: who.secret, p_name: who.name, p_mock: k.id }), t = Date.now(), c = { ...r.cfg, cand: who.name, timer: true, auto: true };
    Object.assign(k, { sid: r.sid, title: r.title, nth: r.nth - 1, qs: r.questions, cfg: c });
    att = { cfg: c, cur: 0, ans: {}, vis: {}, mark: {}, time: {}, when: {}, left: c.minutes * 60 - r.gone, used: +r.gone, key: {}, done: false, ser: { sid: r.sid, seen: t, out: 0, left: 0 } };
    if (!LS.set('mPaper', paper)) toast('This browser is not saving your progress. Do not close or reload this page.');
    navigator.storage?.persist?.(); calc.reset(); enterExam();
  } catch (e) { await ask(`<h2>The mock could not start</h2><p>${esc(e.message)}</p>`, [['', 'Close', 'blue']]); b.disabled = false; }
  b.textContent = 'Proceed';
}
async function sendMock() {
  say('Submitting your test', 'Your answers are being marked…');
  try {
    await MockKit.rpc('series_submit', { p_secret: MockKit.who().secret, p_sid: att.ser.sid, p_ans: att.ans, p_spent: att.time, p_saved: att.when || {}, p_away: att.ser.left });
    att = null; LS.del('mAtt'); LS.del('mPaper'); location.href = `series.html#result=${paper.ser.id}`;      // att first, or leaving the page would save the sent test again
  } catch (e) { say('Your test has not been sent yet', `${e.message} Your answers are saved on this device. To be ranked, they must be sent within 10 minutes of the end of the test.${e.told ? '' : ' Keep this page open: it sends them by itself when the connection returns.'}`, ['Send again', sendMock], e.told ? ['Discard this test', async () => { if (await ask('<h2>Discard this test?</h2><p>Your answers will be deleted from this device.</p>', [['', 'Keep it', 'white'], ['ok', 'Discard', 'orange']])) { LS.del('mAtt'); LS.del('mPaper'); leaveMock(); } }] : ['Not now', leaveMock]); }
}
addEventListener('online', () => { if (att?.ser && att.done && !$('sent').hidden) sendMock(); });      // the connection is back: send the waiting test at once
/* A mock that was open when the page closed: its clock kept running. */
async function resumeMock() {
  const p = LS.get('mPaper'), a = LS.get('mAtt'); if (!p?.ser || !a?.ser || p.ser.sid !== a.ser.sid) return false;
  await MockKit.loadMaths(); paper = p; att = a; if (a.done) { sendMock(); return true; }
  const now = Date.now(), t = a.ser, gap = Math.max(0, now - t.seen) / 1000; a.left -= gap; a.used += gap; if (gap >= 5) t.left++; t.seen = now; t.out = 0; calc.reset();
  if (a.left <= 0) finish(); else { enterExam(); toast('Welcome back. The clock kept running.'); }
  return true;
}
$('qCrops').addEventListener('click', e => { const o = e.target.closest('[data-opt]'); if (o && !viewing && paper?.ser) { draft = o.dataset.opt; drawAns(); } });

/* ---------- result ---------- */
const optOf = k => { const u = String(k).toUpperCase(), a = 'ABCD'.indexOf(u); return a >= 0 && u ? a : /^[1-4]$/.test(u) ? +u - 1 : -1; };
function grade(i) {   // 'ok' | 'no' | 'skip' | 'nokey'
  const a = att.ans[i], k = att.key[i];
  if (a === undefined) return 'skip'; if (k === undefined) return 'nokey';
  if (isNum(i)) return Math.abs(+a - +k) < 1e-9 ? 'ok' : 'no';
  return optOf(k) === +a ? 'ok' : 'no';
}
const shown = (i, v) => v === undefined ? '–' : isNum(i) ? v : att.cfg.labels[v];
const keyShown = i => { const k = att.key[i]; if (k === undefined) return 'Key'; if (isNum(i)) return k; const o = optOf(k); return o < 0 ? 'Key' : att.cfg.labels[o]; };
function summarise() {
  const N = count(), c = att.cfg, all = Array.from({ length: N }, (_, i) => grade(i)), keyed = Object.keys(att.key).filter(i => i < N).length;
  const tally = (a, n) => { const g = all.slice(a, a + n), f = x => g.filter(y => y === x).length, ok = f('ok'), no = f('no'); let t = 0; for (let i = a; i < a + n; i++) t += att.time[i] || 0; return { n, ok, no, att: n - f('skip'), marks: ok * c.pos - no * c.neg, t }; };
  return { N, c, all, keyed, tally, T: tally(0, N) };
}
function drawResult() {
  show('result');
  const { N, c, all, keyed, tally, T } = summarise(), has = keyed > 0;
  $('rSub').textContent = `${paper.name}  ·  ${PRESETS[c.preset].title}`;
  $('rScore').innerHTML = (has ? [[`${fmtM(T.marks)}<small style="font-size:.4em"> / ${fmtM(N * c.pos)}</small>`, 'Marks'], [T.ok, 'Correct'], [T.no, 'Wrong'], [N - T.att, 'Not attempted'], [T.ok + T.no ? Math.round(100 * T.ok / (T.ok + T.no)) + '%' : '–', 'Accuracy'], [hms(att.used), 'Time taken']]
    : [[`${T.att}<small style="font-size:.4em"> / ${N}</small>`, 'Answered'], [N - T.att, 'Not attempted'], [hms(att.used), 'Time taken']]).map(([b, t]) => `<div><b>${b}</b>${t}</div>`).join('');
  $('keyInfo').textContent = has ? `${keyed} of ${N} answers are in the key.${keyed < N ? ' Questions without a key answer are not scored.' : ''}` : 'Add the answer key to see your score. Paste it below, load a key PDF, or tap Key beside each question.';
  let a = 0;
  $('rSecs').innerHTML = `<thead><tr><th>Section</th><th>Questions</th><th>Attempted</th>${has ? '<th>Correct</th><th>Wrong</th><th>Marks</th>' : ''}<th>Time</th></tr></thead><tbody>${c.secs.map(s => { const t = tally(a, s.n); a += s.n; return `<tr><td>${esc(s.name)}</td><td>${t.n}</td><td>${t.att}</td>${has ? `<td>${t.ok}</td><td>${t.no}</td><td>${fmtM(t.marks)}</td>` : ''}<td>${ms(t.t)}</td></tr>`; }).join('')}</tbody>`;
  $('rQs').innerHTML = all.map((g, i) => `<div class="rq ${g}"><button type="button" data-o="${i}" aria-label="Open question ${i + 1}">${i + 1}</button><span>Yours: <b>${esc(shown(i, att.ans[i]))}</b>${g === 'ok' ? ' Correct' : g === 'no' ? ' Wrong' : ''}<br>${ms(att.time[i] || 0)}</span><button type="button" class="k" data-k="${i}" aria-label="Key for question ${i + 1}">${esc(keyShown(i))}</button></div>`).join('');
}
$('rQs').addEventListener('click', async e => {
  const o = e.target.closest('[data-o]'), k = e.target.closest('[data-k]');
  if (o) { att.cur = +o.dataset.o; return enterExam(true); }
  if (!k) return; const i = +k.dataset.k, y = scrollY;
  if (isNum(i)) { const r = await ask(`<h2>Key for question ${i + 1}</h2><input type="text" id="kv" inputmode="decimal" aria-label="Correct value" value="${esc(att.key[i] ?? '')}">`, [['', 'Cancel', 'white'], ['ok', 'Save', 'blue']]); if (!r) return; const v = $('kv').value.trim(); if (v !== '' && Number.isFinite(+v)) att.key[i] = v; else delete att.key[i]; }
  else { const r = await ask(`<h2>Key for question ${i + 1}</h2><p>Choose the correct option.</p>`, [...[0, 1, 2, 3].map(o => ['ABCD'[o], att.cfg.labels[o], 'blue']), ['none', 'No key', 'white']]); if (!r) return; if (r === 'none') delete att.key[i]; else att.key[i] = r; }
  keyChanged(); scrollTo(0, y);
});
function keyChanged() { persist(); record(); if (paper) { paper.key = Object.keys(att.key).length ? { ...att.key } : null; LS.set('paper', { name: paper.name, regions: paper.regions, found: paper.found, scan: paper.scan, key: paper.key }); } drawResult(); }
function applyKey(k) {
  const n = Object.keys(k).filter(i => i < count()).length;
  if (!n) { $('keyErr').textContent = 'No answers were recognised. Use a form like "1. A  2. C  3. B", or one letter per question.'; return; }
  $('keyErr').textContent = ''; Object.keys(k).forEach(i => { if (i < count()) att.key[i] = k[i]; }); keyChanged(); toast(`${n} key answers loaded.`);
}
$('keyGo').addEventListener('click', () => applyKey(PaperParser.parseKey($('keyText').value)));
$('keyFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try { const d = await openPdf(await f.arrayBuffer()), t = PaperParser.linesOf(await PaperParser.readPages(d)); if (!t.trim()) $('keyErr').textContent = 'That PDF is a scan with no readable text. Type or paste the key instead.'; else applyKey(PaperParser.parseKey(t)); }
  catch (er) { console.error(er); $('keyErr').textContent = 'That key file could not be opened.'; }
});
function backToSetup() { att = null; LS.del('att'); $('keyText').value = ''; $('keyErr').textContent = ''; $('resume').hidden = true; dropText(); drawSetup(); show('setup'); }
$('rRetake').addEventListener('click', () => { cfg = structuredClone(att.cfg); backToSetup(); });
$('rNew').addEventListener('click', () => { noPaper(); LS.del('paper'); idb('readwrite', s => s.delete('pdf')); backToSetup(); });

/* ---------- score history: one summary per submitted test, newest first ---------- */
const hist = () => { const h = LS.get('history'); return Array.isArray(h) ? h : []; };
/* Add the current attempt (add = true), or refresh its entry after the answer key changes.
   An entry the user removed is not brought back. */
function record(name, add) {
  const h = hist(), k = h.findIndex(e => e.id === att.id); if (k < 0 && !add) return;
  const { N, c, keyed, tally, T } = summarise(); let a = 0;
  const e = { id: att.id, at: att.at ?? null, name: name ?? h[k].name, exam: c.preset, n: N, keyed, max: N * c.pos, att: T.att, ok: T.ok, no: T.no, marks: T.marks, used: att.used,
    secs: c.secs.map(s => { const t = tally(a, s.n); a += s.n; return { name: s.name, n: s.n, att: t.att, ok: t.ok, no: t.no, marks: t.marks, t: t.t }; }) };
  if (k < 0) h.unshift(e); else h[k] = e;
  if (!LS.set('history', h.slice(0, 300))) toast('This result could not be added to your history. Browser storage is off or full.');
}
const scored = e => e.keyed >= e.n;          // a part-filled key would make the percentage misleading
const pct = e => e.max ? 100 * e.marks / e.max : 0;
const pctT = v => fmtM(Math.round(v)) + '%';
const when = (at, short) => at ? new Date(at).toLocaleString(undefined, short ? { day: 'numeric', month: 'short' } : { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' }) : short ? 'Earlier' : 'Date not recorded';
const examName = k => (PRESETS[k] || PRESETS.custom).label;
let hFrom = 'setup', hPick = 'all';
function openHistory() { hFrom = screen; calc.hide(); hPick = 'all'; show('history'); drawHistory(); }
function drawHistory() {
  const all = hist(), kinds = [...new Set(all.map(e => e.exam))]; if (!kinds.includes(hPick)) hPick = 'all';
  $('hEmpty').hidden = all.length > 0; $('hMain').hidden = !all.length; if (!all.length) return;
  $('hFilterWrap').hidden = kinds.length < 2;
  $('hFilter').innerHTML = [['all', 'All exams'], ...kinds.map(k => [k, examName(k)])].map(([v, t]) => `<option value="${esc(v)}" ${v === hPick ? 'selected' : ''}>${esc(t)}</option>`).join('');
  const list = all.filter(e => hPick === 'all' || e.exam === hPick), sc = list.filter(scored), p = sc.map(pct);
  $('hStats').innerHTML = [...(sc.length ? [[pctT(p[0]), 'Latest score'], [pctT(Math.max(...p)), 'Best score'], [pctT(p.reduce((a, b) => a + b, 0) / p.length), 'Average score']] : []), [list.length, list.length === 1 ? 'Test taken' : 'Tests taken'], [hms(list.reduce((a, e) => a + e.used, 0)), 'Total time']].map(([b, t]) => `<div><b>${b}</b>${t}</div>`).join('');
  drawTrend(sc);
  $('hList').innerHTML = list.map(e => `<details class="hrow"><summary><span><b>${esc(e.name)}</b><small>${esc(when(e.at))}  ·  ${esc(examName(e.exam))}  ·  ${hms(e.used)}</small></span><span class="hs">${e.keyed ? `<b>${fmtM(e.marks)} / ${fmtM(e.max)}</b><small>${scored(e) ? pctT(pct(e)) : `Key covers ${e.keyed} of ${e.n}`}</small>` : `<b>${e.att} / ${e.n}</b><small>answered, no key added</small>`}</span></summary>
    <div class="scroll"><table><thead><tr><th>Section</th><th>Attempted</th>${e.keyed ? '<th>Correct</th><th>Wrong</th><th>Marks</th>' : ''}<th>Time</th></tr></thead><tbody>${[...e.secs, { name: 'Total', n: e.n, att: e.att, ok: e.ok, no: e.no, marks: e.marks, t: e.used }].map(s => `<tr><td>${esc(s.name)}</td><td>${s.att} / ${s.n}</td>${e.keyed ? `<td>${s.ok}</td><td>${s.no}</td><td>${fmtM(s.marks)}</td>` : ''}<td>${ms(s.t)}</td></tr>`).join('')}</tbody></table></div>
    <button type="button" class="link" data-rm="${esc(e.id)}">Remove from history</button></details>`).join('');
}
/* One line, oldest to newest. The list below carries the same numbers as text. */
function drawTrend(sc) {
  $('hTrend').hidden = sc.length < 2; if (sc.length < 2) return;
  const d = sc.slice(0, 30).reverse(), v = d.map(pct), W = $('hChart').clientWidth, H = 240, L = 46, R = 24, T = 26, B = 30;
  const lo = Math.min(0, Math.floor(Math.min(...v) / 25) * 25), hi = 100, x = i => L + 14 + (W - L - R - 28) * i / (d.length - 1), y = p => T + (H - T - B) * (hi - p) / (hi - lo);
  const ticks = []; for (let t = lo; t <= hi; t += 25) ticks.push(t);
  const last = d.length - 1, best = v.lastIndexOf(Math.max(...v)), step = (W - L - R - 28) / last, every = Math.ceil(58 / step);
  $('hChart').innerHTML = `<svg width="${W}" height="${H}" role="img" aria-label="Score as a percentage for ${d.length} tests, from ${pctT(v[0])} to ${pctT(v[last])}">
    ${ticks.map(t => `<line x1="${L}" x2="${W - R}" y1="${y(t)}" y2="${y(t)}" class="${t ? 'grid' : 'base'}"/><text x="${L - 8}" y="${y(t) + 4}" text-anchor="end">${fmtM(t)}%</text>`).join('')}
    ${d.map((e, i) => (last - i) % every ? '' : `<text x="${x(i)}" y="${H - 8}" text-anchor="middle">${esc(when(e.at, true))}</text>`).join('')}
    <path d="M${v.map((p, i) => x(i) + ' ' + y(p)).join('L')}"/>
    ${v.map((p, i) => `<circle cx="${x(i)}" cy="${y(p)}" r="5"/>`).join('')}
    ${[...new Set([best, last])].map(i => `<text class="val" x="${x(i)}" y="${y(v[i]) - 12}" text-anchor="middle">${pctT(v[i])}</text>`).join('')}
    ${v.map((p, i) => `<rect class="hit" data-i="${i}" x="${x(i) - step / 2}" y="0" width="${step}" height="${H - B}"/>`).join('')}</svg><div class="tip" hidden></div>`;
  const tip = $('hChart').querySelector('.tip'), dots = $('hChart').querySelectorAll('circle');
  const off = () => { tip.hidden = true; dots.forEach(c => c.classList.remove('on')); };
  $('hChart').onpointerleave = off;
  $('hChart').onpointerover = $('hChart').onclick = ev => {
    const i = ev.target.dataset?.i; if (i === undefined) return; const e = d[i]; off(); dots[i].classList.add('on');
    tip.innerHTML = `<b>${pctT(v[i])}</b> (${fmtM(e.marks)} / ${fmtM(e.max)})<br>${esc(e.name)}<br>${esc(when(e.at))}`; tip.hidden = false;
    tip.style.left = Math.max(0, Math.min(W - tip.offsetWidth, x(+i) - tip.offsetWidth / 2)) + 'px';
    const up = y(v[i]) - tip.offsetHeight - 14; tip.style.top = (up < 0 ? y(v[i]) + 14 : up) + 'px';
  };
}
$('openHist').addEventListener('click', openHistory); $('rHist').addEventListener('click', openHistory);
$('hBack').addEventListener('click', () => show(hFrom));
$('hFilter').addEventListener('change', e => { hPick = e.target.value; drawHistory(); });
$('hList').addEventListener('click', async e => {
  const id = e.target.dataset.rm; if (!id) return; const x = hist().find(h => String(h.id) === id); if (!x) return;
  if (!await ask(`<h2>Remove this test?</h2><p>${esc(x.name)}, ${esc(when(x.at))}. This cannot be undone.</p>`, [['', 'Keep it', 'white'], ['ok', 'Remove', 'orange']])) return;
  LS.set('history', hist().filter(h => String(h.id) !== id)); drawHistory();
});
$('hClear').addEventListener('click', async () => {
  const n = hist().length; if (!await ask(`<h2>Clear all history?</h2><p>This removes ${n === 1 ? 'your 1 saved result' : `all ${n} saved results`} and cannot be undone.</p>`, [['', 'Keep history', 'white'], ['ok', 'Clear all', 'orange']])) return;
  LS.del('history'); drawHistory();
});
let hW = innerWidth;   // phones fire resize while scrolling; only a new width needs a new chart
addEventListener('resize', () => { if (innerWidth === hW) return; hW = innerWidth; if (screen === 'history' && hist().length) drawTrend(hist().filter(e => (hPick === 'all' || e.exam === hPick) && scored(e))); });

/* ---------- start, and pick up an unfinished test ---------- */
/* #mock=… starts a mock from the test series. Anything else is your own paper. */
const mockId = () => location.hash.match(/^#mock=([a-z0-9-]+)$/)?.[1];
function route() {
  if (att && !att.done && screen === 'exam') return;      // the browser's Back button must not end a test
  if (mockId()) openMock(mockId()); else if (paper?.ser || screen === 'sent') leaveMock();
}
addEventListener('hashchange', route);
/* Your own paper from last time, and the test you left unfinished. */
async function ownPaper() {
  $('resume').hidden = true;
  const p = LS.get('paper'), a = LS.get('att'); if (!p) return;
  if (a && a.cfg && a.done && !a.id) { att = a; a.id = Date.now(); record(p.name, true); persist(); att = null; }   // a result saved before history existed
  const my = ++loading, buf = await idb('readonly', s => s.get('pdf')); if (!buf || !buf.byteLength || my !== loading) return;
  try {
    const d = await openPdf(buf), pg = await PaperParser.readPages(d); if (my !== loading || paper?.ser) return;
    pdf = d; pages = pg; paper = p; dropText(); sums();
    if (a && a.cfg) {
      $('resumeText').textContent = a.done ? `Your last result for ${p.name} is saved.` : `You have an unfinished test: ${p.name}${a.cfg.timer ? `, ${hms(a.left)} left` : ''}. The clock stopped when you left.`;
      $('resumeGo').textContent = a.done ? 'See result' : 'Resume test'; $('resume').hidden = false;
      $('resumeGo').onclick = () => { $('resume').hidden = true; att = a; calc.reset(); a.done ? drawResult() : enterExam(); };
      $('resumeDrop').onclick = () => { $('resume').hidden = true; LS.del('att'); };
    }
  } catch (e) { console.error(e); }
}
drawSetup();
if (LS.get('mAtt')?.ser) { say('Opening your mock', 'One moment…'); resumeMock().then(ok => { if (!ok) { LS.del('mAtt'); LS.del('mPaper'); route(); } }); }
else if (mockId()) route(); else ownPaper();
}
