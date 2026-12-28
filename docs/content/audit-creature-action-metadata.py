"""Derive creature action names, section/order, header limits and form qualifiers from the PDF."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)


def evidence():
    spec=importlib.util.spec_from_file_location('definitions',HERE/'audit-creature-definitions.py');definitions=importlib.util.module_from_spec(spec);spec.loader.exec_module(definitions)
    blocks={b['owner']:b for b in definitions.evidence()['definitions']};checks=[];failures=[];unresolved=[]
    for filename in ['CreatureAction.json','CreatureTrait.json']:
        for row in c.corrected_rows(filename):
            fields=row['fields'];block=blocks[fields['parent']];kind=fields.get('action_type','TRAIT')
            candidates=[e for e in block['entries'] if e['kind']==kind and c.key(e['name'].split('(')[0])==c.key(fields['name'].split('(')[0])]
            if len(candidates)!=1:
                unresolved.append(dict(entry=row['pk'],reason='Printed action mapping not unique',candidates=len(candidates)));continue
            entry=candidates[0];label=entry['name'];qualifiers=re.findall(r'\(([^)]+)\)',label)
            def check(field,expected,basis):
                observed=fields.get(field);ok=observed==expected
                if field in ['name','limited_to_form']:ok=c.tokens(observed or '')==c.tokens(expected or '')
                result=dict(entry=row['pk'],model=row['model'],field=field,observed=observed,expected=expected,page=block['page'],printedLabel=label,basis=basis,matches=ok)
                checks.append(result)
                if not ok:failures.append(result)
            check('name',label,'Complete printed label, including daily/lair/form/equipment qualifiers')
            if filename=='CreatureTrait.json':
                check('type',None,'No separate trait-type label is printed in the Traits section');continue
            check('action_type',entry['kind'],'Printed section containing the action')
            check('order_in_statblock',[e for e in block['entries'] if e['kind']==kind].index(entry),'Zero-based order within the printed action section')
            uses_type=None;uses_param=None;forms=[]
            for qualifier in qualifiers:
                for part in qualifier.split('; '):
                    match=re.fullmatch(r'(\d+)/Day',part)
                    recharge=re.fullmatch(r'Recharge (\d)(?:[–-]6)?',part)
                    if match:uses_type='PER_DAY';uses_param=int(match[1])
                    elif recharge:uses_type='RECHARGE_ON_ROLL';uses_param=int(recharge[1])
                    elif part=='Recharge after a Short or Long Rest':uses_type='RECHARGE_AFTER_REST'
                    elif 'Form Only' in part:forms.append(part)
                    elif part.startswith('Requires '):pass # Kept verbatim in the complete printed name, not misclassified as a form.
                    else:unresolved.append(dict(entry=row['pk'],reason='Unrecognized printed action qualifier',printed=part))
            check('uses_type',uses_type,'Root header limit only; null does not remove body/nested-spell limits')
            check('uses_param',uses_param,'Daily uses or recharge-d6 threshold in the printed header')
            check('limited_to_form','; '.join(forms) if forms else None,'Printed form qualifier; equipment requirements remain in the complete label')
            if kind=='LEGENDARY_ACTION':
                assert re.search(r'expend a use to\s+take one of the following actions',' '.join(block['text'].split())),block['owner']
            check('legendary_action_cost',1 if kind=='LEGENDARY_ACTION' else None,'Each listed legendary action expends one use; global pool/once-per-turn clauses remain in full stat text')
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Complete labels for 989 actions and 329 traits; every action section/order, root daily/recharge/rest/form qualifier and legendary-use cost. Full names preserve non-form equipment prerequisites. Body/nested-spell constraints remain verbatim in the independently compared full descriptions; null metadata is not unlimited use.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-creature-action-metadata.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Creature action metadata evidence differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
