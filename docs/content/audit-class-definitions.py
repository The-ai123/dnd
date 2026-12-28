"""Independently compare indexed level-feature bodies within their printed class."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)
TABLES=['Life Domain Spells','Beast Shapes','Arid Land','Polar Land','Temperate Land','Tropical Land','Nature\u2019s Ward','Oath of Devotion Spells','Creating Spell Slots','Draconic Spells','Fiend Spells']


def prose(parts):
    return c.text(parts).replace('\u00ad\n','')


def table_cells(parts):
        headers=[f for f in parts if abs(f[2]-9.25)<.1]
        groups=[]
        for x in sorted(f[3] for f in headers):
            if groups and x-groups[-1][-1]<30:groups[-1].append(x)
            else:groups.append([x])
        starts=[sum(group)/len(group) for group in groups]
        bounds=[-1,*[(a+b)/2 for a,b in zip(starts,starts[1:])],613]
        def cell(fs):return c.text([f[0] for f in sorted(fs,key=lambda f:(-f[4],f[3]))]).replace('\n',' ')
        names=[cell([f for f in headers if bounds[j]<=f[3]<bounds[j+1]]) for j in range(len(starts))]
        data=[f for f in parts if abs(f[2]-9.5)<.1]
        anchor_col=1 if len(names)==3 and names[1]=='School' else 0
        anchors=sorted([f for f in data if bounds[anchor_col]<=f[3]<bounds[anchor_col+1]],key=lambda f:-f[4]);rows=[]
        for j,anchor in enumerate(anchors):
            bottom=anchors[j+1][4]+1 if j+1<len(anchors) else 0
            rows.append([cell([f for f in data if bounds[col]<=f[3]<bounds[col+1] and bottom<f[4]<=anchor[4]+1]) for col in range(len(starts))])
        assert rows and all(all(row) for row in rows),(parts[:3],rows)
        if len(names)==4 and names[:2]==names[2:]:
            rows=[r[:2] for r in rows]+[r[2:] for r in rows];names=names[:2]
        return names,rows


def retain_tables(stream):
    result=[];tables=[];i=0
    while i<len(stream):
        first=stream[i]
        spell_table=re.fullmatch(r'(?:Cantrips \(Level 0 .+ Spells\)|Level \d .+ Spells)',first[0])
        if (first[0] not in TABLES and not spell_table) or first[1]!='GillSans-SemiBold' or abs(first[2]-10.5)>.2:
            result.append(first);i+=1;continue
        end=i+1
        while end<len(stream) and 'GillSans' in stream[end][1] and 9.2<=stream[end][2]<=9.6:end+=1
        parts=stream[i+1:end];segments=[]
        for f in parts:
            if not segments or (f[5],f[3]>=306)!=(segments[-1][0][5],segments[-1][0][3]>=306):segments.append([])
            segments[-1].append(f)
        names=None;rows=[]
        for segment in segments:
            header,values=table_cells(segment)
            assert names is None or names==header,(first,names,header)
            names=header;rows.extend(values)
        text=first[0]+'\n\n| '+' | '.join(names)+' |\n| '+' | '.join('---' for n in names)+' |\n'+'\n'.join('| '+' | '.join(row)+' |' for row in rows)
        result.append([text,'retained-printed-table',9.5,first[3],first[4],first[5]])
        tables.append(dict(caption=first[0],page=first[5],headers=names,rows=rows,fragments=parts));i=end
    return result,tables


def published():
    classes=c.corrected_rows('CharacterClass.json')
    pages=c.pages(range(28,83));removed=[];sidebars=[]
    for page in [54,78]:
        parts=pages[page];selected=[f for f in parts if 'GillSans' in f[1] and ('SC700' in f[1] or abs(f[2]-9)<.2)]
        sidebars.append(dict(page=page,text=c.text([f[0] for f in c.ordered(selected)])))
        pages[page]=[f for f in parts if f not in selected]
    for page,parts in pages.items():
        titles=[f for f in parts if f[1]=='GillSans-SemiBold' and abs(f[2]-10.5)<.2 and f[0] in [r['fields']['name']+' Features' for r in classes if not r['fields']['subclass_of']]]
        if titles:
            assert len(titles)==1
            title=titles[0]
            table=[f for f in parts if 'GillSans' in f[1] and 9<=f[2]<=10.6 and f[4]<=title[4]+1]
            pages[page]=[f for f in parts if f not in table]
            removed.append(dict(page=page,title=title[0],fragments=table))
    stream=[f for parts in pages.values() for f in c.ordered(parts)]
    stream,tables=retain_tables(stream)
    raw=sorted([v for size in [18,14,12] for v in c.headings(stream,size)]);headings=[];covered=0
    for start,end,name in raw:
        if start<covered:continue
        if 'Subclass:' in name:
            while end<len(stream) and 'GillSans-SemiBold' in stream[end][1] and abs(stream[end][2]-14)<.3:
                name+=' '+stream[end][0];end+=1
        headings.append((start,end,name));covered=end
    return stream,headings,removed,sidebars,tables


def evidence():
    classes=c.corrected_rows('CharacterClass.json');features=c.corrected_rows('ClassFeature.json');grants=c.corrected_rows('ClassFeatureItem.json')
    stream,headings,removed,sidebars,tables=published()
    current=None;checks=[];failures=[];unresolved=[];matched=set()
    for start,end,name in c.headings(stream,10.5):
        if not re.fullmatch(r'Core .+ Traits',name):continue
        hits=[r for r in features if c.key(r['fields']['name'])==c.key(name)]
        if len(hits)!=1:
            unresolved.append(dict(page=stream[start][5],heading=name,reason='Core-trait identity not unique'));continue
        row=hits[0];stop=next((i for i,e,n in headings if i>=end),len(stream));parts=stream[end:stop]
        anchors=[f for f in parts if f[1]=='GillSans-SemiBold' and abs(f[2]-9.25)<.1 and f[0]!='Proficiencies']
        rows=[]
        for i,first in enumerate(anchors):
            bottom=anchors[i+1][4]+1 if i+1<len(anchors) else 0
            selected=[f for f in parts if bottom<f[4]<=first[4]+1]
            label=c.text([f[0] for f in selected if f[1]=='GillSans-SemiBold']).replace('\n',' ')
            value=c.text([f[0] for f in selected if abs(f[2]-9.5)<.1]).replace('\n',' ')
            assert value,(name,label)
            rows.append([label,value])
        printed='| | |\n| --- | --- |\n'+'\n'.join('| '+' | '.join(v)+' |' for v in rows)
        result=dict(entry=row['pk'],model=row['model'],field='desc',page=stream[start][5],heading=name,expected=printed,observed=row['fields']['desc'],matches=c.tokens(printed)==c.tokens(row['fields']['desc']))
        checks.append(result);matched.add(row['pk'])
        if not result['matches']:failures.append(result)
        owner=next(r for r in classes if r['pk']==row['fields']['parent']);by_label=dict(rows)
        ability_keys={'Strength':'str','Dexterity':'dex','Constitution':'con','Intelligence':'int','Wisdom':'wis','Charisma':'cha'}
        for field,value in [('primary_abilities',next(v for k,v in rows if k.startswith('Primary'))),('saving_throws',by_label['Saving Throw Proficiencies']),('hit_dice',by_label['Hit Point Die'])]:
            expected=[ability_keys[n] for n in re.findall('|'.join(ability_keys),value)] if field!='hit_dice' else re.search(r'D\d+',value)[0]
            observed=owner['fields'][field];ok=sorted(observed)==sorted(expected) if isinstance(expected,list) else observed.upper()==expected
            result=dict(entry=owner['pk'],model=owner['model'],field=field,page=stream[start][5],heading=name,observed=observed,expected=expected,matches=ok)
            checks.append(result)
            if not ok:failures.append(result)
    for start,end,name in headings:
        if any(r['fields']['name']==name and not r['fields']['subclass_of'] for r in classes):
            current=next(r['pk'] for r in classes if r['fields']['name']==name and not r['fields']['subclass_of']);continue
        if ' Subclass: ' in name:
            subname=name.split(' Subclass: ')[1];hits=[r for r in classes if c.key(r['fields']['name'])==c.key(subname)]
            if len(hits)!=1:
                unresolved.append(dict(page=stream[start][5],heading=name,reason='Subclass owner not unique'));continue
            current=hits[0]['pk'];continue
        match=re.fullmatch(r'Level (\d+): (.+)',name)
        if not match and (name.endswith(' Spell List') or name in ['Metamagic Options','Eldritch Invocation Options']):
            hits=[r for r in features if r['fields']['parent']==current and c.key(r['fields']['name'])==c.key(name)]
            if len(hits)!=1:
                unresolved.append(dict(page=stream[start][5],heading=name,reason='Support definition not unique'));continue
            row=hits[0];stop=next((i for i,e,n in headings if i>=end and stream[i][2]>=13.7),len(stream));printed=prose([f[0] for f in stream[end:stop]])
            result=dict(entry=row['pk'],model=row['model'],field='desc',page=stream[start][5],heading=name,expected=printed,observed=row['fields']['desc'],matches=c.tokens(printed)==c.tokens(row['fields']['desc']))
            checks.append(result);matched.add(row['pk'])
            if not result['matches']:failures.append(result)
            continue
        if not match:continue
        level=int(match[1]);label=match[2]
        hits=[r for r in features if r['fields']['parent']==current and c.key(re.sub(r'\s*\([^)]*\)','',r['fields']['name']))==c.key(label) and r['fields']['desc']]
        if len(hits)>1:hits=[r for r in hits if any(g['fields']['parent']==r['pk'] and g['fields']['level']==level and g['fields']['column_value'] is None for g in grants)]
        if len(hits)!=1:
            # The exact header-level grant disambiguates renamed enhancement rows.
            hits=[r for r in features if r['fields']['parent']==current and r['fields']['desc'] and any(g['fields']['parent']==r['pk'] and g['fields']['level']==level and g['fields']['column_value'] is None for g in grants) and (c.key(label) in c.key(r['fields']['name']) or c.key(r['fields']['name']) in c.key(label))]
        if len(hits)!=1:
            unresolved.append(dict(page=stream[start][5],heading=name,parent=current,reason='Feature mapping not unique',candidates=[r['pk'] for r in hits]));continue
        row=hits[0];stop=next((i for i,e,n in headings if i>end-1),len(stream))
        printed=prose([f[0] for f in stream[end:stop]])
        if row['pk']=='srd-2024_wizard_spellcasting':printed+='\n'+next(s['text'] for s in sidebars if s['page']==78)
        result=dict(entry=row['pk'],model=row['model'],field='desc',page=stream[start][5],heading=name,expected=printed,observed=row['fields']['desc'],matches=c.tokens(printed)==c.tokens(row['fields']['desc']))
        checks.append(result);matched.add(row['pk'])
        if not result['matches']:failures.append(result)
        own=[g for g in grants if g['fields']['parent']==row['pk'] and g['fields']['column_value'] is None]
        has=any(g['fields']['level']==level for g in own)
        grant_check=dict(entry=row['pk'],model=row['model'],field='$initial-grant',page=stream[start][5],heading=name,expectedLevel=level,observedGrants=own,matches=has)
        checks.append(grant_check)
        if not has:failures.append(grant_check)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='All 232 indexed level-feature bodies and initial grants; all 12 core-trait tables and base-class primary abilities/saves/hit dice; all 8 complete class spell lists and both Metamagic/Invocation option sections. Main progression tables are physically excluded for separate numeric/table audits. Remaining column placeholders, repeated grant levels, class/general creation prose and the Paladin oath sidebar are not certified by this report.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,
      unreviewedFeatureIds=[r['pk'] for r in features if r['pk'] not in matched],removedProgressionTables=removed,
      sidebars=sidebars,unreviewedSidebarPages=[54],tables=tables)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-class-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Class definition comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
