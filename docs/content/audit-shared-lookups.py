"""Compare authoritative 2024 lookup descriptions and shared identity projections to the PDF."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re
from decimal import Decimal

HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=module('pdf-parity-common');general=module('audit-general-definitions');enclosing=module('audit-enclosing-rules')


def core(filename):
    rows=c.read(c.ROOT/f'data/upstream/open5e/{c.COMMIT}/data/v2/open5e/core/{filename}.json');register=c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')
    patches={(p['model'],p['key'],p['field']):p['value'] for p in register['corrections']}
    for row in rows:row['fields']={f:patches.get((row['model'],row['pk'],f),v) for f,v in row['fields'].items()}
    return rows


def evidence():
    gen=general.evidence();groups=enclosing.published();checks=[];failures=[];unresolved=[]
    def check(row,field,expected,page,basis):
        observed=row['fields'].get(field);ok=c.tokens(observed)==c.tokens(expected) if isinstance(observed,str) and isinstance(expected,str) else observed==expected
        x=dict(model=row['model'],entry=row['pk'],field=field,observed=observed,expected=expected,page=page,basis=basis,matches=ok);checks.append(x)
        if not ok:failures.append(x)
    ability_names={r['pk']:r['fields']['name'] for r in core('Ability')};by_name={c.key(n):pk for pk,n in ability_names.items()}
    table=next(t for t in gen['tables'] if t['caption']=='Ability Descriptions');ability_desc={c.key(n):text for n,text in table['rows']}
    for row in c.corrected_rows('AbilityDescription.json'):check(row,'desc',ability_desc[c.key(ability_names[row['fields']['describes']])],5,'Literal Ability Descriptions table')
    for row in core('Ability'):check(row,'short_desc',ability_desc[c.key(row['fields']['name'])],5,'Authoritative 2024 ability summary replaces shared older-edition prose')
    table=next(t for t in gen['tables'] if t['caption']=='Skills');skills={c.key(n):(a,text) for n,a,text in table['rows']}
    skill_names={r['pk']:r['fields']['name'] for r in core('Skill')}
    for row in c.corrected_rows('SkillDescription.json'):check(row,'desc',skills[c.key(skill_names[row['fields']['describes']])][1],9,'Complete printed skill example-use cell')
    for row in core('Skill'):check(row,'ability',by_name[c.key(skills[c.key(row['fields']['name'])][0])],9,'Printed default skill ability; situational alternatives remain in general rules')
    alignment=next(d['text'] for d in gen['definitions'] if d['name']=='Step 4: Alignment')
    pattern=r'(?m)^(.+?) \((?:LG|NG|CG|LN|N|CN|LE|NE|CE)\)\.';labels=list(re.finditer(pattern,alignment))
    alignment_desc={}
    for i,hit in enumerate(labels):
        stop=labels[i+1].start() if i+1<len(labels) else alignment.index('Unaligned Creatures')
        alignment_desc[c.key(hit[1])]=alignment[hit.end():stop].strip()
    assert len(alignment_desc)==9
    for row in c.corrected_rows('AlignmentDescription.json'):check(row,'desc',alignment_desc[c.key(row['fields']['describes'].replace('-',' '))],21,'Complete independently bounded alignment paragraph')
    glossary=groups['glossary'][2];headings=c.headings(glossary,12)
    for row in c.corrected_rows('ConditionDescription.json'):
        name=row['fields']['describes'].title()+' [Condition]';start,end,_=next(h for h in headings if c.key(h[2])==c.key(name));stop=next((s for s,e,n in headings if s>=end),len(glossary))
        text=c.text([f[0] for f in glossary[end:stop]]);check(row,'desc',text,glossary[start][5],'Complete condition definition, excluding adjacent glossary entries')
    type_stream=[f for fs in c.pages([254]).values() for f in c.ordered(fs)];start=next(i for i,f in enumerate(type_stream) if f[0]=='Creature Type' and f[2]==14)
    end=next(i for i in range(start+1,len(type_stream)) if type_stream[i][0]=='Descriptive Tags' and type_stream[i][2]==12)
    parts=type_stream[start:end];types=core('CreatureType');plural={r['pk']:r['fields']['name']+('es' if r['fields']['name']=='Monstrosity' else 's') for r in types};plural['monstrosity']='Monstrosities';plural['undead']='Undead';plural['fey']='Fey'
    anchors=[]
    for pk,name in plural.items():
        hits=[i for i,f in enumerate(parts) if f[0]==name]
        assert len(hits)==1,(name,hits);anchors.append((hits[0],pk))
    anchors.sort();type_desc={}
    for i,(begin,pk) in enumerate(anchors):
        stop=anchors[i+1][0] if i+1<len(anchors) else len(parts);type_desc[pk]=c.text([f[0] for f in parts[begin:stop]])
    for row in c.corrected_rows('CreatureTypeDescription.json'):check(row,'desc',type_desc[row['fields']['describes']],254,'Complete printed creature-type paragraph')
    damage={c.key(n):value for table in groups['glossary'][3] if table['caption']=='Damage Types' for n,value in table['rows']}
    assert len(damage)==13
    for row in c.corrected_rows('DamageTypeDescription.json'):check(row,'desc',damage[c.key(row['fields']['describes'])],180,'Literal damage-type example cell')
    school_table=next(t for t in groups['equipment'][3] if t['title']=='Schools of Magic');school_desc={c.key(n):text for n,text in school_table['rows']}
    for row in core('SpellSchool'):check(row,'desc',school_desc[c.key(row['fields']['name'])],105,'Printed 2024 school typical-effects summary; older shared prose remains only in original source fields')
    size_table=next(t for t in gen['tables'] if t['caption']=='Creature Size and Space');size_cells={c.key(r[0]):r for r in size_table['rows']}
    dice_table=next(t for t in groups['monsters'][3] if t['caption']=='Hit Dice by Size');dice={c.key(r[0]):r[1] for r in dice_table['rows']}
    rank={'tiny':1,'small':2,'medium':3,'large':4,'huge':5,'gargantuan':6}
    for row in core('Size'):
        cell=size_cells[c.key(row['fields']['name'])][1];m=re.fullmatch(r'(\d+)(½)? by (\d+)(½)? feet',cell);assert m and m[1]==m[3] and m[2]==m[4],cell
        diameter=float(Decimal(m[1])+(Decimal('.5') if m[2] else 0))
        check(row,'space_diameter',diameter,14,'Literal square combat-space dimensions; body dimensions are not inferred')
        check(row,'suggested_hit_dice',dice[c.key(row['fields']['name'])],255,'Printed Hit Dice by Size column')
        check(row,'rank',rank[row['pk']],14,'Printed Tiny through Gargantuan ordering')
        check(row,'distance_unit',None,14,'Core size rows inherit their owning document feet unit')
    languages=core('Language');standard=next(t for t in gen['tables'] if t['caption']=='Standard Languages');rare=next(t for t in gen['tables'] if t['caption']=='Rare Languages')
    standard_names={c.key(r[1]):r for r in standard['rows']};rare_names={c.key(r[0].removesuffix('*')):r for r in rare['rows']}
    for row in languages:
        name=row['fields']['name'];key=c.key(name);is_rare=key in rare_names;assert key in standard_names or is_rare,name
        values=rare_names[key] if is_rare else standard_names[key];header=rare['headers'] if is_rare else standard['headers']
        text=('Rare Languages' if is_rare else 'Standard Languages')+'\n'+enclosing.equipment.markdown(header,[values])
        if key=='primordial':
            footnote=[f[0] for f in c.ordered(c.pages([20])[20]) if f[2]==8 and f[3]>=306]
            assert footnote[0].startswith('*Primordial includes')
            text+='\n'+c.text(footnote)
        check(row,'desc',text,20,'Literal current-edition language classification; unsupported older typical-speaker descriptions are retained only in source fields')
        check(row,'is_exotic',is_rare,20,'Rare versus Standard language list mapped to the legacy classification flag')
        check(row,'script_language',None,20,'No script assignment is published in these language lists')
        secret=True if name=='Druidic' else None
        if secret:
            druid=next(r for r in c.corrected_rows('ClassFeature.json') if r['pk']=='srd-2024_druid_druidic');assert 'secret language of Druids' in druid['fields']['desc']
        check(row,'is_secret',secret,41 if secret else 20,'Druidic is explicitly secret; no unsupported secrecy boolean is inferred for other languages')
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='All 75 authoritative 2024 ability/alignment/condition/creature-type/damage-type/skill descriptions; shared ability summaries, skill abilities, school summaries, size spaces/hit dice/order/unit inheritance and language classifications/descriptions/script/secrecy fields.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-shared-lookups.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Shared lookup comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
