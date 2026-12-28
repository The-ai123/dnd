"""Independently reconcile remaining equipment/service catalogue prices, weights and qualifiers."""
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
c=module('pdf-parity-common');t=module('pdf-tables')


def markdown(names,rows):return '| '+' | '.join(names)+' |\n| '+' | '.join('---' for _ in names)+' |\n'+'\n'.join('| '+' | '.join(r)+' |' for r in rows)


def published():
    pages=c.pages(range(89,109));tables=[]
    for page in [95,101]:
        parts=pages[page];groups=[]
        if page==95:groups=[[f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6 and (f[3]>=306)==col] for col in [False,True]]
        else:groups=[[f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6 and f[4]>600]]
        for j,selected in enumerate(groups):
            bounds=([-1,195,240,613] if j==0 else [-1,450,495,613]) if page==95 else [-1,125,170,205,260,330,365,395,485,613]
            names,rows=t.cells(selected,bounds,wide=page==101)
            title='Adventuring Gear' if page==95 else 'Airborne and Waterborne Vehicles'
            first=c.ordered(selected)[0];text=markdown(names,rows)
            tables.append(dict(page=page,title=title,headers=names,rows=rows,fragments=selected))
            pages[page]=[f for f in pages[page] if f not in selected]+[[text,'retained-printed-table',9.5,*first[3:]]]
    # Weapon/armor cells already have their own independent physical-column
    # audit; replace their cross-column tables from those literal receipts.
    weapon=module('audit-weapon-parity').evidence()
    for page in [91,92]:
        parts=pages[page];selected=parts if page==91 else [f for f in parts if 'GillSans' in f[1] and 9.2<=f[2]<=9.6]
        rows=[d['columns'] for d in weapon['definitions'] if d['page']==page]
        names=['Name','Damage','Properties','Mastery','Weight','Cost'] if page==91 else ['Armor','Armor Class','Strength','Stealth','Weight','Cost']
        anchor=c.ordered(selected)[0];text=markdown(names,rows)
        pages[page]=[f for f in parts if f not in selected]+[[text,'retained-printed-table',9.5,*anchor[3:]]]
    stream=[f for fs in pages.values() for f in c.ordered(fs)];out=[];i=0;label=None
    while i<len(stream):
        first=stream[i]
        if 'SemiBold' in first[1] and first[2]>=10.5:label=first[0]
        if not ('SemiBold' in first[1] and abs(first[2]-9.25)<.1):out.append(first);i+=1;continue
        end=i+1
        while end<len(stream) and 'GillSans' in stream[end][1] and 9.2<=stream[end][2]<=9.6 and (stream[end][5],stream[end][3]>=306)==(first[5],first[3]>=306):end+=1
        selected=stream[i:end];bounds=[-1,440,500,613] if first[5]==100 and any(f[0]=='Weight' for f in selected) else None
        if label=='Mounts and Other Animals':bounds=[-1,400,495,613]
        if label=='Spellcasting Services':bounds=[-1,125,230,613]
        if label=='Spell Scroll Costs':bounds=[-1,390,465,613]
        names,rows=t.cells(selected,bounds,wide=False,allow_empty=label in ['Tack, Harness, and Drawn Vehicles','Food, Drink, and Lodging'])
        out.append([markdown(names,rows),'retained-printed-table',9.5,*first[3:]])
        tables.append(dict(page=first[5],title=label,headers=names,rows=rows,fragments=selected));i=end
    return out,tables


