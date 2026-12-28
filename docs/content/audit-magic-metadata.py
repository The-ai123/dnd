"""Review magic-item variant bindings, rarity and physical-object projections."""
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
c=module('pdf-parity-common');m=module('audit-magic-definitions')


def evidence():
    definitions=m.evidence();rows={r['pk']:r for r in c.corrected_rows('MagicItem.json')};weapons=c.corrected_rows('Weapon.json');armors=c.corrected_rows('Armor.json')
    printed=c.pages([91,92]);weapon_groups=[f for f in printed[91] if f[0] in ['Simple Melee Weapons','Simple Ranged Weapons','Martial Melee Weapons','Martial Ranged Weapons']]
    armor_groups=[f for f in printed[92] if f[1]=='GillSans-Italic' and re.match(r'(Light|Medium|Heavy) Armor \(',f[0])]
    melee=set();medium_heavy=set()
    for row in weapons:
        anchor=next(f for f in printed[91] if f[0]==row['fields']['name'] and f[1]=='GillSans' and f[3]<130)
        group=min((f for f in weapon_groups if f[4]>anchor[4]),key=lambda f:f[4])
        if 'Melee' in group[0]:melee.add(row['pk'])
    for row in armors:
        anchor=next(f for f in printed[92] if f[0]==row['fields']['name'] and f[1]=='GillSans' and f[3]<180)
        group=min((f for f in armor_groups if f[4]>anchor[4]),key=lambda f:f[4])
        if group[0].startswith(('Medium Armor','Heavy Armor')) and row['fields']['name']!='Shield':medium_heavy.add(row['pk'])
    base_report=module('audit-weapon-parity').evidence()
    base_weights={x['entry']:x['expected'] for x in base_report['checks'] if x['field']=='weight'}
    base_items=c.corrected_rows('Item.json');weights={r['fields'].get('armor') or r['fields'].get('weapon'):base_weights[r['pk']] for r in base_items if r['pk'] in base_weights}
    checks=[];failures=[];unresolved=[];variants=[]
    annotations={(a['model'],a['key']):a for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['annotations']}
    def check(row,field,expected,d,basis):
        observed=row['fields'].get(field);ok=observed==expected
        if field=='weight' and observed is not None and expected is not None:ok=Decimal(str(observed))==Decimal(str(expected))
        result=dict(model=row['model'],entry=row['pk'],field=field,observed=observed,expected=expected,page=d['page'],basis=basis,matches=ok);checks.append(result)
        if not ok:failures.append(result)
    # Literal weight clauses refer to the item itself in its normal carried form.
    # Capacities, affected targets and transformed forms are not item weights.
    exact_weights={
      'Apparatus of the Crab':('500',r'weighing 500 pounds'),
      'Bag of Beans':('0.5',r'bag weighs half a pound'),
      'Bag of Holding':('5',r'bag weighs 5 pounds'),
      'Bead of Force':('0.0625',r'weighs an ounce'),
      'Chime of Opening':('1',r'weighs 1 pound'),
      'Decanter of Endless Water':('2',r'decanter weighs 2 pounds'),
      'Efficient Quiver':('2',r'never weighing more than 2 pounds'),
      'Folding Boat':('4',r'It weighs 4 pounds'),
      'Handy Haversack':('5',r'haversack always weighs 5 pounds'),
      'Iron Bands':('1',r'weighs 1 pound'),
      'Marvelous Pigments':('1',r'weighing 1 pound in total'),
      'Mirror of Life Trapping':('50',r'mirror weighs 50 pounds'),
      'Stone of Controlling Earth Elementals':('5',r'5-pound stone'),
    }
    for d in definitions['definitions']:
        own=[rows[k] for k in d['owners'] if k in rows]
        if not own:continue
        header=d['header'];body=re.sub(r'\s+',' ',d['text']);name=d['name'];category=own[0]['fields']['category'];allowed=None;field=None
        if category in ['armor','weapon']:
            field='armor' if category=='armor' else 'weapon';pool=armors if field=='armor' else weapons
            spec=re.match(r'\w+ \(([^)]+)\)',header)[1]
            if spec=='Any Simple or Martial':allowed={r['pk'] for r in weapons}
            elif spec=='Any Melee Weapon':allowed=melee
            elif spec=='Any Light, Medium, or Heavy':allowed={r['pk'] for r in armors if r['fields']['name']!='Shield'}
            elif spec=='Any Medium or Heavy, Except Hide Armor':allowed={pk for pk in medium_heavy if pk!='srd-2024_hide-armor'}
            elif spec=='Any Ammunition':allowed=set()
            else:
                names=re.split(r', or |, | or ',spec)
                allowed={r['pk'] for r in pool if c.key(r['fields']['name']) in {c.key(n) for n in names}}
                assert len(allowed)==len(names),(name,spec,allowed)
        for row in own:
            rn=row['fields']['name'];rarity=None
            rarity_matches=re.findall(r'\b(Very Rare|Uncommon|Common|Rare|Legendary|Artifact)\b',header)
            if len(set(rarity_matches))==1:rarity=rarity_matches[0]
            elif '+' in rn:
                bonus=re.search(r'\+(\d)',rn)[1];hit=re.search(r'(Very Rare|Uncommon|Rare|Legendary) \(\+'+bonus+r'\)',header)
                if hit:rarity=hit[1]
            elif name=='Belt of Giant Strength':
                table=next(t for t in definitions['tables'] if t['page']==213 and t['headers']==['Belt','Str.','Rarity'])
                hit=next(r for r in table['rows'] if c.key(r[0])==c.key(rn));rarity=hit[2]
            elif name in ['Feather Token','Figurine of Wondrous Power']:
                rn=rn.replace('Obsidian Stead','Obsidian Steed');check(row,'name',rn,d,'Literal printed variant name')
                variant=re.search(r'\((.*)\)',rn)[1];hit=re.search(re.escape(variant)+r' \((Very Rare|Uncommon|Rare)\)',body)
                assert hit,(name,rn);rarity=hit[1]
            elif name=='Horn of Valhalla' and rn==name:pass # The generic family has four material choices and three rarities.
            else:unresolved.append(dict(entry=row['pk'],reason='Variable rarity branch not resolved',header=header));continue
            check(row,'rarity',rarity.lower().replace(' ','-') if rarity else None,d,'Literal header/variant table; generic multi-rarity families remain unknown until a variant is selected')
            expected_base=None
            if field:
                if len(allowed)==1:expected_base=next(iter(allowed))
                elif allowed and rn!=name:
                    # Concrete rows spell out their base equipment in parentheses.
                    subtype=re.search(r'\(([^)]*)\)',rn)
                    if subtype:
                        key=c.key(subtype[1]);hits=[r['pk'] for r in (armors if field=='armor' else weapons) if key in [c.key(r['fields']['name']),c.key(r['fields']['name'].removesuffix(' Armor'))]]
                        if len(hits)==1:expected_base=hits[0]
                    if expected_base is None:
                        hits=[r for r in (armors if field=='armor' else weapons) if re.search(r'\b'+re.escape(r['fields']['name'].removesuffix(' Armor'))+r'\b',rn,re.I)]
                        if hits:expected_base=max(hits,key=lambda r:len(r['fields']['name']))['pk']
                    if expected_base is None:
                        unresolved.append(dict(entry=row['pk'],reason='Concrete base-equipment label not resolved',name=rn));continue
                if expected_base is not None:assert expected_base in allowed,(name,rn,expected_base)
                check(row,field,expected_base,d,'Printed allowed base-equipment family; generic choices are not forced to a default')
                check(row,'weapon' if field=='armor' else 'armor',None,d,'Mutually exclusive base-equipment association')
                variants.append(dict(owner=name,entry=row['pk'],allowed=sorted(allowed),selected=expected_base,page=d['page']))
                if field=='weapon' and expected_base is None and allowed:
                    expected=[dict(kind='base-weapon',values=sorted(allowed))];observed=annotations.get((row['model'],row['pk']),{}).get('choices',[])
                    result=dict(model=row['model'],entry=row['pk'],field='$base-weapon-choices',observed=observed,expected=expected,page=d['page'],basis='Every allowed printed base weapon remains an explicit choice on the generic family',matches=observed==expected);checks.append(result)
                    if not result['matches']:failures.append(result)
            weight=weights.get(expected_base)
            if name in exact_weights:
                weight,proof=exact_weights[name];assert re.search(proof,body),(name,proof)
            check(row,'weight',weight,d,'Printed carried-form weight, independently table-checked base-equipment inheritance, or unknown; capacities and transformations remain qualified in prose')
            # These fields describe the object itself, not bonuses or defenses
            # granted to a wearer. No zero-HP, zero-AC or Tiny defaults are published.
            ac=hp=size=None;immunities=resistances=vulnerabilities=None
            if name=='Apparatus of the Crab':
                assert 'AC 20; HP 200' in body and 'Large' in body and 'Immunity to Poison and Psychic damage' in body
                ac,hp,size,immunities=20,200,'large',['poison','psychic']
            elif name=='Dragon Orb':
                assert 'AC 20' in body;ac=20
            elif name=='Mirror of Life Trapping':
                assert 'AC 11, HP 10, Immunity to Poison and Psychic damage' in body and 'Vulnerability to Bludgeoning damage' in body
                ac,hp,immunities,vulnerabilities=11,10,['poison','psychic'],['bludgeoning']
            elif name in ['Rope of Climbing','Rope of Entanglement']:
                assert 'AC 20, HP 20, and Immunity to Poison and Psychic damage' in body
                ac,hp,immunities=20,20,['poison','psychic']
            for f,value in dict(armor_class=ac,hit_points=hp,size=size,damage_immunities=immunities,damage_resistances=resistances,damage_vulnerabilities=vulnerabilities,cost=None,nonmagical_attack_immunity=None,nonmagical_attack_resistance=None,armor_detail=None,hit_dice=None).items():
                if f in row['fields']:check(row,f,value,d,'Object-only printed statistics; absent values remain unknown. General resilience/valuation rules and conditional wearer or transformed-component statistics remain in the full rules, not an invented unconditional scalar.')
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='All retained valid MagicItem rarity branches, legal concrete armor/weapon bindings, normal-form weight and object statistics. Generic selections and publication-absent physical values stay null. Prices are not falsely reported as zero; advisory rarity values and base-cost/consumable rules remain separate published rules.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,variants=variants)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-magic-metadata.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Magic metadata comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
