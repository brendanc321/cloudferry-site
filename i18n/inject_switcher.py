#!/usr/bin/env python3
"""Add (or refresh) the CloudFerry language switcher in the nav of other pages (guide pages etc.).

  python3 i18n/inject_switcher.py              all *.html in the site root (except index.html, privacy.html and
                                               the google<hex>.html verification file) and hand-written pages inside language folders
  python3 i18n/inject_switcher.py a.html b.html   only these files
  add --dry-run to only report what would change

Idempotent: the switcher lives between <!-- i18n:switcher --> markers and is replaced on every run.
It links to the language homepages that exist (i18n/<code>.json present), marks the page's own
language (from <html lang>), and removes old one-language nav links such as
<a href="zh/index.html" lang="zh-Hans">中文</a> (in-page anchors like href="#zh" are kept).
It also adds <script src="lang.js" defer> before </body>. Styles are in site.css (.lsw).
Generated language homepages are skipped: build.py maintains their switcher.
"""
import re
import sys
from pathlib import Path

sys.dont_write_bytecode = True  # keep the site folder free of __pycache__
sys.path.insert(0, str(Path(__file__).resolve().parent))
import build  # noqa: E402

SITE = build.SITE
HL2CODE = {v['hl'].lower(): k for k, v in build.LANG.items()}


def targets():
    out = [p for p in sorted(SITE.glob('*.html'))
           if p.name not in ('index.html', 'privacy.html') and not re.fullmatch(r'google[0-9a-f]+\.html', p.name)]
    for code in build.LANG:
        d = SITE / code
        if code != 'en' and d.is_dir():
            out += [p for p in sorted(d.glob('*.html')) if build.MARKER not in p.read_text(encoding='utf-8')]
    return out


def inject(path, avail):
    src = path.read_text(encoding='utf-8')
    if build.MARKER in src:
        return src, 'skipped (generated page)'
    rel = path.parent.relative_to(SITE)
    prefix = '' if str(rel) == '.' else '../' * len(rel.parts)
    m = re.search(r'<html[^>]*\slang="([^"]+)"', src)
    cur = HL2CODE.get(m.group(1).lower(), m.group(1).split('-')[0].lower()) if m else 'en'
    if cur not in build.LANG:
        cur = 'en'
    nav = re.search(r'(<header class="nav">.*?<nav[^>]*>)(.*?)(</nav>)', src, re.S)
    if not nav:
        return src, 'no <header class="nav"> found, unchanged'
    inner = nav.group(2)
    # drop old single-language links (not in-page anchors)
    inner, dropped = re.subn(r'[ \t]*<a(?=[^>]*\slang=")(?![^>]*\shref="#)[^>]*>[^<]*</a>\n?', '', inner)
    block_lines = build.switcher(cur, avail, prefix, False)
    if '<!-- i18n:switcher -->' in inner:
        inner, _ = build.replace_block(inner, 'switcher', block_lines)
    else:
        cta = re.search(r'([ \t]*)<a class="nav-cta"', inner)
        ind = cta.group(1) if cta else '    '
        block = f'{ind}<!-- i18n:switcher -->\n' + ''.join(f'{ind}{ln}\n' for ln in block_lines) + f'{ind}<!-- /i18n:switcher -->\n'
        if cta:
            inner = inner[:cta.start()] + block + inner[cta.start():]
        else:
            inner = inner.rstrip() + '\n' + block + '  '
    out = src[:nav.start(2)] + inner + src[nav.end(2):]
    script = f'<script src="{prefix}lang.js" defer></script>'
    if 'lang.js' not in out:
        out = out.replace('</body>', script + '\n</body>', 1)
    note = f'switcher ({cur})' + (f', removed {dropped} old language link(s)' if dropped else '')
    return out, note


def main():
    args = [a for a in sys.argv[1:] if not a.startswith('--')]
    dry = '--dry-run' in sys.argv
    files = [Path(a).resolve() for a in args] if args else targets()
    avail = build.available()
    for p in files:
        out, note = inject(p, avail)
        changed = out != p.read_text(encoding='utf-8')
        if changed and not dry:
            p.write_text(out, encoding='utf-8')
        print(f'{p.relative_to(SITE)}: {note}' + ('' if changed else ' (no change)') + (' [dry run]' if dry and changed else ''))


if __name__ == '__main__':
    main()
