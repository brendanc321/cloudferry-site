#!/usr/bin/env python3
"""CloudFerry site i18n: build translated homepages from the English index.html.

The English index.html is the source of truth. Translatable content is marked in it:
  data-i18n="key"                  the element's inner HTML is replaced by the translation
  data-i18n-attr="alt:key;aria-label:key2"   attribute values are replaced
Strings live in i18n/<code>.json (flat {"key": "html or text"}); i18n/en.json is extracted from
index.html, so never edit en.json by hand: edit index.html and run `extract`.
Context notes for translators: i18n/en.notes.json.

Commands (run from anywhere, Python 3.9+, standard library only):
  python3 i18n/build.py            build: write /<code>/index.html for every i18n/<code>.json that
                                   exists (missing languages are skipped), and refresh the hreflang
                                   alternates + language switcher in the English index.html
  python3 i18n/build.py extract    regenerate i18n/en.json from index.html (run after editing copy)
  python3 i18n/build.py annotate   add data-i18n keys to new, unmarked text in index.html (then extract)
  python3 i18n/build.py check      list missing / unused / stale keys and broken markup per language
  python3 i18n/build.py stamp zh   record that i18n/zh.json matches the current English (after translating)
  python3 i18n/build.py sitemap    print <url> entries (with hreflang links) for sitemap.xml

Special keys in a language file: "_links" maps an English href to the one this language should use
(e.g. {"setup-google.html": "setup-google.html#zh"}); keys starting with "_" are never shown.
Other pages that already have a switcher (see i18n/inject_switcher.py) are refreshed by `build` too.
Generated pages carry the marker comment "i18n:generated". If /<code>/index.html exists without it,
it was written by someone else: it is moved to /<code>/google-drive-mac-client.html (canonical and
URLs fixed) before the generated page is written.
"""
import hashlib
import html
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
I18N = SITE / 'i18n'
SRC = SITE / 'index.html'
BASE = 'https://brendanc321.github.io/cloudferry-site/'
MARKER = 'i18n:generated'
FOREIGN_NAME = 'google-drive-mac-client.html'

# code (folder + json name), hreflang / <html lang>, og:locale, native name, short label
LANGS = [
    ('en', 'en', 'en_US', 'English', 'EN'),
    ('zh', 'zh-Hans', 'zh_CN', '简体中文', '简'),
    ('zh-hant', 'zh-Hant', 'zh_TW', '繁體中文', '繁'),
    ('ja', 'ja', 'ja_JP', '日本語', 'JA'),
    ('ko', 'ko', 'ko_KR', '한국어', 'KO'),
    ('es', 'es', 'es_ES', 'Español', 'ES'),
    ('fr', 'fr', 'fr_FR', 'Français', 'FR'),
    ('de', 'de', 'de_DE', 'Deutsch', 'DE'),
    ('pt-br', 'pt-BR', 'pt_BR', 'Português (Brasil)', 'PT'),
]
LANG = {c: dict(code=c, hl=h, og=o, name=n, short=s) for c, h, o, n, s in LANGS}

# switcher strings; every language file should translate these
EXTRA_EN = {
    'lsw.label': 'Language',
    'lsw.hint': 'This page is available in English.',
    'lsw.go': 'View in English →',
    'lsw.close': 'Close',
}

VOID = {'area', 'base', 'br', 'col', 'embed', 'hr', 'img', 'input', 'link', 'meta', 'source', 'track', 'wbr', 'param'}


# ---------------------------------------------------------------- parsing (positions into the source)
class Node:
    __slots__ = ('tag', 'attrs', 'raw', 's0', 's1', 'e0', 'e1', 'children', 'parent', 'text')

    def __init__(self, tag, attrs, raw, s0, s1):
        self.tag, self.attrs, self.raw, self.s0, self.s1 = tag, attrs, raw, s0, s1
        self.e0 = self.e1 = s1
        self.children, self.parent, self.text = [], None, []


