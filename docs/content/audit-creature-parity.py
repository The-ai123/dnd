"""Compare printed creature header/ability/movement fields with normalized source rows."""
import argparse
from decimal import Decimal
import hashlib
import importlib.util
import json
from pathlib import Path
import re

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('common',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)
ABILITIES={'str':'strength','dex':'dexterity','con':'constitution','int':'intelligence','wis':'wisdom','cha':'charisma'}
SKILLS=['Acrobatics','Animal Handling','Arcana','Athletics','Deception','History','Insight','Intimidation','Investigation','Medicine','Nature','Perception','Performance','Persuasion','Religion','Sleight of Hand','Stealth','Survival']
DAMAGE={'acid','bludgeoning','cold','fire','force','lightning','necrotic','piercing','poison','psychic','radiant','slashing','thunder'}
CONDITIONS={'blinded','charmed','deafened','exhaustion','frightened','grappled','incapacitated','invisible','paralyzed','petrified','poisoned','prone','restrained','stunned','unconscious'}
EXTRA_LANGUAGES={'Blink Dog':'blink-dog','Gnoll':'gnoll','Otyugh':'otyugh','Sahuagin':'sahuagin','Worg':'worg'}


def evidence():
    headings=[json.loads(x) for x in (HERE/'printed-heading-reconciliation.jsonl').read_text(encoding='utf8').splitlines()]
    headings=[h for h in headings if h['category']=='creature' and h['kind']=='heading']
    assert len(headings)==331
    pages=c.pages(sorted(set([h['page'] for h in headings]+[h['page']+1 for h in headings if h['page']<364])));rows={r['pk']:r for r in c.corrected_rows('Creature.json')}
    checks=[];failures=[];unresolved=[];choice_checks=[];language_definitions={}
    language_rows=c.read(c.ROOT/f'data/upstream/open5e/{c.COMMIT}/data/v2/open5e/core/Language.json')
    language_names={r['fields']['name']:r['pk'] for r in language_rows}
    language_names.update({name:'srd-5.2.1_language_'+slug for name,slug in EXTRA_LANGUAGES.items()})
    annotations={a['key']:a for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['annotations'] if a['model']=='api_v2.creature'}
    for heading in headings:
        assert len(heading['candidateIds'])==1,heading
        row=rows[heading['candidateIds'][0]];fs=c.ordered(pages[heading['page']])
        matches=[end-1 for start,end,name in c.headings(fs,14.55) if c.key(name)==c.key(heading['heading'])]
        if len(matches)!=1:
            unresolved.append(dict(entry=row['pk'],field='$header',page=heading['page'],reason='Stat-block name boundary ambiguous',candidates=len(matches)));continue
        fs=fs[matches[0]+1:]+(c.ordered(pages[heading['page']+1]) if heading['page']<364 else []);stop=next((i+3 for i,f in enumerate(fs) if f[0].startswith('CR') and 'Optima-Bold' in f[1]),None)
        if stop is None:
            unresolved.append(dict(entry=row['pk'],field='$header',page=heading['page'],reason='Stat header ending not found'));continue
        fs=fs[:stop];flat=c.text([f[0] for f in fs]).replace('\n',' ').replace('−','-')
        def check(field,expected,printed):
            observed=row['fields'][field];ok=observed==expected
            if field=='challenge_rating':ok=Decimal(str(observed))==Decimal(str(expected))
            if field=='languages':ok=sorted(observed)==sorted(expected)
            if field.endswith('_display') or field=='languages_desc':ok=c.tokens(observed)==c.tokens(expected)
            record=dict(entry=row['pk'],field=field,observed=observed,expected=expected,page=heading['page'],printed=printed,matches=ok)
            checks.append(record)
            if not ok:failures.append(record)
        header=re.match(r'^(Tiny|Small|Medium|Large|Huge|Gargantuan)(?: or (Tiny|Small|Medium|Large|Huge|Gargantuan))?\s+(?:Swarm of (?:Tiny|Small) )?([A-Za-z]+)(?:\s*\(([^)]+)\))?,\s*([A-Za-z ]+?)\s+AC\b',flat)
        if header:
            check('size',header[1].lower(),header[0]);check('type',header[3].lower().removesuffix('s') if 'Swarm of' in header[0] else header[3].lower(),header[0]);check('alignment',header[5].lower(),header[0])
            check('subcategory',header[4] or None,header[0])
            expected=[dict(kind='size',values=[header[1].lower(),header[2].lower()])] if header[2] else []
            observed=[v for v in annotations.get(row['pk'],{}).get('choices',[]) if v['kind']=='size']
            choice_check=dict(entry=row['pk'],field='$size-options',page=heading['page'],printed=header[0],observed=observed,expected=expected,matches=observed==expected)
            choice_checks.append(choice_check)
            if not choice_check['matches']:failures.append(choice_check)
        else:unresolved.append(dict(entry=row['pk'],field='$classification',page=heading['page'],reason='Size/type/alignment boundary not parsed',printed=flat[:180]))
        # The published stat header supplies no body mass, numerical ordinary
        # sight limit, or armor-source label. Preserve absence as unknown rather
        # than promoting the upstream model's default values to SRD facts.
        for field in ['weight','normal_sight_range','armor_detail']:
            check(field,None,'Not specified in the bounded printed stat header; original source default remains in source.fields')
        ac=re.search(r'\bAC\s+(\d+)',flat);hp=re.search(r'\bHP\s+(\d+)\s*\(([^)]+)\)',flat)
        if ac:check('armor_class',int(ac[1]),ac[0])
        else:unresolved.append(dict(entry=row['pk'],field='armor_class',page=heading['page'],reason='AC not parsed'))
        if hp:
            check('hit_points',int(hp[1]),hp[0])
            if c.tokens(row['fields']['hit_dice'] or '')!=c.tokens(hp[2]):
                failures.append(dict(entry=row['pk'],field='hit_dice',observed=row['fields']['hit_dice'],expected=hp[2],page=heading['page'],printed=hp[0],matches=False))
            checks.append(dict(entry=row['pk'],field='hit_dice',observed=row['fields']['hit_dice'],expected=hp[2],page=heading['page'],printed=hp[0],matches=c.tokens(row['fields']['hit_dice'] or '')==c.tokens(hp[2])))
        else:unresolved.append(dict(entry=row['pk'],field='hit_points',page=heading['page'],reason='HP/dice not parsed'))
        for short,ability in ABILITIES.items():
            match=re.search(r'\b'+short+r'\s*(\d+)\s*([+-]\s*\d+)\s*([+-]?\s*\d+)',flat,re.I)
            if not match:
                unresolved.append(dict(entry=row['pk'],field=short,page=heading['page'],reason='Expected score/mod/save triple',printed=flat));continue
            check('ability_score_'+ability,int(match[1]),match[0]);check('saving_throw_'+ability,int(match[3].replace(' ','')),match[0])
        speed=re.search(r'\bSpeed\s+(.+?)(?=\bMOD\b|\bSAVE\b|\bStr\b|\bSTR\b)',flat)
        if speed:
            value=speed[1];walk=re.match(r'(\d+) ft\.',value)
            if walk:check('walk',int(walk[1]),value)
            for field in ['burrow','climb','fly','swim']:
                match=re.search(r'\b'+field+r' (\d+) ft\.',value,re.I);check(field,int(match[1]) if match else None,value)
            check('hover','hover' in value.lower(),value)
        else:unresolved.append(dict(entry=row['pk'],field='$movement',page=heading['page'],reason='Movement boundary not parsed'))
        cr=re.search(r'\bCR\s+(\d+(?:/\d+)?)',flat)
        if cr:
            fraction=cr[1].split('/');value=Decimal(fraction[0])/(Decimal(fraction[1]) if len(fraction)>1 else 1)
            check('challenge_rating',str(value),cr[0])
        else:unresolved.append(dict(entry=row['pk'],field='challenge_rating',page=heading['page'],reason='CR not parsed'))
        labels=['Skills','Vulnerabilities','Resistances','Immunities','Gear','Senses','Languages','CR']
        def section(label):
            match=re.search(r'\b'+label+r'\s+(.+?)(?=\b(?:'+'|'.join(labels)+r')\b|$)',flat)
            return match[1].strip() if match else ''
        defense_text=' '.join(section(label) for label in ['Vulnerabilities','Resistances','Immunities'])
        assert 'nonmagical' not in defense_text.lower(),(row['pk'],defense_text)
        check('nonmagical_attack_immunity',False,defense_text)
        check('nonmagical_attack_resistance',False,defense_text)
        for skill in SKILLS:
            skills=section('Skills');match=re.search(r'\b'+skill+r'\s*([+-]\s*\d+)',skills)
            check('skill_bonus_'+skill.lower().replace(' ','_'),int(match[1].replace(' ','')) if match else None,skills)
        senses=section('Senses')
        for sense in ['Blindsight','Darkvision','Tremorsense','Truesight']:
            match=re.search(r'\b'+sense+r'\s+(\d+) ft\.',senses)
            check(sense.lower()+'_range',int(match[1]) if match else None,senses)
        passive=re.search(r'Passive Perception (\d+)',senses)
        if passive:check('passive_perception',int(passive[1]),senses)
        else:unresolved.append(dict(entry=row['pk'],field='passive_perception',page=heading['page'],reason='Passive perception not parsed',printed=senses))
        languages=section('Languages');telepathy=re.search(r'telepathy (\d+) ft\.',languages,re.I)
        check('telepathy_range',int(telepathy[1]) if telepathy else None,languages)
        check('languages_desc',languages,languages)
        words=' '+' '.join(c.tokens(languages))+' '
        mentioned=[(name,key) for name,key in language_names.items() if ' '+' '.join(c.tokens(name))+' ' in words]
        check('languages',sorted(key for name,key in mentioned),languages)
        for name,key in mentioned:
            if name in EXTRA_LANGUAGES and key not in language_definitions:
                language_definitions[key]=dict(key=key,name=name,owner=row['pk'],page=heading['page'],fields=dict(name=name,document='srd-2024',desc='Languages: '+languages))
        # Preserve qualifiers in display prose. Only unqualified damage/condition
        # names project into unconditional ID arrays; a conditional entry is not
        # a blanket immunity/vulnerability.
        for label,field in [('Vulnerabilities','damage_vulnerabilities'),('Resistances','damage_resistances'),('Immunities','damage_immunities')]:
            value=section(label);names=re.split(r'[,;]\s*',value) if value else []
            # The Archmage's trailing spell qualifier governs the immunities
            # provided by Mind Blank, including Psychic damage, not only Charmed.
            spell_qualifier=' (with Mind Blank)' if '(with Mind Blank)' in value else ''
            damage=[n.lower() for n in names if n.lower() in DAMAGE and not spell_qualifier]
            check(field,damage,value)
            check(field+'_display',', '.join(n+spell_qualifier for n in names if n.lower() in DAMAGE or not (n.split(' ')[0].lower() in CONDITIONS)),value)
            if label=='Immunities':
                conditions=[n.lower() for n in names if n.lower() in CONDITIONS]
                check('condition_immunities',conditions,value)
                check('condition_immunities_display',', '.join(n for n in names if n.split(' ')[0].lower() in CONDITIONS),value)
        initiative=re.search(r'\bInitiative\s*([+-]\s*\d+)',flat)
        if initiative:check('initiative_bonus',int(initiative[1].replace(' ','')),initiative[0])
        else:unresolved.append(dict(entry=row['pk'],field='initiative_bonus',page=heading['page'],reason='Initiative not parsed'))
        pb=re.search(r'\bPB\s*\+(\d+)',flat);xp=re.search(r'\bXP\s*([\d,]+)',flat) or re.search(r'([\d,]+)\s+XP\b',flat)
        if pb:check('proficiency_bonus',int(pb[1]),pb[0])
        else:unresolved.append(dict(entry=row['pk'],field='proficiency_bonus',page=heading['page'],reason='PB not parsed'))
        if xp:check('experience_points_integer',int(xp[1].replace(',','')),xp[0])
        else:unresolved.append(dict(entry=row['pk'],field='experience_points_integer',page=heading['page'],reason='XP not parsed'))
    additions={a['record']['pk']:a['record'] for a in c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')['additions'] if a['record']['model']=='api_v2.language'}
    assert len(language_definitions)==5
    for key,definition in language_definitions.items():
        observed=additions.get(key,{}).get('fields');expected=definition['fields']
        check_row=dict(entry=key,model='api_v2.language',field='$definition',page=definition['page'],observed=observed,expected=expected,matches=observed==expected)
        checks.append(check_row)
        if not check_row['matches']:failures.append(check_row)
    return dict(formatVersion=1,sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,creatures=331,checkCount=len(checks)+len(choice_checks),
      correctionFileSha256=hashlib.sha256((c.ROOT/'data/corrections/srd-5.2.1/corrections.json').read_bytes()).hexdigest(),
      scope='Printed size/type/subcategory/alignment and size alternatives, AC, HP/dice, six scores/saves, movement/hover, CR, all skills, senses/passive perception/telepathy, complete language display/named-language associations, initiative, XP/PB and defenses. Language IDs associate explicitly named languages, including understood languages; permissions, dialects, All and unspecified choices remain in languages_desc. Five missing named-language identities retain their literal printed listing without invented scripts/secrecy/exotic flags. Unspecified weight, numerical ordinary-sight limit and armor-source label are null; original defaults remain only in source.fields. Defense arrays represent unconditional identities; qualifiers remain in display prose. Does not certify enclosing general text.',
      checks=checks,choiceChecks=choice_checks,failures=failures,unresolved=unresolved,languageDefinitions=list(language_definitions.values()))


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=evidence();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-creature-parity.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Creature parity evidence differs')
    print(json.dumps(dict(creatures=r['creatures'],checks=r['checkCount'],failures=len(r['failures']),unresolved=len(r['unresolved']))))
