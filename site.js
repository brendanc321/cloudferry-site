// CloudFerry site: scroll reveals + small illustrative demos (no libraries)
(() => {
  const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  // Reveal on scroll; demos start when they come into view
  const io = new IntersectionObserver((entries) => {
    for (const e of entries) {
      if (!e.isIntersecting) continue;
      e.target.classList.add('in');
      if (e.target.classList.contains('demo') || e.target.classList.contains('finder-wrap')) e.target.classList.add('run');
      if (e.target.classList.contains('demo-verify')) countUp();
      io.unobserve(e.target);
    }
  }, { threshold: 0.18, rootMargin: '0px 0px -6% 0px' });
  document.querySelectorAll('.reveal').forEach((el) => io.observe(el));

  // Hero LED meter + Mbps readout (illustration)
  const leds = document.getElementById('leds');
  const mbps = document.getElementById('mbps');
  if (leds) {
    const bars = [];
    for (let i = 0; i < 36; i++) { const b = document.createElement('i'); leds.appendChild(b); bars.push(b); }
    let t = 0, val = 940;
    const tick = () => {
      t += 1;
      bars.forEach((b, i) => {
        const v = 0.62 + 0.25 * Math.sin((i + t) / 3.2) + 0.12 * Math.sin((i * 7 + t * 3) / 5);
        b.style.height = Math.max(12, Math.min(100, v * 100)) + '%';
      });
      val += (Math.random() - 0.48) * 40;
      val = Math.max(860, Math.min(1180, val));
      if (mbps) mbps.textContent = Math.round(val);
    };
    tick();
    if (!reduce) setInterval(tick, 260);
  }

  // Speed lanes: 32 parallel transfers filling at different rates
  const lanes = document.getElementById('lanes');
  if (lanes) {
    const fills = [];
    for (let i = 0; i < 32; i++) {
      const l = document.createElement('div'); l.className = 'lane';
      const b = document.createElement('b'); l.appendChild(b); lanes.appendChild(l);
      fills.push({ el: b, p: Math.random() * 100, s: 0.6 + Math.random() * 1.6 });
    }
    const step = () => {
      for (const f of fills) {
        f.p += f.s;
        if (f.p > 100) { f.p = 0; f.s = 0.6 + Math.random() * 1.6; }
        f.el.style.width = f.p + '%';
      }
    };
    step();
    if (!reduce) setInterval(step, 60);
  }

  // Verify counter
  let counted = false;
  function countUp() {
    if (counted) return; counted = true;
    const el = document.getElementById('vcount'); if (!el) return;
    const total = 4128, start = performance.now(), dur = reduce ? 0 : 2600;
    const frame = (now) => {
      const k = dur ? Math.min(1, (now - start) / dur) : 1;
      const eased = 1 - Math.pow(1 - k, 3);
      el.textContent = Math.round(total * eased).toLocaleString('en-US');
      if (k < 1) requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
  }
})();

// ---------- Live speed check (Cloudflare public endpoints, measured in the browser) ----------
(() => {
  const $ = (id) => document.getElementById(id);
  const go = $('scGo'); if (!go) return;
  // Localized strings live in <template id="cf-str"> (translated pages); English is the fallback.
  const strT = document.getElementById('cf-str');
  const S = (k, d) => { const n = strT && strT.content && strT.content.querySelector('[data-k="' + k + '"]'); return n ? n.innerHTML.trim() : d; };
  const DOWN = 'https://speed.cloudflare.com/__down?bytes=';
  const UP = 'https://speed.cloudflare.com/__up';
  let workload = 'photos';
  document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => {
    document.querySelectorAll('.seg button').forEach((x) => { x.classList.remove('on'); x.setAttribute('aria-checked', 'false'); });
    b.classList.add('on'); b.setAttribute('aria-checked', 'true'); workload = b.dataset.w;
    if (last) render(last);
  }));

  // gauge
  const leds = $('scLeds'); const bars = [];
  for (let i = 0; i < 40; i++) { const x = document.createElement('i'); leds.appendChild(x); bars.push(x); }
  let peak = 1;
  const show = (mbps, phase) => {
    if (phase) $('scPhase').textContent = phase;
    if (mbps == null) return;
    $('scNow').textContent = mbps >= 100 ? Math.round(mbps) : mbps.toFixed(1);
    peak = Math.max(peak, mbps);
    bars.shift().remove(); const x = document.createElement('i'); leds.appendChild(x); bars.push(x);
    x.style.height = Math.max(8, Math.min(100, (mbps / peak) * 100)) + '%';
  };

  const now = () => performance.now();
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  async function ping() {
    const t = [];
    for (let i = 0; i < 8; i++) {
      const a = now(); try { await fetch(DOWN + '0&r=' + Math.random(), { cache: 'no-store', signal: AbortSignal.timeout(4000) }); } catch (e) {}
      t.push(now() - a);
    }
    t.sort((a, b) => a - b); return t[Math.floor(t.length / 2)];
  }

  // Download: N parallel streams for `secs`, counting bytes as they arrive (after a short warm-up)
  async function down(streams, secs, phase) {
    const ctrl = new AbortController(); const t0 = now(); const end = t0 + secs * 1000; const warm = t0 + 700;
    const guard = setTimeout(() => ctrl.abort(), secs * 1000 + 4000); // 网络卡住时不要无限等待
    let bytes = 0, wBytes = 0, wT = 0, size = 25e6;
    const one = async () => {
      while (now() < end) {
        const r = await fetch(DOWN + size + '&r=' + Math.random(), { cache: 'no-store', signal: ctrl.signal });
        const reader = r.body.getReader();
        for (;;) {
          const { done, value } = await reader.read(); if (done) break;
          bytes += value.length;
          if (!wT && now() > warm) { wT = now(); wBytes = bytes; }
          if (now() > end) { ctrl.abort(); return; }
        }
      }
    };
    const timer = setInterval(() => { const dt = (now() - t0) / 1000; show(bytes * 8 / dt / 1e6, phase); }, 200);
    await Promise.allSettled(Array.from({ length: streams }, one));
    clearInterval(timer); clearTimeout(guard);
    const t = wT ? (now() - wT) / 1000 : (now() - t0) / 1000;
    return ((bytes - wBytes) * 8) / Math.max(t, 0.2) / 1e6;
  }

  // Upload: N parallel loops POSTing chunks sized to the line (probe first)
  async function up(streams, secs, phase, chunk) {
    const blob = new Blob([new Uint8Array(chunk)]);
    const t0 = now(); const end = t0 + secs * 1000; let bytes = 0;
    const one = async () => {
      while (now() < end) {
        await fetch(UP, { method: 'POST', body: blob, headers: { 'Content-Type': 'text/plain' }, cache: 'no-store', signal: AbortSignal.timeout(secs * 1000 + 6000) });
        bytes += chunk;
      }
    };
    const timer = setInterval(() => { const dt = (now() - t0) / 1000; show(bytes * 8 / dt / 1e6, phase); }, 200);
    await Promise.allSettled(Array.from({ length: streams }, one));
    clearInterval(timer);
    return (bytes * 8) / ((now() - t0) / 1000) / 1e6;
  }
  async function probeUp() {
    const blob = new Blob([new Uint8Array(1e6)]); const a = now();
    await fetch(UP, { method: 'POST', body: blob, headers: { 'Content-Type': 'text/plain' }, cache: 'no-store', signal: AbortSignal.timeout(10000) });
    const bps = 1e6 / Math.max((now() - a) / 1000, 0.01);
    return Math.max(1e6, Math.min(25e6, Math.round(bps * 0.5))); // ~0.5 s per request
  }

  const fmtT = (sec) => {
    if (!isFinite(sec)) return '—';
    if (sec < 90) return Math.round(sec) + ' s';
    const m = Math.round(sec / 60); if (m < 90) return m + ' ' + S('u.min', 'min');
    const h = sec / 3600; return (h < 10 ? h.toFixed(1) : Math.round(h)) + ' ' + S('u.h', 'h');
  };

  let last = null;
  function advise(r) {
    const upM = r.up, mem = navigator.deviceMemory || 8; // GB (Chrome only; others assume 8)
    const tier = upM < 50 ? 0 : upM < 300 ? 1 : upM < 700 ? 2 : 3;
    let preset, transfers, checkers, chunk, note;
    if (workload === 'photos') { preset = S('p.photos', 'Photo card · many small files'); transfers = [6, 12, 16, 24][tier]; checkers = 16; chunk = 64; note = S('n.photos', 'Lots of small files are where parallel transfers shine — more files in flight keeps your line full.'); }
    else if (workload === 'video') { preset = S('p.video', 'Single huge file · video'); transfers = 4; checkers = 4; chunk = mem >= 8 ? 256 : 128; note = S('n.video', 'Google Drive uploads each file over one connection, so a single huge file is limited by that one stream; queue several clips together to use your whole line. Big chunks and extra retries keep long uploads alive.'); }
    else if (workload === 'overnight') { preset = S('p.overnight', 'Overnight · multi-card + 750GB/day guard'); transfers = [6, 10, 12, 16][tier]; checkers = 12; chunk = 128; note = S('n.overnight', 'Stops cleanly near Google’s 750 GB/day cap and resumes the next day by itself.'); }
    else { preset = S('p.mixed', 'Balanced (default)'); transfers = [4, 8, 12, 16][tier]; checkers = 8; chunk = 64; note = S('n.mixed', 'A good all-rounder for whole cards with a mix of photos and video.'); }
    const ramGB = (transfers * chunk) / 1024;
    const estUp = workload === 'video' ? Math.min(r.up, Math.max(r.singleUp, r.up / 3)) : r.up * 0.9;
    const estDown = r.down * 0.9;
    const MBps = (m) => (m / 8).toFixed(m >= 80 ? 0 : 1);
    const t = (gb, mbps) => fmtT((gb * 8e9) / (mbps * 1e6));
    const capHours = (750 * 8e9) / (estUp * 1e6) / 3600;
    const F = (k, d, n) => S(k, d).replace('{n}', n);
    return { preset, settings: [F('s.transfers', 'Transfers {n}', transfers), F('s.checkers', 'Checkers {n}', checkers), F('s.chunk', 'Chunk {n} MiB', chunk), F('s.ram', '≈ {n} GB RAM', ramGB.toFixed(ramGB < 1 ? 2 : 1))],
      est: [
        [S('e.up', 'Upload speed with CloudFerry'), `≈ ${Math.round(estUp)} Mbps (${MBps(estUp)} MB/s)`],
        [S('e.down', 'Download speed'), `≈ ${Math.round(estDown)} Mbps (${MBps(estDown)} MB/s)`],
        [S('e.card', 'Back up a 256 GB card'), '≈ ' + t(256, estUp)],
        [S('e.folder', 'Download a 100 GB shared folder'), '≈ ' + t(100, estDown)],
        [S('e.cap', 'Google’s 750 GB/day cap reached after'), capHours < 24 ? '≈ ' + fmtT(capHours * 3600) : S('e.never', 'not in one day')],
      ], note };
  }

  function render(r) {
    last = r;
    $('scResults').hidden = false;
    $('rDown').textContent = Math.round(r.down); $('rUp').textContent = Math.round(r.up); $('rPing').textContent = Math.round(r.ping);
    const max = Math.max(r.up, r.singleUp, 1);
    $('vSingle').textContent = Math.round(r.singleUp) + ' Mbps'; $('vMulti').textContent = Math.round(r.up) + ' Mbps';
    requestAnimationFrame(() => { $('bSingle').style.width = (r.singleUp / max * 100) + '%'; $('bMulti').style.width = (r.up / max * 100) + '%'; });
    const k = r.up / Math.max(r.singleUp, 0.1);
    $('rMult').innerHTML = k >= 1.3 ? S('m.faster', 'Parallel uploads were <b>{x}× faster</b> on your connection.').replace('{x}', k.toFixed(1)) : S('m.saturated', 'Your line is already saturated by one connection — CloudFerry will keep it that way.');
    const a = advise(r);
    $('rPreset').textContent = a.preset;
    $('rSettings').innerHTML = a.settings.map((x) => `<li>${x}</li>`).join('');
    $('rEst').innerHTML = a.est.map(([k2, v]) => `<li><span>${k2}</span><b>${v}</b></li>`).join('');
    $('rNote').textContent = a.note + ' ' + S('note', 'Estimates are based on your connection to Cloudflare’s servers; real Google Drive speed also depends on Google and your disk, and browsers often under-read very fast uploads. CloudFerry’s built-in Speed test measures your real Drive speed.');
  }

  go.addEventListener('click', async () => {
    go.disabled = true; go.textContent = S('testing', 'Testing…'); peak = 1;
    const watchdog = new Promise((_, rej) => setTimeout(() => rej(new Error('timeout')), 45000));
    try {
      await Promise.race([watchdog, (async () => {
      show(null, S('ph.ping', 'PING'));
      const p = await ping();
      const singleDown = await down(1, 3, S('ph.down1', 'DOWNLOAD · 1 CONNECTION'));
      const dn = await down(8, 4, S('ph.downN', 'DOWNLOAD · PARALLEL'));
      show(null, S('ph.probe', 'UPLOAD · PROBE'));
      const chunk = await probeUp();
      const singleUp = await up(1, 3, S('ph.up1', 'UPLOAD · 1 CONNECTION'), chunk);
      const upP = await up(12, 5, S('ph.upN', 'UPLOAD · PARALLEL'), chunk);
      show(upP, S('ph.done', 'DONE'));
      render({ ping: p, down: Math.max(dn, singleDown), singleDown, up: Math.max(upP, singleUp), singleUp });
      go.textContent = S('again', '↻ Test again');
      })()]);
    } catch (e) {
      show(null, S('failed', 'TEST FAILED — CHECK YOUR CONNECTION'));
      go.textContent = S('retry', '↻ Try again');
    }
    go.disabled = false;
  });
})();