class Tree(HTMLParser):
    """Records every element with exact source offsets, so edits can be spliced into the original text."""

    def __init__(self, src):
        super().__init__(convert_charrefs=False)
        self.src = src
        self.lines = [0] + [m.end() for m in re.finditer('\n', src)]
        self.root = Node('#root', {}, '', 0, 0)
        self.root.e0 = self.root.e1 = len(src)
        self.stack, self.nodes = [self.root], []
        self.feed(src)
        self.close()

    def _pos(self):
        line, col = self.getpos()
        return self.lines[line - 1] + col

    def handle_starttag(self, tag, attrs, void=False):
        s0 = self._pos()
        raw = self.get_starttag_text()
        n = Node(tag, {k: (v if v is not None else '') for k, v in attrs}, raw, s0, s0 + len(raw))
        n.parent = self.stack[-1]
        n.parent.children.append(n)
        self.nodes.append(n)
        if not void and tag not in VOID:
            self.stack.append(n)

    def handle_startendtag(self, tag, attrs):
        self.handle_starttag(tag, attrs, void=True)

    def handle_endtag(self, tag):
        e0 = self._pos()
        e1 = self.src.index('>', e0) + 1
        for k in range(len(self.stack) - 1, 0, -1):
            if self.stack[k].tag == tag:
                for n in self.stack[k + 1:]:  # implicitly closed children
                    n.e0 = n.e1 = e0
                self.stack[k].e0, self.stack[k].e1 = e0, e1
                del self.stack[k:]
                return

    def handle_data(self, data):
        self.stack[-1].text.append(data)

    def handle_entityref(self, name):
        self.stack[-1].text.append('\x00')

    def handle_charref(self, name):
        self.stack[-1].text.append('\x00')


def text_of(n):
    if n.tag in ('script', 'style', 'svg', 'template'):
        return ''
    return ''.join(n.text) + ''.join(text_of(c) for c in n.children)


UNIT_RE = re.compile(r'\b(?:TB|GB|MB|KB|MiB|GiB|Mbps|MB/s|ms|min|h|s|px)\b')


def has_letters(t):
    return bool(re.search(r'[^\W\d_]', UNIT_RE.sub('', t)))


def norm(s):
    return re.sub(r'\s+', ' ', s).strip()


# ---------------------------------------------------------------- helpers
def available():
    """Languages to publish: English plus every i18n/<code>.json present."""
    return [c for c, *_ in LANGS if c == 'en' or (I18N / f'{c}.json').exists()]


def load(code):
    return json.loads((I18N / f'{code}.json').read_text(encoding='utf-8'))


def page_url(code):
    return BASE if code == 'en' else f'{BASE}{code}/'


def strings_for(code):
    s = dict(EXTRA_EN)
    p = I18N / f'{code}.json'
    if p.exists():
        d = json.loads(p.read_text(encoding='utf-8'))
        s.update({k: v for k, v in d.items() if k.startswith('lsw.')})
    return s


def replace_block(src, name, lines):
    """Replace the content between <!-- i18n:name --> and <!-- /i18n:name --> (keeps indentation)."""
    pat = re.compile(r'([ \t]*)<!-- i18n:%s -->.*?<!-- /i18n:%s -->' % (re.escape(name), re.escape(name)), re.S)
    m = pat.search(src)
    if not m:
        return src, False
    ind = m.group(1)
    body = ''.join(f'{ind}{ln}\n' for ln in lines)
    new = f'{ind}<!-- i18n:{name} -->\n{body}{ind}<!-- /i18n:{name} -->'
    return src[:m.start()] + new + src[m.end():], True


def alternates(avail):
    out = [f'<link rel="alternate" hreflang="{LANG[c]["hl"]}" href="{page_url(c)}">' for c in avail]
    out.append(f'<link rel="alternate" hreflang="x-default" href="{BASE}">')
    return out


def og_locales(cur, avail):
    return [f'<meta property="og:locale:alternate" content="{LANG[c]["og"]}">' for c in avail if c != cur]


GLOBE = ('<svg class="lsw-globe" viewBox="0 0 16 16" aria-hidden="true"><circle cx="8" cy="8" r="6.5"/>'
         '<ellipse cx="8" cy="8" rx="2.7" ry="6.5"/><path d="M1.5 8h13M2.7 4.7h10.6M2.7 11.3h10.6"/></svg>')


