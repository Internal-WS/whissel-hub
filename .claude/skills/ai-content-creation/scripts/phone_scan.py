#!/usr/bin/env python3
"""Mandatory phone and email scan for the ai-content-creation skill (Rule Q).

Usage:
  python3 scripts/phone_scan.py draft.md         scan a Markdown or plain-text draft: link
                                                 targets are skipped, and every tel: and mailto:
                                                 anchor is checked for digits and addresses
  python3 scripts/phone_scan.py output.docx      scan every visible run in a DOCX (older files)

Prints each match with its context and a final line such as "Phone scan: 0 raw numbers".
Exit code 0 when clean, 1 when anything must be fixed. No third-party packages needed.
"""
import re
import sys
import zipfile

# 7 to 15 digits with optional spaces, dots, dashes, parentheses, or a leading +
PHONE = re.compile(r'(?<![\w/])\+?\(?\d(?:[\s.\-()]{0,2}\d){6,14}(?![\w/])')
# toll-free: a leading 1 or parentheses around 800, 833, 844, 855, 866, 877, 888, alone or followed by digits or capitals
TOLLFREE = re.compile(r'(?<!\w)(?:\+?1[\s.\-]?\(?8(?:00|33|44|55|66|77|88)\)?|\(8(?:00|33|44|55|66|77|88)\))(?:[\s.\-]?[A-Z0-9]){0,10}(?!\w)')
# vanity numbers: 3-digit block followed by a block that contains capital letters
VANITY = re.compile(r'(?<!\w)(?:\+?1[\s.\-]?)?\(?\d{3}\)?[\s.\-]?(?=[A-Z0-9\s.\-]*[A-Z]{2})[A-Z0-9]{3}[\s.\-]?[A-Z0-9]{4,}(?!\w)')
# visible email addresses
EMAIL = re.compile(r'[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}')
PATTERNS = (("phone", PHONE), ("toll-free", TOLLFREE), ("vanity", VANITY), ("email", EMAIL))
# Markdown links: [anchor](target) or [anchor](target "title")
MDLINK = re.compile(r'\[([^\]]*)\]\(\s*<?([^)\s>]+)>?(?:\s+"[^"]*")?\s*\)')


def markdown_parts(text):
    """Visible text of a Markdown draft (each link reduced to its anchor), plus bad tel:/mailto: anchors."""
    anchor_problems = []

    def visible(m):
        anchor, target = m.group(1), m.group(2)
        if target.lower().startswith(('tel:', 'mailto:')) and (re.search(r'\d', anchor) or '@' in anchor):
            anchor_problems.append((target.split(':')[0], anchor))
        return anchor
    return MDLINK.sub(visible, text), anchor_problems


def scan_text(text):
    hits = []
    for kind, rx in PATTERNS:
        for m in rx.finditer(text):
            start, end = max(0, m.start() - 30), min(len(text), m.end() + 30)
            hits.append((kind, m.group(0), text[start:end].replace("\n", " ")))
    seen, unique = set(), []
    for h in hits:
        if (h[1], h[2]) not in seen:
            seen.add((h[1], h[2]))
            unique.append(h)
    return unique


def docx_parts(path):
    W = '{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
    R = '{http://schemas.openxmlformats.org/officeDocument/2006/relationships}'
    import xml.etree.ElementTree as ET
    z = zipfile.ZipFile(path)
    texts, anchor_problems = [], []
    for name in z.namelist():
        if not re.match(r'word/(document|header\d*|footer\d*|footnotes|endnotes)\.xml$', name):
            continue
        rels = {}
        rel_name = name.replace('word/', 'word/_rels/') + '.rels'
        if rel_name in z.namelist():
            for rel in ET.fromstring(z.read(rel_name)):
                rels[rel.get('Id')] = rel.get('Target', '')
        root = ET.fromstring(z.read(name))
        for p in root.iter(W + 'p'):
            texts.append(''.join(t.text or '' for t in p.iter(W + 't')))
        for h in root.iter(W + 'hyperlink'):
            target = rels.get(h.get(R + 'id'), '')
            anchor = ''.join(t.text or '' for t in h.iter(W + 't'))
            if target.lower().startswith(('tel:', 'mailto:')) and (re.search(r'\d', anchor) or '@' in anchor):
                anchor_problems.append((target.split(':')[0], anchor))
    return '\n'.join(texts), anchor_problems


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        sys.exit(2)
    path = sys.argv[1]
    anchor_problems = []
    if path.lower().endswith('.docx'):
        text, anchor_problems = docx_parts(path)
    else:
        text, anchor_problems = markdown_parts(open(path, encoding='utf-8').read())
    hits = scan_text(text)
    for kind, match, context in hits:
        print(f"[{kind}] {match!r}  ...{context}...")
    for scheme, anchor in anchor_problems:
        print(f"[{scheme} anchor] visible anchor contains digits or an address: {anchor!r}")
    phones = sum(1 for h in hits if h[0] != 'email')
    emails = sum(1 for h in hits if h[0] == 'email')
    print(f"Phone scan: {phones} raw numbers, {emails} raw emails, {len(anchor_problems)} bad tel/mailto anchors")
    sys.exit(1 if (hits or anchor_problems) else 0)


if __name__ == '__main__':
    main()
