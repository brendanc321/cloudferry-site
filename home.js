// CloudFerry homepage: ferry-lanes simulator, rotating "jobs" line, "What it does" tabs, cursor glow.
// Vanilla JS. Everything pauses off-screen and settles to a static frame under prefers-reduced-motion.
(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (id) => document.getElementById(id);
  const strT = $('cf-str');
  const S = (k, d) => { const n = strT && strT.content && strT.content.querySelector('[data-k="' + k + '"]'); return n ? n.textContent.trim() : d; };
  const onVisible = (el, cb, opts) => {
    if (!el) return;
    const io = new IntersectionObserver((es) => es.forEach((e) => cb(e.isIntersecting)), opts || { threshold: 0.05 });
    io.observe(el);
  };

  // ---------- Cursor glow behind the hero (fine pointers only) ----------
  (() => {
    const hero = $('hero'), glow = $('hxGlow');
    if (!hero || !glow || reduce || !window.matchMedia('(hover: hover) and (pointer: fine)').matches) return;
    const bg = glow.parentElement; let x = 0, y = 0, raf = 0;
    hero.addEventListener('pointermove', (e) => {
      const r = bg.getBoundingClientRect(); x = e.clientX - r.left - 280; y = e.clientY - r.top - 280;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; glow.style.transform = `translate3d(${x}px,${y}px,0)`; glow.classList.add('on'); });
    }, { passive: true });
    hero.addEventListener('pointerleave', () => glow.classList.remove('on'));
  })();

  // ---------- Rotating "jobs" line (typed) ----------
  (() => {
    const list = $('jobsList'), line = $('jobsLine'), num = $('jobsN');
    if (!list || !line) return;
    const jobs = [...list.querySelectorAll('li')].map((li) => Array.from(li.textContent.trim()));
    const pad = (n) => String(n).padStart(2, '0');
    let i = 0, pos = 0, mode = 'type', timer = 0, visible = true, hover = false;
    const setNum = () => { if (num) num.textContent = pad(i + 1) + '/' + pad(jobs.length); };
    setNum();
    if (reduce) { line.textContent = jobs[0].join(''); return; }
    const tick = () => {
      timer = 0;
      if (!visible || hover) return;
      let wait = 28;
      if (mode === 'type') {
        pos++; line.textContent = jobs[i].slice(0, pos).join('');
        if (pos >= jobs[i].length) { mode = 'hold'; wait = 2600; }
        else wait = jobs[i][pos - 1] === ' ' ? 40 : 22 + Math.random() * 26;
      } else if (mode === 'hold') { mode = 'erase'; wait = 0; }
      else {
        pos = Math.max(0, pos - 3); line.textContent = jobs[i].slice(0, pos).join(''); wait = 12;
        if (pos === 0) { i = (i + 1) % jobs.length; setNum(); mode = 'type'; wait = 260; }
      }
      timer = setTimeout(tick, wait);
    };
    const wake = () => { if (!timer && visible && !hover) timer = setTimeout(tick, 120); };
    const jobsEl = $('jobs');
    jobsEl.addEventListener('pointerenter', () => { hover = true; });
    jobsEl.addEventListener('pointerleave', () => { hover = false; wake(); });
    onVisible(jobsEl, (v) => { visible = v && !document.hidden; wake(); });
    document.addEventListener('visibilitychange', () => { visible = !document.hidden; wake(); });
  })();

  // ---------- "What it does" tabs + screenshot stage ----------
  (() => {
    const wd = $('wd'); if (!wd) return;
    const tiles = [...wd.querySelectorAll('.wd-tile')], figs = [...wd.querySelectorAll('.wd-fig')];
    const panel = wd.querySelector('.wd-stage'), row = wd.querySelector('.wd-tabs');
    let cur = 0;
    const select = (k, user) => {
      cur = (k + tiles.length) % tiles.length;
      tiles.forEach((t, j) => { const on = j === cur; t.classList.toggle('on', on); t.setAttribute('aria-selected', on ? 'true' : 'false'); t.tabIndex = on ? 0 : -1; });
      figs.forEach((f, j) => f.classList.toggle('on', j === cur));
      panel.setAttribute('aria-labelledby', tiles[cur].id);
      if (user) wd.classList.remove('auto');
      // keep the active tile visible in the horizontal row on small screens (scroll the row only, never the page)
      if (row.scrollWidth > row.clientWidth + 4) {
        const t = tiles[cur], l = t.offsetLeft - row.offsetLeft;
        if (l < row.scrollLeft || l + t.offsetWidth > row.scrollLeft + row.clientWidth) row.scrollTo({ left: l - 4, behavior: reduce ? 'auto' : 'smooth' });
      }
    };
    tiles.forEach((t, j) => {
      t.addEventListener('click', () => select(j, true));
      t.querySelector('.wd-bar i').addEventListener('animationend', () => { if (wd.classList.contains('auto') && j === cur) select(cur + 1, false); });
    });
    row.addEventListener('keydown', (e) => {
      const k = { ArrowRight: cur + 1, ArrowLeft: cur - 1, Home: 0, End: tiles.length - 1 }[e.key];
      if (k === undefined) return;
      e.preventDefault(); select(k, true); tiles[cur].focus();
    });
    if (!reduce) wd.classList.add('auto');
    onVisible(wd, (v) => wd.classList.toggle('run', v), { threshold: 0.25 });
  })();

  // ---------- Ferry lanes simulator (illustration) ----------
  (() => {
    const cv = $('ferryCv'), box = $('ferry'); if (!cv || !cv.getContext) return;
    const ctx = cv.getContext('2d');
    const MAXL = 32, CAP = 1000, PER = 120, TOTAL = 4128, AVG_MB = 13; // Mbps per stream, line cap
    const WEB = 4, CF = 24;
    const L = (k, d) => cv.dataset[k] || d;
    const slider = $('fN'), out = $('fNv'), segBtns = [...box.querySelectorAll('.seg2 button')];
    const elMbps = $('fMbps'), elBar = $('fBar'), elDone = $('fDone'), elEta = $('fEta'), elTc = $('fTc');
    const rnd = (a, b) => a + Math.random() * (b - a);
    let N = WEB, auto = !reduce, autoClock = 0, target = WEB, stepClock = 0;
    let simT = 0, done = 0, fileNo = 4801, sm = 0, avg = 0, sampleClock = 0, hudClock = 0;
    const spark = new Array(150).fill(0);
    // lanes light up in bit-reversed order, so a few active lanes are spread over the whole river
    const rank = Array.from({ length: MAXL }, (_, i) => parseInt(i.toString(2).padStart(5, '0').split('').reverse().join(''), 2));
    const lanes = Array.from({ length: MAXL }, () => ({ st: 'start', t: rnd(0.05, 0.6), p: 0, size: 12, name: '', jit: 1, a: 0, flash: 0 }));
    const nextName = () => 'IMG_' + (fileNo = fileNo >= 9999 ? 1001 : fileNo + 1) + '.JPG';

    // colours from CSS (re-read when the colour scheme changes)
    let C = {};
    const hex = (h, a) => { h = h.trim(); if (h[0] !== '#') return h; if (h.length === 4) h = '#' + h[1] + h[1] + h[2] + h[2] + h[3] + h[3]; const n = parseInt(h.slice(1), 16); return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`; };
    const readColors = () => { const cs = getComputedStyle(cv); const g = (v) => cs.getPropertyValue(v).trim() || '#888'; C = { acc: g('--accent'), text: g('--text'), muted: g('--muted'), bad: g('--bad'), warn: g('--warn'), panel2: g('--panel2') }; };
    readColors();
    window.matchMedia('(prefers-color-scheme: dark)').addEventListener?.('change', () => { readColors(); if (!running) draw(); });

    // canvas size
    let W = 0, H = 0, dpr = 1;
    const resize = () => {
      dpr = Math.min(2, window.devicePixelRatio || 1);
      W = cv.clientWidth; H = cv.clientHeight;
      cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      if (!running) draw();
    };
    new ResizeObserver(resize).observe(cv);

    // ----- simulation -----
    const step = (dt) => {
      simT += dt;
      let moving = 0;
      for (let i = 0; i < MAXL; i++) if (rank[i] < N && lanes[i].st === 'move') moving++;
      const share = moving ? Math.min(PER, CAP / moving) : 0;
      let thr = 0;
      for (let i = 0; i < MAXL; i++) {
        const l = lanes[i], on = rank[i] < N;
        l.a += ((on ? 1 : 0) - l.a) * Math.min(1, dt * 8);
        if (l.flash > 0) l.flash = Math.max(0, l.flash - dt * 2.2);
        if (!on) { if (l.st !== 'start') { l.st = 'start'; l.t = rnd(0.05, 0.4); } continue; }
        if (l.st === 'start') {
          l.t -= dt;
          if (l.t <= 0) { l.st = 'move'; l.p = 0; l.size = rnd(6, 20); l.jit = rnd(0.84, 1); l.name = nextName(); }
        } else if (l.st === 'move') {
          const r = share * l.jit; thr += r;
          l.p += (r * dt) / (l.size * 8);
          if (l.p >= 1) { l.p = 1; l.st = 'confirm'; l.t = rnd(0.18, 0.42); }
        } else {
          l.t -= dt;
          if (l.t <= 0) { l.st = 'start'; l.t = rnd(0.22, 0.55); l.flash = 1; done++; if (done >= TOTAL) done = 0; }
        }
      }
      sm += (thr - sm) * (1 - Math.exp(-dt / 0.3));
      avg += (thr - avg) * (1 - Math.exp(-dt / 3));
      sampleClock += dt;
      while (sampleClock >= 0.08) { sampleClock -= 0.08; spark.shift(); spark.push(sm); }
      // auto demo: a few files at a time → dozens at once → back
      if (auto) {
        autoClock += dt;
        if (autoClock > (target === WEB ? 5.5 : 8.5)) { autoClock = 0; target = target === WEB ? CF : WEB; }
      }
      if (N !== target) { stepClock += dt; while (stepClock > 0.06 && N !== target) { stepClock -= 0.06; N += N < target ? 1 : -1; syncCtl(); } }
      else stepClock = 0;
    };

    const fmtEta = (sec) => {
      if (!isFinite(sec) || sec <= 0) return '—';
      if (sec < 90) return '≈ ' + Math.round(sec) + ' s';
      const m = Math.round(sec / 60); if (m < 90) return '≈ ' + m + ' ' + S('u.min', 'min');
      return '≈ ' + (sec / 3600).toFixed(1) + ' ' + S('u.h', 'h');
    };
    const pad2 = (n) => String(Math.floor(n)).padStart(2, '0');
    const hud = (force) => {
      hudClock += 1;
      elBar.style.transform = `scaleX(${Math.min(1, sm / CAP).toFixed(3)})`;
      if (!force && hudClock % 3) return;
      elMbps.textContent = Math.round(sm);
      elDone.textContent = done.toLocaleString('en-US');
      elEta.textContent = avg > 5 ? fmtEta(((TOTAL - done) * AVG_MB * 8) / avg) : '—';
      const f = Math.floor(simT * 25) % 25, s = Math.floor(simT);
      elTc.textContent = `TC ${pad2(s / 3600)}:${pad2((s / 60) % 60)}:${pad2(s % 60)}:${pad2(f)}`;
    };

    // ----- drawing -----
    let hover = null; // {lane, x, y}
    const chamfer = (x, y, w, h, c) => {
      ctx.beginPath(); ctx.moveTo(x + c, y); ctx.lineTo(x + w - c, y); ctx.lineTo(x + w, y + c); ctx.lineTo(x + w, y + h - c);
      ctx.lineTo(x + w - c, y + h); ctx.lineTo(x + c, y + h); ctx.lineTo(x, y + h - c); ctx.lineTo(x, y + c); ctx.closePath();
    };
    const draw = () => {
      if (!W || !H) return;
      ctx.clearRect(0, 0, W, H);
      const narrow = W < 560;
      const sideW = narrow ? 46 : Math.max(76, Math.min(128, W * 0.11));
      const x0 = sideW + (narrow ? 10 : 22), x1 = W - sideW - (narrow ? 10 : 22);
      const sparkH = narrow ? 44 : Math.max(48, Math.min(70, H * 0.2));
      const top = 6, bot = H - sparkH - 20, pitch = (bot - top) / MAXL;
      const cy = (top + bot) / 2, ph = Math.max(3, Math.min(7, pitch * 0.62));
      const mono = (px, w) => `${w || 600} ${px}px ui-monospace, "SF Mono", Menlo, monospace`;

      // source + destination docks
      const dockH = Math.min(bot - top, narrow ? 96 : 150);
      const drawDock = (x, label, isDst) => {
        chamfer(x, cy - dockH / 2, sideW, dockH, 10);
        ctx.fillStyle = hex(isDst ? C.acc : C.muted, isDst ? 0.12 : 0.1); ctx.fill();
        ctx.strokeStyle = hex(isDst ? C.acc : C.muted, isDst ? 0.7 : 0.45); ctx.lineWidth = 1; ctx.stroke();
        const gx = x + sideW / 2, gy = cy - (narrow ? 10 : 14);
        if (!isDst) { // folder glyph (chamfered)
          ctx.beginPath(); ctx.moveTo(gx - 15, gy - 12); ctx.lineTo(gx - 4, gy - 12); ctx.lineTo(gx - 1, gy - 8); ctx.lineTo(gx + 15, gy - 8);
          ctx.lineTo(gx + 15, gy + 9); ctx.lineTo(gx + 11, gy + 13); ctx.lineTo(gx - 15, gy + 13); ctx.closePath();
          ctx.fillStyle = hex(C.muted, 0.5); ctx.fill();
          ctx.fillStyle = hex(C.text, 0.8); ctx.fillRect(gx - 11, gy - 3, 22, 2); ctx.fillRect(gx - 11, gy + 3, 15, 2);
        } else { // upward ferry arrow (brand motif)
          ctx.strokeStyle = C.acc; ctx.lineWidth = 2.2; ctx.beginPath();
          ctx.moveTo(gx, gy + 13); ctx.lineTo(gx, gy - 12); ctx.moveTo(gx - 9, gy - 3); ctx.lineTo(gx, gy - 12); ctx.lineTo(gx + 9, gy - 3); ctx.stroke();
        }
        ctx.fillStyle = isDst ? C.text : C.muted; ctx.font = mono(narrow ? 9 : 11); ctx.textAlign = 'center';
        const words = label.split(' '); const lines = narrow && words.length > 1 ? [words.slice(0, -1).join(' '), words[words.length - 1]] : [label];
        lines.forEach((t, k) => ctx.fillText(t, gx, cy + (narrow ? 22 : 30) + k * 12, sideW - 8));
      };
      drawDock(0, L('src', 'Card'), false);
      drawDock(W - sideW, L('dst', 'Google Drive'), true);

      // fan-out / fan-in lines and lanes
      for (let i = 0; i < MAXL; i++) {
        const l = lanes[i], y = top + pitch * (i + 0.5), a = l.a;
        const hot = hover && hover.lane === i;
        if (hot) { ctx.fillStyle = hex(C.acc, 0.1); ctx.fillRect(x0 - 6, y - pitch / 2, x1 - x0 + 12, pitch); }
        ctx.lineWidth = 1;
        ctx.strokeStyle = hex(C.acc, 0.05 + 0.18 * a);
        ctx.beginPath(); ctx.moveTo(sideW, cy); ctx.lineTo(x0, y); ctx.moveTo(x1, y); ctx.lineTo(W - sideW, cy); ctx.stroke();
        ctx.strokeStyle = hex(a > 0.5 ? C.acc : C.muted, 0.16 + 0.06 * a);
        ctx.setLineDash(a > 0.5 ? [] : [2, 5]); ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x1, y); ctx.stroke(); ctx.setLineDash([]);
        if (a < 0.05) continue;
        const span = x1 - x0;
        const pw = Math.max(8, Math.min(40, l.size * (narrow ? 1.1 : 1.8)));
        if (l.st === 'start') {
          const blink = 0.35 + 0.65 * Math.abs(Math.sin(simT * 9 + i));
          ctx.fillStyle = hex(C.warn, 0.9 * a * blink); ctx.fillRect(x0 - 2, y - ph / 2, ph, ph);
        } else {
          const px = x0 + l.p * (span - pw);
          const wake = ctx.createLinearGradient(x0, 0, px, 0);
          wake.addColorStop(0, hex(C.acc, 0)); wake.addColorStop(1, hex(C.acc, 0.38 * a));
          ctx.fillStyle = wake; ctx.fillRect(x0, y - 0.75, Math.max(0, px - x0), 1.5);
          chamfer(px, y - ph / 2, pw, ph, Math.min(3, ph / 2));
          if (l.st === 'confirm') {
            const blink = 0.4 + 0.6 * Math.abs(Math.sin(simT * 12 + i));
            ctx.strokeStyle = hex(C.acc, a * blink); ctx.lineWidth = 1.2; ctx.stroke();
          } else { ctx.fillStyle = hex(C.acc, a); ctx.fill(); }
        }
        if (l.flash > 0) { // finished: a tick at the dock
          ctx.strokeStyle = hex(C.acc, l.flash); ctx.lineWidth = 1.6; ctx.beginPath();
          ctx.moveTo(x1 + 4, y); ctx.lineTo(x1 + 7, y + 3); ctx.lineTo(x1 + 13, y - 4); ctx.stroke();
        }
      }

      // throughput sparkline (heartbeat vs flat line)
      const sy0 = H - 8, sy1 = H - sparkH, sx0 = x0, sx1 = x1;
      const yOf = (v) => sy0 - (sy0 - sy1) * Math.min(1.04, v / CAP);
      ctx.strokeStyle = hex(C.muted, 0.6); ctx.lineWidth = 1; ctx.setLineDash([4, 5]);
      ctx.beginPath(); ctx.moveTo(sx0, sy1); ctx.lineTo(sx1, sy1); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = C.muted; ctx.font = mono(10); ctx.textAlign = 'right'; ctx.fillText(L('cap', 'your line · 1 Gbps'), sx1, sy1 - 5);
      const n = spark.length, dx = (sx1 - sx0) / (n - 1);
      ctx.beginPath(); ctx.moveTo(sx0, yOf(spark[0]));
      for (let k = 1; k < n; k++) ctx.lineTo(sx0 + k * dx, yOf(spark[k]));
      const util = Math.min(1, sm / CAP), lineCol = util > 0.75 ? C.acc : util > 0.45 ? C.warn : C.bad;
      ctx.strokeStyle = lineCol; ctx.lineWidth = 2; ctx.lineJoin = 'round'; ctx.stroke();
      ctx.lineTo(sx1, sy0); ctx.lineTo(sx0, sy0); ctx.closePath();
      const fill = ctx.createLinearGradient(0, sy1, 0, sy0); fill.addColorStop(0, hex(lineCol.startsWith('#') ? lineCol : C.acc, 0.22)); fill.addColorStop(1, hex(C.acc, 0));
      ctx.fillStyle = fill; ctx.fill();

      // lane inspector tooltip
      if (hover && hover.lane >= 0) {
        const l = lanes[hover.lane], on = rank[hover.lane] < N;
        const t1 = on && l.st !== 'start' ? l.name : `#${String(hover.lane + 1).padStart(2, '0')}`;
        const t2 = !on ? L('idle', 'idle lane') : l.st === 'start' ? L('starting', 'starting…') : l.st === 'confirm' ? L('confirming', 'waiting for Google to confirm')
          : `${L('moving', 'uploading')} · ${Math.round(l.p * 100)}% · ${l.size.toFixed(1)} MB`;
        ctx.font = mono(11); const w = Math.max(ctx.measureText(t1).width, ctx.measureText(t2).width) + 20;
        let tx = hover.x + 14, ty = hover.y - 46; if (tx + w > W - 4) tx = hover.x - w - 14; if (ty < 2) ty = hover.y + 14;
        chamfer(tx, ty, w, 40, 6); ctx.fillStyle = hex(C.panel2, 0.96); ctx.fill(); ctx.strokeStyle = hex(C.acc, 0.5); ctx.lineWidth = 1; ctx.stroke();
        ctx.textAlign = 'left'; ctx.fillStyle = C.text; ctx.fillText(t1, tx + 10, ty + 16);
        ctx.fillStyle = on && l.st === 'move' ? C.acc : C.muted; ctx.fillText(t2, tx + 10, ty + 31);
      }
    };

    const laneAt = (y) => {
      const sparkH = W < 560 ? 44 : Math.max(48, Math.min(70, H * 0.2));
      const top = 6, bot = H - sparkH - 20, pitch = (bot - top) / MAXL;
      const i = Math.floor((y - top) / pitch); return i >= 0 && i < MAXL ? i : -1;
    };
    const point = (e) => { const r = cv.getBoundingClientRect(); const x = e.clientX - r.left, y = e.clientY - r.top; hover = { lane: laneAt(y), x, y }; if (!running) draw(); };
    cv.addEventListener('pointermove', point);
    cv.addEventListener('pointerdown', point);
    cv.addEventListener('pointerleave', () => { hover = null; if (!running) draw(); });

    // ----- controls -----
    function syncCtl() {
      slider.value = N; out.value = N; out.textContent = N;
      slider.style.setProperty('--p', ((N - 1) / (MAXL - 1)) * 100 + '%');
      segBtns.forEach((b) => b.setAttribute('aria-checked', String(+b.dataset.n === N)));
    }
    const setN = (n) => { auto = false; target = n; if (reduce) { N = n; syncCtl(); settle(); } };
    slider.addEventListener('input', () => { auto = false; N = target = +slider.value; syncCtl(); if (reduce) settle(); });
    segBtns.forEach((b) => b.addEventListener('click', () => setN(+b.dataset.n)));
    syncCtl();

    // reduced motion: run the model silently to a steady state and draw one frame
    const settle = () => { for (let k = 0; k < 600; k++) step(1 / 30); sm = avg; hud(true); draw(); };

    // ----- loop -----
    let running = false, raf = 0, last = 0, visible = false;
    const frame = (t) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(0.05, Math.max(0.001, (t - last) / 1000)); last = t;
      step(dt); draw(); hud(false);
    };
    const start = () => { if (running || reduce) return; running = true; last = performance.now(); raf = requestAnimationFrame(frame); };
    const stop = () => { running = false; cancelAnimationFrame(raf); };
    const update = () => (visible && !document.hidden ? start() : stop());
    onVisible(box, (v) => { visible = v; update(); });
    document.addEventListener('visibilitychange', update);
    if (reduce) { N = target = CF; syncCtl(); settle(); }
    else { for (let k = 0; k < 380; k++) step(1 / 30); simT = 0; done = 0; autoClock = 0; hud(true); } // pre-roll fills the graph
  })();
})();
