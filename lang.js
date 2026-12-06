// CloudFerry language switcher (nav globe menu) + a dismissible "view in your language" hint.
// No automatic redirects: crawlers and visitors always get the page they asked for.
(() => {
  const sw = document.querySelector('.lsw'); if (!sw) return;
  const KEY = 'cf.lang', HKEY = 'cf.langHintDismissed';
  const get = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
  const set = (k, v) => { try { localStorage.setItem(k, v); } catch (e) {} };
  const summary = sw.querySelector('summary');
  const links = [...sw.querySelectorAll('.lsw-menu a[data-lang]')];

  // menu behaviour: close on outside click / Escape, remember an explicit choice
  document.addEventListener('click', (e) => { if (sw.open && !sw.contains(e.target)) sw.open = false; });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && sw.open) { sw.open = false; summary.focus(); } });
  links.forEach((a) => a.addEventListener('click', () => set(KEY, a.dataset.lang)));

  // hint: language homepages only
  if (!sw.hasAttribute('data-home') || get(HKEY)) return;
  const cur = sw.dataset.cur || 'en';
  const avail = {}; links.forEach((a) => { avail[a.dataset.lang] = a; });
  const match = (l) => {
    l = (l || '').toLowerCase();
    if (l.startsWith('zh')) return /hant|-tw|-hk|-mo/.test(l) ? 'zh-hant' : 'zh';
    if (l.startsWith('pt')) return 'pt-br';
    const b = l.split('-')[0];
    return ['en', 'ja', 'ko', 'es', 'fr', 'de'].includes(b) ? b : null;
  };
  const saved = get(KEY);
  let want = saved && avail[saved] ? saved : null;
  if (!want) for (const l of navigator.languages || [navigator.language]) { const c = match(l); if (c) { want = c; break; } }
  if (!want || want === cur || !avail[want]) return;

  const a = avail[want];
  const bar = document.createElement('div');
  bar.className = 'lhint'; bar.setAttribute('role', 'region'); bar.setAttribute('aria-label', sw.dataset.label || 'Language');
  const t = document.createElement('span'); t.lang = a.lang; t.textContent = a.dataset.hint || a.textContent;
  const go = document.createElement('a'); go.href = a.getAttribute('href'); go.lang = a.lang; go.hreflang = a.hreflang; go.textContent = a.dataset.go || a.textContent;
  go.addEventListener('click', () => set(KEY, want));
  const x = document.createElement('button'); x.type = 'button'; x.setAttribute('aria-label', sw.dataset.close || 'Close'); x.textContent = '×';
  x.addEventListener('click', () => { set(HKEY, '1'); bar.remove(); });
  bar.append(t, go, x);
  setTimeout(() => document.body.appendChild(bar), 1200);
})();
