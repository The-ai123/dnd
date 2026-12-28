"""Compare every printed weapon/armor row and full weapon-property prose locally."""
import argparse
from decimal import Decimal
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)


def evidence():
    pages=c.pages([89,90,91,92]);weapons=c.corrected_rows('Weapon.json');items=c.corrected_rows('Item.json');properties=c.corrected_rows('WeaponProperty.json');assignments=c.corrected_rows('WeaponPropertyAssignment.json')
    checks=[];failures=[];unresolved=[];definitions=[]
    documents={r['pk']:r['fields'] for r in c.corrected_rows('Document.json')}
    def check(row,field,expected,printed,page=91):
        observed=row['fields'][field];effective=observed
        # Pinned Weapon.get_distance_unit inherits the owning document's unit.
        if field=='distance_unit' and expected is not None and observed is None:effective=documents[row['fields']['document']]['distance_unit']
        ok=effective==expected
        if field in ['cost','weight']:ok=Decimal(str(observed))==Decimal(str(expected))
        if field in ['desc','detail']:ok=c.tokens(observed or '')==c.tokens(expected or '')
        entry=dict(entry=row['pk'],model=row['model'],field=field,observed=observed,effectiveObserved=effective,expected=expected,page=page,printed=printed,matches=ok)
        checks.append(entry)
        if not ok:failures.append(entry)
    table=pages[91];starts=[]
    for row in weapons:
        hits=[f for f in table if f[3]<130 and f[0]==row['fields']['name'] and f[1]=='GillSans']
        if len(hits)!=1:
            unresolved.append(dict(entry=row['pk'],reason='Printed weapon row not unique',candidates=len(hits)));continue
        starts.append((hits[0][4],row))
    starts.sort(key=lambda v:-v[0]);assert len(starts)==38
    groups=[f for f in table if f[0] in ['Simple Melee Weapons','Simple Ranged Weapons','Martial Melee Weapons','Martial Ranged Weapons']]
    prop_by_name={c.key(r['fields']['name']):r for r in properties}
    for i,(y,row) in enumerate(starts):
        bottom=starts[i+1][0]+1 if i+1<len(starts) else y-35
        selected=sorted([f for f in table if bottom<f[4]<=y+1 and f[1]=='GillSans'],key=lambda f:(-round(f[4]),f[3]))
        columns=[]
        for lo,hi in [(0,130),(130,210),(210,425),(425,475),(475,515),(515,612)]:
            columns.append(' '.join(f[0] for f in selected if lo<=f[3]<hi))
        name,damage,props,mastery,weight,cost=columns
        printed=' | '.join(columns)
        m=re.fullmatch(r'(\d+(?:d\d+)?) (\w+)',damage)
        if not m:
            unresolved.append(dict(entry=row['pk'],reason='Damage cell not parsed',printed=printed));continue
        check(row,'damage_dice',m[1],printed);check(row,'damage_type',m[2].lower(),printed)
        group=sorted([f for f in groups if f[4]>y],key=lambda f:f[4])[0][0]
        check(row,'is_simple',group.startswith('Simple'),printed)
        ranges=re.search(r'Range (\d+)/(\d+)',props)
        check(row,'range',int(ranges[1]) if ranges else 0,printed);check(row,'long_range',int(ranges[2]) if ranges else 0,printed)
        check(row,'distance_unit','feet' if ranges else None,printed)
        item=next(r for r in items if r['pk']==row['pk'] and r['fields']['weapon']==row['pk'])
        amount,currency=cost.replace(',','').split();gold=Decimal(amount)*{'CP':Decimal('.01'),'SP':Decimal('.1'),'GP':Decimal(1)}[currency]
        check(item,'cost',str(gold),printed)
        weight=weight.removesuffix(' lb.');expected_weight=str(Decimal(weight.split('/')[0])/Decimal(weight.split('/')[1])) if '/' in weight else ('0' if weight=='—' else weight)
        try:Decimal(expected_weight)
        except Exception:raise ValueError((row['pk'],columns))
        check(item,'weight',expected_weight,printed)
        expected=[]
        for value in [*re.split(r', (?![^()]*\))',props),mastery]:
            if value=='—':continue
            match=re.fullmatch(r'([\w-]+)(?: \((.*)\))?',value)
            if not match or c.key(match[1]) not in prop_by_name:
                unresolved.append(dict(entry=row['pk'],reason='Property cell not parsed',printed=value));continue
            expected.append((prop_by_name[c.key(match[1])]['pk'],match[2]))
        observed=[a for a in assignments if a['fields']['weapon']==row['pk']]
        if sorted(a['fields']['property'] for a in observed)!=sorted(p for p,d in expected):
            unresolved.append(dict(entry=row['pk'],reason='Property identities differ',printed=expected,observed=[a['fields']['property'] for a in observed]))
        for prop,detail in expected:
            found=[a for a in observed if a['fields']['property']==prop]
            if len(found)==1:check(found[0],'detail',detail,printed)
        definitions.append(dict(entry=row['pk'],page=91,columns=columns))
    for row in c.corrected_rows('Armor.json'):
        hits=[f for f in pages[92] if f[3]<180 and f[0]==row['fields']['name'] and f[1]=='GillSans']
        if len(hits)!=1:
            unresolved.append(dict(entry=row['pk'],reason='Armor row not unique',candidates=len(hits)));continue
        y=hits[0][4];selected=sorted([f for f in pages[92] if abs(f[4]-y)<1],key=lambda f:f[3])
        columns=[' '.join(f[0] for f in selected if lo<=f[3]<hi) for lo,hi in [(0,180),(180,310),(310,370),(370,450),(450,495),(495,612)]]
        name,ac,strength,stealth,weight,cost=columns;printed=' | '.join(columns)
        match=re.fullmatch(r'\+?(\d+)(?: \+ Dex modifier(?: \(max (\d+)\))?)?',ac)
        if not match:
            unresolved.append(dict(entry=row['pk'],reason='Armor AC not parsed',printed=printed));continue
        check(row,'ac_base',int(match[1]),printed,92);check(row,'ac_add_dexmod','Dex modifier' in ac,printed,92);check(row,'ac_cap_dexmod',int(match[2]) if match[2] else None,printed,92)
        match=re.fullmatch(r'Str (\d+)',strength)
        check(row,'strength_score_required',int(match[1]) if match else None,printed,92);check(row,'grants_stealth_disadvantage',stealth=='Disadvantage',printed,92)
        item=next(r for r in items if r['pk']==row['pk'] and r['fields']['armor']==row['pk']);amount,currency=cost.replace(',','').split();gold=Decimal(amount)*{'CP':Decimal('.01'),'SP':Decimal('.1'),'GP':Decimal(1)}[currency]
        check(item,'cost',str(gold),printed,92);check(item,'weight',weight.removesuffix(' lb.'),printed,92)
        definitions.append(dict(entry=row['pk'],page=92,columns=columns))
    stream=[f for page in [89,90] for f in c.ordered(pages[page])]
    starts=c.headings(stream,12)
    for row in properties:
        hits=[(start,end) for start,end,name in starts if c.key(name)==c.key(row['fields']['name'])]
        if len(hits)!=1:
            unresolved.append(dict(entry=row['pk'],reason='Property prose boundary not unique',candidates=len(hits)));continue
        start,end=hits[0]
        stop=next((i for i in range(end,len(stream)) if 'GillSans-SemiBold' in stream[i][1] and stream[i][2]>=11.7),len(stream))
        body=[f[0] for f in stream[end:stop] if 'Cambria' in f[1]]
        printed=c.text(body);check(row,'desc',printed,printed,stream[start][5])
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='All 38 printed weapon rows: damage, simple/martial, document-inherited range units, ranges, item price/weight, complete property/mastery assignments and details; complete property/mastery prose. All 13 armor rows: AC/base/Dex/cap, strength, stealth and item cost/weight. Does not certify other equipment or enclosing introduction.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,definitions=definitions)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-weapon-parity.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Weapon comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
