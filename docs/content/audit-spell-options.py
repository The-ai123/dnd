"""Independently derive populated casting-option numeric/duration projections from printed spells.

This checks stored projections, not executable mechanics. Null option fields inherit
the parent; missing overrides, targeting semantics and authored summaries remain an
explicit separate review scope.
"""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    spec=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));result=importlib.util.module_from_spec(spec);spec.loader.exec_module(result);return result
c=module('pdf-parity-common');projections=module('audit-spell-projections')


def compact(value):return ' '.join(value.replace('\u00ad\n','').split())


def projected_field(field,name,mode,level,base,body,upgrade,duration):
    delta=level-base
    expected=None;basis=None
    if field=='damage_roll':
        if mode=='player':
            m=re.search(r'\b'+str(level)+r'\s*\(((?:\d+)?d\d+)\)',upgrade)
            if m:
                expected=m[1] if not m[1].startswith('d') else '1'+m[1];basis='Explicit printed cantrip-level dice'
        else:
            increment=re.search(r'increases? by (\d+)d(\d+)',upgrade)
            primary,_=projections.primary_roll(body)
            initial=re.fullmatch(r'(\d+)d(\d+)(?:\s*\+\s*(.*))?',primary)
            if increment and initial and increment[2]==initial[2]:
                expected=str(int(initial[1])+delta*int(increment[1]))+'d'+initial[2]
                if initial[3] and initial[3].strip():expected+=' + '+initial[3]
                basis='Printed primary dice plus per-slot increment; retain every printed constant or spellcasting modifier'
            if name=='false-life' and '5 additional Temporary Hit Points' in upgrade:
                assert '2d4 + 4' in body or '2d4 plus 4' in body
                expected=f'2d4 + {4+5*delta}';basis='Printed temporary-HP roll plus five additional points per higher slot'
    elif field=='target_count':
        if mode=='player' and name=='eldritch-blast' and re.search(r'two beams at level 5, three beams at level 11, and four beams at level 17',upgrade):
            expected={5:2,11:3,17:4}[level];basis='Beam count, not an exact number of distinct creatures'
        elif name=='etherealness' and 'up to three willing creatures (including yourself) for each spell slot level above 7' in upgrade:
            expected=3*delta;basis='Maximum willing creatures including caster'
        elif name=='animate-dead' and 'two additional Undead creatures for each spell slot level above 3' in upgrade and body.startswith('Choose a pile of bones or a corpse'):
            expected=1+2*delta;basis='Creation branch only; reassert-control capacity is a separate branch'
        elif name=='chromatic-orb' and 'maximum number of times equal to the level of the slot expended' in upgrade:
            expected=level+1;basis='Conditional maximum distinct targets: initial target plus at most one leap per slot level; every leap still requires the printed repeated-dice trigger'
        elif name=='create-undead' and all(value in upgrade for value in ['four Ghouls','five Ghouls','six Ghouls']):
            expected={7:4,8:5,9:6}[level];basis='Ghoul creation/control branch; alternative Ghast/Wight/Mummy capacities remain in the full printed rule'
        else:
            initial=1;increment=1
            if name in ['bane','bless']:
                if re.search(r'up to three creatures',body,re.I):initial=3
                else:initial=None
            elif name=='chain-lightning':
                initial=4 if 'Three bolts then leap' in body else None
            elif name=='magic-missile':initial=3 if 'three glowing darts' in body else None
            elif name=='scorching-ray':initial=3 if 'three fiery rays' in body else None
            elif not re.search(r'(?:target|affect) one additional (?:creature|Beast|Humanoid)',upgrade):initial=None
            if initial is not None:
                expected=initial+delta*increment;basis='Printed maximum target/projectile count plus one per higher slot; mode semantics remain explicit in parent prose'
    elif field=='shape_size':
        rules={'confusion':(10,5,r"Sphere.s radius increases by 5 feet"),'create-or-destroy-water':(30,5,r'Cube increases by 5 feet'),'creation':(5,5,r'Cube increases by 5 feet'),'fog-cloud':(20,20,r'radius increases by 20 feet'),'private-sanctum':(100,100,r'size of the Cube by 100 feet')}
        if name in rules:
            initial,increment,grammar=rules[name]
            base_present=bool(re.search(r'\b'+str(initial)+r'-foot(?:-radius)? (?:Cube|Sphere)',body))
            if name=='private-sanctum':base_present='as large as 100 feet on each side' in body
            if re.search(grammar,upgrade) and base_present:expected=initial+increment*delta;basis='Printed base shape dimension plus explicit per-slot increment'
    elif field=='range' and name=='spare-the-dying' and 'range doubles' in upgrade:
        m=re.search(r'\b'+str(level)+r'\s*\((\d+ feet)\)',upgrade)
        if m:expected=m[1];basis='Explicit printed cantrip-level range'
    elif field=='duration':
        if name=='animal-messenger' and '48 hours for each spell slot level above 2' in upgrade and duration=='24 hours':expected=str(24+48*delta)+' hours'
        elif name=='magic-circle' and '1 hour for each spell slot level above 3' in upgrade:expected=str(1+delta)+' hours'
        elif name=='bestow-curse' and '8 hours' in upgrade and '24 hours' in upgrade and 'until dispelled' in upgrade:expected={4:'10 minutes',5:'8 hours',6:'8 hours',7:'24 hours',8:'24 hours',9:'until dispelled'}[level]
        elif name in ['dominate-beast','dominate-person'] and all(x in upgrade for x in ['10 minutes','1 hour','8 hours']):
            first=5 if name=='dominate-beast' else 6;expected='10 minutes' if level==first else ('1 hour' if level==first+1 else '8 hours')
        elif name=='dominate-monster' and 'level 9 spell slot (up to 8 hours)' in upgrade:expected='8 hours'
        elif name=='hex' and all(x in upgrade for x in ['4 hours','8 hours','24 hours']):expected='4 hours' if level==2 else ('8 hours' if level<5 else '24 hours')
        elif name=='hunters-mark' and '8 hours' in upgrade and '24 hours' in upgrade:expected='8 hours' if level<5 else '24 hours'
        elif name=='major-image' and 'until dispelled, without requiring Concentration' in upgrade:expected='until dispelled'
        elif name=='geas' and 'duration is 365 days' in upgrade and 'one of the spells mentioned above' in upgrade:
            expected='365 days' if level<9 else 'until ended by Remove Curse, Greater Restoration, or Wish'
        elif name in ['mass-suggestion','planar-binding']:
            # Parse each published tier, including the literal 366-day tier.
            m=re.search(r'\b'+str(level)+r'\s*\((\d+ days)\)',upgrade)
            if m:expected=m[1]
        if expected is not None:basis='Explicit printed duration tier or linear duration increment'
    elif field=='concentration':
        if name=='bestow-curse' and "doesn’t require Concentration" in upgrade:expected=level<5
        elif name=='major-image' and 'without requiring Concentration' in upgrade:expected=False
        elif 'Your Concentration can last longer' in upgrade:expected=True
        if expected is not None:basis='Explicit printed concentration rule for selected tier'
    return expected,basis