def switcher(cur, avail, prefix, home):
    """Nav language menu. prefix = path from the page's folder to the site root ('' or '../')."""
    esc = lambda s: html.escape(s, quote=True)
    me = strings_for(cur)
    L = LANG[cur]
    out = [f'<details class="lsw" data-cur="{cur}" data-label="{esc(me["lsw.label"])}" data-close="{esc(me["lsw.close"])}"'
           + (' data-home' if home else '') + '>',
           f'  <summary aria-label="{esc(me["lsw.label"])}: {esc(L["name"])}" title="{esc(me["lsw.label"])}">{GLOBE}'
           f'<span>{esc(L["short"])}</span></summary>',
           '  <ul class="lsw-menu">']
    here = prefix + ('' if cur == 'en' else f'{cur}/')
    for c in avail:
        href = prefix + ('' if c == 'en' else f'{c}/')
        if href == here and home:
            href = './'
        href = href or './'
        s = strings_for(c)
        cur_attr = ' aria-current="true"' if c == cur else ''
        out.append(f'    <li><a href="{href}" hreflang="{LANG[c]["hl"]}" lang="{LANG[c]["hl"]}" data-lang="{c}" '
                   f'data-hint="{esc(s["lsw.hint"])}" data-go="{esc(s["lsw.go"])}"{cur_attr}>'
                   f'{esc(LANG[c]["name"])}<small>{esc(LANG[c]["short"])}</small></a></li>')
    out += ['  </ul>', '</details>']
    return out


REL_RE = re.compile(r'(\s(?:href|src|poster)=")([^"]*)"')


def fix_paths(src, prefix):
    def sub(m):
        v = m.group(2)
        if not v or re.match(r'(#|[a-z][a-z0-9+.-]*:|/|\.\./)', v, re.I):
            return m.group(0)
        if v in ('./', '.'):
            v = ''
        return f'{m.group(1)}{prefix}{v}"'
    return REL_RE.sub(sub, src)


def src_hash(v):
    return hashlib.sha1(json.dumps(v, ensure_ascii=False).encode()).hexdigest()[:10]


def strip_tags(s):
    return norm(html.unescape(re.sub(r'<[^>]+>', '', s)))


LD_RE = re.compile(r'(<script type="application/ld\+json">)(.*?)(</script>)', re.S)


def faq_pairs(page):
    m = re.search(r'<section id="faq">(.*?)</section>', page, re.S)
    if not m:
        return []
    return [(strip_tags(q), strip_tags(a)) for q, a in
            re.findall(r'<details[^>]*>\s*<summary[^>]*>(.*?)</summary>(.*?)</details>', m.group(1), re.S)]


# ---------------------------------------------------------------- annotate / extract
INLINE = {'b', 'strong', 'i', 'em', 'a', 'code', 'br', 'small', 'kbd', 'span', 'sup', 'sub', 'abbr', 'wbr', 'u', 'q', 'time', 'mark'}
CONTAINER = {'html', 'body', 'main', 'section', 'article', 'header', 'footer', 'nav', 'ul', 'ol', 'table', 'thead',
             'tbody', 'tr', 'details', 'figure', 'form', 'dl', 'aside'}
SKIP = {'script', 'style', 'svg', 'head', 'template', 'canvas', 'noscript', 'pre', 'code'}
OK_CLASS = {'grad', 'dim', 'vh'}
ABBR = {'summary': 'q', 'button': 'btn', 'span': 's', 'div': 'd', 'figcaption': 'cap', 'strong': 'b', 'small': 'sm', 'label': 'lbl', 'article': 'art'}


def plain_inline(n):
    for c in n.children:
        if c.tag not in INLINE or 'data-i18n' in c.attrs:
            return False
        if set(c.attrs.get('class', '').split()) - OK_CLASS:
            return False
        if not plain_inline(c):
            return False
    return True


def has_marked(n):
    return any('data-i18n' in c.attrs or has_marked(c) for c in n.children)


