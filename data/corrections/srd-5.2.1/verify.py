"""Verify S02 preimages and (optionally) licensed excerpts against the hash-pinned PDF.

Python stdlib for preimages; --pdf additionally requires pypdf 6.10.0 and PyMuPDF 1.26.7.
Never downloads anything or rewrites the upstream snapshot/correction register.
"""
import argparse
import hashlib
import json
from pathlib import Path
import re
import importlib.util
from functools import lru_cache

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
PDF_SHA = "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87"


@lru_cache(None)
def evidence(name):
    spec=importlib.util.spec_from_file_location(name,ROOT/'docs/content'/('audit-'+name+'.py'));module=importlib.util.module_from_spec(spec);spec.loader.exec_module(module)
    return module.evidence()


def read(path):
    return json.loads(path.read_text(encoding="utf-8"))


def normalized(value):
    if isinstance(value, float) and value.is_integer():
        return int(value)
    if isinstance(value, list):
        return [normalized(v) for v in value]
    if isinstance(value, dict):
        return {k: normalized(v) for k, v in value.items()}
    return value


def digest(value):
    value = normalized(value)
    return hashlib.sha256(json.dumps(value, sort_keys=True, ensure_ascii=False,
                                     separators=(",", ":")).encode()).hexdigest()


def joined(parts):
    return re.sub(r"(\w)\s*-\s*\n\s*([a-z])", r"\1\2", "\n".join(parts))


