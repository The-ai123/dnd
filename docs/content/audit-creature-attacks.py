"""Compare structured creature attack projections with independently matched printed actions."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)


def evidence():
    definitions=c.read(HERE/'s03-creature-definitions.json');actions={r['pk']:r for r in c.corrected_rows('CreatureAction.json')}
    assert definitions['correctionFileSha256']==hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),'Stale parent prose evidence'
    documents={r['pk']:r for r in c.corrected_rows('Document.json')};creatures={r['pk']:r for r in c.corrected_rows('Creature.json')}
    printed={r['entry']:r['printed'] for r in definitions['checks'] if r['model']=='api_v2.creatureaction'}
    checks=[];failures=[];unresolved=[]
    target_stream=[f for parts in c.pages([14,15]).values() for f in c.ordered(parts)]
    start,end,_=next(h for h in c.headings(target_stream,14) if h[2]=='Making an Attack')
    stop=next(i for i in range(end,len(target_stream)) if 'GillSans-SemiBold' in target_stream[i][1] and target_stream[i][2]>=13.7)
    # The boxed Unseen Attackers sidebar floats inside this range but uses
    # GillSans, while the complete main rule (including numbered steps) is Cambria.
    target_rule=c.text([f[0] for f in target_stream[end:stop] if 'Cambria' in f[1]])
    source_rule=next(r for r in c.corrected_rows('Rule.json') if r['pk']=='srd-2024_combat_making-an-attack')
    receipt=dict(entry=source_rule['pk'],model=source_rule['model'],field='desc',page=14,printed=target_rule,observed=source_rule['fields']['desc'],expected=target_rule,matches=c.tokens(target_rule)==c.tokens(source_rule['fields']['desc']))
    checks.append(receipt)
    if not receipt['matches']:failures.append(receipt)
    assert 'a creature, an object, or a location' in ' '.join(target_rule.split())
    for row in c.corrected_rows('CreatureActionAttack.json'):
        fields=row['fields'];parent=actions[fields['parent']];text=printed.get(parent['pk'])
        if text is None:
            unresolved.append(dict(entry=row['pk'],reason='No independent parent action text'));continue
        text=' '.join(text.split()).replace('−','-').replace('–','-')
        def check(field,expected):
            record=dict(entry=row['pk'],model=row['model'],field=field,observed=fields[field],expected=expected,parent=parent['pk'],printed=text,
              page=next(r['page'] for r in definitions['checks'] if r['entry']==parent['pk']))
            checks.append(record)
            if fields[field]!=expected:failures.append(record)
        hit=re.search(r'Attack Roll:\s*([+-]\d+)',text)
        prefix=text.split('Hit:',1)[0]
        kind=re.search(r'\b(Weapon|Spell) Attack Roll:',prefix)
        check('attack_type',kind[1].upper() if kind else None)
        # The default attack-target rule admits creatures, objects and locations.
        # These 390 printed roll headers have no creature-only target clause.
        # Conditional Hit effects remain in the full action; false is not a claim
        # that every effect works on every kind of target.
        assert not re.search(r'\b(?:creature|target)\b',prefix,re.I),prefix
        check('target_creature_only',False)
        owner=creatures[parent['fields']['parent']];document=documents[owner['fields']['document']]
        effective=fields['distance_unit'] or document['fields']['distance_unit']
        receipt=dict(entry=row['pk'],model=row['model'],field='$effective_distance_unit',observed=effective,expected='feet',parent=parent['pk'],printed=prefix,page=next(r['page'] for r in definitions['checks'] if r['entry']==parent['pk']))
        checks.append(receipt)
        if effective!='feet':failures.append(receipt)
        if hit:check('to_hit_mod',int(hit[1]))
        else:unresolved.append(dict(entry=row['pk'],field='to_hit_mod',reason='Attack roll modifier not uniquely parsed',printed=text))
        formula=re.search(r'Hit:\s*\d+\s*\(\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*\)\s+(\w+)\s+damage',text)
        if formula:
            check('damage_die_count',int(formula[1]));check('damage_die_type','D'+formula[2]);check('damage_bonus',int((formula[3] or '+')+(formula[4] or '0')));check('damage_type',formula[5].lower())
            extra=re.match(r'\s*plus\s+\d+\s*\(\s*(\d+)d(\d+)\s*(?:([+-])\s*(\d+))?\s*\)\s+(\w+)\s+damage',text[formula.end():])
            for field,expected in [('extra_damage_die_count',int(extra[1]) if extra else None),('extra_damage_die_type','D'+extra[2] if extra else None),('extra_damage_bonus',int((extra[3] or '+')+(extra[4] or '0')) if extra else None),('extra_damage_type',extra[5].lower() if extra else None)]:check(field,expected)
        else:
            fixed=re.search(r'Hit:\s*(\d+)\s+(\w+)\s+damage',text)
            if fixed:
                check('damage_die_count',0);check('damage_die_type',None);check('damage_bonus',int(fixed[1]));check('damage_type',fixed[2].lower())
                for field in ['extra_damage_die_count','extra_damage_die_type','extra_damage_bonus','extra_damage_type']:check(field,None)
            else:unresolved.append(dict(entry=row['pk'],field='$damage',reason='Hit damage formula not parsed',printed=text))
        reach=re.search(r'\breach (\d+) ft',text)
        reach_expected=int(reach[1]) if reach else None
        # Melee-only reach is independent of a thrown/ranged mode on the same printed action.
        check('reach',reach_expected)
        ranged=re.search(r'\brange (\d+)(?:/(\d+))? ft',text)
        check('range',int(ranged[1]) if ranged else None);check('long_range',int(ranged[2]) if ranged and ranged[2] else None)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='All 390 direct attack bonuses, primary/extra damage formulas, range/reach and inherited units, explicit roll-label classification and root creature-only restriction. The 2024 Attack Roll labels do not identify Weapon versus Spell, so that unprinted classification is null rather than the upstream default WEAPON. No root creature-only clause is printed; specific conditional Hit effects remain in full prose. Explicit unresolved forms never pass.',
      attacks=390,checks=checks,failures=failures,unresolved=unresolved)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-creature-attacks.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Creature attack projection comparison differs')
    print(json.dumps(dict(attacks=r['attacks'],checks=len(r['checks']),failures=len(r['failures']),unresolved=len(r['unresolved']))))
