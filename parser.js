/* Finds where each question sits in a PDF, using the positions of its text.
   All coordinates are PDF points measured from the top-left of the page. */
const PaperParser = (() => {
  const SUBJECTS = ['physics', 'chemistry', 'mathematics', 'maths', 'biology', 'botany', 'zoology', 'english', 'general knowledge', 'aptitude', 'reasoning'];

  async function readPages(pdf, onProgress) {
    const pages = [];
    for (let p = 1; p <= pdf.numPages; p++) {
      const page = await pdf.getPage(p), vp = page.getViewport({ scale: 1 });
      const tc = await page.getTextContent();
      const items = [];
      for (const it of tc.items) {
        if (!it.str || !it.str.trim()) continue;
        const t = pdfjsLib.Util.transform(vp.transform, it.transform);
        if (Math.abs(t[1]) > Math.abs(t[0]) * .1) continue;   // rotated text: watermarks
        const h = Math.hypot(t[2], t[3]) || 10;
        items.push({ x0: t[4], x1: t[4] + it.width, y: t[5], h, s: it.str });
      }
      pages.push({ w: vp.width, h: vp.height, segs: toSegments(items) });
      if (onProgress) onProgress(p, pdf.numPages);
    }
    return pages;
  }

  /* Join neighbouring text pieces on the same baseline into runs. */
  function toSegments(items) {
    items.sort((a, b) => a.y - b.y || a.x0 - b.x0);
    const lines = [];
    for (const it of items) {
      const l = lines.slice(-4).find(l => Math.abs(l.y - it.y) < Math.max(1.5, .25 * it.h));
      if (l) l.items.push(it); else lines.push({ y: it.y, items: [it] });
    }
    const segs = [];
    for (const l of lines) {
      l.items.sort((a, b) => a.x0 - b.x0);
      let s = null;
      for (const it of l.items) {
        const gap = s ? it.x0 - s.x1 : 0;
        if (s && gap < 1.1 * Math.max(s.h, it.h)) {
          s.s += (gap > .15 * it.h ? ' ' : '') + it.s; s.x1 = Math.max(s.x1, it.x1); s.h = Math.max(s.h, it.h);
        } else segs.push(s = { x0: it.x0, x1: it.x1, y: l.y, h: it.h, s: it.s });
      }
    }
    for (const s of segs) { s.top = s.y - s.h * .95; s.bot = s.y + s.h * .3; s.s = s.s.replace(/\s+/g, ' ').trim(); }
    return segs;
  }

  /* Lines that repeat at the same height on most pages are headers or footers. */
  function trimMargins(pages) {
    const seen = new Map();
    const key = (pg, s) => Math.round(s.y / 4) + '|' + s.s.replace(/\d+/g, '#').toLowerCase();
    const edge = (pg, s) => s.y < pg.h * .1 || s.y > pg.h * .92;
    pages.forEach(pg => new Set(pg.segs.filter(s => edge(pg, s)).map(s => key(pg, s))).forEach(k => seen.set(k, (seen.get(k) || 0) + 1)));
    for (const pg of pages) {
      pg.y0 = 0; pg.y1 = pg.h; pg.body = [];
      for (const s of pg.segs) {
        const rep = edge(pg, s) && seen.get(key(pg, s)) >= Math.max(3, pages.length * .5);
        if (!rep) { pg.body.push(s); continue; }
        if (s.y < pg.h / 2) pg.y0 = Math.max(pg.y0, s.bot + 1); else pg.y1 = Math.min(pg.y1, s.top - 1);
      }
    }
  }

  function gutter(pg) {
    let best = { x: pg.w / 2, n: Infinity };
    for (let f = .42; f <= .58; f += .01) {
      const x = pg.w * f, n = pg.body.filter(s => s.x0 < x - 1 && s.x1 > x + 1).length + Math.abs(f - .5);
      if (n < best.n) best = { x, n };
    }
    const n = pg.body.length || 1, right = pg.body.filter(s => s.x0 >= best.x - 1).length;
    return { x: best.x, cross: Math.floor(best.n) / n, right: right / n };
  }

  /* Reading order: a list of strips (page columns). mode: 'auto' | 1 | 2 */
  function toStrips(pages, mode) {
    const g = pages.map(gutter);
    const tot = pages.reduce((a, p) => a + p.body.length, 0) || 1;
    const cross = pages.reduce((a, p, i) => a + g[i].cross * p.body.length, 0) / tot;
    const right = pages.reduce((a, p, i) => a + g[i].right * p.body.length, 0) / tot;
    const docTwo = mode === 2 || (mode !== 1 && cross < .08 && right > .25);
    const strips = [];
    pages.forEach((pg, i) => {
      const two = mode === 2 || (docTwo && g[i].cross < .25);
      const xs = pg.body.length ? [Math.min(...pg.body.map(s => s.x0)), Math.max(...pg.body.map(s => s.x1))] : [pg.w * .05, pg.w * .95];
      const L = Math.max(0, Math.min(xs[0] - 8, pg.w * .1)), R = Math.min(pg.w, Math.max(xs[1] + 8, pg.w * .9));
      const cols = two ? [[L, g[i].x], [g[i].x, R]] : [[L, R]];
      cols.forEach(([x0, x1], c) => {
        const segs = pg.body.filter(s => cols.length === 1 || (c ? s.x0 >= x0 - 1 : s.x0 < x1 - 1)).sort((a, b) => a.y - b.y || a.x0 - b.x0);
        strips.push({ p: i + 1, x0, x1, y0: pg.y0, y1: pg.y1, segs, left: segs.length ? Math.min(...segs.map(s => s.x0)) : x0 });
      });
    });
    return { strips, two: docTwo };
  }

  const STYLES = [
    { re: /^Q(?:ues(?:tion)?)?\s*[.\-:]?\s*(?:No\.?|Number)?\s*[.:\-]?\s*(\d{1,3})(?!\d)/i, w: 1.15 },
    { re: /^(\d{1,3})\s*[.)\]:](?!\d)/, w: 1 },
    { re: /^(\d{1,3})(?:$|\s+[A-Z])/, w: .55 },
  ];

  /* Longest believable run of question numbers: 1, 2, 3 ... at a steady indent.
     Option lists numbered 1-4 lose because their indent differs. */
  function bestChain(c) {
    const n = c.length; if (!n) return { score: 0, runs: [] };
    const sc = new Float64Array(n), prev = new Int32Array(n).fill(-1);
    for (let i = 0; i < n; i++) {
      sc[i] = 1 - Math.min(3, .1 * (c[i].n - 1));
      for (let j = 0; j < i; j++) {
        const d = c[i].n - c[j].n; let v;
        if (d >= 1) v = sc[j] + 1 - Math.min(6, .35 * (d - 1));
        else if (c[i].n === 1 && c[j].n >= 5) v = sc[j] + 1 - 8;
        else continue;
        if (Math.abs(c[i].dx - c[j].dx) < 7) v += .4;
        if (v > sc[i]) { sc[i] = v; prev[i] = j; }
      }
    }
    let e = 0; for (let i = 1; i < n; i++) if (sc[i] > sc[e]) e = i;
    const chain = []; for (let i = e; i >= 0; i = prev[i]) chain.unshift(c[i]);
    const runs = []; chain.forEach((m, i) => { if (!i || m.n <= chain[i - 1].n) runs.push([]); runs[runs.length - 1].push(m); });
    return { score: sc[e], runs };
  }

  /* Drop numbered instructions or solutions: keep the runs that best match the expected total. */
  function pickRuns(runs, want) {
    let best = null;
    for (let a = 0; a < runs.length; a++) for (let b = a + 1; b <= runs.length; b++) {
      const r = runs.slice(a, b), n = r.reduce((x, y) => x + y.length, 0), d = Math.abs(n - want);
      if (!best || d < best.d || (d === best.d && n > best.n)) best = { r, n, d };
    }
    return best ? best.r : [];
  }

  /* Which question each number belongs to, so that one missed question does not shift all the rest.
     Numbering may start again in a new section, or begin part-way when the PDF is an extract. */
  function places(nums) {
    const at = []; let off = nums[0] > 5 ? 1 - nums[0] : 0;
    nums.forEach((n, i) => { if (i && n <= nums[i - 1]) off = at[i - 1] + 1; at.push(off + n - 1); });
    return at;
  }

  function subjectOf(s) {
    if (s.length > 48) return null;
    const t = s.toLowerCase(), hit = SUBJECTS.filter(x => t.includes(x));
    const one = hit.filter(x => !hit.some(y => y !== x && y.includes(x)));
    if (one.length !== 1) return null;
    const rest = t.replace(one[0], '').replace(/section|part|subject|paper|questions?|marks?|nos?\b|to\b|\bq\b|\b[ivx]+\b|\b[a-d]\b|\d+/g, '').replace(/[^a-z]/g, '');
    if (rest) return null;
    const w = one[0] === 'maths' ? 'mathematics' : one[0];
    return w[0].toUpperCase() + w.slice(1);
  }

  const STOP = /^(answer\s*keys?|answers|solutions?|hints|space for rough|rough work|end of (the )?(paper|question|section)|\*+\s*end)/i;

  /* The heading of an answer key or of the solutions. */
  const isKey = s => s.length < 60 && (/\banswer\s*keys?\b/i.test(s) || /^((final|correct) )?answers\s*:?\s*([(-].{0,30})?$/i.test(s) || SOLVED.test(s));
  const SOLVED = /^((detailed )?solutions?|hints( (and|&) solutions?)?)\s*:?$/i;

  /* A strip's text, one entry for each printed line. */
  function linesIn(segs) {
    const out = [];
    for (const g of segs) { const l = out[out.length - 1]; if (l && Math.abs(l.y - g.y) < 3) l.segs.push(g); else out.push({ y: g.y, segs: [g] }); }
    return out.map(l => { const a = l.segs.sort((x, y) => x.x0 - y.x0); return { segs: a, top: Math.min(...a.map(g => g.top)), s: dash(a.map(g => g.s).join(' ')) }; });
  }
  const dash = s => s.replace(/[‐-–−]/g, '-'), LABEL = /^(?:[a-z][a-z .]{0,18}[:\-]?\s+)(?=[(]?\d)/i;
  const PAIR = /(?:\bQ(?:ues(?:tion)?)?\s*[.\-]?\s*(?:No\.?\s*)?)?[(]?(\d{1,3})[)]?\s*[.:)\-=→>]*\s*[([]?([A-D]|-?\d+(?:\.\d+)?)[)\]]?(?=[\s,;|]|$)/gi, ANS = /^[(]?([A-D]|-?\d+(?:\.\d+)?)[)]?$/i;
  const words = s => s.replace(LABEL, '').replace(/^(ans(wers?)?\.?|key)\s*:?\s*/i, '').split(/[\s|]+/).filter(Boolean);
  /* Lists of answers, with or without a heading: "1. A  2. C", one below the other, or a row of numbers above a row
     of answers. → [{top, segs, pairs}]. Options (1) to (4) and small data tables are too short to count. */
  function keyBlocks(segs) {
    const L = linesIn(segs), out = []; let b = null;
    const close = () => {
      if (b) {
        const n = new Set(b.pairs.map(p => p[0])), run = [...n].filter(x => n.has(x - 1) || n.has(x + 1)).length, letters = b.pairs.filter(p => /[a-d]/i.test(p[1])).length;
        if (run >= n.size * .8 && n.size >= (letters >= b.pairs.length * .8 ? 5 : 10)) out.push(b);
      }
      b = null;
    };
    const take = (lines, pairs) => { b ||= { top: lines[0].top, segs: [], pairs: [] }; b.segs.push(...lines.flatMap(l => l.segs)); b.pairs.push(...pairs); };
    for (let i = 0; i < L.length; i++) {
      const a = words(L[i].s), v = L[i + 1] ? words(L[i + 1].s) : [];
      if (a.length >= 3 && v.length === a.length && a.every((t, k) => /^\d{1,3}$/.test(t) && (!k || +t === +a[k - 1] + 1)) && v.every(t => ANS.test(t))) { take([L[i], L[i + 1]], a.map((t, k) => [+t, v[k]])); i++; continue; }
      const s = L[i].s.replace(LABEL, ''), p = [...s.matchAll(PAIR)].map(m => [+m[1], m[2]]);
      if (p.length && !s.replace(PAIR, '').replace(/[\s,;|.]+/g, '')) take([L[i]], p); else close();
    }
    close(); return out;
  }
  /* The key printed after the last question. Its lines may run across the page or down each column: keep the fuller reading. */
  function keyAfter(pages, strips, z, want) {
    const p = strips[z.si].p, tail = strips.slice(z.si).map((s, i) => ({ p: s.p, segs: i ? s.segs : s.segs.filter(g => g.top > z.y + 1) }));
    const across = [...tail.filter(s => s.p === p), ...pages.slice(p).map(pg => ({ segs: [...pg.body].sort((a, b) => a.y - b.y || a.x0 - b.x0) }))];
    const size = k => Object.keys(k).filter(i => i < want).length, best = (a, b) => size(b) > size(a) ? b : a;
    const read = set => { const k = {}; let off = 0, top = 0; for (const [n, v] of set.flatMap(s => keyBlocks(s.segs)).flatMap(b => b.pairs)) { if (n === 1 && top >= 5) { off += top; top = 0; } if (n) k[off + n - 1] ??= v.toUpperCase(); top = Math.max(top, n); } return k; };
    let key = best(read(tail), read(across));
    if (size(key) < want * .5) {            // an unusual layout: read whatever stands between the heading and the solutions
      const L = tail.flatMap(s => linesIn(s.segs).map(l => l.s)), h = L.findIndex(s => isKey(s) && !SOLVED.test(s)), e = L.findIndex((s, i) => i > h && SOLVED.test(s));
      if (h >= 0) key = best(key, parseKey(L.slice(h + 1, e < 0 ? undefined : e).join('\n')));
    }
    return size(key) >= want * .5 ? key : null;
  }

  function detect(pages, { want = 60, mode = 'auto' } = {}) {
    trimMargins(pages);
    const { strips, two } = toStrips(pages, mode);
    let best = { score: 0, runs: [] };
    const blocks = strips.map(s => keyBlocks(s.segs)), listed = new Set(blocks.flat().flatMap(b => b.segs));
    for (const st of STYLES) {
      const c = [];
      strips.forEach((s, si) => s.segs.forEach(g => {
        const m = !listed.has(g) && st.re.exec(g.s); if (!m) return;
        const n = +m[1]; if (n < 1 || n > 300) return;
        c.push({ n, si, y: g.top, dx: g.x0 - s.left });
      }));
      const r = bestChain(c); r.score *= st.w;
      if (r.score > best.score) best = r;
    }
    // Numbering that starts again below an answer key is the solutions, unless most of it has options to choose from.
    const below = (a, b) => a.si > b.si || (a.si === b.si && a.y > b.y), ends = strips.flatMap((s, si) => [...s.segs.filter(g => isKey(g.s)), ...blocks[si]].map(g => ({ si, y: g.top })));
    const between = (a, b) => strips.slice(a.si, (b ?? a).si + 1).flatMap((s, i) => s.segs.filter(g => (i || g.top >= a.y - 1) && !(b && a.si + i === b.si && g.top >= b.y - 1)).map(g => g.s)).join(' ');
    const asks = r => r.filter((m, i) => { const t = between(m, r[i + 1]); return /\(\s*[Bb2]\s*\)|(^|\s)([Bb]\s?[).]|2\))/.test(t) && /\(\s*[Cc3]\s*\)|(^|\s)([Cc]\s?[).]|3\))/.test(t); }).length >= r.length * .5;
    const runs = best.runs.filter((r, k, all) => !k || !ends.some(e => below(e, all[k - 1][all[k - 1].length - 1]) && below(r[0], e)) || asks(r));
    const marks = pickRuns(runs, want).flat();
    if (marks.length < 3) return { regions: [], at: [], numbers: [], sections: [], two, key: null, textless: pages.every(p => p.segs.length < 3) };
    const at = places(marks.map(m => m.n));

    const regions = marks.map((m, i) => {
      const nx = marks[i + 1], out = [];
      let last = nx ? nx.si : m.si;
      if (!nx && strips[m.si].y1 - m.y < 120 && strips[m.si + 1]) last = m.si + 1;
      for (let si = m.si; si <= last; si++) {
        const s = strips[si], y0 = si === m.si ? m.y - 4 : s.y0;
        let y1 = nx && si === nx.si ? nx.y - 4 : s.y1;
        const inside = s.segs.filter(g => g.top >= y0 - 1 && g.top < y1 - 1);
        const list = !nx || nx.n <= m.n ? keyBlocks(inside.slice(1))[0] : null;      // no question follows, so answers listed here are the key
        const cut = inside.find((g, k) => k && (STOP.test(g.s) || isKey(g.s) || subjectOf(g.s) || (list && g.top >= list.top - 1)));
        if (cut) y1 = cut.top - 3;
        if (y1 - y0 > 8 && (si === m.si || inside.length || y1 - y0 > 60)) out.push({ p: s.p, x0: s.x0, x1: s.x1, y0: Math.max(0, y0), y1 });
        if (cut) break;
      }
      return out;
    });

    // Section headings: the first time each subject is named, and how many questions come before it.
    const heads = [];
    strips.forEach((s, si) => {
      const top = pages[s.p - 1].segs.filter(g => g.y < s.y0 && si && strips[si - 1].p !== s.p || (g.y < s.y0 && !si));
      for (const g of [...top, ...s.segs]) {
        const name = subjectOf(g.s); if (!name || heads.some(h => h.name === name)) continue;
        heads.push({ name, before: marks.filter(m => m.si < si || (m.si === si && m.y < g.top)).length });
      }
    });
    let sections = heads.filter((h, i) => h.before < marks.length && (!heads[i + 1] || heads[i + 1].before > h.before))
      .map((h, i, a) => ({ name: h.name, n: (a[i + 1] ? at[a[i + 1].before] : at[marks.length - 1] + 1) - at[h.before], before: h.before }));
    if (sections.length < 2 || sections[0].before !== 0 || sections.some(s => s.n < 3)) sections = [];
    return { regions, at, numbers: marks.map(m => m.n), sections: sections.map(({ name, n }) => ({ name, n })), two, key: keyAfter(pages, strips, marks[marks.length - 1], at[at.length - 1] + 1) };
  }

  /* Answer keys. Accepts "1. A", "1-B", "1 (3)", "ABCD...", and tables with a row of
     numbers above a row of answers. Returns {questionIndex: 'A' | '3' | '2.5'}. */
  function parseKey(text) {
    const out = {}; text = text.replace(/[‐-–−]/g, '-');
    const bare = text.replace(/[\s,;]/g, '');
    if (/^[A-D]{2,}$/i.test(bare)) { [...bare.toUpperCase()].forEach((c, i) => out[i] = c); return out; }
    const isAns = t => /^\(?([A-D]|-?\d+(\.\d+)?)\)?$/i.test(t), clean = t => t.replace(/[()]/g, '').toUpperCase();
    const rows = text.split('\n').map(l => l.replace(/^\s*(q(ues(tion)?)?s?\.?\s*(nos?\.?)?|ans(wers?)?\.?|key)\s*[:.]?\s*/i, '').replace(/[|,]/g, ' ').trim().split(/\s+/).filter(Boolean));
    let hits = 0, off = 0, prev = 0;                // off: numbering restarts in each section
    for (let i = 0; i + 1 < rows.length; i++) {
      const a = rows[i].map(t => t.replace(/[.)]$/, '')), b = rows[i + 1];
      if (a.length >= 3 && a.every((t, k) => /^\d{1,3}$/.test(t) && (!k || +t === +a[k - 1] + 1)) && b.length === a.length && b.every(isAns)) {
        if (+a[0] === 1 && prev >= 5) off += prev; prev = +a[a.length - 1];
        a.forEach((t, k) => out[off + +t - 1] = clean(b[k])); hits++; i++;
      }
    }
    if (hits) return out;
    const re = /(?:^|[^\d.])(?:q\.?\s*)?(\d{1,3})\s*[.):\-=]*\s*[([]?\s*([A-D](?![a-z])|-?\d+(?:\.\d+)?)\s*[)\]]?(?=[\s,;|]|$)/gi;
    let m; while ((m = re.exec(text))) {
      const n = +m[1]; if (!n) continue;
      if (n === 1 && prev >= 5) off += prev;
      out[off + n - 1] = m[2].toUpperCase(); prev = n;
    }
    return out;
  }
  function linesOf(pages) {
    return pages.map(p => {
      const rows = []; for (const s of [...p.segs].sort((a, b) => a.y - b.y || a.x0 - b.x0)) {
        const r = rows[rows.length - 1]; if (r && Math.abs(r.y - s.y) < 3) r.s += ' ' + s.s; else rows.push({ y: s.y, s: s.s });
      } return rows.map(r => r.s).join('\n');
    }).join('\n');
  }
  return { readPages, detect, parseKey, linesOf };
})();
if (typeof module !== 'undefined') module.exports = { PaperParser };
