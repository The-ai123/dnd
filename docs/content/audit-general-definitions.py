"""Compare all retained playing/creation rules and their enclosing sections to the pinned PDF."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));result=importlib.util.module_from_spec(spec);spec.loader.exec_module(result);return result
c=module('pdf-parity-common');table_reader=module('pdf-tables')
BOXES={
 'Exceptions Supersede General Rules':'srd-2024_rhythm-of-play',
 'Round Down':'srd-2024_the-six-abilities_ability-modifiers',
 'Heroic Inspiration':'srd-2024_d20-tests_advantage-disadvantage',
 'Marching Order':'srd-2024_exploration_marching-order',
 'Playing on a Grid':'srd-2024_combat_playing-on-a-grid',
 'Unseen Attackers and Targets':'srd-2024_combat_unseen-attackers-and-target',
 'Resting':'srd-2024_damage-and-healing_resting',
 'Knocking Out a Creature':'srd-2024_damage-and-healing_knocking-out-a-creature',
 'Unaligned Creatures':'srd-2024_create-your-character_alignment',
 'Bonus Feats at Level 20':'srd-2024_create-your-character_starting-at-higher-levels',
}


def published():
    pages=c.pages(range(5,28));boxes=[];stream=[];physical_tables=[]
    # This table spans both columns below two unrelated main-flow sections.
    # Capture all three physical columns before applying column reading order.
    parts=pages[24];title=next(f for f in parts if f[0]=='Starting Equipment at Higher Levels')
    selected=[f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6 and f[4]<title[4]]
    names,rows=table_reader.cells(selected)
    assert names==['Starting Level','Equipment and Money','Magic Items'],names
    text=title[0]+'\n\n| '+' | '.join(names)+' |\n| --- | --- | --- |\n'+'\n'.join('| '+' | '.join(r)+' |' for r in rows)
    pages[24]=[([text,'retained-printed-table',9.5,*f[3:]] if f==title else f) for f in parts if f not in selected]
    physical_tables.append(dict(caption=title[0],page=24,headers=names,rows=rows,fragments=selected))
    for page,parts in pages.items():
        for column in [False,True]:
            titles=[f for f in parts if 'SC700' in f[1] and (f[3]>=306)==column]
            if not titles:continue
            title=' '.join(f[0] for f in c.ordered(titles))
            assert c.key(title) in {c.key(n) for n in BOXES},title
            name=next(n for n in BOXES if c.key(n)==c.key(title))
            selected=[f for f in parts if 'GillSans' in f[1] and ('SC700' in f[1] or abs(f[2]-9)<.2) and (f[3]>=306)==column]
            body=[f[0] for f in c.ordered(selected) if 'SC700' not in f[1]]
            boxes.append(dict(name=name,page=page,owner=BOXES[name],text=c.text(body),anchor=(page,column,-max(f[4] for f in titles))))
        stream+=c.ordered([f for f in parts if not ('GillSans' in f[1] and ('SC700' in f[1] or abs(f[2]-9)<.2))])
    stream,tables=table_reader.extract(stream);tables+=physical_tables
    # The Skills table floats between two halves of a continuing paragraph.
    # Associate it with its explicit Skill List reference before Determining Skills.
    table=next(f for f in stream if f[1]=='retained-printed-table' and f[0].startswith('Skills\n'))
    stream.remove(table);at=next(i for i,f in enumerate(stream) if f[0]=='Determining Skills')
    stream.insert(at,table)
    for table in tables:
        if table['caption']=='Trinkets':assert [int(row[0]) for row in table['rows']]==[*range(1,100),0] # Printed d100 "00" is 100.
    headings=sorted([h for size in [26,18,14,12] for h in c.headings(stream,size)])
    return stream,headings,boxes,tables


def evidence():
    stream,headings,boxes,tables=published();rulesets=[r for r in c.corrected_rows('RuleSet.json') if str(r['pk']).startswith('srd-2024_')];rules=[r for r in c.corrected_rows('Rule.json') if str(r['pk']).startswith('srd-2024_')]
    roots={c.key(r['fields']['name']):r for r in rulesets};checks=[];failures=[];unresolved=[];definitions=[];matched=set();current=None;positions={};covered=set()
    def check(row,field,observed,expected,page,basis):
        ok=c.tokens(observed)==c.tokens(expected) if isinstance(expected,str) else observed==expected
        result=dict(entry=row['pk'],model=row['model'],field=field,page=page,observed=observed,expected=expected,basis=basis,matches=ok)
        checks.append(result)
        if not ok:failures.append(result)
    for start,end,name in headings:
        size=stream[start][2];page=stream[start][5]
        if size>=25:continue
        root=roots.get(c.key(name)) if size>=17.7 else None
        if root:
            current=root['pk'];row=root
            stop=next((i for i,e,n in headings if i>=end and stream[i][2]>=13.7),len(stream))
        else:
            if name in ['Level Advancement','Starting at Higher Levels']:current='srd-2024_create-your-character'
            candidates=[r for r in rules if c.key(r['fields']['name'])==c.key(name) and r['fields']['ruleset']==current]
            if not candidates:continue
            if len(candidates)!=1:unresolved.append(dict(heading=name,page=page,reason='Rule identity not unique'));continue
            row=candidates[0]
            # Source rule rows are a flat list within a ruleset; a few explicitly
            # retain printed subheadings as separate rows (multiclass features).
            stop=next((i for i,e,n in headings if i>=end and (stream[i][2]>=17.7 or (n=='Proficiency Bonus' and stream[i][5]==25) or any(c.key(r['fields']['name'])==c.key(n) and r['fields']['ruleset']==current for r in rules))),len(stream))
        body=c.text([f[0] for f in stream[end:stop]]).replace('\u00ad\n','')
        covered.update(range(start,stop))
        own_boxes=[b for b in boxes if b['owner']==row['pk']]
        for box in own_boxes:body+='\n'+box['name']+'\n'+box['text']
        check(row,'desc',row['fields']['desc'],body,page,'Complete bounded printed section; explicit table cells and owned sidebars')
        definitions.append(dict(model=row['model'],owner=row['pk'],page=page,name=name,text=body));matched.add(row['pk']);positions[row['pk']]=(page,stream[start][3]>=306,-stream[start][4])
        if row['model']=='api_v2.rule':check(row,'initialHeaderLevel',row['fields']['initialHeaderLevel'],{12:3,14:2,18:1}[round(size)],page,'Printed heading tier: 18/14/12 points maps to Markdown levels 1/2/3')
    # Standalone boxed rules have no main-flow heading.
    for box in boxes:
        if box['owner'] in matched:continue
        row=next(r for r in rules if r['pk']==box['owner'])
        check(row,'desc',row['fields']['desc'],box['text'],box['page'],'Complete separately bounded printed sidebar')
        definitions.append(dict(model=row['model'],owner=row['pk'],page=box['page'],name=box['name'],text=box['text']));matched.add(row['pk'])
        positions[row['pk']]=box['anchor']
        check(row,'initialHeaderLevel',row['fields']['initialHeaderLevel'],2,box['page'],'Standalone printed sidebars retain the canonical second-level presentation tier')
    for row in [*rulesets,*rules]:
        if row['pk'] not in matched:unresolved.append(dict(entry=row['pk'],reason='No independently bounded section'))
    supplemental=[]
    for name,slug in [('Actions','actions'),('Choose a Character Sheet','choose-a-character-sheet'),('Level Advancement','level-advancement')]:
        start,end,_=next(h for h in headings if h[2]==name and stream[h[0]][2]>=17.7)
        stop=next((i for i,e,n in headings if i>=end and stream[i][2]>=13.7),len(stream)) if name=='Level Advancement' else next((i for i,e,n in headings if i>=end and stream[i][2]>=17.7),len(stream))
        body=c.text([f[0] for f in stream[end:stop]])
        covered.update(range(start,stop))
        supplemental.append(dict(page=stream[start][5],record=dict(model='api_v2.ruleset',pk='srd-5.2.1_general_'+slug,fields=dict(name=name,document='srd-2024',desc=body))))
    for start,end,name in headings:
        if stream[start][2]<25:continue
        while end<len(stream) and 'SemiBold' in stream[end][1] and stream[end][2]>=25:name+=' '+stream[end][0];end+=1
        if name=='Creation':continue # continuation of the two-line Character Creation title
        stop=next((i for i,e,n in headings if i>=end and stream[i][2]>=17.7),len(stream));body=c.text([f[0] for f in stream[end:stop]])
        if body:
            supplemental.append(dict(page=stream[start][5],record=dict(model='api_v2.ruleset',pk='srd-5.2.1_general_'+re.sub('[^a-z0-9]+','-',name.lower()).strip('-')+'-overview',fields=dict(name=name+' (Overview)',document='srd-2024',desc=body))))
    start,end,name=next(h for h in headings if h[2]=='Proficiency Bonus' and stream[h[0]][5]==25)
    stop=next(i for i,e,n in headings if i>=end and stream[i][2]>=13.7);body=c.text([f[0] for f in stream[end:stop]])
    supplemental.append(dict(page=25,record=dict(model='api_v2.rule',pk='srd-5.2.1_general_multiclass-proficiency-bonus',fields=dict(name=name,document='srd-2024',desc=body,ruleset='srd-2024_multiclassing',index=4,initialHeaderLevel=2))))
    covered.update(range(start,stop))
    language_table=next(t for t in tables if t['caption']=='Standard Languages')
    sign=next(row for row in language_table['rows'] if 'Common Sign Language' in row)
    supplemental.append(dict(page=20,record=dict(model='api_v2.language',pk='srd-5.2.1_language_common-sign-language',fields=dict(name='Common Sign Language',document='srd-2024',desc='Standard Languages\n| 1d12 | Language |\n| --- | --- |\n| '+' | '.join(sign)+' |'))))
    additions={(a['record']['model'],a['record']['pk']):a['record'] for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['additions']}
    for section in supplemental:
        record=section['record'];observed=additions.get((record['model'],record['pk']),{}).get('fields')
        result=dict(entry=record['pk'],model=record['model'],field='$supplement',page=section['page'],observed=observed,expected=record['fields'],matches=observed==record['fields'])
        checks.append(result)
        if not result['matches']:failures.append(result)
    for group in rulesets:
        members=sorted([r for r in rules if r['fields']['ruleset']==group['pk']],key=lambda r:(r['fields']['index'],positions[r['pk']]))
        for i,row in enumerate(members,1):
            index=i+(1 if group['pk']=='srd-2024_multiclassing' and i>=4 else 0)
            check(row,'index',row['fields']['index'],index,next(d['page'] for d in definitions if d['owner']==row['pk']),'Canonical retained presentation order; resolve duplicate source positions by printed order and insert missing proficiency section')
    unrepresented=[dict(page=f[5],text=f[0],font=f[1],size=f[2]) for i,f in enumerate(stream) if i not in covered and not ('SemiBold' in f[1] and f[2]>=25)]
    unresolved.extend(dict(reason='Unrepresented printed fragment',**f) for f in unrepresented)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='All 11 retained general ruleset introductions, 56 playing/creation rule bodies and heading/index metadata; complete 26 tables and ten sidebars; five omitted general sections/language definitions. Full fragment coverage across printed pages 5–27; title-only chapter labels carry no omitted prose. No missing section or unparsed fragment is silently approved.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,definitions=definitions,tables=tables,sidebars=boxes,supplementalSections=supplemental)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-general-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('General rule evidence differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
