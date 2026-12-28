"""Retain complete enclosing rule chapters and reconcile indexed rule excerpts with physical tables."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=module('pdf-parity-common');t=module('pdf-tables');equipment=module('audit-equipment-catalogue')


def retain_tables(stream):
    out=[];tables=[];i=0;caption=None
    while i<len(stream):
        first=stream[i]
        if 'SemiBold' in first[1] and first[2]>=10.5:caption=first[0]
        if not ('SemiBold' in first[1] and abs(first[2]-9.25)<.1):out.append(first);i+=1;continue
        end=i+1
        while end<len(stream) and 'GillSans' in stream[end][1] and 9.2<=stream[end][2]<=9.6 and (stream[end][5],stream[end][3]>=306)==(first[5],first[3]>=306):end+=1
        parts=stream[i:end];bounds=None
        if caption=='Magic Item Rarities and Values':bounds=[-1,120,175,225,613]
        if caption=='Magic Item Crafting Time and Cost':bounds=[-1,390,465,613]
        if caption=='Experience Points by Challenge Rating':
            offset=250.5 if first[3]>=306 else 0
            bounds=[-1,115+offset,175+offset,230+offset,613]
        names,rows=t.cells(parts,bounds,wide=False)
        text=equipment.markdown(names,rows);out.append([text,'retained-printed-table',9.5,*first[3:]])
        tables.append(dict(caption=caption,page=first[5],headers=names,rows=rows,fragments=parts));i=end
    return out,tables


def published():
    gear,gear_tables=equipment.published();gear=[f for f in gear if f[5]<=106]
    # Move physically floating whole tables to their explicit main-flow owners,
    # so they cannot interrupt a sentence continued on the following page.
    for page,title,owner in [(95,'Adventuring Gear','Adventuring Gear'),(101,'Airborne and Waterborne Vehicles','Large Vehicles')]:
        selected=[f for f in gear if f[5]==page and ((f[1]=='retained-printed-table' and (page==95 or f[4]>600)) or (f[0]==title and abs(f[2]-10.5)<.1))]
        assert selected,(page,title)
        gear=[f for f in gear if f not in selected];anchor=next(i for i,f in enumerate(gear) if f[0]==owner and f[2]>=14)
        stop=next(i for i in range(anchor+1,len(gear)) if 'SemiBold' in gear[i][1] and gear[i][2]>=11.7)
        gear[stop:stop]=selected
    groups={
      'equipment':('Equipment (complete reference)',89,[f for f in gear if f[5]<=103],gear_tables),
      'spellcasting':('Spellcasting Rules (complete reference)',104,[f for f in gear if 104<=f[5]<=106],[]),
    }
    for slug,name,start,end in [('glossary','Rules Glossary (complete reference)',176,191),('toolbox','Gameplay Toolbox (complete reference)',192,203),('magic-items','Magic Item Rules (complete reference)',204,208),('monsters','Monster Stat Block Rules (complete reference)',254,257)]:
        pages=c.pages(range(start,end+1));wide_tables=[]
        if slug=='toolbox':
            parts=pages[192];title=next(f for f in parts if f[0]=='Travel Terrain');selected=[f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6 and f[4]<title[4]]
            names,rows=t.cells(selected,wide=True);assert len(rows)==11 and len(names)==6,(names,rows)
            marker=next(f for f in parts if 'GillSans' in f[1] and abs(f[2]-5.54)<.1)
            assert rows[-1][0]=='Waterborne' and rows[-1][1]=='Special'
            rows[-1][1]+=marker[0];selected.append(marker)
            text=equipment.markdown(names,rows);anchor=c.ordered(selected)[0]
            pages[192]=[f for f in parts if f not in selected]+[[text,'retained-printed-table',9.5,*anchor[3:]]]
            wide_tables.append(dict(caption='Travel Terrain',page=192,headers=names,rows=rows,fragments=selected))
        stream=[f for fs in pages.values() for f in c.ordered(fs)]
        stream,tables=retain_tables(stream);groups[slug]=(name,start,stream,tables+wide_tables)
    return groups


def evidence():
    groups=published();register=c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json');checks=[];failures=[];unresolved=[];supplements=[];definitions=[]
    added={(a['record']['model'],a['record']['pk']):a for a in register['additions']}
    for slug,(name,page,stream,tables) in groups.items():
        text=c.text([f[0] for f in stream]);record=dict(model='api_v2.ruleset',pk='srd-5.2.1_reference_'+slug,fields=dict(name=name,document='srd-2024',desc=text));supplements.append(dict(page=page,record=record))
        observed=added.get((record['model'],record['pk']),{}).get('record')
        result=dict(model=record['model'],entry=record['pk'],field='$supplement',page=page,observed=observed,expected=record,matches=observed==record);checks.append(result)
        if not result['matches']:failures.append(result)
    # Existing indexed glossary/toolbox/crafting rule records remain independently
    # addressable. Reconcile their whole body, not merely their heading presence.
    for addition in register['additions']:
        prefix=next((p for p in ['add-glossary-','add-crafting-','add-toolbox-'] if addition['id'].startswith(p)),None)
        if prefix is None:continue
        slug={'add-glossary-':'glossary','add-crafting-':'equipment','add-toolbox-':'toolbox'}[prefix]
        stream=groups[slug][2];row=addition['record'];name=row['fields']['name'];page=addition['page']
        headings=sorted([h for size in [18,14,12] for h in c.headings(stream,size)])
        hits=[(s,e,n) for s,e,n in headings if stream[s][5]==page and c.key(re.sub(r' \([\d,]+ GP\)$','',n))==c.key(name)]
        if len(hits)!=1:unresolved.append(dict(entry=row['pk'],name=name,page=page,reason='Indexed excerpt heading not unique',hits=len(hits)));continue
        start,end,_=hits[0]
        peers=[a['record']['fields']['name'] for a in register['additions'] if a['id'].startswith(prefix)]
        stop=next((s for s,e,n in headings if s>=end and ((slug=='glossary' and stream[s][2]==12) or (slug=='toolbox' and stream[s][2]>=17.7) or c.key(re.sub(r' \([\d,]+ GP\)$','',n)) in {c.key(p) for p in peers})),len(stream))
        # Crafting is the terminal trio of sections in this chapter. Its nested
        # Tools/Raw Materials/Time headings belong to their named parent.
        text=c.text([f[0] for f in stream[start if re.search(r' \([\d,]+ GP\)$',hits[0][2]) else end:stop]])
        definitions.append(dict(model=row['model'],owner=row['pk'],name=name,page=page,text=text))
        result=dict(model=row['model'],entry=row['pk'],field='desc',observed=row['fields']['desc'],expected=text,page=page,matches=c.tokens(row['fields']['desc'])==c.tokens(text));checks.append(result)
        if not result['matches']:failures.append(result)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Complete printed pages 89–106, 176–208 and 254–257 as six attributed reference definitions; all indexed glossary/toolbox/crafting excerpt bodies, including physical table cells, remain separately addressable. These references preserve general rules and qualifications that do not fit individual entity fields.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,supplementalSections=supplements,definitions=definitions,tables=[table for _,_,_,tables in groups.values() for table in tables])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-enclosing-rules.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Enclosing rule comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
