/* Page helpers shared by the exam screen (app.js), the test series (series.js, mock.js) and the mock maker. */
const UI = (() => {
  const $ = id => document.getElementById(id);
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const pad = n => String(n).padStart(2, '0');
  const hms = s => { s = Math.max(0, Math.round(s)); return `${pad(Math.floor(s / 3600))}:${pad(Math.floor(s / 60) % 60)}:${pad(s % 60)}`; };
  const ms = s => s >= 60 ? `${Math.floor(s / 60)} min ${Math.round(s % 60)} s` : `${Math.round(s)} s`;
  const fmtM = n => String(Math.round(n * 100) / 100).replace('-', '−');
  const span = t => t % 60 ? (t > 60 ? `${Math.floor(t / 60)} h ${t % 60} min` : `${t} min`) : `${t / 60} hour${t === 60 ? '' : 's'}`;

  const LS = {
    get(k) { try { return JSON.parse(localStorage.getItem('cbt.' + k)); } catch { return null; } },
    set(k, v) { try { localStorage.setItem('cbt.' + k, JSON.stringify(v)); return true; } catch { return false; } },
    del(k) { try { localStorage.removeItem('cbt.' + k); } catch { /* storage off */ } },
  };

  let toastT;
  function toast(t) { const e = $('toast'); e.textContent = t; e.hidden = false; clearTimeout(toastT); toastT = setTimeout(() => e.hidden = true, 3200); }

  /* Dialog: resolves to the pressed button's value, or null when dismissed. */
  function ask(html, btns) {
    const d = $('dlg'); $('dlgBody').innerHTML = html;
    $('dlgBtns').innerHTML = btns.map(([v, t, c]) => `<button type="button" class="b ${c}" data-v="${v}">${t}</button>`).join('');
    if (d.open) d.close();
    d.returnValue = ''; d.showModal();
    return new Promise(res => {
      $('dlgBtns').onclick = e => { const b = e.target.closest('button'); if (b) d.close(b.dataset.v); };
      d.onclose = () => { if (d.open) return; d.onclose = null; res(d.returnValue || null); };   // still open: this is the dialog before, closing late
    });
  }
  async function copy(text, done) {
    try { await navigator.clipboard.writeText(text); toast(done); }
    catch { await ask(`<h2>Copy this text</h2><textarea rows="7" readonly aria-label="Text to copy">${esc(text)}</textarea>`, [['', 'Close', 'blue']]); }
  }
  function save(name, data, type) {
    const a = document.createElement('a'), u = URL.createObjectURL(data instanceof Blob ? data : new Blob([data], { type }));
    a.href = u; a.download = name.replace(/[\\/:*?"<>|\x00-\x1f]+/g, ' ').replace(/\s+/g, ' ').trim(); document.body.append(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
  const waLink = (to, text) => `https://wa.me/${to}?text=${encodeURIComponent(text)}`;
  /* A UPI payment request for the series pass, and the same as a QR code. */
  const upiLink = p => 'upi://pay?' + Object.entries({ pa: p.upi, pn: p.payee || 'CBT practice hall', am: p.price, cu: 'INR', tn: p.name }).map(([k, v]) => `${k}=${encodeURIComponent(v).replace('%40', '@')}`).join('&');
  const qrSvg = (text, alt) => { const q = qrcode(0, 'M'); q.addData(text); q.make(); return q.createSvgTag({ cellSize: 4, margin: 8, scalable: true, alt }); };
  const loadScript = src => new Promise((res, rej) => { const s = document.createElement('script'); s.src = src; s.onload = res; s.onerror = () => rej(Error('Could not load ' + src)); document.head.append(s); });
  /* This site's own address, wherever it is hosted. */
  const home = location.href.replace(/[?#].*$/, '').replace(/[^/]*$/, '');

  return { $, esc, hms, ms, fmtM, span, LS, toast, ask, copy, save, waLink, upiLink, qrSvg, loadScript, home };
})();