def evidence():
    definitions=module('audit-spell-definitions').evidence()
    headers=module('audit-spell-parity').evidence(c.ROOT/'.cache/s01/SRD_CC_v5.2.1.pdf')
    levels={x['entry']:x['expected'] for x in headers['checks'] if x['field']=='level'}
    durations={x['entry']:compact(x['printed']) for x in headers['checks'] if x['field']=='concentration'}
    pages={x['entry']:x['page'] for x in definitions['checks']}
    printed={(x['entry'],x['field']):compact(x['printed']) for x in definitions['checks']}
    checks=[];failures=[];unresolved=[];unreviewed=[]
    options=c.corrected_rows('SpellCastingOption.json')
    for owner,upgrade in [(owner,text) for (owner,field),text in printed.items() if field=='higher_level' and text]:
        base=levels[owner];first={'srd-2024_geas':7,'srd-2024_hunters-mark':3}.get(owner,base+1)
        if owner=='srd-2024_geas':assert 'level 7 or 8 spell slot' in upgrade
        if owner=='srd-2024_hunters-mark':assert 'level 3–4' in upgrade or 'level 3-4' in upgrade
        expected=[('player' if base==0 else 'slot')+'_level_'+str(level) for level in ([5,11,17] if base==0 else range(first,10))]
        observed=[r['fields']['type'] for r in options if r['fields']['parent']==owner]
        result=dict(entry=owner,field='$option-inventory',page=pages[owner],observed=sorted(observed),expected=sorted(expected),matches=sorted(observed)==sorted(expected))
        checks.append(result)
        if not result['matches']:failures.append(result)
    for row in options:
        fields=row['fields'];owner=fields['parent'];base=levels[owner];body=printed[owner,'desc'];upgrade=printed[owner,'higher_level'];name=owner.removeprefix('srd-2024_')
        kind=fields['type'];match=re.fullmatch(r'(slot|player)_level_(\d+)',kind)
        if not match:
            unresolved.append(dict(entry=row['pk'],reason='Unknown option discriminator',observed=kind));continue
        mode=match[1];level=int(match[2]);delta=level-base
        def check(field,expected,basis):
            observed=fields[field];ok=observed==expected
            if field=='damage_roll':ok=re.sub(r'\s','',observed)==re.sub(r'\s','',expected)
            if field=='desc':
                observed=observed.split('\n\nPrinted upgrade rule:\n')[0]
                ok=c.tokens(observed)==c.tokens(expected)
            result=dict(entry=row['pk'],model=row['model'],owner=owner,field=field,option=kind,page=pages[owner],observed=observed,expected=expected,basis=basis,printedUpgrade=upgrade,matches=ok)
            checks.append(result)
            if not ok:failures.append(result)
        valid=(level in [5,11,17] and base==0) if mode=='player' else (base<level<=9)
        entry=dict(entry=row['pk'],owner=owner,field='$level',observed=level,baseLevel=base,page=pages[owner],matches=valid)
        checks.append(entry)
        if not valid:failures.append(entry)
        for field in ['damage_roll','target_count','duration','concentration','range','shape_size']:
            if fields[field] is None:continue
            expected,basis=projected_field(field,name,mode,level,base,body,upgrade,durations[owner])
            if expected is None:
                unresolved.append(dict(entry=row['pk'],owner=owner,field=field,page=pages[owner],reason='No independently matched grammar for populated projection',printedUpgrade=upgrade))
            else:check(field,expected,basis)
        if fields['desc'] is not None and not fields['desc'].startswith('Printed upgrade rule:\n'):
            summary=None
            if name=='aid' and "Hit Points increase by 5 for each spell slot level above 2" in upgrade:
                summary=f"Each target gains {5*delta} additional Hit Points above the base casting, for a total increase of {5+5*delta} to current and maximum Hit Points."
            elif name=='animate-dead' and 'two additional Undead creatures' in upgrade:summary=f'You animate or reassert control over {2*delta} additional Undead creatures.'
            elif name=='animate-objects' and all(x in upgrade for x in ['1d4','1d6','1d12']):summary=f"The creature's Slam damage increases by {delta}d4 (Medium or smaller), {delta}d6 (Large), or {delta}d12 (Huge)."
            elif name=='arcane-hand' and 'Clenched Fist increases by 2d8' in upgrade and 'Grasping Hand increases by 2d6' in upgrade:summary=f'The damage of the Clenched Fist increases by {2*delta}d8 and the damage of the Grasping Hand increases by {2*delta}d6.'
            elif name=='bestow-curse' and level==4 and '10 minutes' in upgrade:summary='You can maintain Concentration for up to 10 minutes.'
            elif name=='conjure-celestial' and 'healing and damage increase by 1d12' in upgrade:summary=f'Healing and damage increase by {delta}d12.'
            elif name=='create-or-destroy-water' and '10 additional gallons' in upgrade and 'Cube increases by 5 feet' in upgrade:summary=f'create or destroy {10+10*delta} gallons of water, or affect {30+5*delta}-foot cube'
            elif name=='create-undead' and all(x in upgrade for x in ['four Ghouls','five Ghouls','two Mummies']):summary={7:'animate or reassert control over four Ghouls',8:'animate or reassert control over five Ghouls or two Ghasts or Wights',9:'animate or reassert control over six Ghouls, three Ghasts or Wights, or two Mummies'}[level]
            elif name=='dispel-magic' and 'equal to or less than the level of the spell slot you use' in upgrade:summary=f'automatically dispels spells of {level}th level or lower'
            elif name=='false-life' and '5 additional Temporary Hit Points' in upgrade:summary=f'grants {5*delta} additional temporary hit points'
            elif name in ['find-steed','giant-insect','summon-dragon'] and "Use the spell slot’s level" in upgrade:summary=f'summoned creature uses level {level} stat block'
            elif name=='freezing-sphere' and 'damage increases by 1d6' in upgrade:summary=f'The damage increases by {delta}d6.'
            elif name=='geas' and level==9 and 'one of the spells mentioned above' in upgrade:summary='The spell lasts until it is ended by one of the spells mentioned above.'
            elif name=='globe-of-invulnerability' and 'blocks spells of 1 level higher' in upgrade:summary=f'blocks spells of {level-1}th level or lower'
            elif name=='glyph-of-warding' and 'explosive rune increases by 1d8' in upgrade and 'same level as the spell slot' in upgrade:summary=f'Explosive rune deals {5+delta}d8 damage. Spell glyph can store up to level {level} spell.'
            elif name=='heal' and 'healing increases by 10' in upgrade and 'restoring 70 Hit Points' in body:summary=f'The target regains {70+10*delta} Hit Points.'
            elif name=='ice-knife' and 'Cold damage increases by 1d6' in upgrade:summary=f'The target and each creature within 5 feet of it must succeed on a Dexterity saving throw or take {2+delta}d6 Cold damage.'
            elif name=='magic-weapon' and '+2' in upgrade and '+3' in upgrade:summary=f'The bonus increases to +{2 if level<6 else 3}.'
            elif name=='modify-memory' and '365 days ago' in upgrade:summary={6:'can alter memories from up to 7 days ago',7:'can alter memories from up to 30 days ago',8:'can alter memories from up to 365 days ago',9:"can alter memories from any time in the creature's past"}[level]
            elif name=='private-sanctum' and 'Cube by 100 feet' in upgrade:summary=f'Cube can be up to {100+100*delta} feet on a side.'
            elif name=='wall-of-ice' and 'frigid air increases by 1d6' in upgrade:summary=f'The damage from passing through the sheet of frigid air increases by {delta}d6.'
            if summary is None:unresolved.append(dict(entry=row['pk'],owner=owner,field='desc',page=pages[owner],reason='No matched independent summary grammar',printedUpgrade=upgrade))
            else:check('desc',summary,'Explicitly applied printed upgrade clause; full conditions remain in parent definition')
    base_rows={r['pk']:r for r in c.corrected_rows('Spell.json')}
    for name,grammar,expected in [('bane',r'Up to three creatures',3),('bless',r'up to three creatures',3),('magic-missile',r'three glowing darts',3),('scorching-ray',r'three fiery rays',3),('chain-lightning',r'Three bolts then leap',4)]:
        owner='srd-2024_'+name;assert re.search(grammar,printed[owner,'desc'])
        observed=base_rows[owner]['fields']['target_count']
        result=dict(entry=owner,model='api_v2.spell',owner=owner,field='target_count',page=pages[owner],observed=observed,expected=expected,printed=printed[owner,'desc'],basis='Printed base maximum creature/projectile count; not necessarily distinct creatures',matches=observed==expected)
        checks.append(result)
        if not result['matches']:failures.append(result)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Exact option inventory for all 124 printed upgrade sections, 682 option-level bounds, every populated dice/count/shape/range/duration/concentration projection and authored summary, and five printed base target/projectile counts. Primary dice and branch-limited/projectile counts are identified explicitly. Does not certify complete target semantics or null-override completeness.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,unreviewed=unreviewed)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-spell-options.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Casting-option comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']),unreviewed=len(r['unreviewed']))))
