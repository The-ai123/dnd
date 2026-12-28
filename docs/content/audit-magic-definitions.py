"""Compare every indexed magic-item definition, including its literal variant header/tables."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(spec);spec.loader.exec_module(m);return m
c=module('pdf-parity-common');t=module('pdf-tables')


def published():
    pages=c.pages(range(209,254));tables=[]
    # The three-column lever table spans the physical page beneath two unrelated
    # right-column armor entries. Extract it before applying reading order.
    parts=pages[210];title=next(f for f in parts if f[0]=='Apparatus of the Crab Levers')
    selected=[f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6 and f[4]<title[4]]
    names,rows=t.cells(selected,[-1,92,315,613],wide=True)
    assert names==['Lever','Up','Down'] and [r[0] for r in rows]==[str(n) for n in range(1,11)]
    text='| '+' | '.join(names)+' |\n| --- | --- | --- |\n'+'\n'.join('| '+' | '.join(r)+' |' for r in rows)
    tables.append(dict(page=210,headers=names,rows=rows,fragments=selected))
    pages[210]=[([title[0]+'\n\n'+text,'retained-printed-table',9.5,*f[3:]] if f==title else f) for f in parts if f not in selected]
    stream=[f for fs in pages.values() for f in c.ordered(fs)];output=[];i=0
    while i<len(stream):
        first=stream[i]
        if not ('GillSans' in first[1] and 9.2<=first[2]<=9.6):output.append(first);i+=1;continue
        end=i+1
        while end<len(stream) and 'GillSans' in stream[end][1] and 9.2<=stream[end][2]<=9.6 and (stream[end][5],stream[end][3]>=306)==(first[5],first[3]>=306):end+=1
        selected=stream[i:end];bounds=None
        if first[5]==215 and any(f[0]=='Capacity' for f in selected):bounds=[-1,100,160,225,613]
        if first[5]==230:bounds=[-1,95,160,220,613]
        if first[5]==245 and any(f[0]=='Cure Wounds' for f in selected):bounds=[-1,400,613]
        names,rows=t.cells(selected,bounds,wide=False)
        text='| '+' | '.join(names)+' |\n| '+' | '.join('---' for _ in names)+' |\n'+'\n'.join('| '+' | '.join(r)+' |' for r in rows)
        output.append([text,'retained-printed-table',9.5,*first[3:]])
        tables.append(dict(page=first[5],headers=names,rows=rows,fragments=selected));i=end
    raw=c.headings(output,12);headings=[];covered=0
    for start,end,name in raw:
        if start<covered:continue
        while end<len(output) and 'GillSans-SemiBold' in output[end][1] and abs(output[end][2]-12)<.1:
            name+=' '+output[end][0];end+=1
        headings.append((start,end,name));covered=end
    assert len(headings)==258,len(headings)
    return output,headings,tables


def evidence():
    stream,starts,tables=published();checks=[];failures=[];unresolved=[];definitions=[];matched=set()
    headings=[json.loads(l) for l in (HERE/'printed-heading-reconciliation.jsonl').read_text(encoding='utf8').splitlines()]
    headings=[h for h in headings if h['category']=='magic-item' and h['kind']=='heading']
    magic={r['pk']:r for r in c.corrected_rows('MagicItem.json')};items={r['pk']:r for r in c.corrected_rows('Item.json')}
    def check(row,field,expected,page,basis):
        observed=row['fields'].get(field)
        ok=c.tokens(observed)==c.tokens(expected) if isinstance(expected,str) and isinstance(observed,str) else observed==expected
        result=dict(model=row['model'],entry=row['pk'],field=field,observed=observed,expected=expected,page=page,basis=basis,matches=ok);checks.append(result)
        if not ok:failures.append(result)
    for h in headings:
        hits=[(s,e,n) for s,e,n in starts if stream[s][5]==h['page'] and c.key(n)==c.key(h['heading'])]
        if len(hits)!=1:unresolved.append(dict(heading=h,reason='Printed definition boundary not unique'));continue
        start,end,name=hits[0];stop=next((s for s,e,n in starts if s>=end),len(stream));body=stream[end:stop]
        meta_end=next(i for i,f in enumerate(body) if f[1]!='Cambria-Italic')
        if body[meta_end-1][0]==name:meta_end-=1
        meta=c.text([f[0] for f in body[:meta_end]]).replace('\n',' ')
        text=c.text([f[0] for f in body]);category=meta.split(' (')[0].split(',')[0].lower().replace(' ','-')
        assert category in ['armor','potion','ring','rod','scroll','staff','wand','weapon','wondrous-item'],(name,meta)
        ids=[pk for pk in h['candidateIds'] if pk in magic]
        if not ids:ids=[pk for pk,r in magic.items() if c.key(r['fields']['name'])==c.key(name)]
        if not ids:
            ids=[pk for pk in h['candidateIds'] if pk in items and pk!='srd-2024_potion-of-healing']
        rows=[magic.get(pk,items.get(pk)) for pk in ids]
        if name=='Spell Scroll':rows=[r for r in c.corrected_rows('RuleSet.json') if r['pk']=='srd-5.2.1_magic_spell-scroll']
        if not rows:unresolved.append(dict(heading=h,reason='No retained definition owner'));continue
        definitions.append(dict(name=name,page=h['page'],text=text,header=meta,owners=[r['pk'] for r in rows]))
        for row in rows:
            matched.add((row['model'],row['pk']));check(row,'desc',text,h['page'],'Complete printed definition including header, variant qualifications and all physical table cells')
            if row['model']=='api_v2.ruleset':continue
            check(row,'category',category,h['page'],'Literal item header category')
            if row['model']=='api_v2.magicitem':
                check(row,'requires_attunement','Requires Attunement' in meta,h['page'],'Literal item header; any prerequisite remains in full header')
                rarities=re.findall(r'\b(?:Very Rare|Uncommon|Common|Rare|Legendary|Artifact)\b',meta)
                if len(set(rarities))==1:check(row,'rarity',rarities[0].lower().replace(' ','-'),h['page'],'Single literal rarity in printed header')
    excluded={(r['model'],r['key']) for r in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['excludedVariants']}
    missing=[pk for pk,r in magic.items() if (r['model'],pk) not in matched and (r['model'],pk) not in excluded]
    unresolved += [dict(entry=pk,reason='Valid magic-item row has no printed definition') for pk in missing]
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Complete bodies and printed metadata headers of all 258 indexed magic-item definitions, including all retained legal variant rows and generic Item families. Structured variable-rarity/base-item/properties and default physical statistics require their own comparison.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,definitions=definitions,tables=tables)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-magic-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Magic definition comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
