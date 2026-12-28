"""Compare complete spell prose/upgrade text to independently bounded printed entries."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
spec=importlib.util.spec_from_file_location('common',HERE/'pdf-parity-common.py');common=importlib.util.module_from_spec(spec);spec.loader.exec_module(common)


def evidence():
    panels,page_map=common.spell_panels(common.pages(range(107,176)))
    stream=[f for parts in page_map.values() for f in common.ordered(parts)]
    starts=[]
    for i,end,name in common.headings(stream,12):
        following=stream[end]
        if ('Cambria-Italic' in following[1] and re.search(r'^Level [1-9] |Cantrip',following[0])) or following[0]=='Casting Time:':
            starts.append((i,name,stream[i][5]))
    assert len(starts)==339
    byname={common.key(r['fields']['name']):r for r in common.corrected_rows('Spell.json')}
    checks=[];failures=[];unresolved=[]
    for j,(start,name,page) in enumerate(starts):
        stop=starts[j+1][0] if j+1<len(starts) else len(stream)
        parts=stream[start+1:stop];row=byname[common.key(name)]
        duration=next((i for i,f in enumerate(parts) if f[0].lower().startswith('duration:')),None)
        body=next((i for i,f in enumerate(parts) if duration is not None and i>duration and not(f[5]==parts[duration][5] and abs(f[4]-parts[duration][4])<8 and (f[3]>=306)==(parts[duration][3]>=306)) and 'Cambria' in f[1] and f[2]==10),None)
        if body is None:
            unresolved.append(dict(entry=row['pk'],page=page,reason='Spell body boundary not identified'));continue
        parts=parts[body:]
        # Font span boundaries can split the upgrade heading from its following sentence.
        expanded=[]
        for f in parts:
            match=re.match(r'^(Using a Higher-Level Spell Slot\.|Cantrip Upgrade\.)(.*)$',f[0])
            if match:
                expanded.append([match[1],*f[1:]])
                if match[2].strip():expanded.append([match[2].strip(),*f[1:]])
            else:expanded.append(f)
        parts=expanded
        upgrade=next((i for i,f in enumerate(parts) if common.key(f[0]) in ['usingahigherlevelspellslot','cantripupgrade']),len(parts))
        for field,segment in [('desc',parts[:upgrade]),('higher_level',parts[upgrade+1:] if upgrade<len(parts) else [])]:
            if field=='desc' and row['pk']=='srd-2024_control-weather':
                split=next(i for i,f in enumerate(segment) if f[0]=='Temperature')
                wind=next(f for f in segment[split:] if f[0]=='Wind')
                rest=segment[split:];segment=segment[:split]+common.ordered([f for f in rest if f[3]<wind[3]-1])+common.ordered([f for f in rest if f[3]>=wind[3]-1])
            printed=common.text([f[0] for f in segment]); observed=row['fields'][field]
            if field=='desc' and row['pk']=='srd-2024_reincarnate':
                begin=next(m.start() for m in re.finditer('1d10',printed) if 'Species' in printed[m.start():m.start()+35]);end=printed.index('The reincarnated creature')
                cells=re.sub(r'1d10 Species','',printed[begin:end]);cells=' '.join(cells.split())
                rows=re.findall(r'\b(10|[1-9])\s+([^\d]+)',cells)
                assert sorted(int(n) for n,value in rows)==list(range(1,11))
                printed=printed[:begin]+'| 1d10 | Species |\n|---|---|\n'+'\n'.join('| '+n+' | '+value.strip()+' |' for n,value in sorted(rows,key=lambda r:int(r[0])))+'\n'+printed[end:]
            if field=='desc' and row['pk']=='srd-2024_teleport':
                begin=printed.index('Teleportation Outcome\n');end=printed.index('Familiarity.')
                table=' '.join(printed[begin:end].split());labels=['Permanent circle','Linked object','Very familiar','Seen casually','Viewed once or','False destination'];rows=[]
                for n,label in enumerate(labels):
                    a=table.index(label);b=table.index(labels[n+1]) if n+1<len(labels) else len(table)
                    cells=re.findall(r'\d\d[–-]\d\d|—',table[a:b]);assert len(cells)==4,(label,cells)
                    actual_label=re.sub(r'\d\d[–-]\d\d|—','',table[a:b]);actual_label=' '.join(actual_label.split())
                    rows.append('| '+actual_label+' | '+' | '.join(cells)+' |')
                printed=printed[:begin]+'Teleportation Outcome\n| Familiarity | Mishap | Similar Area | Off Target | On Target |\n|---|---|---|---|---|\n'+'\n'.join(rows)+'\n'+printed[end:]
            check=dict(entry=row['pk'],field=field,page=page,sourceTokens=len(common.tokens(observed)),printedTokens=len(common.tokens(printed)),matches=common.tokens(observed)==common.tokens(printed),printed=printed)
            checks.append(check)
            if not check['matches']:failures.append({**check,'observed':observed})
    return dict(formatVersion=1,sourceCommit=common.COMMIT,pdfSha256=common.PDF_SHA,
      correctionFileSha256=hashlib.sha256((common.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Full bounded spell description and upgrade-text token comparison; preserves word/numeric/operator order while ignoring presentation markup. Does not certify inferred targeting/damage fields.',
      spells=339,checks=checks,failures=failures,unresolved=unresolved,
      supplementalStatBlocks=[{k:v for k,v in panel.items() if k!='fragments'} for panel in panels])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args()
    result=evidence();expected=json.dumps(result,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-spell-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Spell definition comparison differs')
    print(json.dumps(dict(spells=339,checks=len(result['checks']),failures=len(result['failures']),unresolved=len(result['unresolved']))))
