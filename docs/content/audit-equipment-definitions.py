"""Compare all 99 indexed tools/adventuring-gear definitions against the pinned PDF."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)


def evidence():
    headings=[json.loads(l) for l in (HERE/'printed-heading-reconciliation.jsonl').read_text(encoding='utf8').splitlines()]
    headings=[h for h in headings if h['category']=='equipment-description' and h['kind']=='heading'];assert len(headings)==99
    rows={r['pk']:r for f in ['Item.json','ItemCategory.json'] for r in c.corrected_rows(f)}
    stream=[f for parts in c.pages(range(93,101)).values() for f in c.ordered(parts)]
    starts=c.headings(stream,12);checks=[];failures=[];unresolved=[]
    for h in headings:
        hits=[(start,end,name) for start,end,name in starts if stream[start][5]==h['page'] and c.key(re.sub(r'\s*\(.*','',name))==c.key(h['heading'])]
        if len(hits)!=1 or len(h['candidateIds'])!=1 or h['candidateIds'][0] not in rows:
            unresolved.append(dict(heading=h,reason='Definition boundary or mapping not unique',candidates=len(hits)));continue
        row=rows[h['candidateIds'][0]];start,end,name=hits[0]
        # Spell Scroll has a two-line heading. Keep both lines out of its body.
        if row['pk']=='srd-2024_spell-scroll' and stream[end][0].startswith('Level 1,'):end+=1
        stop=next((i for i in range(end,len(stream)) if 'GillSans-SemiBold' in stream[i][1] and stream[i][2]>=11.7),len(stream))
        body=stream[end:stop]
        # Page 95 is a full-width catalogue, interrupting the Ammunition prose
        # between pages 94 and 96; its rows are independently table-audited.
        body=[f for f in body if f[5]!=95]
        printed=c.text([f[0] for f in body]);observed=row['fields']['desc']
        # The page-96 typeset mixed fraction is visually verified in
        # S03_VISUAL_REVIEW.md; plain extraction joins its whole and numerator.
        if row['pk']=='srd-2024_bottle-glass':
            assert printed=='A Glass Bottle holds up to 11/2 pints.'
            printed='A Glass Bottle holds up to 1 1/2 pints.'
        result=dict(entry=row['pk'],model=row['model'],field='desc',page=h['page'],heading=name,printed=printed,matches=c.tokens(observed)==c.tokens(printed))
        checks.append(result)
        if not result['matches']:failures.append({**result,'observed':observed,'expected':printed})
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='All 99 indexed printed tool/adventuring-gear definition bodies, including internal tables. Does not certify separate catalogue prices/weights, vehicles or enclosing general equipment rules.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-equipment-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Equipment definition comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
