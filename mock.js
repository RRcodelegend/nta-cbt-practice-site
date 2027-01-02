/* The test series: talking to the server, drawing questions, reading a mock written as text, and working out a student's analysis. */
const MockKit = (() => {
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  /* A secret key would let anyone read the answers and change the ranking, so the series does not run with one. */
  const leak = () => { const k = typeof SERIES === 'undefined' ? '' : SERIES.key; if (/^sb_secret_/.test(k)) return true; try { return JSON.parse(atob(k.split('.')[1])).role === 'service_role'; } catch { return false; } };
  const on = () => typeof SERIES !== 'undefined' && !!(SERIES.url && SERIES.key) && !leak();

  /* ---------- server ---------- */
  async function rpc(fn, args) {
    if (!on()) throw Error('The test series is not set up yet.');
    let r; const stop = new AbortController(), t = setTimeout(() => stop.abort(), 25000);
    try { r = await fetch(`${SERIES.url.trim().replace(/\/+(rest\/v1\/*)?$/, '')}/rest/v1/rpc/${fn}`, { method: 'POST', headers: { 'Content-Type': 'application/json', apikey: SERIES.key }, body: JSON.stringify(args), signal: stop.signal }); const j = await r.json(); if (r.ok) return j; throw Object.assign(Error(j.code === 'P0001' ? j.message : 'The server could not do this just now. Try again in a minute.'), { told: true }); }
    catch (e) { if (e.told) throw e; throw Error('The server could not be reached. Check your internet connection.'); }
    finally { clearTimeout(t); }
  }
  /* This browser's own secret. It is what ties a student to their results, so it is never shown or shared. */
  let kept = null;      // the same secret for this visit, even in a browser that saves nothing
  function who() {
    const w = UI.LS.get('who') || kept || {}; kept = w;
    if (!/^[0-9a-f]{32}$/.test(w.secret)) { w.secret = [...crypto.getRandomValues(new Uint8Array(16))].map(b => b.toString(16).padStart(2, '0')).join(''); UI.LS.set('who', w); }
    return w;
  }

  /* ---------- text with maths: $…$ is a formula, **…** is bold, [img:address|what it shows] is a picture ---------- */
  let maths = null;
  function loadMaths() {
    return maths ||= new Promise(res => { const l = document.createElement('link'); l.rel = 'stylesheet'; l.href = 'vendor/katex/katex.min.css'; document.head.append(l); UI.loadScript('vendor/katex/katex.min.js').then(res, () => { maths = null; res(); }); });
  }
  const formula = t => { const k = globalThis.katex; return k ? k.renderToString(t, { throwOnError: false }) : `<code>${esc(t)}</code>`; };
  const rich = t => String(t).split(/(\$[^$]+\$)/).map(p => /^\$[^$]+\$$/.test(p) ? formula(p.slice(1, -1))
    : esc(p).replace(/\[img:((?:data:image\/(?:png|jpeg|webp);base64,|https:\/\/)[^\]\s|]+)(?:\|([^\]]*))?\]/g, (_, u, t) => `<img src="${u}" alt="${t || 'Figure for this question'}">`).replace(/\*\*(.+?)\*\*/g, '<b>$1</b>').replace(/\n/g, '<br>')).join('');
  const question = (q, labels = 'ABCD') => `<p>${rich(q.t)}</p>${q.o ? `<ol>${q.o.map((o, i) => `<li data-opt="${i}"><b>(${labels[i]})</b><span>${rich(o)}</span></li>`).join('')}</ol>` : ''}`;

  /* ---------- a mock written as text ---------- */
  const EXAMS = { iat: 'iat', jee: 'jee', neet: 'neet', custom: 'custom' }, LEVEL = { easy: 'easy', medium: 'medium', hard: 'hard' };
  function parse(text) {
    const m = { id: '', title: '', opens: '', closes: '', free: true, cfg: { preset: 'custom', minutes: 180, pos: 4, neg: 1, labels: 'ABCD', calc: false, timer: true, auto: true, custom: false, cand: '', secs: [] }, questions: [], answers: [], notes: [] }, bad = [], c = m.cfg;
    let q = null, into = null, calcSet = false; const pics = {};
    text = String(text).replace(/\r/g, '').replace(/^(pic[\w-]*):[ \t]*(data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=]+)[ \t]*$/gm, (_, k, v) => { pics[k] = v; return ''; });
    for (const raw of text.split('\n')) {
      const l = raw.trim(); let x;
      if (x = l.match(/^# +(.+)/)) { m.title = x[1].trim(); continue; }
      if (x = l.match(/^## +(.+)/)) { c.secs.push({ name: x[1].trim().slice(0, 30), n: 0, num: 0 }); q = null; continue; }
      if (!c.secs.length) {
        if (!l) continue; x = l.match(/^(id|exam|minutes|marks|opens|closes|free|calculator|options)\s*:\s*(.*)$/i); if (!x) { bad.push(`"${l.slice(0, 40)}" comes before the first section heading (## Section name).`); continue; }
        const k = x[1].toLowerCase(), v = x[2].trim();
        if (k === 'id') m.id = v.toLowerCase(); else if (k === 'exam') { c.preset = EXAMS[v.toLowerCase()] || ''; if (!c.preset) bad.push('exam: must be iat, jee, neet or custom.'); else if (!calcSet) c.calc = c.preset === 'iat'; }
        else if (k === 'minutes') c.minutes = +v; else if (k === 'marks') [c.pos, c.neg] = v.split(/[\s,]+/).map(t => Math.abs(+t)); else if (k === 'opens' || k === 'closes') m[k] = v; else if (k === 'free') m.free = !/^(n|off|false)/i.test(v); else if (k === 'calculator') { calcSet = true; c.calc = /^(y|on|true)/i.test(v); } else if (k === 'options') c.labels = v === '1234' ? '1234' : 'ABCD';
        continue;
      }
      if (x = l.match(/^(\d+)\.\s+\[([^\]|]+)(?:\|\s*([^\]]+))?\]\s*(.*)$/)) {
        if (+x[1] !== m.questions.length + 1) bad.push(`Question ${m.questions.length + 1} is numbered ${x[1]}.`);
        q = { t: x[4], o: [] }; m.questions.push(q); m.answers.push(''); m.notes.push({ ch: x[2].trim(), d: LEVEL[(x[3] || 'medium').trim().toLowerCase()] || '', s: '' }); c.secs.at(-1).n++; into = 't'; continue;
      }
      if (!q) { if (l) bad.push(`"${l.slice(0, 40)}" is not part of a question. A question starts like: 1. [Chapter | easy] Text`); continue; }
      const i = m.questions.length - 1;
      if (into !== 's' && (x = l.match(/^\(([A-D])\)\s*(.*)$/))) { if (x[1] !== 'ABCD'[q.o.length]) bad.push(`Question ${i + 1}: option (${x[1]}) is out of order.`); q.o.push(x[2]); into = 'o'; continue; }
      if (x = l.match(/^Answer:\s*(.+)$/i)) { m.answers[i] = x[1].trim(); into = 'a'; continue; }
      if (x = l.match(/^Solution:\s*(.*)$/i)) { m.notes[i].s = x[1]; into = 's'; continue; }
      if (into === 't') q.t += '\n' + l; else if (into === 'o' && l) q.o[q.o.length - 1] += '\n' + l; else if (into === 's') m.notes[i].s += '\n' + l; else if (l) bad.push(`Question ${i + 1}: "${l.slice(0, 40)}" was not understood.`);
    }
    if (!m.title) bad.push('Add a title: # IAT Full Mock 2');
    if (!/^[a-z0-9-]{2,40}$/.test(m.id)) bad.push('Add an id of small letters, numbers and hyphens: id: iat-mock-2');
    if (!(c.minutes >= 1 && c.minutes <= 600)) bad.push('minutes: must be between 1 and 600.');
    if (!Number.isFinite(c.pos) || !Number.isFinite(c.neg)) bad.push('marks: needs two numbers, for example: marks: 4 1');
    for (const k of ['opens', 'closes']) if (m[k] && (!/^\d{4}-\d\d-\d\d \d\d:\d\d$/.test(m[k]) || Number.isNaN(Date.parse(m[k].replace(' ', 'T'))))) bad.push(`${k}: must look like 2027-01-10 18:00 (India time).`);
    if (m.opens && m.closes && m.closes <= m.opens) bad.push('closes: must be later than opens.');
    const pic = (t, no) => t.replace(/\[img:(pic[\w-]*)(\|[^\]]*)?\]/g, (_, k, d) => { if (!pics[k]) bad.push(`${no}: the picture ${k} is missing. Add a line at the end: ${k}: data:image/png;base64,…`); return `[img:${pics[k] || ''}${d || ''}]`; });
    if (!m.questions.length) bad.push('There are no questions yet.');
    let at = 0;
    for (const s of c.secs) {
      if (!s.n) bad.push(`${s.name} has no questions.`); let num = false;
      for (let k = 0; k < s.n; k++, at++) {
        const q = m.questions[at], a = m.answers[at], no = `Question ${at + 1}`, all = [q.t, ...q.o, m.notes[at].s]; q.t = pic(q.t.trim(), no); q.o = q.o.map(o => pic(o, no)); m.notes[at].s = pic(m.notes[at].s.trim(), no);
        if (!q.t) bad.push(`${no} has no text.`); if (!m.notes[at].d) bad.push(`${no}: difficulty must be easy, medium or hard.`); if (!m.notes[at].s) bad.push(`${no} has no solution.`);
        if (all.some(t => (t.match(/\$/g) || []).length % 2)) bad.push(`${no}: a $ is missing at the start or end of a formula.`);
        if (q.o.length) {
          if (q.o.length !== 4) bad.push(`${no} has ${q.o.length} options, not 4.`); if (new Set(q.o).size < q.o.length) bad.push(`${no} has two options that are the same.`);
          if (!/^[A-D*]$/.test(a)) bad.push(`${no}: the answer must be A, B, C or D.`); if (num) bad.push(`${no}: in ${s.name}, questions with a typed answer must come last.`);
        } else { num = true; s.num++; delete q.o; if (!/^(\*|-?\d+(\.\d+)?(:-?\d+(\.\d+)?)?)$/.test(a)) bad.push(`${no} has no options, so its answer must be a number, or a range like 2.4:2.6.`); }
      }
    }
    return { mock: m, bad };
  }
  /* The SQL that adds a mock, or replaces it when the id exists. Results already in are kept, and marked again with the new key. */
  function toSql(m) {
    const q = s => `'${String(s).replace(/'/g, "''")}'`, j = v => q(JSON.stringify(v)) + '::jsonb', when = t => t ? q(t + ':00+05:30') + '::timestamptz' : 'null';
    return `-- ${m.title.replace(/[\r\n]/g, ' ')}: ${m.questions.length} questions\ninsert into public.mock (id, title, cfg, questions, answers, notes, opens_at, closes_at, free) values (\n${q(m.id)}, ${q(m.title)},\n${j(m.cfg)},\n${j(m.questions)},\n${j(m.answers)},\n${j(m.notes)},\n${when(m.opens)}, ${when(m.closes)}, ${m.free})\non conflict (id) do update set title = excluded.title, cfg = excluded.cfg, questions = excluded.questions, answers = excluded.answers, notes = excluded.notes, opens_at = excluded.opens_at, closes_at = excluded.closes_at, free = excluded.free;\nselect public.series_remark(${q(m.id)}) as tests_marked_again;\n`;
  }

  /* ---------- analysis, from what series_result sends ---------- */
  const pctl = (below, n) => n ? Math.round(1e4 * below / n) / 100 : 0;
  function analyse(r) {
    const c = r.cfg, N = r.questions.length, qs = []; let a = 0;
    c.secs.forEach((s, k) => { for (let j = 0; j < s.n; j++, a++) {
      const [n, ok, bad, t, tok, picks] = r.q[a], g = r.outcome[a] || '-', mine = r.spent[a] || 0;
      qs.push({ i: a, sec: k, ch: r.notes[a].ch, d: r.notes[a].d, g, mine, avg: t || 0, tok, n, rate: n ? 100 * ok / n : null, bad, picks, top: r.topq?.spent[a] || 0, topg: r.topq?.outcome[a],
        m: g === '1' ? c.pos : g === '0' ? -c.neg : 0 });
    } });
    const sum = (l, f) => l.reduce((x, q) => x + f(q), 0);
    const group = l => { const ok = l.filter(q => q.g === '1').length, no = l.filter(q => q.g === '0').length; return { n: l.length, ok, no, skip: l.length - ok - no, marks: sum(l, q => q.m), max: l.length * c.pos, time: sum(l, q => q.mine), acc: ok + no ? 100 * ok / (ok + no) : null, lost: l.length * c.pos - sum(l, q => q.m) }; };
    const by = f => { const m = new Map(); for (const q of qs) m.set(f(q), [...(m.get(f(q)) || []), q]); return [...m].map(([name, l]) => ({ name, sec: l[0].sec, ...group(l) })); };
    const easy = q => q.n >= 10 ? q.rate >= 60 : q.d === 'easy', slow = q => q.mine > 60 && q.avg > 0 && q.mine >= 1.75 * q.avg;
    qs.forEach(q => { q.easy = easy(q); q.slow = slow(q); });
    const W = 30, parts = Array.from({ length: Math.ceil(c.minutes / W) }, (_, k) => { const l = qs.filter(q => q.g !== '-' && r.saved[q.i] != null && Math.min(Math.floor(r.saved[q.i] / 60 / W), Math.ceil(c.minutes / W) - 1) === k); return { from: k * W, to: Math.min((k + 1) * W, c.minutes), ...group(l) }; });
    const wrong = qs.filter(q => q.g === '0'), miss = qs.filter(q => q.easy && q.g !== '1');
    return { N, qs, all: group(qs), secs: c.secs.map((s, k) => ({ name: s.name, ...group(qs.filter(q => q.sec === k)) })), chapters: by(q => q.sec + '|' + q.ch).map(x => ({ ...x, name: x.name.split('|').slice(1).join('|') })).sort((x, y) => y.lost - x.lost || x.sec - y.sec),
      levels: ['easy', 'medium', 'hard'].map(d => ({ name: d, ...group(qs.filter(q => q.d === d)) })).filter(x => x.n), parts, percentile: pctl(r.below, r.count), max: N * c.pos,
      cost: { neg: wrong.length * c.neg, miss, missMarks: sum(miss, q => c.pos - q.m), sunk: qs.filter(q => q.slow && q.g !== '1'), time: { ok: sum(qs.filter(q => q.g === '1'), q => q.mine), no: sum(wrong, q => q.mine), skip: sum(qs.filter(q => q.g === '-'), q => q.mine) } } };
  }
  const when = t => new Date(t).toLocaleString(undefined, { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
  return { on, leak, rpc, who, when, loadMaths, rich, question, parse, toSql, analyse, pctl };
})();
