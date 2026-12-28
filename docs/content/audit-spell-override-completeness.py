"""Check all nullable casting overrides and retain every complete printed upgrade rule."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=module('pdf-parity-common');options=module('audit-spell-options');projections=module('audit-spell-projections')
MARKER='Printed upgrade rule:\n'
NONSCALAR={
 'aid':r'Hit Points increase by 5',
 'animate-objects':r'Slam damage increases by 1d4',
 'dispel-magic':r'automatically end a spell',
 'find-steed':r'stat block',
 'giant-insect':r'stat block',
 'globe-of-invulnerability':r'barrier blocks spells',
 'heal':r'healing increases by 10',
 'ice-knife':r'Cold damage increases by 1d6',
 'magic-weapon':r'bonus increases to \+2',
 'modify-memory':r'any time in the creature.s past',
 'summon-dragon':r'stat block',
}


def comparable(field,value):
    if isinstance(value,str):
        if field=='damage_roll':return re.sub(r'\s','',value).lower()
        return ' '.join(value.lower().split())
    return value


def evidence():
    definitions=options.module('audit-spell-definitions').evidence();headers=options.module('audit-spell-parity').evidence(c.ROOT/'.cache/s01/SRD_CC_v5.2.1.pdf')
    body={x['entry']:options.compact(x['printed']) for x in definitions['checks'] if x['field']=='desc'}
    upgrades={x['entry']:x['printed'] for x in definitions['checks'] if x['field']=='higher_level'}
    page={x['entry']:x['page'] for x in definitions['checks']};h={(x['entry'],x['field']):x for x in headers['checks']}
    base_report=projections.evidence();base={(x['entry'],x['field']):x['expected'] for x in base_report['checks']}
    populated=options.evidence();summaries={x['entry']:x['expected'] for x in populated['checks'] if x['field']=='desc'}
    checks=[];failures=[];unresolved=[];owners={};required_overrides=0
    for row in c.corrected_rows('SpellCastingOption.json'):
        f=row['fields'];owner=f['parent'];name=owner.removeprefix('srd-2024_');kind,level=f['type'].split('_level_');level=int(level);base_level=h[owner,'level']['expected']
        upgrade=options.compact(upgrades[owner]);duration=options.compact(h[owner,'concentration']['printed'])
        changed=[]
        for field in ['damage_roll','target_count','duration','concentration','range','shape_size']:
            expected,basis=options.projected_field(field,name,kind,level,base_level,body[owner],upgrade,duration)
            parent=h[owner,field]['expected'] if field in ['duration','concentration'] else h[owner,'range_text']['expected'] if field=='range' else base[owner,field]
            observed=f[field]
            same=expected is not None and comparable(field,expected)==comparable(field,parent)
            if expected is None:ok=observed is None;preferred=None;basis='No change to this scalar in the complete printed upgrade; conditional/non-scalar effects remain in the variant description'
            elif same and observed is None:ok=True;preferred=None;basis+='; null correctly inherits the unchanged parent value'
            else:
                ok=comparable(field,observed)==comparable(field,expected);preferred=expected
                if not same:changed.append(field);required_overrides+=1
            x=dict(model=row['model'],entry=row['pk'],owner=owner,field=field,page=page[owner],option=f['type'],observed=observed,expected=preferred,parentValue=parent,basis=basis,matches=ok)
            checks.append(x)
            if not ok:failures.append(x)
        summary=summaries.get(row['pk']);expected=(summary+'\n\n' if summary else '')+MARKER+upgrades[owner]
        x=dict(model=row['model'],entry=row['pk'],owner=owner,field='desc',page=page[owner],option=f['type'],observed=f['desc'],expected=expected,basis='Complete literal printed upgrade paragraph, with independently checked tier summary where supplied; null may not erase branch qualifications',matches=f['desc']==expected)
        checks.append(x)
        if not x['matches']:failures.append(x)
        owners.setdefault(owner,dict(owner=owner,page=page[owner],upgrade=upgrade,projectedFields=set(),options=[]))
        owners[owner]['projectedFields'].update(changed);owners[owner]['options'].append(f['type'])
    for owner,review in owners.items():
        name=owner.removeprefix('srd-2024_');review['projectedFields']=sorted(review['projectedFields']);review['nonScalar']=name in NONSCALAR
        if review['nonScalar']:assert re.search(NONSCALAR[name],review['upgrade']),name
        if not review['projectedFields'] and not review['nonScalar']:unresolved.append(dict(owner=owner,reason='Printed upgrade has no independently mapped scalar or explicitly reviewed non-scalar branch',upgrade=review['upgrade']))
    assert len(owners)==124,len(owners)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Every one of the six nullable scalar fields in all 682 options, including missing required overrides and correct inheritance; complete printed upgrade text in every option; all 124 upgrade families explicitly accounted for, including eleven non-scalar/secondary-component families. Branch, projectile and additional-damage indexing never replaces full rules or executes mechanics.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,requiredOverrides=required_overrides,upgradeFamilies=list(owners.values()))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-spell-override-completeness.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Spell override comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
