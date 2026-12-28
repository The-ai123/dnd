"""Compare complete creature action/trait prose within its printed stat block."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)
KINDS={'traits':'TRAIT','actions':'ACTION','bonusactions':'BONUS_ACTION','reactions':'REACTION','legendaryactions':'LEGENDARY_ACTION'}


def evidence():
    headings=[json.loads(x) for x in (HERE/'printed-heading-reconciliation.jsonl').read_text(encoding='utf8').splitlines()]
    headings=[h for h in headings if h['category']=='creature' and h['kind']=='heading'];by_name={c.key(h['heading']):h for h in headings}
    stream=[f for parts in c.pages([222,*range(254,365)]).values() for f in c.ordered(parts)]
    starts=[(i,end,name) for i,end,name in c.headings(stream,14.55) if c.key(name) in by_name]
    assert len(starts)==331,len(starts)
    blocks=[]
    for start,end,name in starts:
        stop=next((i for i in range(end,len(stream)) if ('GillSans-SemiBold' in stream[i][1] and stream[i][2]>=14) or 'Cambria' in stream[i][1]),len(stream))
        owner=by_name[c.key(name)]['candidateIds'][0];parts=stream[end:stop];kind='HEADER';entries=[];current=None;pending=[]
        for f in parts:
            section=KINDS.get(c.key(f[0])) if 'GillSans' in f[1] and 11.5<f[2]<12.5 else None
            if section:
                kind=section;current=None;pending=[];continue
            if 'Optima-BoldItalic' in f[1]:
                pending.append(f[0])
                if '.' in f[0]:
                    label,_,tail=' '.join(pending).partition('.');pending=[]
                    current=dict(name=label,kind=kind,parts=[tail.strip()] if tail.strip() else []);entries.append(current)
            elif current is not None:current['parts'].append(f[0])
        blocks.append(dict(owner=owner,page=stream[start][5],name=name,text=c.text([f[0] for f in stream[start:stop]]),entries=entries))
    by_owner={b['owner']:b for b in blocks};checks=[];failures=[];unresolved=[];matched=set()
    for filename,model in [('CreatureAction.json','api_v2.creatureaction'),('CreatureTrait.json','api_v2.creaturetrait')]:
        for row in c.corrected_rows(filename):
            fields=row['fields'];block=by_owner[fields['parent']];kind=fields.get('action_type','TRAIT')
            name=c.key(fields['name'].split('(')[0].rstrip('. '))
            candidates=[e for e in block['entries'] if e['kind']==kind and c.key(e['name'].split('(')[0].rstrip('. '))==name]
            if len(candidates)!=1:
                unresolved.append(dict(entry=row['pk'],model=model,owner=fields['parent'],name=fields['name'],page=block['page'],reason='Action/trait boundary not unique',candidates=len(candidates)));continue
            printed=c.text(candidates[0]['parts']);observed=fields['desc']
            matched.add((fields['parent'],kind,candidates[0]['name']))
            result=dict(entry=row['pk'],model=model,field='desc',owner=fields['parent'],page=block['page'],printed=printed,matches=c.tokens(observed)==c.tokens(printed))
            checks.append(result)
            if not result['matches']:failures.append({**result,'observed':observed})
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Complete action/trait prose within independently bounded official stat blocks; unresolved names/segments never pass.',
      creatures=331,checks=checks,failures=failures,unresolved=unresolved,
      definitions=blocks,
      unmappedPrinted=[dict(owner=b['owner'],page=b['page'],**e,printed=c.text(e['parts'])) for b in blocks for e in b['entries'] if (b['owner'],e['kind'],e['name']) not in matched and e['kind']!='HEADER'])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-creature-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Creature definition comparison differs')
    print(json.dumps(dict(creatures=331,checks=len(r['checks']),failures=len(r['failures']),unresolved=len(r['unresolved']))))
