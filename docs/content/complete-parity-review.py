"""Assemble the exact, complete S03 data-review receipts after all independent audits pass."""
import argparse
import hashlib
import importlib.util
import json
from pathlib import Path

HERE=Path(__file__).resolve().parent
s=importlib.util.spec_from_file_location('c',HERE/'pdf-parity-common.py');c=importlib.util.module_from_spec(s);s.loader.exec_module(c)
AUDITS=['spell-parity','spell-definitions','spell-options','creature-parity','creature-definitions','creature-attacks','creature-action-metadata','weapon-parity','equipment-definitions','origin-definitions','class-definitions','general-definitions','magic-definitions','magic-metadata','class-progression','equipment-catalogue','enclosing-rules','shared-lookups','spell-projections','spell-override-completeness']


def digest(path):return hashlib.sha256(path.read_bytes()).hexdigest()


def review():
    register=c.read(c.ROOT/'data/corrections/srd-5.2.1/corrections.json');correction_sha=digest(c.ROOT/'data/corrections/srd-5.2.1/corrections.json')
    scopes=[];reports={}
    for name in AUDITS:
        path=HERE/('s03-'+name+'.json');r=c.read(path);reports[name]=r
        assert r['sourceCommit']==c.COMMIT and r['pdfSha256']==c.PDF_SHA and r['correctionFileSha256']==correction_sha,name
        assert not r['failures'] and not r['unresolved'] and not r.get('unreviewed',[]),name
        receipt_count=len(r['checks'])+len(r.get('choiceChecks',[]))
        count=r.get('checkCount',receipt_count);assert count==receipt_count,name
        scopes.append(dict(path=path.relative_to(c.ROOT).as_posix(),sha256=digest(path),checks=count,scope=r['scope']))
    assert not reports['creature-definitions']['unmappedPrinted']
    outstanding=set(reports['class-definitions']['unreviewedFeatureIds'])
    closed={x['entry'] for x in reports['class-progression']['checks'] if x['field']=='desc'}
    assert outstanding<=closed and len(outstanding)==98
    assert reports['class-definitions']['unreviewedSidebarPages']==[54]
    assert any(d['name']=='Paladin' and 'Oath' in d['text'] for d in reports['class-progression']['definitions'])
    assert len(reports['spell-projections']['profiles'])==339
    assert len(reports['spell-override-completeness']['upgradeFamilies'])==124
    assert reports['spell-override-completeness']['checkCount']==682*7
    assert len(reports['magic-definitions']['definitions'])==258
    assert len(reports['enclosing-rules']['supplementalSections'])==6
    normalized=c.read(HERE/'normalization-report.json')
    assert normalized['rejectedCount']==0 and normalized['recordCount']==6887+len(register['additions'])
    assert len(normalized['categories'])==46 and normalized['dataStatus']['invalid']==11
    blocking=[d for d in normalized['diagnostics'] if d['blocksBaseline'] and d['code']!='SEMANTIC_PARITY_REVIEW_REQUIRED']
    assert not blocking,blocking
    # All generic cross-reference anchors must name their actual target and be
    # present in the independently reviewed source body or printed upgrade.
    rows={}
    for path in (c.ROOT/'data/upstream/open5e'/c.COMMIT).rglob('*.json'):
        if path.name!='manifest.json':
            for row in c.read(path):rows[row['model'],row['pk']]=row
    for addition in register['additions']:
        row=addition['record'];rows[row['model'],row['pk']]=row
    for patch in register['corrections']:rows[patch['model'],patch['key']]['fields'][patch['field']]=patch['value']
    annotations={(a['model'],a['key']):a for a in register['annotations']};links=[]
    for row in [r for r in rows.values() if r['model']=='api_v2.crossreference']:
        f=row['fields'];source=rows['.'.join(f['source_content_type']),f['source_object_key']];target=rows['.'.join(f['reference_content_type']),f['reference_object_key']]
        fields=source['fields'];description=annotations.get((source['model'],source['pk']),{}).get('description',{}).get('text',fields.get('desc',''))
        source_text=description+'\n'+str(fields.get('higher_level',''))
        anchor=f['anchor'];name=target['fields'].get('name')
        if name is None and target['model'].endswith('description'):
            name=rows[target['model'].removesuffix('description'),target['fields']['describes']]['fields']['name']
        assert name is not None and c.key(anchor) in {c.key(name),c.key(name+'s'),c.key(name[:-1]+'ies') if name.endswith('y') else c.key(name)},row['pk']
        assert c.key(anchor) in c.key(source_text),row['pk']
        links.append(dict(entry=row['pk'],anchor=anchor,sourceModel=source['model'],sourceKey=source['pk'],targetModel=target['model'],targetKey=target['pk']))
    assert len(links)==45
    helpers=sorted({*HERE.glob('audit-*.py'),*HERE.glob('pdf-*.py'),Path(__file__).resolve(),c.ROOT/'data/corrections/srd-5.2.1/verify.py'})
    return dict(formatVersion=1,reviewedBy='Codex — S03 source parity review',sourceCommit=c.COMMIT,pdfSha256=c.PDF_SHA,
      adapterRevision=normalized['adapterRevision'],correctionRevision=register['revision'],correctionFileSha256=correction_sha,
      normalizationRevision=normalized['revision'],recordsSha256=normalized['normalizedSha256'],classTablesSha256=normalized['classTablesSha256'],
      originalRows=6887,normalizedRows=normalized['recordCount'],categories=46,fieldOverlays=len(register['corrections']),annotations=len(register['annotations']),additions=len(register['additions']),
      comparisonCount=sum(s['checks'] for s in scopes),failures=[],unresolved=[],scopes=scopes,crossReferenceCount=len(links),crossReferences=links,
      classScopeClosure=dict(columnFeatures=98,repeatedAndSubclassGrants=True,introductions=24,paladinOathSidebarPage=54),
      projectionPolicy='Legacy spell fields are non-executable indexes of primary selection/origin, printed primary dice or damage component, explicitly named dealt damage types and geometry. Counts can represent maximum selections, projectiles or creation-branch units. Multiple saves/geometries and variable counts remain qualified by full prose; null never supplies an invented scalar. All 682 variants retain complete printed upgrade rules. F05 owns executable effects and eligibility.',
      exclusionPolicy='All 6887 originals retained; eleven invalid published variants remain inspectable and unavailable. Fifteen image placeholders are excluded. Existing A02 deferrals and fractional-price valuation boundaries remain explicit. No live world entities are installed.',
      helpers=[dict(path=p.relative_to(c.ROOT).as_posix(),sha256=digest(p)) for p in helpers])


if __name__=='__main__':
    p=argparse.ArgumentParser(description=__doc__);p.add_argument('--write',action='store_true');a=p.parse_args();r=review();expected=json.dumps(r,ensure_ascii=False,indent=2)+'\n';path=HERE/'s03-parity-review.json'
    if a.write:path.write_text(expected,encoding='utf8',newline='\n')
    elif path.read_text(encoding='utf8')!=expected:raise SystemExit('Complete parity review differs')
    print(json.dumps(dict(comparisons=r['comparisonCount'],crossReferences=r['crossReferenceCount'],records=r['normalizedRows'],failures=0,unresolved=0)))