// ---------- Heartbeat vs flat-line chart (illustration) ----------
(() => {
  const jag = document.getElementById('jag'), flat = document.getElementById('flat');
  if (!jag || !flat) return;
  const W = 600, H = 300, top = 40; // y=40 is "your line"
  const y = (frac) => H - 10 - (H - 10 - top) * frac;
  let seed = 7; const rnd = () => (seed = (seed * 9301 + 49297) % 233280) / 233280;
  // website / app: bursts per file, gaps while each file is confirmed
  let d = `M0 ${y(0.05)}`;
  for (let x = 0; x <= W; x += 12) {
    const burst = 0.25 + rnd() * 0.45;          // 25–70% of the line during a file
    d += ` L${x + 4} ${y(burst)} L${x + 8} ${y(burst * (0.6 + rnd() * 0.3))} L${x + 12} ${y(0.04 + rnd() * 0.12)}`;
  }
  jag.setAttribute('d', d);
  // CloudFerry: ramps up, then stays near the top
  let f = `M0 ${y(0.05)} C 30 ${y(0.05)}, 40 ${y(0.9)}, 70 ${y(0.9)}`;
  for (let x = 80; x <= W; x += 20) f += ` L${x} ${y(0.88 + rnd() * 0.07)}`;
  flat.setAttribute('d', f);
  for (const p of [jag, flat]) p.setAttribute('pathLength', '1');
})();
