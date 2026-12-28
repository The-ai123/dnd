"""Re-extract all class progression cells and reconcile repeated/support grants and introductions."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=module('pdf-parity-common');d=module('audit-class-definitions');t=module('pdf-tables')


def evidence():
    stream,headings,raw_tables,sidebars,_=d.published();earlier=d.evidence();checks=[];failures=[];unresolved=[];tables=[];definitions=[]
    features={r['pk']:r for r in c.corrected_rows('ClassFeature.json')};classes={r['pk']:r for r in c.corrected_rows('CharacterClass.json')};grants=c.corrected_rows('ClassFeatureItem.json')
    annotations={(a['model'],a['key']):a for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['annotations']}
    receipts=[json.loads(l) for l in (HERE/'printed-heading-reconciliation.jsonl').read_text(encoding='utf8').splitlines()];receipts=[r for r in receipts if r['category']=='class-table' and r['kind']=='level']
    def check(row,field,observed,expected,page,basis):
        ok=c.tokens(observed)==c.tokens(expected) if isinstance(observed,str) and isinstance(expected,str) else observed==expected
        result=dict(model=row['model'],entry=row['pk'],field=field,observed=observed,expected=expected,page=page,basis=basis,matches=ok);checks.append(result)
        if not ok:failures.append(result)
    # Introductions include becoming/starting/multiclass instructions and the
    # Class Features introduction. The already-audited core trait table remains
    # a separate feature, and is not flattened into ambiguous column text.
    for start,end,name in headings:
        owner=next((r for r in classes.values() if r['fields']['name']==name and not r['fields']['subclass_of']),None)
        if ' Subclass: ' in name:owner=next(r for r in classes.values() if c.key(r['fields']['name'])==c.key(name.split(' Subclass: ')[1]))
        if owner is None:continue
        stop=next(i for i,e,n in headings if i>=end and n.startswith('Level '))
        chunks=stream[end:stop]
        core=next(((i,e,n) for i,e,n in c.headings(chunks,10.5) if re.fullmatch('Core .+ Traits',n)),None)
        if core:
            begin,body_end,_=core
            while body_end<len(chunks) and 'GillSans' in chunks[body_end][1] and chunks[body_end][2]<10:body_end+=1
            chunks=chunks[:begin]+chunks[body_end:]
        text=c.text([f[0] for f in chunks])
        if owner['fields']['name']=='Paladin':text+='\n'+next(s['text'] for s in sidebars if s['page']==54)
        observed=annotations.get((owner['model'],owner['pk']),{}).get('description',{}).get('text')
        check(owner,'$description',observed,text,stream[start][5],'Complete class/subclass introduction and entry rules; Paladin oath sidebar retained with Paladin')
        definitions.append(dict(model=owner['model'],owner=owner['pk'],page=stream[start][5],name=owner['fields']['name'],text=text))
    table_columns={};table_grants={}
    for raw in raw_tables:
        parts=[f for f in raw['fragments'] if f[2]<10];anchor=next(f for f in parts if f[0]=='Level')
        parts=[f for f in parts if f[4]<=anchor[4]+12 and 'Spell Slots per Spell Level' not in f[0]]
        names,values=t.cells(parts,wide=True);assert len(values)==20 and [r[0] for r in values]==[str(i) for i in range(1,21)],raw['title']
        class_key=raw['title'].removesuffix(' Features').lower();owner=classes['srd-2024_'+class_key]
        table=dict(name=raw['title'],page=raw['page'],headers=names,rows=values,fragments=parts);tables.append(table)
        for values_row in values:
            level=int(values_row[0]);expected=next(r for r in receipts if r['class']==class_key and r['level']==level)
            numeric=[v for j,v in enumerate(values_row) if j not in [0,2]]
            assert len(numeric)==len(expected['entries'])
            for key,value,pinned in zip(expected['entries'],numeric,expected['values']):
                canonical=0 if value in ['—','–','-'] else (value.lower() if re.fullmatch(r'\d*d\d+',value,re.I) else int(re.search(r'[+-]?\d+',value)[0]))
                check(features[key],'$printed-table-cell',pinned,canonical,raw['page'],'Independent physical PDF cell versus retained A02 transcription, at level '+str(level))
                table_columns.setdefault(key,[]).append((level,value,canonical,raw['page']))
            for label in values_row[2].split(', '):
                if label in ['—','Subclass feature']:continue
                table_grants.setdefault(owner['pk'],[]).append((level,label,raw['page']))
        # Source caster classifications are derived descriptors of the printed
        # spell-slot progression. Subclasses inherit through their parent.
        caster='PACT' if class_key=='warlock' else ('FULL' if class_key in ['bard','cleric','druid','sorcerer','wizard'] else 'HALF' if class_key in ['paladin','ranger'] else 'NONE')
        check(owner,'caster_type',owner['fields']['caster_type'],caster,raw['page'],'Published spell-slot progression classification')
    for key,cells in table_columns.items():
        row=features[key];text='| Level | '+row['fields']['name']+' |\n| --- | --- |\n'+'\n'.join('| '+str(level)+' | '+value+' |' for level,value,_,_ in cells)
        if key in earlier['unreviewedFeatureIds']:check(row,'desc',row['fields']['desc'],text,cells[0][3],'Complete literal progression column replaces upstream [Column data] placeholder')
        own=[g for g in grants if g['fields']['parent']==key and g['fields']['column_value'] is not None and 'aliasOfKey' not in annotations.get((g['model'],g['pk']),{})]
        for level,value,canonical,page in cells:
            hits=[g for g in own if g['fields']['level']==level]
            if not hits and canonical==0:continue # Explicit sparse unavailable cell.
            if len(hits)!=1:unresolved.append(dict(entry=key,level=level,reason='Progression child not unique'));continue
            observed=hits[0]['fields']['column_value'];actual=0 if observed in ['—','–','-'] else (observed.lower() if re.fullmatch(r'\d*d\d+',observed,re.I) else int(re.search(r'[+-]?\d+',observed)[0]))
            check(hits[0],'$column-value',actual,canonical,page,'Literal physical progression cell; at level '+str(level))
            check(hits[0],'detail',hits[0]['fields']['detail'],None,page,'No extra detail field is printed for numeric progression cells')
    initial={x['entry']:x['expectedLevel'] for x in earlier['checks'] if x['field']=='$initial-grant'}
    def labelkey(name):return c.key(re.sub(r'\s*\([^)]*\)','',name).replace(' enhanced',''))
    for row in features.values():
        if row['pk'] in earlier['unreviewedFeatureIds']:continue
        owner=classes[row['fields']['parent']];own=[g for g in grants if g['fields']['parent']==row['pk'] and g['fields']['column_value'] is None and 'aliasOfKey' not in annotations.get((g['model'],g['pk']),{})];name=row['fields']['name'];expected=[]
        if owner['fields']['subclass_of']:
            if row['pk'] in initial:expected=[initial[row['pk']]]
        else:
            candidates=[(level,label,page) for level,label,page in table_grants[owner['pk']] if labelkey(label)==labelkey(name)]
            siblings=[f for f in features.values() if f['fields']['parent']==owner['pk'] and labelkey(f['fields']['name'])==labelkey(name)]
            if len(siblings)>1:
                first=initial[row['pk']];later=min([initial[f['pk']] for f in siblings if initial.get(f['pk'],0)>first],default=21)
                candidates=[x for x in candidates if first<=x[0]<later]
            expected=[level for level,_,_ in candidates]
            support=name.startswith('Core ') or name.endswith(' Spell List') or name in ['Metamagic Options','Eldritch Invocation Options']
            if not expected and row['pk'] in initial:expected=[initial[row['pk']]]
        if not expected and not (not owner['fields']['subclass_of'] and support):unresolved.append(dict(entry=row['pk'],reason='No literal grant/support availability mapping',name=name));continue
        page=next((x['page'] for x in earlier['checks'] if x['entry']==row['pk']),next(x['page'] for x in definitions if x['owner']==owner['pk']))
        check(row,'$grant-levels',sorted(g['fields']['level'] for g in own),sorted(expected),page,'Exact printed progression grants or separately published subclass level; core/list/option references are available with their owning class feature')
        for g in own:
            if g['fields']['detail'] is not None:
                level=g['fields']['level'];details=[label for l,label,p in table_grants.get(owner['pk'],[]) if l==level and labelkey(label)==labelkey(name)]
                proof=' '.join(details)
                proved=g['fields']['detail'] in proof
                if g['fields']['detail'] not in proof:
                    # Mystic Arcanum records the level of its one chosen spell.
                    body=row['fields']['desc'];phrase=g['fields']['detail']
                    proved=phrase in body
                    if not proved:unresolved.append(dict(entry=g['pk'],reason='Grant detail lacks printed qualifier',detail=phrase))
                check(g,'$detail-source',proved,True,page,'Printed table qualification or complete feature paragraph retains '+g['fields']['detail'])
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Independent complete 12 progression tables, every column placeholder and sparse grant cell, repeated/subclass/support grant inventories, 24 class/subclass introductions and entry instructions, Paladin oath sidebar and caster progression descriptors.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,tables=tables,definitions=definitions)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-class-progression.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Class progression comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