def verify(pdf=None):
    register = read(HERE / "corrections.json")
    snapshot = ROOT / "data/upstream/open5e" / register["sourceCommit"]
    records = {}
    for file in snapshot.rglob("*.json"):
        if file.name != "manifest.json":
            for record in read(file):
                key = record["model"], record["pk"]
                assert key not in records, key
                records[key] = record
    ids = set()
    for correction in register["corrections"]:
        original = records[correction["model"], correction["key"]]
        assert digest(original["fields"][correction["field"]]) == correction["beforeSha256"], correction["id"]
        assert correction["id"] not in ids
        ids.add(correction["id"])
        assert correction["sourceSha256"] == PDF_SHA
    for addition in register["additions"]:
        source = addition["record"]
        key = source["model"], source["pk"]
        assert key not in records, key
        assert addition["id"] not in ids
        ids.add(addition["id"])
        records[key] = source
        assert addition["sourceSha256"] == PDF_SHA
    for annotation in register["annotations"]:
        source = records[annotation["model"], annotation["key"]]
        assert digest(source) == annotation["beforeSha256"], annotation["id"]
        assert annotation["id"] not in ids
        ids.add(annotation["id"])
        assert annotation["sourceSha256"] == PDF_SHA
        if "aliasOfKey" in annotation:
            # Alias equivalence is checked after the same hash-guarded field
            # corrections used by normalization; the original preimages remain
            # independently verified above.
            def corrected_fields(row):
                fields=dict(row['fields'])
                for patch in register['corrections']:
                    if (patch['model'],patch['key'])==(row['model'],row['pk']):fields[patch['field']]=patch['value']
                return fields
            assert corrected_fields(records[annotation["model"], annotation["aliasOfKey"]]) == corrected_fields(source)
    assert len(register["excludedVariants"]) == 11
    assert len({(x["model"], x["key"]) for x in register["excludedVariants"]}) == 11
    for excluded in register["excludedVariants"]:
        assert (excluded["model"], excluded["key"]) in records
        assert digest(records[excluded["model"], excluded["key"]]) == excluded["beforeSha256"]
        assert excluded["sourceSha256"] == PDF_SHA
    if pdf:
        assert hashlib.sha256(pdf.read_bytes()).hexdigest() == PDF_SHA, "Wrong PDF baseline"
        from pypdf import PdfReader
        book = PdfReader(pdf)
        headings = [json.loads(line) for line in (ROOT / "docs/content/printed-heading-reconciliation.jsonl").read_text(encoding="utf-8").splitlines()]
        expected = {}
        for category, start, end in [("magic-item", 209, 253), ("glossary", 176, 191),
                                     ("toolbox-entry", 194, 201), ("crafting", 103, 103)]:
            stream = []
            for page in range(start, end + 1):
                def visit(text, _cm, _tm, font, _size):
                    text = " ".join(text.split())
                    if text and font and text not in ["System Reference Document 5.2.1", str(page)]:
                        stream.append((text, str(font["/BaseFont"]), page))
                book.pages[page - 1].extract_text(visitor_text=visit)
            starts = []
            if category == "magic-item":
                starts = [(i, text, page) for i, (text, font, page) in enumerate(stream[:-1])
                          if "GillSans-SemiBold" in font and re.match(r"^(Armor|Potion|Ring|Rod|Scroll|Staff|Wand|Weapon|Wondrous Item)\b", stream[i + 1][0])]
            else:
                selected = [(h["heading"], h["page"]) for h in headings if h["category"] == category and h["kind"] == "heading"]
                if category == "crafting":
                    selected = [(name, 103) for name in ["Crafting Nonmagical Items", "Brewing Potions of Healing", "Scribing Spell Scrolls"]]
                for name, page in selected:
                    hits = [i for i, (text, font, number) in enumerate(stream) if number == page and
                            re.sub(r" \([\d,]+ GP\)$", "", text) == name and "GillSans-SemiBold" in font]
                    assert hits, (name, page)
                    starts.append((hits[0], name, page))
                starts.sort()
            for n, (index, name, page) in enumerate(starts):
                stop = starts[n + 1][0] if n + 1 < len(starts) else len(stream)
                begin = index + 1 if stream[index][0] == name else index
                expected[category, name] = (page, joined([s[0] for s in stream[begin:stop]]))
        extras = [a for a in register['additions'] if a['id'].startswith('add-spell-stat-block-')]
        if extras:
            panels=evidence('spell-definitions')['supplementalStatBlocks'];panel_map={p['name']+' (spell stat block)':p for p in panels}
        for addition in register["additions"]:
            if addition['id'].startswith('add-reference-'):
                sections={(s['record']['model'],s['record']['pk']):s for s in evidence('enclosing-rules')['supplementalSections']}
                section=sections[addition['record']['model'],addition['record']['pk']]
                assert addition['record']==section['record'] and addition['page']==section['page']
                continue
            if addition['id'].startswith(('add-glossary-','add-toolbox-','add-crafting-')):
                definitions={d['owner']:d for d in evidence('enclosing-rules')['definitions']}
                definition=definitions[addition['record']['pk']]
                assert addition['record']['fields']['desc']==definition['text'] and addition['page']==definition['page'],addition['id']
                continue
            if addition['id'].startswith('add-catalogue-'):
                sections={(s['record']['model'],s['record']['pk']):s for s in evidence('equipment-catalogue')['supplementalSections']}
                section=sections[addition['record']['model'],addition['record']['pk']]
                assert addition['record']==section['record'] and addition['page']==section['page']
                continue
            if addition['id'].startswith('add-progression-grant-'):
                fields=addition['record']['fields'];checks=evidence('class-progression')['checks']
                grant=next(x for x in checks if x['field']=='$grant-levels' and x['entry']==fields['parent'])
                assert fields['level'] in grant['expected'] and addition['page']==grant['page'] and fields['column_value'] is None and fields['detail'] is None
                continue
            if addition['id'].startswith('add-magic-definition-') or addition['record']['model']=='api_v2.magicitem':
                definitions={owner:d for d in evidence('magic-definitions')['definitions'] for owner in d['owners']}
                definition=definitions[addition['record']['pk']]
                assert addition['page']==definition['page'] and addition['record']['fields']['desc']==definition['text'],addition['id']
                continue
            if addition['id'].startswith('add-general-'):
                sections={(s['record']['model'],s['record']['pk']):s for s in evidence('general-definitions')['supplementalSections']}
                expected_section=sections[addition['record']['model'],addition['record']['pk']]
                assert addition['record']==expected_section['record'] and addition['page']==expected_section['page']
                continue
            if addition['id'].startswith('add-language-'):
                definitions={d['key']:d for d in evidence('creature-parity')['languageDefinitions']}
                expected_language=definitions[addition['record']['pk']]
                assert addition['record']['fields']==expected_language['fields'] and addition['page']==expected_language['page']
                continue
            if addition['id'].startswith('add-class-grant-'):
                fields=addition['record']['fields']
                grants=[r for r in evidence('class-definitions')['checks'] if r['field']=='$initial-grant' and r['entry']==fields['parent'] and r['expectedLevel']==fields['level']]
                assert len(grants)==1 and grants[0]['page']==addition['page']
                assert fields==dict(parent=fields['parent'],level=grants[0]['expectedLevel'],column_value=None,detail=None)
                continue
            if addition['id'].startswith('add-spell-stat-block-'):
                panel=panel_map[addition['record']['fields']['name']]
                assert (addition['page'],addition['record']['fields']['desc'])==(panel['page'],panel['text'])
                continue
            category = "magic-item" if addition["record"]["model"] == "api_v2.magicitem" else "glossary" if addition["id"].startswith("add-glossary-") else "crafting" if addition["id"].startswith("add-crafting-") else "toolbox-entry"
            name = addition["record"]["fields"]["name"]
            assert expected[category, name] == (addition["page"], addition["record"]["fields"]["desc"]), addition["id"]
        if any('description' in a for a in register['annotations']):
            definitions={('api_v2.creature',b['owner']):b for b in evidence('creature-definitions')['definitions']}
            definitions.update({(b['model'],b['owner']):b for b in evidence('origin-definitions')['definitions']})
            definitions.update({(b['model'],b['owner']):b for b in evidence('class-progression')['definitions']})
            for annotation in register['annotations']:
                if 'description' in annotation:
                    assert annotation['description']['text']==definitions[annotation['model'],annotation['key']]['text'],annotation['id']
    print(f"PASS: {len(register['corrections'])} field preimages, {len(register['annotations'])} annotations, {len(register['additions'])} additions, 11 retained excluded variants" + ("; all excerpts match pinned PDF" if pdf else ""))


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path)
    verify(parser.parse_args().pdf)
