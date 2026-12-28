"""Local-only helpers for independent SRD PDF comparisons (PyMuPDF 1.26.7)."""
import hashlib
import json
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
PDF_SHA = '8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87'
COMMIT = 'e69ac13b49dae6a9d84abf38fc674fe1db5b392b'


def read(path):
    return json.loads(path.read_text(encoding='utf8'))


def key(text):
    return ''.join(c for c in unicodedata.normalize('NFKC', text).casefold() if c.isalnum())


def text(parts):
    return re.sub(r'(\w)\s*-\s*\n\s*([a-z])', r'\1\2', '\n'.join(parts))


def tokens(value):
    value = unicodedata.normalize('NFKC', value).lower().replace('−','-').replace('–','-').replace('—',' ')
    value = text(value.splitlines())
    value = re.sub(r'(?m)^\s*(?:[-+]\s+(?=[a-z"“])|\*\s+)', '', value)
    value = re.sub(r'([+-])\s+(\d)', r'\1\2', value)
    value = re.sub(r'(?<=[a-z0-9])-(?=[a-z])', '', value)
    return re.findall(r'[+-]?\d+(?:\.\d+)?|[a-z]+', value)


def ordered(parts):
    """Two-column reading order; same-baseline fragments retain left-to-right order."""
    result=[]
    for column in [0,1]:
        pending=sorted([f for f in parts if (f[3]>=306)==bool(column)],key=lambda f:-f[4])
        while pending:
            y=pending[0][4];line=[f for f in pending if abs(f[4]-y)<1]
            pending=[f for f in pending if abs(f[4]-y)>=1]
            result.extend(sorted(line,key=lambda f:f[3]))
    return result


def headings(parts, size):
    result=[];i=0
    while i<len(parts):
        first=parts[i]
        if 'GillSans-SemiBold' not in first[1] or abs(first[2]-size)>.3:
            i+=1;continue
        j=i+1
        while j<len(parts) and 'GillSans-SemiBold' in parts[j][1] and parts[j][5]==first[5] and abs(parts[j][4]-first[4])<1:
            j+=1
        result.append((i,j,' '.join(f[0] for f in parts[i:j])));i=j
    return result


def spell_panels(page_map):
    panels=[];remaining={}
    owners={'Animated Object':'srd-2024_animate-objects','Otherworldly Steed':'srd-2024_find-steed',
      'Giant Insect':'srd-2024_giant-insect','Draconic Spirit':'srd-2024_summon-dragon'}
    for page,parts in page_map.items():
        removed=set()
        for begin,end,name in headings(ordered(parts),14.55):
            if name not in owners:continue
            heading=ordered(parts)[begin]
            column=heading[3]>=306
            body=[f for f in parts if 'Optima' in f[1] and (f[3]>=306)==column and f[4]<heading[4]]
            assert body,(page,heading)
            bottom=min(f[4] for f in body)-2
            selected=[(i,f) for i,f in enumerate(parts) if (f[3]>=306)==column and bottom<=f[4]<=heading[4]+2]
            removed.update(i for i,f in selected)
            panels.append(dict(name=name,owner=owners[name],page=page,text=text([f[0] for f in ordered([f for i,f in selected])]),fragments=[f for i,f in selected]))
        remaining[page]=[f for i,f in enumerate(parts) if i not in removed]
    assert len(panels)==4
    return panels,remaining


def corrected_rows(filename):
    path = ROOT / f'data/upstream/open5e/{COMMIT}/data/v2/wizards-of-the-coast/srd-2024' / filename
    rows = read(path)
    correction = read(ROOT / 'data/corrections/srd-5.2.1/corrections.json')
    model=rows[0]['model']
    rows += [item['record'] for item in correction['additions'] if item['record']['model']==model]
    patches = {(p['model'],p['key'],p['field']):p['value'] for p in correction['corrections']}
    for row in rows:
        row['fields'] = {field:patches.get((row['model'],row['pk'],field),value) for field,value in row['fields'].items()}
    return rows


def pages(numbers, pdf=None):
    pdf = pdf or ROOT / '.cache/s01/SRD_CC_v5.2.1.pdf'
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == PDF_SHA, 'Wrong official PDF'
    import pymupdf
    reader = None
    cache = ROOT / '.cache/s03/mupdf-fragments-v1'; cache.mkdir(parents=True,exist_ok=True)
    result = {}
    for page in sorted(set(numbers)):
        cached = cache / f'{page}.json'
        if cached.exists():
            receipt = read(cached)
            assert receipt['pdfSha256']==PDF_SHA and receipt['page']==page
            result[page] = receipt['fragments']; continue
        if reader is None: reader = pymupdf.open(pdf)
        fragments=[]
        source=reader[page-1]
        for block in source.get_text('dict',flags=pymupdf.TEXTFLAGS_TEXT)['blocks']:
            for line in block.get('lines',[]):
                merged=[]
                for span in line['spans']:
                    value=span['text']
                    if not value.strip():continue
                    if merged and not merged[-1]['text'].endswith(' ') and not value.startswith(' ') and abs(span['origin'][1]-merged[-1]['origin'][1])<1 and span['bbox'][0]-merged[-1]['bbox'][2]<1:
                        merged[-1]['text']+=value;merged[-1]['bbox']=(merged[-1]['bbox'][0],min(merged[-1]['bbox'][1],span['bbox'][1]),span['bbox'][2],max(merged[-1]['bbox'][3],span['bbox'][3]))
                    else:merged.append(dict(span))
                for span in merged:
                    value=' '.join(span['text'].split())
                    if value and value not in [str(page),'System Reference Document 5.2.1']:
                        fragments.append([value,span['font'],round(span['size'],2),span['origin'][0],source.rect.height-span['origin'][1],page])
        cached.write_text(json.dumps(dict(pdfSha256=PDF_SHA,page=page,fragments=fragments),ensure_ascii=False),encoding='utf8')
        result[page]=fragments
    return result
