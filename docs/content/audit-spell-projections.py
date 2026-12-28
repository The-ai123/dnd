"""Reconcile non-executable spell indexing projections with the complete printed descriptions."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
def module(name):
    s=importlib.util.spec_from_file_location(name,HERE/(name+'.py'));m=importlib.util.module_from_spec(s);s.loader.exec_module(m);return m
c=module('pdf-parity-common')
ABILITIES=['Strength','Dexterity','Constitution','Intelligence','Wisdom','Charisma']
TYPES=['Acid','Bludgeoning','Cold','Fire','Force','Lightning','Necrotic','Piercing','Poison','Psychic','Radiant','Slashing','Thunder']
NUMBERS={'one':1,'two':2,'three':3,'four':4,'five':5,'six':6,'seven':7,'eight':8,'nine':9,'ten':10,'twelve':12,'twenty':20}


def compact(text):return re.sub(r'\s+',' ',text.replace('\u00ad\n','')).strip()


def geometry(body):
    body=re.sub(r'(\d+)foot',r'\1-foot',body)
    body=re.sub(r'foot(high|wide|long|tall)',r'foot-\1',body)
    body=re.sub(r'(-foot)-(Sphere|Cube|Cone|Emanation|Cylinder|Line)',r'\1 \2',body)
    shapes=[]
    patterns=[
      (r'(\d+)-foot(?:-radius)? (Sphere|Cube|Cone|Emanation)',lambda m:(m[2].lower(),int(m[1]))),
      (r'(\d+)-foot-radius(?:,? \d+-foot[- ](?:high|tall))? (Cylinder)',lambda m:(m[2].lower(),int(m[1]))),
      (r'(\d+)-foot-(?:high|tall),? (\d+)-foot-radius (Cylinder)',lambda m:('cylinder',int(m[2]))),
      (r'(\d+)-foot-long(?:,? \d+-foot-wide)? (Line)',lambda m:('line',int(m[1]))),
      (r'(Sphere|Cylinder|Emanation) with a (\d+)-foot radius',lambda m:(m[1].lower(),int(m[2]))),
      (r'(\d+)-foot[- ]square',lambda m:('square',int(m[1]))),
      (r'Cylinder that is \d+ feet tall with a (\d+)-foot radius',lambda m:('cylinder',int(m[1]))),
      (r'Line[^.]{0,40}?(\d+) feet long',lambda m:('line',int(m[1]))),
      (r'Cube[^.]{0,80}?(?:up to |as large as )(\d+) feet (?:on a side|on each side)',lambda m:('cube',int(m[1]))),
    ]
    for pattern,convert in patterns:
        for m in re.finditer(pattern,body,re.I):shapes.append(dict(start=m.start(),kind=convert(m)[0],size=convert(m)[1],quote=m[0]))
    shapes.sort(key=lambda x:x['start']);unique=[]
    for shape in shapes:
        if (shape['kind'],shape['size']) not in {(s['kind'],s['size']) for s in unique}:unique.append(shape)
    if len(unique)==1:return unique[0]['kind'],unique[0]['size'],'feet',unique
    if len(unique)>1:return 'special',None,None,unique
    return None,None,None,[]


def primary_roll(body):
    candidates=[]
    for hit in re.finditer(r'\b(\d*d\d+)(?:\s*(?:\+|plus)\s*(\d+|your spellcasting ability modifier))?',body,re.I):
        begin=max(body.rfind('.',0,hit.start())+1,body.rfind(';',0,hit.start())+1);end=body.find('.',hit.end());end=len(body) if end<0 else end
        sentence=body[begin:end];local=body[max(begin,hit.start()-100):min(end,hit.end()+180)]
        if re.search(r'reduc(?:e|es|ed|ing)[^.]*damage[^.]*by\s*'+re.escape(hit[1]),sentence,re.I):continue
        if not re.search(r'\b(?:damage|Hit Points)\b',local,re.I):continue
        if not re.search(r'\b(?:takes?|taking|deals?|dealing|regains?|regaining|restores?|restoring|gains?|grant|grants|heals?|healing|damage)\b',sentence,re.I):continue
        dice=hit[1] if hit[1][0].isdigit() else '1'+hit[1]
        roll=dice+(' + '+hit[2] if hit[2] else '')
        keyword=re.search(r'\b(damage|Hit Points)\b',body[hit.end():min(end,hit.end()+160)],re.I)
        kind='damage' if (keyword and keyword[1].lower()=='damage') or (not keyword and re.search(r'\bdamage\b',sentence,re.I)) else 'healing'
        candidates.append(dict(roll=roll,quote=sentence.strip(),start=hit.start(),kind=kind))
    damage=[r for r in candidates if r['kind']=='damage']
    primary=damage[0] if damage else candidates[0] if candidates else None
    return (primary['roll'] if primary else ''),candidates


def target(body,range_text,shape,name,casting_time):
    # This is an index of the primary selection/origin, not an executable list
    # of every affected entity. Full area, conditional and repeat-target rules
    # remain authoritative in the description. Legacy counts can count darts,
    # beams or creation units; they are never asserted to be distinct creatures.
    sentences=re.split(r'(?<=[.!?])\s+',body);first=' '.join(sentences[:2])
    creature=r'\b(?:creatures?|Beasts?|Humanoids?|Undead|Constructs?|plants?|animals?)\b'
    obj=r'\b(?:objects?|corpses?|pile of bones|weapons?|armor|door|container|food|water|rope|chest|paper|parchment)\b'
    def classify(text):
        if re.search(r'creature or (?:an? )?object|creature,? or (?:an? )?object|creature or an? [a-z]+ object|object or (?:an? )?creature',text,re.I):return 'creature-or-object'
        if re.search(r'corpse|pile of bones',text,re.I):return 'object'
        if re.search(creature,text,re.I):return 'creature'
        if re.search(r'\b(?:a|the|that|chosen|different) points?\b|\bunoccupied space\b|\blocation\b',text,re.I):return 'point'
        if re.search(obj,text,re.I):return 'object'
        if re.search(r'\btarget\b',text,re.I):return 'target'
        return None
    if re.search(r'after hitting',casting_time,re.I):kind='creature' if re.search(r'hitting a creature',casting_time,re.I) else 'target'
    elif range_text=='Self':kind='self'
    else:kind=classify(sentences[0]) or classify(first) or ('area' if shape is not None else None)
    count=1 if kind is not None else None
    multiple=re.search(r'\b('+'|'.join(NUMBERS)+r'|\d+) (?:willing |falling |nonmagical )?(?:creatures?|Beasts?|Humanoids?|corpses?|objects?)\b',first,re.I)
    if multiple:count=NUMBERS.get(multiple[1].lower(),int(multiple[1]) if multiple[1].isdigit() else None)
    if not multiple and re.search(r'\b(?:any number|all creatures|each creature|every creature)\b',first,re.I) and kind=='creature':count=None
    if multiple and re.search(r'You and up to',first,re.I):count+=1
    known={'bane':3,'bless':3,'magic-missile':3,'scorching-ray':3,'chain-lightning':4}
    if name in known:count=known[name]
    exact={
      'arcane-eye':('point',1,r'eye within range'),
      'arcane-sword':('point',1,r'sword that hovers within range'),
      'black-tentacles':('area',1,r'20-foot square'),
      'blade-barrier':('area',1,r'wall of whirling blades'),
      'dancing-lights':('point',4,r'up to four torch-size lights'),
      'forcecage':('area',1,r'Cube-shaped prison'),
      'guards-and-wards':('area',1,r'2,500 square feet'),
      'mirage-arcane':('area',1,r'1 mile square'),
      'move-earth':('area',1,r'40 feet on a side'),
      'planar-ally':('point',1,r'otherworldly entity for aid'),
      'prestidigitation':('special',None,r'Choose the effect from the options'),
      'private-sanctum':('area',1,r'as large as 100 feet on each side'),
      'rope-trick':('object',1,r'You touch a rope'),
      'secret-chest':('object',1,r'You hide a chest'),
      'thaumaturgy':('special',None,r'one of the effects below'),
      'wall-of-ice':('area',1,r'hemispherical dome or a globe'),
      'wall-of-thorns':('area',1,r'wall of tangled brush'),
      'astral-projection':('creature',9,r'you and up to eight|You and up to eight'),
      'meteor-swarm':('point',4,r'four different points'),
      'plane-shift':('creature',9,r'You and up to eight'),
      'teleport':('creature-or-object',9,r'you and up to eight'),
      'dispel-magic':('creature-object-or-effect',1,r'creature, object, or magical effect'),
      'spiritual-weapon':('point',1,r'floating, spectral force'),
      'aid':('creature',3,r'up to three creatures'),
      'alarm':('object-or-area',1,r'door, a window, or an area'),
      'animal-messenger':('creature',1,r'Tiny Beast'),
      'animate-dead':('object',1,r'pile of bones or a corpse'),
      'animate-objects':('object',None,r'number of nonmagical objects'),
      'chain-lightning':('creature-or-object',4,r'creature or an object'),
      'chromatic-orb':('target',2,r'orb leaps to a different target'),
      'control-water':('area',1,r'water inside an area'),
      'create-food-and-water':('special',None,r'45 pounds of food'),
      'create-or-destroy-water':('object-or-area',1,r'Create Water'),
      'create-undead':('object',3,r'up to three corpses'),
      'creation':('point',1,r'object within range'),
      'druidcraft':('special',None,r'one of the following effects'),
      'elementalism':('special',None,r'one of the following effects'),
      'entangle':('area',1,r'20-foot square'),
      'enthrall':('creature',None,r'creatures of your choice'),
      'fabricate':('object',1,r'Large or smaller object'),
      'faerie-fire':('area',1,r'20-foot Cube'),
      'feather-fall':('creature',5,r'up to five falling creatures'),
      'fire-storm':('area',10,r'ten 10-foot Cubes'),
      'find-traps':('area',1,r'any trap within range'),
      'forbiddance':('area',1,r'40,000 square feet'),
      'gentle-repose':('object',1,r'corpse or other remains'),
      'illusory-script':('object',1,r'parchment, paper'),
      'magnificent-mansion':('point',1,r'entrance'),
      'mass-cure-wounds':('creature',6,r'up to six creatures'),
      'mass-suggestion':('creature',12,r'twelve or fewer creatures'),
      'minor-illusion':('special',1,r'sound or an image'),
      'nondetection':('creature-object-or-place',1,r'place or an object'),
      'plant-growth':('area',1,r'Overgrowth or the Enrichment'),
      'programmed-illusion':('point',1,r'illusion of an object'),
      'shillelagh':('object',1,r'Club or Quarterstaff'),
      'telepathic-bond':('creature',8,r'up to eight willing creatures'),
      'transport-via-plants':('object',2,r'inanimate plant'),
      'true-strike':('target',1,r'make one attack with the weapon'),
      'vampiric-touch':('creature',1,r'creature within reach'),
      'wall-of-fire':('area',1,r'wall of fire'),
      'wind-walk':('creature',11,r'You and up to ten willing creatures'),
      'word-of-recall':('creature',6,r'You and up to five willing creatures'),
      'awaken':('beast-or-plant',1,r'Beast or Plant creature'),
      'calm-emotions':('point',1,r'20-foot-radius Sphere'),
      'clone':('creature-or-flesh',1,r'cubic inch of its flesh'),
      'confusion':('point',1,r'10-foot-radius Sphere'),
      'conjure-animals':('point',1,r'unoccupied space'),
      'disintegrate':('creature-object-or-force',1,r'creation of magical force'),
      'find-familiar':('point',1,r'unoccupied space'),
      'flame-strike':('point',1,r'Cylinder centered'),
      'identify':('creature-or-object',1,r'touch a creature'),
      'legend-lore':('person-place-or-object',1,r'person, place, or object'),
      'levitate':('creature-or-object',1,r'creature or loose object'),
      'major-image':('point',1,r'spot that you can see within range'),
      'phantom-steed':('point',1,r'unoccupied space'),
      'scrying':('creature-or-place',1,r'location you have seen'),
      'sequester':('creature-or-object',1,r'object or a willing creature'),
      'silent-image':('point',1,r'spot within range'),
      'sleep':('point',1,r'5-foot-radius Sphere'),
      'telekinesis':('creature-or-object',1,r'Creature or Object'),
      'true-polymorph':('creature-or-object',1,r'Object into Creature'),
      'weird':('point',1,r'30-foot-radius Sphere'),
      'darkness':('point-or-object',1,r'object'),
      'daylight':('point-or-object',1,r'object'),
    }
    if name in exact:
        kind,count,proof=exact[name];assert re.search(proof,body,re.I),(name,proof)
    return kind,count,first


def evidence():
    desc=module('audit-spell-definitions').evidence();headers=module('audit-spell-parity').evidence(c.ROOT/'.cache/s01/SRD_CC_v5.2.1.pdf')
    bodies={x['entry']:compact(x['printed']) for x in desc['checks'] if x['field']=='desc'};ranges={x['entry']:x['expected'] for x in headers['checks'] if x['field']=='range_text'}
    casting={x['entry']:x['expected'] for x in headers['checks'] if x['field']=='casting_time'}
    pages={x['entry']:x['page'] for x in desc['checks']};checks=[];failures=[];unresolved=[];profiles=[]
    for row in c.corrected_rows('Spell.json'):
        key=row['pk'];name=key.removeprefix('srd-2024_');body=bodies[key]
        saves=list(dict.fromkeys(m.lower() for m in re.findall(r'\b('+'|'.join(ABILITIES)+r') saving throw\b',body,re.I)))
        save=saves[0] if len(saves)==1 else None if saves else ''
        attack=bool(re.search(r'\bmak(?:e|es|ing) (?:a |an |one |two |three |four )?(?:Melee |Ranged )?spell attack\b',body,re.I))
        if name=='true-strike':assert 'make one attack with the weapon' in body;attack=True
        roll,rolls=primary_roll(body)
        if name=='shillelagh':
            assert 'damage die becomes a d8' in body;roll='1d8'
        damage=[]
        for hit in re.finditer(r'\b(?:take|takes|taking|deal|deals|dealing)\b([^.;]{0,240}?)\bdamage\b',body,re.I):
            damage.extend(t.lower() for t in re.findall(r'\b('+'|'.join(TYPES)+r')\b',hit[1],re.I))
        for hit in re.finditer(r'\b(?:\d+d\d+(?: \+ \d+)?|\d+) ('+'|'.join(TYPES)+r') damage',body,re.I):damage.append(hit[1].lower())
        damage=sorted(set(damage))
        choices={
          'alter-self':(['bludgeoning','piercing','slashing'],r'Unarmed Strike'),
          'chromatic-orb':(['acid','cold','fire','lightning','poison','thunder'],r'Choose Acid'),
          'conjure-elemental':(['cold','fire','lightning','thunder'],r'determines its damage type'),
          'conjure-minor-elementals':(['acid','cold','fire','lightning'],r'This damage is Acid'),
          'dragons-breath':(['acid','cold','fire','lightning','poison'],r'choose Acid'),
          'sorcerous-burst':(['acid','cold','fire','lightning','poison','psychic','thunder'],r'damage of a type you choose'),
        }
        if name in choices:
            damage,proof=choices[name];assert re.search(proof,body,re.I),name
            assert all(re.search(r'\b'+t+r'\b',body,re.I) for t in damage),name
        if name=='true-strike':assert 'Radiant damage' in body;damage=['radiant']
        if name=='shillelagh':assert 'Force damage' in body;damage=['force']
        shape,size,unit,shapes=geometry(body)
        special_shapes={
          'black-tentacles':('square',20,r'20-foot square'),
          'mirage-arcane':('square',5280,r'1 mile square'),
          'move-earth':('square',40,r'40 feet on a side'),
          'private-sanctum':('cube',100,r'as large as 100 feet on each side'),
          'forcecage':('special',None,r'cage or a solid box'),
          'guards-and-wards':('special',None,r'one 50-foot square'),
          'blade-barrier':('special',None,r'wall of whirling blades'),
          'wall-of-ice':('special',None,r'hemispherical dome or a globe'),
          'wall-of-thorns':('special',None,r'wall of tangled brush'),
          'plant-growth':('special',None,r'Overgrowth or the Enrichment'),
          'web':('cube',20,r'webs fill a 20-foot Cube'),
          'earthquake':('circle',100,r'100-foot-radius circle'),
          'teleportation-circle':('circle',5,r'5-foot-radius circle'),
          'wall-of-fire':('special',None,r'wall of fire'),
        }
        if name in special_shapes:
            shape,size,proof=special_shapes[name];assert re.search(proof,body),(name,proof);unit='feet' if size is not None else None
            if not shapes:shapes=[dict(kind=shape,size=size,quote=re.search(proof,body)[0],start=re.search(proof,body).start())]
        if shape is None and re.search(r'\b(?:Sphere|Cube|Cone|Cylinder|Emanation|Line)\b',body):unresolved.append(dict(entry=key,reason='Explicit geometry requires a bounded projection or branch mapping'))
        kind,count,quote=target(body,ranges[key],shape,name,casting[key])
        if kind is None:unresolved.append(dict(entry=key,reason='Primary target/origin classification needs an explicit printed-clause mapping',quote=quote))
        profile=dict(entry=key,page=pages[key],targetQuote=quote,savingThrows=saves,attackRoll=attack,primaryRoll=roll,rollClauses=rolls,damageTypes=damage,shapes=shapes,targetType=kind,targetCount=count)
        profiles.append(profile)
        expected=dict(target_type=kind,target_count=count,saving_throw_ability=save,attack_roll=attack,damage_roll=roll,damage_types=damage,shape_type=shape,shape_size=size,shape_size_unit=unit)
        for field,value in expected.items():
            observed=row['fields'][field];ok=observed==value
            if field=='damage_roll' and isinstance(observed,str):ok=re.sub(r'\s','',observed).lower()==re.sub(r'\s','',value).lower()
            if field=='damage_types':ok=sorted(observed)==value
            x=dict(model=row['model'],entry=key,field=field,observed=observed,expected=value,page=pages[key],basis='Complete printed spell description; primary selection/origin and roll index, with alternative saves/shapes and all conditions retained in full prose',matches=ok);checks.append(x)
            if not ok:failures.append(x)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Every base spell target/origin index, legacy selection/projectile count, named saving-throw projection, attack-roll requirement, primary dice index, dealt-damage types and published standard geometry. These projections do not execute mechanics or replace full conditional/alternative target/effect rules.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,profiles=profiles)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-spell-projections.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Spell projection comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