def annotate(src):
    tree = Tree(src)
    used = {n.attrs['data-i18n'] for n in tree.nodes if 'data-i18n' in n.attrs}
    for n in tree.nodes:
        for pair in n.attrs.get('data-i18n-attr', '').split(';'):
            if ':' in pair:
                used.add(pair.split(':', 1)[1])
    count = {}

    def new_key(sec, abbr):
        while True:
            count[(sec, abbr)] = count.get((sec, abbr), 0) + 1
            k = f'{sec}.{abbr}{count[(sec, abbr)]}'
            if k not in used:
                used.add(k)
                return k

    ins = {}

    def add(n, text):
        pos = n.s0 + 1 + len(n.tag)
        ins[pos] = ins.get(pos, '') + text

    def attrs(n, sec):
        if 'data-i18n-attr' in n.attrs:
            return
        pairs = []
        for a in ('alt', 'aria-label', 'title', 'placeholder'):
            v = n.attrs.get(a)
            if v and has_letters(v) and not (n.tag == 'a' and a == 'title'):
                pairs.append(f'{a}:{new_key(sec, "alt" if a == "alt" else "aria")}')
        if pairs:
            add(n, f' data-i18n-attr="{";".join(pairs)}"')

    def walk(n, sec):
        for c in n.children:
            if c.tag in SKIP or c.attrs.get('translate') == 'no':
                continue
            s = sec
            if c.tag == 'section' and c.attrs.get('id'):
                s = c.attrs['id']
            elif c.tag == 'header':
                s = 'nav'
            elif c.tag == 'footer':
                s = 'foot'
            attrs(c, s)
            if 'data-i18n' in c.attrs:
                continue
            if not has_letters(text_of(c)):
                walk(c, s)
                continue
            if c.tag in CONTAINER or has_marked(c):
                walk(c, s)
                continue
            if plain_inline(c) or has_letters(''.join(c.text)):
                add(c, f' data-i18n="{new_key(s, ABBR.get(c.tag, c.tag))}"')
            else:
                walk(c, s)

    body = next((n for n in tree.nodes if n.tag == 'body'), tree.root)
    walk(body, 'page')
    out = src
    for pos in sorted(ins, reverse=True):
        out = out[:pos] + ins[pos] + out[pos:]
    return out, len(ins)


def extract(src):
    tree = Tree(src)
    en = {}

    def put(k, v):
        if k in en and en[k] != v:
            sys.exit(f'error: key {k!r} is used twice with different English text')
        en[k] = v

    for n in tree.nodes:
        if 'data-i18n' in n.attrs:
            put(n.attrs['data-i18n'], norm(src[n.s1:n.e0]))
        for pair in filter(None, n.attrs.get('data-i18n-attr', '').split(';')):
            a, k = pair.split(':', 1)
            put(k, norm(n.attrs.get(a, '')))
    m = LD_RE.search(src)
    if m:
        for node in json.loads(m.group(2)).get('@graph', []):
            if node.get('@type') == 'SoftwareApplication':
                en['ld.description'] = node.get('description', '')
                if node.get('featureList'):
                    en['ld.featureList'] = node['featureList']
    for k, v in EXTRA_EN.items():
        en.setdefault(k, v)
    return en


# ---------------------------------------------------------------- build
def relocate_foreign(code):
    """A hand-written /<code>/index.html (no generator marker) is kept as /<code>/google-drive-mac-client.html."""
    p = SITE / code / 'index.html'
    if not p.exists():
        return
    s = p.read_text(encoding='utf-8')
    if MARKER in s:
        return
    dst = SITE / code / FOREIGN_NAME
    if dst.exists():
        sys.exit(f'error: {p} is not generated and {dst} already exists; move it by hand first')
    old, new = f'{BASE}{code}/', f'{BASE}{code}/{FOREIGN_NAME}'
    s = re.sub(re.escape(old) + r'(?=["#])', new, s)  # canonical, og:url, JSON-LD @id/url/breadcrumb
    # it is no longer the language equivalent of the homepage: drop its hreflang alternates
    s = re.sub(r'[ \t]*<link rel="alternate" hreflang="[^"]*" href="[^"]*">\n', '', s)
    dst.write_text(s, encoding='utf-8')
    p.unlink()
    print(f'moved hand-written {p.relative_to(SITE)} -> {dst.relative_to(SITE)} (canonical {new})')