def evidence():
    stream,tables=published();items=c.corrected_rows('Item.json');services=c.corrected_rows('Service.json');checks=[];failures=[];unresolved=[];definitions=[];supplements=[]
    def amount(value):
        if value=='Free':return '0'
        hit=re.fullmatch(r'([\d,]+(?:/\d+)?) (CP|SP|GP)',value)
        if not hit:return None
        number=hit[1].replace(',','');a=Decimal(number.split('/')[0])/Decimal(number.split('/')[1]) if '/' in number else Decimal(number)
        return str(a*dict(CP=Decimal('.01'),SP=Decimal('.1'),GP=Decimal(1))[hit[2]])
    def weight(value):
        value=value.removesuffix(' (full)')
        if value=='—':return '0'
        mixed=re.fullmatch(r'(\d+)([½¼¾]) lb\.',value)
        if mixed:return str(Decimal(mixed[1])+{'½':Decimal('.5'),'¼':Decimal('.25'),'¾':Decimal('.75')}[mixed[2]])
        hit=re.fullmatch(r'(\d+(?:/\d+)?) lb\.',value)
        assert hit,value
        value=hit[1];return str(Decimal(value.split('/')[0])/Decimal(value.split('/')[1])) if '/' in value else value
    def check(row,field,expected,page,basis):
        observed=row['fields'].get(field);ok=observed==expected
        if field in ['cost','weight'] and observed is not None and expected is not None:ok=Decimal(str(observed))==Decimal(str(expected))
        elif isinstance(observed,str) and isinstance(expected,str):ok=c.tokens(observed)==c.tokens(expected)
        x=dict(model=row['model'],entry=row['pk'],field=field,observed=observed,expected=expected,page=page,basis=basis,matches=ok);checks.append(x)
        if not ok:failures.append(x)
    def own_definition(row,names,values,page,title):
        text=title+'\n'+markdown(names,[values]);definitions.append(dict(model=row['model'],owner=row['pk'],text=text,page=page))
        check(row,'desc',text,page,'Full independently extracted catalogue row, including capacities/speed/crew/threshold qualifications absent from scalar item fields')
    gear=[row for table in tables if table['title']=='Adventuring Gear' for row in table['rows']]
    # Some print labels describe a family rather than one physical item. Their
    # concrete types are listed in the definition's subsidiary table below.
    catalogue=[]
    for values in gear:
        name,wt,cost=values
        hits=[r for r in items if c.key(r['fields']['name'])==c.key(name)]
        if len(hits)==1:catalogue.append((hits[0],95,wt,cost,'Adventuring Gear',values))
    for table in tables:
        title=table['title'];ns=table['headers'];page=table['page']
        if title=='Adventuring Gear' or page in [89,104,105] or title in ['Food, Drink, and Lodging','Hirelings','Spellcasting Services','Spell Scroll Costs']:continue
        for values in table['rows']:
            if not all(values):continue # Printed Saddle section label has no cost/weight.
            name=values[0];base_name=name
            if title=='Ammunition':name=name+' ('+values[1]+')'
            if title=='Druidic Focuses':name='Druidic Focus, '+re.sub(r' \(.*','',name)
            if title=='Holy Symbols':name='Holy Symbol, '+re.sub(r' \(.*','',name)
            if title=='Tack, Harness, and Drawn Vehicles' and name in ['Exotic','Military','Riding']:name='Saddle ('+name+')'
            if name=='Feed per day':name='Feed (per day)'
            if name=='Stabling per day':continue # A service, independently reconciled below.
            hits=[r for r in items if c.key(r['fields']['name'])==c.key(name)]
            if title=='Arcane Focuses':
                subtype=re.sub(r' \(.*','',base_name)
                record=dict(model='api_v2.item',pk='srd-5.2.1_arcane-focus-'+c.key(subtype),fields=dict(name='Arcane Focus, '+subtype,document='srd-2024',category='spellcasting-focus',armor=None,weapon='srd-2024_quarterstaff' if 'also a Quarterstaff' in base_name else None,cost=amount(values[ns.index('Cost')]),weight=weight(values[ns.index('Weight')]),desc='Arcane Focuses\n'+markdown(ns,[values])))
                supplements.append(dict(page=page,record=record))
                if not hits:continue
            if len(hits)!=1:unresolved.append(dict(page=page,title=title,name=name,reason='Catalogue row owner not unique'));continue
            row=hits[0];wt=values[ns.index('Weight')] if 'Weight' in ns else None;cost=values[ns.index('Cost')]
            if title=='Druidic Focuses' and 'also a Quarterstaff' in base_name:check(row,'weapon','srd-2024_quarterstaff',page,'Printed wooden staff also serves as a Quarterstaff')
            catalogue.append((row,page,wt,cost,title,values))
            if title in ['Mounts and Other Animals','Tack, Harness, and Drawn Vehicles','Airborne and Waterborne Vehicles']:own_definition(row,ns,values,page,title)
            if title=='Airborne and Waterborne Vehicles':
                check(row,'armor_class',int(values[ns.index('AC')]),page,'Printed ship object AC')
                check(row,'hit_points',int(values[ns.index('HP')]),page,'Printed ship object HP')
    # Direct tool headings and literal Variants clauses supplement the tables.
    tool_stream=[f for fs in c.pages([93,94]).values() for f in c.ordered(fs)];heads=c.headings(tool_stream,12)
    for start,end,name in heads:
        stop=next((s for s,e,n in heads if s>=end),len(tool_stream));body=c.text([f[0] for f in tool_stream[end:stop]])
        canonical=re.sub(r' \([^)]*\)$','',name);price=re.search(r'\(([\d,]+ (?:GP|SP|CP))\)$',name)
        hits=[r for r in items if c.key(re.sub(r' \([^)]*\)$','',r['fields']['name']))==c.key(canonical)]
        if price and len(hits)==1 and hits[0]['fields']['category']=='tools':
            wt=re.search(r'Weight:\s*(\d+(?:/\d+)? lb\.|—)',body);assert wt,name
            catalogue.append((hits[0],tool_stream[start][5],wt[1],price[1],'Tools',[name,body]));continue
        if canonical in ['Gaming Set','Musical Instrument']:
            variants=body.split('Variants:')[1];variants=re.sub(r'\s+',' ',variants)
            for value in re.finditer(r'([a-zA-Z -]+) \((\d+ (?:GP|SP|CP))(?:, (\d+ lb\.))?\)',variants):
                variant=value[1].strip();hits=[r for r in items if c.key(r['fields']['name'])==c.key(canonical+', '+variant)]
                assert len(hits)==1,(canonical,variant)
                catalogue.append((hits[0],tool_stream[start][5],value[3] or '—',value[2],'Tools',[canonical,variant]))
                check(hits[0],'desc',body,tool_stream[start][5],'Complete printed tool-family rules and literal variants, retained with each concrete tool')
    matched=set()
    for row,page,wt,cost,title,printed in catalogue:
        matched.add(row['pk']);check(row,'cost',amount(cost),page,'Literal '+title+' price: '+cost)
        assert amount(cost) is not None,(row['pk'],cost)
        check(row,'weight',weight(wt) if wt is not None else None,page,'Literal '+title+' weight or unknown (capacity is not body weight): '+str(wt))
    base=module('audit-weapon-parity').evidence();matched.update(x['entry'] for x in base['checks'] if x['model']=='api_v2.item')
    magic_names={'srd-2024_ioun-stone','srd-2024_potion-of-giant-strength','srd-2024_potions-of-healing'}
    # The source merges two separately priced scroll variants. Keep that family
    # unknown until selected and retain each literal concrete catalogue row.
    start=next(i for i,f in enumerate(stream) if f[5]==99 and f[0].startswith('Spell Scroll (Cantrip,') and f[2]==12)+2
    stop=next(i for i in range(start,len(stream)) if 'SemiBold' in stream[i][1] and stream[i][2]>=11.7)
    scroll_body=c.text([f[0] for f in stream[start:stop]])
    check(next(r for r in items if r['pk']=='srd-2024_spell-scroll'),'desc',scroll_body,99,'Complete two-line-heading scroll equipment definition, not present in the earlier 99-entry heading index')
    for values in gear:
        if not values[0].startswith('Spell Scroll ('):continue
        kind='cantrip' if 'Cantrip' in values[0] else 'level-1'
        supplements.append(dict(page=95,record=dict(model='api_v2.item',pk='srd-5.2.1_spell-scroll-'+kind,fields=dict(name=values[0],document='srd-2024',category='scroll',armor=None,weapon=None,cost=amount(values[2]),weight=weight(values[1]),desc='Adventuring Gear\n'+markdown(['Item','Weight','Cost'],[values])+'\n'+scroll_body))))
    food_tables=[table for table in tables if table['title']=='Food, Drink, and Lodging'];food_section=None;food=[]
    for table in food_tables:
        for label,cost in table['rows']:
            if not cost:food_section=label;continue
            food.append((food_section,label,cost,table['page']))
            if food_section in ['Inn Stay per Day','Meal']:continue
            name='Wine (bottle, '+label+')' if food_section=='Wine (bottle)' else label
            pk='srd-5.2.1_food-'+re.sub(r'[^a-z0-9]+','-',name.lower()).strip('-')
            supplements.append(dict(page=table['page'],record=dict(model='api_v2.item',pk=pk,fields=dict(name=name,document='srd-2024',category='adventuring-gear',armor=None,weapon=None,cost=amount(cost),weight=None,desc='Food, Drink, and Lodging\n'+markdown(['Item','Cost'],[[name,cost]])))))
    matched.update(s['record']['pk'] for s in supplements)
    for row in items:
        if row['pk']=='srd-2024_spell-scroll':
            matched.add(row['pk']);check(row,'cost',None,95,'Merged cantrip/level-one family has two different literal prices, separately retained as concrete variants');check(row,'weight','0',95,'Both printed scroll rows use negligible-weight dashes')
        if row['pk'] in magic_names:
            page=227 if 'ioun' in row['pk'] else 236 if 'potions-of-healing' in row['pk'] else 235
            matched.add(row['pk']);check(row,'cost',None,page,'Variable magic family has no literal fixed purchase price')
            check(row,'weight',None,page,'No printed fixed family body weight')
        if row['pk'] not in matched:unresolved.append(dict(entry=row['pk'],reason='Item price/weight not yet independently matched'))
    # Unknown object fields must not silently grant zero HP or a Tiny size.
    # Ordinary object Poison/Psychic immunities are independently grounded in
    # the Objects and Damage rule; mount shop rows are creatures, not objects.
    objects=re.sub(r'\s+',' ',c.text([f[0] for f in c.ordered(c.pages([178])[178])]))
    assert 'Objects have Immunity to Poison and Psychic damage.' in objects
    vehicle_rows={c.key(r[0]):(int(r[5]),int(r[6])) for table in tables if table['title']=='Airborne and Waterborne Vehicles' for r in table['rows']}
    for row in items:
        name=row['fields']['name'];ac,hp=vehicle_rows.get(c.key(name),(None,None));mount=row['fields']['category']=='mount';magic=row['pk'] in magic_names
        for field,value in dict(armor_class=ac,hit_points=hp,size=None,armor_detail=None,damage_immunities=None if mount or magic else ['poison','psychic'],damage_resistances=None,damage_vulnerabilities=None,nonmagical_attack_immunity=None,nonmagical_attack_resistance=None,hit_dice=None).items():
            if field in row['fields']:check(row,field,value,178,'Published object-only defenses or ship table statistic; unsupplied scalar defaults and creature-shop object defenses remain unknown')
    airship=next(r for r in items if r['pk']=='srd-2024_airship')
    check(airship,'category','airborne-vehicle',101,'Printed Airborne and Waterborne Vehicles table: Airship is an airborne vehicle')
    supplements.append(dict(page=101,record=dict(model='api_v2.itemcategory',pk='airborne-vehicle',fields=dict(name='Airborne Vehicle',document='srd-2024'))))
    # Service rows carry price units/availability rather than invented defaults.
    for row in services:
        key=row['pk'];name=row['fields']['name'];page=101;expected_cost=None;desc=None;detail=row['fields']['detail']
        if key.startswith('srd-2024_lifestyle-'):
            label=name.removeprefix('Lifestyle - ');head=next((f for f in stream if f[0].startswith(label+' (') and f[2]==14),None);assert head,name
            price=re.search(r'\((.*?)(?: per Day)?\)',head[0])[1];expected_cost=amount(price);page=head[5]
            index=stream.index(head);stop=next(i for i in range(index+1,len(stream)) if 'SemiBold' in stream[i][1] and stream[i][2]>=13.7)
            desc=c.text([f[0] for f in stream[index+1:stop]])
        elif key.startswith(('srd-2024_lodging-','srd-2024_meal-')):
            label=re.sub(r'^.*?(?: - |\()','',name).removesuffix(')');kind='Meal' if key.startswith('srd-2024_meal-') else 'Inn Stay per Day'
            hits=[x for x in food if x[0]==kind and c.key(x[1])==c.key(label)];assert len(hits)==1,(name,food)
            _,label,price,page=hits[0];expected_cost=amount(price)
        elif key.startswith('srd-2024_spellcasting-'):
            table=next(t for t in tables if t['title']=='Spellcasting Services');label=name.removeprefix('Spellcasting (').removesuffix(')').removeprefix('Level ')
            values=next(v for v in table['rows'] if c.key(v[0])==c.key(label));expected_cost=amount(values[-1]);page=102;desc='Spellcasting Services\n'+markdown(table['headers'],[values])
        elif key=='srd-2024_stabling-per-day':
            table=next(t for t in tables if t['title']=='Tack, Harness, and Drawn Vehicles');values=next(v for v in table['rows'] if v[0]=='Stabling per day');expected_cost=amount(values[-1]);page=100
        else:
            table=next(t for t in tables if t['title']=='Hirelings');values=next(v for v in table['rows'] if c.key(v[0])==c.key(name));price,detail=values[1].split(' per ');detail='per '+detail;expected_cost=amount(price);page=102
        check(row,'cost',expected_cost,page,'Literal service price; a printed price interval is retained in full prose and is not silently reduced to its minimum')
        if desc is not None:check(row,'desc',desc,page,'Complete printed service definition/availability row')
        check(row,'detail',detail,page,'Printed service unit (where the source has a separate field)')
    additions={(a['record']['model'],a['record']['pk']):a['record'] for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['additions']}
    for supplement in supplements:
        record=supplement['record'];observed=additions.get((record['model'],record['pk']),{}).get('fields')
        x=dict(model=record['model'],entry=record['pk'],field='$supplement',page=supplement['page'],observed=observed,expected=record['fields'],matches=observed==record['fields']);checks.append(x)
        if not x['matches']:failures.append(x)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),scope='Remaining equipment price/weight catalogue, tool variant clauses, vehicle/mount capacities and statistics, all service prices and available definitions, plus omitted Arcane Focus variants. Weapon/armor prices are independently covered by the weapon report; general chapter prose and non-price item projections require separate review.',checkCount=len(checks),checks=checks,failures=failures,unresolved=unresolved,tables=tables,definitions=definitions,supplementalSections=supplements)


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-equipment-catalogue.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Equipment catalogue comparison differs')
    print(json.dumps(dict(checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
