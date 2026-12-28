"""Independently bound complete species/background/feat definitions and their child prose."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)


def origin_stream():
    pages=c.pages(range(83,89));tables=[]
    parts=pages[84];title=next(f for f in parts if f[0]=='Draconic Ancestors');bottom=next(f[4] for f in parts if f[0]=='Breath Weapon.')
    selected=[f for f in parts if 'GillSans' in f[1] and f[3]<306 and bottom<f[4]<=title[4]+1]
    names=['Black','Blue','Brass','Bronze','Copper','Gold','Green','Red','Silver','White'];rows=[]
    for name in names:
        first=next(f for f in selected if f[0]==name)
        damage=next(f for f in selected if abs(f[4]-first[4])<1 and first[3]+20<f[3]<first[3]+70)
        rows.append([name,damage[0]])
    text='Draconic Ancestors\n\n| Dragon | Damage Type |\n| --- | --- |\n'+'\n'.join('| '+' | '.join(row)+' |' for row in rows)
    tables.append(dict(page=84,caption='Draconic Ancestors',text=text,ownerLabel='Draconic Ancestry.',nextLabel='Breath Weapon.'))
    pages[84]=[f for f in parts if f not in selected]
    # These two full-width tables float across both reading columns. Extract
    # their cells physically, then attach each to the trait that references it.
    # Never attach left-column cells to Human or right-column cells to Gnome.
    for page,caption,minimum,columns,row_names,owner_label,next_label in [
      (85,'Elven Lineages',600,[(0,110),(110,355),(355,445),(445,612)],['Drow','High Elf','Wood Elf'],'Elven Lineage.','Fey Ancestry.'),
      (86,'Fiendish Legacies',0,[(0,115),(115,325),(325,430),(430,612)],['Abyssal','Chthonic','Infernal'],'Fiendish Legacy.','Otherworldly Presence.')]:
        parts=pages[page];title=next(f for f in parts if f[0]==caption)
        selected=[f for f in parts if 'GillSans' in f[1] and minimum<f[4]<=title[4]+1]
        starts=[next(f for f in selected if f[0]==name) for name in row_names]
        rows=[]
        for i,start in enumerate(starts):
            bottom=starts[i+1][4]+1 if i+1<len(starts) else minimum
            cells=[]
            for lo,hi in columns:
                fs=sorted([f for f in selected if lo<=f[3]<hi and bottom<f[4]<=start[4]+1],key=lambda f:(-f[4],f[3]))
                cells.append(c.text([f[0] for f in fs]).replace('\n',' ').replace('\u200b','').strip())
            assert cells[0]==row_names[i] and all(cells),cells
            rows.append(cells)
        text=caption+'\n\n| '+('Lineage' if page==85 else 'Legacy')+' | Level 1 | Level 3 | Level 5 |\n| --- | --- | --- | --- |\n'+'\n'.join('| '+' | '.join(row)+' |' for row in rows)
        tables.append(dict(page=page,caption=caption,text=text,ownerLabel=owner_label,nextLabel=next_label))
        pages[page]=[f for f in parts if f not in selected]
    stream=[f for parts in pages.values() for f in c.ordered(parts)]
    for table in tables:
        begin=next(i for i,f in enumerate(stream) if f[0]==table['ownerLabel'])
        end=next(i for i in range(begin+1,len(stream)) if stream[i][0]==table['nextLabel'])
        stream.insert(end,[table['text'],'retained-printed-table',9.5,0,0,table['page']])
    return stream,tables


def evidence():
    stream,tables=origin_stream()
    headings=c.headings(stream,12);checks=[];failures=[];unresolved=[];definitions=[]
    register=c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')
    annotations={(a['model'],a['key']):a for a in register['annotations']}
    def namekey(value):return c.key(value.replace('Level One Spell','Level 1 Spell'))
    def check(row,field,observed,expected,page):
        result=dict(entry=row['pk'],model=row['model'],field=field,observed=observed,expected=expected,page=page,matches=c.tokens(observed)==c.tokens(expected))
        checks.append(result)
        if not result['matches']:failures.append(result)
    for parent_file,child_file in [('Background.json','BackgroundBenefit.json'),('Species.json','SpeciesTrait.json'),('Feat.json','FeatBenefit.json')]:
        children=c.corrected_rows(child_file)
        for row in c.corrected_rows(parent_file):
            hits=[(start,end) for start,end,name in headings if c.key(name)==c.key(row['fields']['name'])]
            if len(hits)!=1:
                unresolved.append(dict(entry=row['pk'],reason='Parent definition heading not unique',candidates=len(hits)));continue
            start,end=hits[0];page=stream[start][5]
            stop=next((i for i in range(end,len(stream)) if 'GillSans-SemiBold' in stream[i][1] and stream[i][2]>=11.7),len(stream))
            body=stream[end:stop];text=c.text([f[0] for f in body])
            if parent_file=='Feat.json':
                meta_end=next(i for i,f in enumerate(body) if f[1]=='Cambria')
                meta=c.text([f[0] for f in body[:meta_end]]).replace('\n',' ')
                match=re.fullmatch(r'(.+?) Feat(?: \(Prerequisite: (.*)\))?',meta)
                if match:
                    check(row,'type',row['fields']['type'],match[1],page)
                    check(row,'prerequisite',row['fields']['prerequisite'],match[2] or '',page)
                else:unresolved.append(dict(entry=row['pk'],reason='Feat type/prerequisite header not parsed',printed=meta))
            definitions.append(dict(model=row['model'],owner=row['pk'],name=row['fields']['name'],page=page,text=text))
            observed=annotations.get((row['model'],row['pk']),{}).get('description',{}).get('text',row['fields'].get('desc',''))
            check(row,'$description',observed,text,page)
            own=[r for r in children if r['fields']['parent']==row['pk']]
            names={namekey(r['fields']['name']) for r in own if r['fields']['name']}
            starts=[];pending=[];pending_start=None
            for i,f in enumerate(body):
                if ('Cambria-BoldItalic' in f[1]) or ('GillSans-SemiBold' in f[1] and abs(f[2]-10)<.2 and f[0].endswith(':')):
                    if pending_start is None:pending_start=i
                    pending.append(f[0])
                    if '.' in f[0] or f[0].endswith(':'):
                        label=re.split(r'[.:]', ' '.join(pending),maxsplit=1)[0]
                        if namekey(label) in names:starts.append((pending_start,i+1,label))
                        pending=[];pending_start=None
                else:pending=[];pending_start=None
            for child in own:
                name=child['fields']['name']
                if name:
                    hits=[(i,e,n) for i,e,n in starts if namekey(n)==namekey(name)]
                    if len(hits)!=1:
                        unresolved.append(dict(entry=child['pk'],reason='Child label not unique',name=name,parent=row['pk'],candidates=len(hits)));continue
                    begin,body_begin,printed_name=hits[0]
                    body_end=next((i for i,e,n in starts if i>begin),len(body))
                    if child_file=='SpeciesTrait.json' and name in ['Size','Speed']:
                        body_end=next((i for i in range(body_begin,body_end) if 'Cambria' in body[i][1]),body_end)
                    printed=c.text([f[0] for f in body[body_begin:body_end]])
                    check(child,'name',name,printed_name,page)
                else:
                    body_begin=next((i for i,f in enumerate(body) if 'Cambria' in f[1] and 'Italic' not in f[1]),None)
                    if body_begin is None:
                        unresolved.append(dict(entry=child['pk'],reason='Unlabeled feat body not found'));continue
                    body_end=starts[0][0] if starts else len(body)
                    printed=c.text([f[0] for f in body[body_begin:body_end]])
                    printed=re.sub(r'^You gain the following benefits\.\s*','',printed)
                check(child,'desc',child['fields']['desc'],printed,page)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Complete 4 background, 9 species and 17 feat definitions and all mapped child descriptions/names, including physically reconstructed lineage/ancestry tables; all feat type/prerequisite fields. Full parent definitions preserve unprojected creature-type and header prose. Does not certify character-creation or class rules.',
      checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,definitions=definitions,tables=tables)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-origin-definitions.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Origin/feat comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