def build_lang(code, src, tree, en, avail):
    tr = load(code)
    T = dict(en)
    T.update({k: v for k, v in tr.items() if not k.startswith('_')})
    missing = [k for k in en if k not in tr]
    L = LANG[code]

    edits = []
    for n in tree.nodes:
        k, ap = n.attrs.get('data-i18n'), n.attrs.get('data-i18n-attr')
        if k is None and ap is None:
            continue
        raw = re.sub(r'\s+data-i18n(?:-attr)?="[^"]*"', '', n.raw)
        for pair in filter(None, (ap or '').split(';')):
            a, key = pair.split(':', 1)
            val = html.escape(T[key], quote=True)
            raw, cnt = re.subn(r'(\s%s=)"[^"]*"' % re.escape(a), lambda m: f'{m.group(1)}"{val}"', raw, count=1)
            if not cnt:
                sys.exit(f'error: attribute {a!r} not found on <{n.tag}> for key {key!r}')
        edits.append((n.s0, n.s1, raw))
        if k is not None:
            edits.append((n.s1, n.e0, T[k]))
    edits.sort()
    for (a0, a1, _), (b0, _, _) in zip(edits, edits[1:]):
        if b0 < a1:
            sys.exit('error: nested translatable elements in index.html (a data-i18n element contains another one)')
    out = src
    for a0, a1, v in reversed(edits):
        out = out[:a0] + v + out[a1:]

    url = page_url(code)
    out = re.sub(r'<html lang="[^"]*"', f'<html lang="{L["hl"]}"', out, count=1)
    for a, b in tr.get('_links', {}).items():
        out = out.replace(f'href="{a}"', f'href="{b}"')
    out = fix_paths(out, '../')
    out = re.sub(r'(<link rel="canonical" href=")[^"]*"', lambda m: f'{m.group(1)}{url}"', out, count=1)
    out = re.sub(r'(<meta property="og:url" content=")[^"]*"', lambda m: f'{m.group(1)}{url}"', out, count=1)
    out = re.sub(r'(<meta property="og:locale" content=")[^"]*"', lambda m: f'{m.group(1)}{L["og"]}"', out, count=1)
    out, _ = replace_block(out, 'alternates', alternates(avail))
    out, _ = replace_block(out, 'og-locales', og_locales(code, avail))
    out, _ = replace_block(out, 'switcher', switcher(code, avail, '../', True))

    m = LD_RE.search(out)
    if m:
        ld = json.loads(m.group(2))
        for node in ld.get('@graph', []):
            t = node.get('@type')
            if t == 'WebPage':
                node.update({'@id': url + '#webpage', 'url': url, 'name': strip_tags(T['meta.ogTitle']),
                             'description': T['meta.description'], 'inLanguage': L['hl']})
            elif t == 'SoftwareApplication':
                node['description'] = T['ld.description']
                if 'ld.featureList' in tr:
                    node['featureList'] = tr['ld.featureList']
            elif t == 'FAQPage':
                node['mainEntity'] = [{'@type': 'Question', 'name': q, 'acceptedAnswer': {'@type': 'Answer', 'text': a}}
                                      for q, a in faq_pairs(out)]
        js = json.dumps(ld, ensure_ascii=False, indent=2).replace('</', '<\\/')
        out = out[:m.start(2)] + '\n' + js + '\n' + out[m.end(2):]

    out = out.replace('<!doctype html>', '<!doctype html>\n<!-- %s by i18n/build.py from index.html + i18n/%s.json. '
                      'Do not edit this file: edit those and run `python3 i18n/build.py`. -->' % (MARKER, code), 1)
    dst = SITE / code / 'index.html'
    dst.parent.mkdir(exist_ok=True)
    relocate_foreign(code)
    dst.write_text(out, encoding='utf-8')
    note = f' ({len(missing)} strings fall back to English)' if missing else ''
    print(f'wrote {dst.relative_to(SITE)}{note}')


def refresh_english(src, avail):
    src, _ = replace_block(src, 'alternates', alternates(avail))
    src, _ = replace_block(src, 'og-locales', og_locales('en', avail))
    src, _ = replace_block(src, 'switcher', switcher('en', avail, '', True))
    return src


