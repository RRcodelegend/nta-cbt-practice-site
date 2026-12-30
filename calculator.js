/* On-screen scientific calculator, laid out like the one used in TCS iON exams.
   CalcEngine is pure logic; Calculator draws the window and drives the engine. */
class CalcEngine {
  constructor() { this.deg = true; this.mem = 0; this.hasMem = false; this.clear(); }

  clear() {
    this.toks = [];            // committed: numbers {v,s}, operators {op}, '(' {open:true}
    this.cur = this.entry('0');
    this.touched = false;      // has the current number been typed or computed?
    this.err = '';
    this.done = '';            // expression shown after "="
  }
  entry(m) { return { m, e: null, es: '+' }; }
  isEntry() { return this.cur.m !== undefined; }
  value() { const c = this.cur; return this.isEntry() ? Number(c.m + (c.e === null ? '' : 'e' + c.es + c.e)) : c.v; }
  curText() {
    const c = this.cur;
    return this.isEntry() ? c.m + (c.e === null ? '' : 'e' + c.es + c.e) : CalcEngine.fmt(c.v);
  }
  curExpr() { return this.isEntry() ? this.curText() : this.cur.s; }

  static fmt(v) {
    if (v === 0) return '0';
    const r = Number(v.toPrecision(14));
    return String(r);
  }
  get display() { return this.err || this.curText(); }
  get expression() {
    if (this.done) return this.done;
    const parts = this.toks.map(t => t.open ? '(' : t.op ? CalcEngine.OPS[t.op].show : t.s);
    if (this.touched && !this.isEntry()) parts.push(this.cur.s);
    return parts.join(' ').replace(/\( /g, '(');
  }
  set(v, s) {
    if (Number.isNaN(v)) throw Error('Invalid input');
    if (!Number.isFinite(v)) throw Error('Overflow');
    this.cur = { v, s }; this.touched = true;
  }
  last() { return this.toks[this.toks.length - 1]; }
  commit() { this.toks.push({ v: this.value(), s: this.curExpr() }); }

  /* Evaluate a flat [num op num op num] list with normal precedence, left to right. */
  reduce(list) {
    const vals = [], ops = [];
    const apply = () => {
      const o = ops.pop(), b = vals.pop(), a = vals.pop(), r = CalcEngine.OPS[o].f(a, b);
      if (Number.isNaN(r)) throw Error('Invalid input');
      if (!Number.isFinite(r)) throw Error('Overflow');
      vals.push(r);
    };
    for (const t of list) {
      if (t.op) {
        while (ops.length && CalcEngine.OPS[ops[ops.length - 1]].p >= CalcEngine.OPS[t.op].p) apply();
        ops.push(t.op);
      } else vals.push(t.v);
    }
    while (ops.length) apply();
    return vals[0];
  }

  press(k) {
    if (this.err) { if (k.startsWith('M')) return; this.clear(); if (k === 'C') return; }
    try { this.run(k); } catch (e) { const m = e.message; this.clear(); this.err = m; }
  }
  run(k) {
    if (this.done && k !== '=') {
      this.done = '';
      if (!this.isEntry()) this.cur.s = this.curText();
    }
    if (/^\d$/.test(k) || k === '.') return this.type(k);
    if (CalcEngine.OPS[k]) return this.operator(k);
    if (CalcEngine.FN[k]) {
      const f = CalcEngine.FN[k], s = this.curExpr();
      return this.set(f.f(this.value(), this.deg), f.s(s));
    }
    switch (k) {
      case 'C': return this.clear();
      case 'pi': return this.set(Math.PI, 'π');
      case 'e': return this.set(Math.E, 'e');
      case 'exp':
        if (!this.isEntry()) this.cur = this.entry(this.curText().includes('e') ? '0' : this.curText());
        if (this.cur.e === null) { if (!this.cur.m.includes('.')) this.cur.m += '.'; this.cur.e = '0'; }
        this.touched = true; return;
      case 'neg': {
        const c = this.cur;
        if (this.isEntry() && c.e !== null) c.es = c.es === '+' ? '-' : '+';
        else if (this.isEntry()) { if (Number(c.m)) c.m = c.m[0] === '-' ? c.m.slice(1) : '-' + c.m; }
        else this.set(-c.v, /^-\(.*\)$/.test(c.s) ? c.s.slice(2, -1) : `-(${c.s})`);
        return;
      }
      case 'back': {
        const c = this.cur;
        if (!this.isEntry()) return;
        if (c.e !== null) { if (c.e.length > 1) c.e = c.e.slice(0, -1); else if (c.e !== '0') c.e = '0'; else { c.e = null; c.es = '+'; } return; }
        c.m = c.m.slice(0, -1); if (c.m === '' || c.m === '-') c.m = '0';
        return;
      }
      case '%': {
        const v = this.value(), l = this.last(), s = this.curExpr();
        if (l && (l.op === '+' || l.op === '-')) {
          let i = this.toks.length - 1; while (i > 0 && !this.toks[i - 1].open) i--;
          return this.set(this.reduce(this.toks.slice(i, -1)) * v / 100, s + '%');
        }
        return this.set(v / 100, s + '%');
      }
      case '(':
        this.toks.push({ open: true }); this.cur = this.entry('0'); this.touched = false; return;
      case ')': {
        let i = this.toks.length - 1; while (i >= 0 && !this.toks[i].open) i--;
        if (i < 0) return;
        return this.close(i);
      }
      case '=': {
        if (this.done) return;
        const open = () => { for (let i = this.toks.length - 1; i >= 0; i--) if (this.toks[i].open) return i; return -1; };
        for (let i; (i = open()) >= 0;) this.close(i);
        if (!this.toks.length) { if (this.touched) this.finish(this.curExpr(), this.value()); return; }
        this.commit();
        const s = this.toks.map(t => t.op ? CalcEngine.OPS[t.op].show : t.s).join(' ');
        const v = this.reduce(this.toks);
        this.toks = []; this.finish(s, v); return;
      }
      case 'MC': this.mem = 0; this.hasMem = false; return;
      case 'MR': if (this.hasMem) this.set(this.mem, CalcEngine.fmt(this.mem)); return;
      case 'MS': this.mem = this.value(); break;
      case 'M+': this.mem += this.value(); break;
      case 'M-': this.mem -= this.value(); break;
      default: return;
    }
    // memory stores: the next digit starts a fresh number
    this.hasMem = this.mem !== 0;
    this.set(this.value(), this.curExpr());
  }
  finish(s, v) { this.set(v, CalcEngine.fmt(v)); this.done = s; }
  close(i) {
    this.commit();
    const g = this.toks.splice(i).slice(1);
    const s = g.map(t => t.op ? CalcEngine.OPS[t.op].show : t.s).join(' ');
    this.set(this.reduce(g), `(${s})`);
  }
  type(k) {
    if (!this.isEntry()) this.cur = this.entry('0');
    const c = this.cur; this.touched = true;
    if (c.e !== null) { if (k !== '.' && c.e.length < 3) c.e = c.e === '0' ? k : c.e + k; return; }
    if (k === '.') { if (!c.m.includes('.')) c.m += '.'; return; }
    if (c.m.replace(/[-.]/g, '').length >= 16) return;
    c.m = c.m === '0' ? k : c.m + k;
  }
  operator(op) {
    const l = this.last();
    if (!this.touched && l && l.op) { l.op = op; return; }
    this.commit(); this.toks.push({ op });
    // keep the last number on screen, but the next digit replaces it
    const v = this.toks[this.toks.length - 2].v;
    this.cur = { v, s: CalcEngine.fmt(v) }; this.touched = false;
  }
}

{
  const sinDeg = x => {
    x = ((x % 360) + 360) % 360;
    const t = { 0: 0, 30: .5, 90: 1, 150: .5, 180: 0, 210: -.5, 270: -1, 330: -.5 };
    return x in t ? t[x] : Math.sin(x * Math.PI / 180);
  };
  const snap = v => Math.abs(v) < 1e-15 ? 0 : v;
  const sin = (x, d) => d ? sinDeg(x) : snap(Math.sin(x));
  const cos = (x, d) => d ? sinDeg(x + 90) : snap(Math.cos(x));
  const tan = (x, d) => {
    const c = cos(x, d); if (c === 0) return NaN;
    if (d && ((x % 180) + 180) % 180 === 45) return 1;
    if (d && ((x % 180) + 180) % 180 === 135) return -1;
    return sin(x, d) / c;
  };
  const back = (v, d) => d ? Number((v * 180 / Math.PI).toPrecision(15)) : v;
  const fact = n => {
    if (n < 0 || !Number.isInteger(n)) return NaN;
    let r = 1; for (let i = 2; i <= n && r < Infinity; i++) r *= i; return r;
  };
  const pow = (a, b) => Number((a ** b).toPrecision(15));
  const fn = (f, name) => ({ f, s: typeof name === 'function' ? name : s => `${name}(${s})` });
  const ln = x => x <= 0 ? NaN : Math.log(x);

  CalcEngine.OPS = {
    '+': { p: 1, show: '+', f: (a, b) => Number((a + b).toPrecision(15)) },
    '-': { p: 1, show: '-', f: (a, b) => Number((a - b).toPrecision(15)) },
    '*': { p: 2, show: '*', f: (a, b) => a * b },
    '/': { p: 2, show: '/', f: (a, b) => b === 0 ? NaN : a / b },
    'mod': { p: 2, show: 'mod', f: (a, b) => b === 0 ? NaN : a % b },
    'pow': { p: 3, show: '^', f: pow },
    'root': { p: 3, show: 'yroot', f: (a, b) => b === 0 ? NaN : a < 0 && Math.abs(b % 2) === 1 ? -pow(-a, 1 / b) : pow(a, 1 / b) },
    'logy': { p: 3, show: 'logxBasey', f: (a, b) => b === 1 ? NaN : Number((ln(a) / ln(b)).toPrecision(15)) },
  };
  CalcEngine.FN = {
    sin: fn(sin, 'sin'), cos: fn(cos, 'cos'), tan: fn(tan, 'tan'),
    asin: fn((x, d) => back(Math.asin(x), d), 'asin'),
    acos: fn((x, d) => back(Math.acos(x), d), 'acos'),
    atan: fn((x, d) => back(Math.atan(x), d), 'atan'),
    sinh: fn(Math.sinh, 'sinh'), cosh: fn(Math.cosh, 'cosh'), tanh: fn(Math.tanh, 'tanh'),
    asinh: fn(Math.asinh, 'asinh'), acosh: fn(Math.acosh, 'acosh'),
    atanh: fn(x => Math.abs(x) >= 1 ? NaN : Math.atanh(x), 'atanh'),
    log2: fn(x => x <= 0 ? NaN : Math.log2(x), 'log2'), ln: fn(ln, 'ln'),
    log: fn(x => x <= 0 ? NaN : Math.log10(x), 'log'),
    fact: fn(fact, 'fact'), ex: fn(Math.exp, s => `e^(${s})`), tenx: fn(x => pow(10, x), s => `10^(${s})`),
    cube: fn(x => pow(x, 3), 'cube'), sqr: fn(x => pow(x, 2), 'sqr'),
    sqrt: fn(x => x < 0 ? NaN : Math.sqrt(x), 'sqrt'), cbrt: fn(Math.cbrt, 'cuberoot'),
    abs: fn(Math.abs, 'abs'), inv: fn(x => x === 0 ? NaN : 1 / x, 'reciproc'),
  };
}

class Calculator {
  constructor(host) {
    this.eng = new CalcEngine();
    const K = (k, h, cls = '', name = '') => `<button type="button" class="ck ${cls}" data-k="${k}"${name ? ` aria-label="${name}"` : ''}>${h}</button>`;
    const inv = f => `${f}<sup>-1</sup>`;
    const el = this.el = document.createElement('section');
    el.className = 'calc'; el.hidden = true; el.setAttribute('aria-label', 'Scientific Calculator');
    el.innerHTML = `
      <div class="ctitle"><span>Scientific Calculator</span>
        <button type="button" data-a="help">Help</button>
        <button type="button" data-a="min" aria-label="Minimise">&#8211;</button>
        <button type="button" data-a="close" aria-label="Close">&#10005;</button></div>
      <div class="cbody">
        <output class="cexpr" aria-label="Expression"></output>
        <div class="cres"><span class="cmem"></span><output aria-live="polite" aria-label="Result">0</output></div>
        <div class="ckeys">
          ${K('mod', 'mod')}<div class="cang"><label><input type="radio" name="calcang" value="d" checked>Deg</label><label><input type="radio" name="calcang" value="r">Rad</label></div>
          ${['MC', 'MR', 'MS', 'M+', 'M-'].map(m => K(m, m, 'mem')).join('')}
          ${K('sinh', 'sinh')}${K('cosh', 'cosh')}${K('tanh', 'tanh')}${K('exp', 'Exp')}${K('(', '(')}${K(')', ')')}
          ${K('back', '&#8592;', 'red wide', 'Backspace')}${K('C', 'C', 'red')}${K('neg', '+/-', 'red')}${K('sqrt', '&#8730;', '', 'Square root')}
          ${K('asinh', inv('sinh'))}${K('acosh', inv('cosh'))}${K('atanh', inv('tanh'))}${K('log2', 'log<sub>2</sub>x')}${K('ln', 'ln')}${K('log', 'log')}
          ${K('7', 7, 'num')}${K('8', 8, 'num')}${K('9', 9, 'num')}${K('/', '/')}${K('%', '%')}
          ${K('pi', '&#960;')}${K('e', 'e')}${K('fact', 'n!')}${K('logy', 'log<sub>y</sub>x')}${K('ex', 'e<sup>x</sup>')}${K('tenx', '10<sup>x</sup>')}
          ${K('4', 4, 'num')}${K('5', 5, 'num')}${K('6', 6, 'num')}${K('*', '*')}${K('inv', '1/x')}
          ${K('sin', 'sin')}${K('cos', 'cos')}${K('tan', 'tan')}${K('pow', 'x<sup>y</sup>')}${K('cube', 'x<sup>3</sup>')}${K('sqr', 'x<sup>2</sup>')}
          ${K('1', 1, 'num')}${K('2', 2, 'num')}${K('3', 3, 'num')}${K('-', '-')}${K('=', '=', 'eq')}
          ${K('asin', inv('sin'))}${K('acos', inv('cos'))}${K('atan', inv('tan'))}${K('root', '<sup>y</sup>&#8730;x')}${K('cbrt', '<sup>3</sup>&#8730;x')}${K('abs', '|x|')}
          ${K('0', 0, 'num zero')}${K('.', '.', 'num')}${K('+', '+')}
        </div>
        <div class="chelp" hidden>
          <p><b>One-number functions</b> (sin, log, √, x², n!, 1/x and so on): enter the number first, then press the function. For sin 30, press <kbd>3</kbd> <kbd>0</kbd> <kbd>sin</kbd>.</p>
          <p><b>Two-number functions</b>: enter x, press the key, enter y, press <kbd>=</kbd>.<br>2<sup>10</sup>: <kbd>2</kbd> <kbd>x<sup>y</sup></kbd> <kbd>10</kbd> <kbd>=</kbd><br>Fifth root of 32: <kbd>32</kbd> <kbd><sup>y</sup>√x</kbd> <kbd>5</kbd> <kbd>=</kbd><br>log<sub>2</sub> 8: <kbd>8</kbd> <kbd>log<sub>y</sub>x</kbd> <kbd>2</kbd> <kbd>=</kbd></p>
          <p><b>Exp</b> enters powers of ten. 6.02 × 10<sup>23</sup>: <kbd>6.02</kbd> <kbd>Exp</kbd> <kbd>23</kbd>. Press <kbd>+/-</kbd> after Exp for a negative power.</p>
          <p><b>Memory</b>: MS stores, MR recalls, M+ adds, M- subtracts, MC clears.</p>
          <p><b>Deg / Rad</b> sets the angle unit. Keyboard typing is off: use the mouse, as in the exam.</p>
          <button type="button" data-a="help">Back to calculator</button>
        </div>
      </div>`;
    host.append(el);
    this.expr = el.querySelector('.cexpr'); this.res = el.querySelector('.cres output'); this.memEl = el.querySelector('.cmem');
    el.addEventListener('click', e => {
      const b = e.target.closest('button'); if (!b) return;
      if (b.dataset.k) { this.eng.press(b.dataset.k); this.draw(); }
      else if (b.dataset.a === 'close') this.hide();
      else if (b.dataset.a === 'min') el.classList.toggle('mini');
      else if (b.dataset.a === 'help') { const h = el.querySelector('.chelp'); h.hidden = !h.hidden; el.classList.remove('mini'); }
    });
    el.addEventListener('change', e => { this.eng.deg = e.target.value === 'd'; });
    this.drag(el.querySelector('.ctitle'));
    addEventListener('resize', () => { if (!el.hidden) this.clamp(); });
  }
  draw() {
    this.expr.textContent = this.eng.expression; this.expr.scrollLeft = 1e6;
    this.res.textContent = this.eng.display; this.memEl.textContent = this.eng.hasMem ? 'M' : '';
  }
  place(x, y) {
    const r = this.el.getBoundingClientRect();
    this.el.style.left = Math.max(0, Math.min(innerWidth - r.width, x)) + 'px';
    this.el.style.top = Math.max(0, Math.min(innerHeight - 40, y)) + 'px';
  }
  clamp() { const r = this.el.getBoundingClientRect(); this.place(r.left, r.top); }
  drag(bar) {
    bar.addEventListener('pointerdown', e => {
      if (e.target.closest('button')) return;
      const r = this.el.getBoundingClientRect(), dx = e.clientX - r.left, dy = e.clientY - r.top;
      bar.setPointerCapture(e.pointerId);
      const mv = ev => this.place(ev.clientX - dx, ev.clientY - dy);
      const up = () => { bar.removeEventListener('pointermove', mv); bar.removeEventListener('pointerup', up); bar.removeEventListener('pointercancel', up); };
      bar.addEventListener('pointermove', mv); bar.addEventListener('pointerup', up); bar.addEventListener('pointercancel', up);
    });
  }
  show() {
    const first = !this.el.style.left; this.el.hidden = false; this.el.classList.remove('mini');
    if (first) this.place((innerWidth - this.el.offsetWidth) / 2, Math.max(8, (innerHeight - this.el.offsetHeight) / 3)); else this.clamp();
  }
  hide() { this.el.hidden = true; }
  toggle() { this.el.hidden ? this.show() : this.hide(); }
  reset() { this.eng = new CalcEngine(); this.el.querySelector('[value=d]').checked = true; this.draw(); this.hide(); }
}
if (typeof module !== 'undefined') module.exports = { CalcEngine };