def main():
    cmd = sys.argv[1] if len(sys.argv) > 1 else 'build'
    src = SRC.read_text(encoding='utf-8')
    if cmd == 'annotate':
        out, n = annotate(src)
        SRC.write_text(out, encoding='utf-8')
        print(f'annotated {n} elements in index.html; now run: python3 i18n/build.py extract')
    elif cmd == 'extract':
        en = extract(src)
        (I18N / 'en.json').write_text(json.dumps(en, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
        print(f'wrote i18n/en.json ({len(en)} keys)')
    elif cmd == 'check':
        en = extract(src)
        for c in available():
            if c == 'en':
                continue
            tr = load(c)
            miss = [k for k in en if k not in tr]
            extra = [k for k in tr if k not in en and not k.startswith('_')]
            print(f'{c}: {len(en) - len(miss)}/{len(en)} translated' + (f'; missing: {", ".join(miss)}' if miss else '')
                  + (f'; unused: {", ".join(extra)}' if extra else ''))
            tag = lambda v: sorted(re.findall(r'<(/?\w+)((?:\s+(?:class|id)="[^"]*")*)', v)) if isinstance(v, str) else []
            ph = lambda v: sorted(re.findall(r'\{\w\}', v)) if isinstance(v, str) else []
            stamp = tr.get('_source', {})
            stale = [k for k in en if k in tr and k in stamp and stamp[k] != src_hash(en[k])]
            if stale:
                print(f'  English changed since translation (update, then run `stamp {c}`): {", ".join(stale)}')
            for k in en:
                if k in tr and tag(en[k]) != tag(tr[k]):
                    print(f'  check markup of {k!r}: tags/classes/ids differ from English (fine only if intended)')
                if k in tr and ph(en[k]) != ph(tr[k]):
                    print(f'  ERROR {k!r}: placeholders {ph(en[k])} expected')
    elif cmd == 'stamp':
        en = extract(src)
        for c in sys.argv[2:] or [c for c in available() if c != 'en']:
            p = I18N / f'{c}.json'
            tr = load(c)
            tr['_source'] = {k: src_hash(en[k]) for k in en if k in tr}
            p.write_text(json.dumps(tr, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
            print(f'stamped {p.relative_to(SITE)} ({len(tr["_source"])} keys)')
    elif cmd == 'sitemap':
        avail = available()
        for c in avail:
            print(f'  <url><loc>{page_url(c)}</loc>')
            for d in avail:
                print(f'    <xhtml:link rel="alternate" hreflang="{LANG[d]["hl"]}" href="{page_url(d)}"/>')
            print(f'    <xhtml:link rel="alternate" hreflang="x-default" href="{BASE}"/></url>')
        print('(add xmlns:xhtml="http://www.w3.org/1999/xhtml" to <urlset>)')
    elif cmd == 'build':
        avail = available()
        new = refresh_english(src, avail)
        if new != src:
            SRC.write_text(new, encoding='utf-8')
            print('updated index.html (hreflang alternates + language switcher)')
        en = extract(new)
        enfile = I18N / 'en.json'
        if not enfile.exists() or json.loads(enfile.read_text(encoding='utf-8')) != en:
            enfile.write_text(json.dumps(en, ensure_ascii=False, indent=1) + '\n', encoding='utf-8')
            print('refreshed i18n/en.json from index.html')
        tree = Tree(new)
        for c in avail:
            if c != 'en':
                build_lang(c, new, tree, en, avail)
        # pages that already carry a switcher (added by inject_switcher.py) get the new language list too
        sys.dont_write_bytecode = True
        import inject_switcher
        for p in inject_switcher.targets():
            if '<!-- i18n:switcher -->' in p.read_text(encoding='utf-8'):
                out, _ = inject_switcher.inject(p, avail)
                if out != p.read_text(encoding='utf-8'):
                    p.write_text(out, encoding='utf-8')
                    print(f'refreshed switcher in {p.relative_to(SITE)}')
        print('languages: ' + ', '.join(avail))
    else:
        sys.exit(__doc__)


if __name__ == '__main__':
    main()
