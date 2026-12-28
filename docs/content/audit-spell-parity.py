"""Independent, bounded S03 spell-header comparison against the pinned official PDF.

Requires pypdf 6.10.0 only for this developer audit. No downloads or changes to raw
sources. A successful header check never certifies full spell mechanics/prose parity.
"""
import argparse
from collections import Counter
import hashlib
import json
from pathlib import Path
import re
import unicodedata

ROOT = Path(__file__).resolve().parents[2]
HERE = Path(__file__).resolve().parent
COMMIT = "e69ac13b49dae6a9d84abf38fc674fe1db5b392b"
PDF_SHA = "8974902d109d6e63672d7c490bde9ccf052410503d9cfa768237154fbc5e3d87"


def key(text):
    return "".join(c for c in unicodedata.normalize("NFKC", text).casefold() if c.isalnum())


def priced_components(entry, text):
    """Bounded grammars for the four non-scalar published requirements."""
    amount = r"([\d,]+)\+? GP"
    compact = re.sub(r"(\w)\s*-\s+([a-z])", r"\1\2", text)
    def item(name, count, basis, gold, consumed):
        return dict(name=name, count=count, basis=basis, minimumGoldPerUnit=str(int(gold.replace(',', ''))), consumed=consumed)
    if entry.endswith('_astral-projection'):
        m = re.search(r"for each of .*?targets, one jacinth worth " + amount + r" and one silver bar worth " + amount + r", all of which the spell consumes", compact)
        if m: return [item('jacinth',1,'per-target',m[1],True), item('silver bar',1,'per-target',m[2],True)]
    if entry.endswith('_clone'):
        m = re.search(r"a diamond worth " + amount + r", which the spell consumes, and a sealable vessel worth " + amount, compact)
        if m and 'large enough to hold the creature being cloned' in compact:
            return [item('diamond',1,'per-casting',m[1],True), item('sealable vessel',1,'per-casting',m[2],False)]
    if entry.endswith('_legend-lore'):
        m = re.search(r"incense worth " + amount + r", which the spell consumes, and four ivory strips worth " + amount + r" each", compact)
        if m: return [item('incense',1,'per-casting',m[1],True), item('ivory strip',4,'per-casting',m[2],False)]
    if entry.endswith('_secret-chest'):
        m = re.search(r"a chest, 3 feet by 2 feet by 2 feet, constructed from rare materials worth " + amount + r", and a Tiny replica of the chest made from the same materials worth " + amount, compact)
        if m and 'consum' not in compact.lower(): return [item('large chest',1,'per-casting',m[1],False), item('Tiny chest replica',1,'per-casting',m[2],False)]
    return None


def evidence(pdf):
    assert hashlib.sha256(pdf.read_bytes()).hexdigest() == PDF_SHA, "Wrong PDF baseline"
    from pypdf import PdfReader
    reader = PdfReader(pdf)
    stream = []
    for page in range(107, 176):
        def visit(text, _cm, tm, font, _size):
            text = " ".join(text.split())
            if text and font and text not in [str(page), "System Reference Document 5.2.1"]:
                for piece in re.split(r"(Casting Time:|Range:|Components?:|Duration:)", text, flags=re.I):
                    part = piece.strip()
                    if part.lower() == 'component:': part = 'Components:'
                    if part.lower() in ["casting time:", "range:", "components:", "duration:"]: part = part.title()
                    if part: stream.append((part, str(font["/BaseFont"]), tm[0], page))
        reader.pages[page - 1].extract_text(visitor_text=visit)
    starts = []
    for i, (text, font, size, page) in enumerate(stream[:-1]):
        following, next_font, *_ = stream[i + 1]
        if "GillSans-SemiBold" in font and size == 12 and (
            ("Cambria-Italic" in next_font and re.search(r"^Level [1-9] |Cantrip", following)) or following == "Casting Time:"
        ):
            starts.append((i, text, page))
    assert len(starts) == 339, len(starts)
    rows = json.loads((ROOT / f"data/upstream/open5e/{COMMIT}/data/v2/wizards-of-the-coast/srd-2024/Spell.json").read_text(encoding="utf-8"))
    corrections = json.loads((ROOT / "data/corrections/srd-5.2.1/corrections.json").read_text(encoding="utf-8"))
    by_name = {key(r["fields"]["name"]): r for r in rows}
    assert len(by_name) == 339
    checks, failures, unresolved = [], [], []
    for j, (begin, name, page) in enumerate(starts):
        stop = starts[j + 1][0] if j + 1 < len(starts) else len(stream)
        parts = stream[begin + 1:stop]
        row = by_name[key(name)]
        fields = dict(row["fields"])
        for patch in corrections["corrections"]:
            if patch["model"] == row["model"] and patch["key"] == row["pk"]:
                fields[patch["field"]] = patch["value"]
        labels = {}
        for i, (text, _font, _size, _page) in enumerate(parts):
            if text in ["Casting Time:", "Range:", "Components:", "Duration:"]:
                labels.setdefault(text, i)
        if len(labels) != 4:
            unresolved.append({"entry": row["pk"], "page": page, "reason": "Could not unambiguously extract four header labels"})
            continue
        extracted = {}
        for label, pos in labels.items():
            end = next((i for i in range(pos + 1, len(parts)) if parts[i][0] in labels or (label == "Duration:" and i>pos+1 and "Cambria" in parts[i][1] and parts[i][2] == 10)), len(parts))
            extracted[label] = " ".join(p[0] for p in parts[pos + 1:end])
        header = " ".join(p[0] for p in parts[:labels["Casting Time:"]])
        def compare(field, expected, source_text):
            check = dict(entry=row["pk"], field=field, observed=fields[field], expected=expected, page=page, printed=source_text)
            checks.append(check)
            if fields[field] != expected:
                failures.append(check)
        level = re.search(r"Level ([1-9])", header)
        compare("level", int(level[1]) if level else 0, header)
        school = re.search(r"\b(Abjuration|Conjuration|Divination|Enchantment|Evocation|Illusion|Necromancy|Transmutation)\b", header, re.I)
        if school: compare("school", school[1].lower(), header)
        else: unresolved.append({"entry": row["pk"], "page": page, "reason": "School not parsed"})
        classes = re.search(r"\(([^)]+)\)", header)
        if classes:
            expected = sorted("srd-2024_" + text.strip().lower() for text in classes[1].split(","))
            check = dict(entry=row["pk"], field="classes", observed=sorted(fields["classes"]), expected=expected, page=page, printed=header)
            checks.append(check)
            if check["observed"] != expected: failures.append(check)
        else: unresolved.append({"entry": row["pk"], "page": page, "reason": "Class list not parsed"})
        components = extracted["Components:"]
        if not components.strip():
            unresolved.append({"entry": row["pk"], "page": page, "reason": "Components could not be extracted"})
            continue
        prefix = components.split("(", 1)[0]
        for field, symbol in [("verbal", "V"), ("somatic", "S"), ("material", "M")]:
            compare(field, bool(re.search(r"\b" + symbol + r"\b", prefix)), components)
        compare("material_consumed", "consum" in components.lower(), components)
        costs = re.findall(r"\b([\d,]+)\+? GP\b", components)
        if len(costs) > 1:
            expected = priced_components(row['pk'], components)
            annotation = next((a for a in corrections['annotations'] if a['model']==row['model'] and a['key']==row['pk'] and 'materialRequirements' in a), None)
            observed = [{k:v for k,v in part.items() if k!='detail'} for part in annotation['materialRequirements']] if annotation else None
            if expected is None:
                unresolved.append({"entry": row["pk"], "page": page, "reason": "Multi-component header did not match an exact reviewed grammar", "printed": components})
            else:
                check=dict(entry=row['pk'],field='materialRequirements',observed=observed,expected=expected,page=page,printed=components)
                checks.append(check)
                if observed != expected: failures.append(check)
                compare('material_cost',None,components)
        elif costs:
            # Exact textual lower-bound GP amount, not an authored shop valuation.
            expected = str(int(costs[0].replace(",", "")))
            compare("material_cost", expected, components)
        compare("ritual", "ritual" in extracted["Casting Time:"].lower(), extracted["Casting Time:"])
        compare("concentration", "concentration" in extracted["Duration:"].lower(), extracted["Duration:"])
        # Duration is the printed maximum; concentration is a separate field.
        # Preserve compound casting choices and the full reaction trigger text.
        duration=re.sub(r'^Concentration,?\s*', '', extracted['Duration:'],flags=re.I)
        duration=re.sub(r'^up to\s+', '', duration,flags=re.I)
        casting=re.sub(r'\s+or Ritual\b','',extracted['Casting Time:'],flags=re.I)
        casting=re.sub(r'([a-z])\s+-\s+([a-z])',r'\1\2',casting)
        casting,separator,trigger=casting.partition(',') if re.match(r'^(?:1 )?Reaction\b',casting,re.I) else (casting,'','')
        casting=re.sub(r'^1 (?=(?:Action|Bonus Action|Reaction)\b)','',casting,flags=re.I)
        for field,expected,printed_value in [('duration',duration,extracted['Duration:']),('casting_time',casting.strip(),extracted['Casting Time:']),('reaction_condition',trigger.strip() if separator else None,extracted['Casting Time:'])]:
            check=dict(entry=row['pk'],field=field,observed=fields[field],expected=expected,page=page,printed=printed_value)
            checks.append(check)
            if key(fields[field] or '')!=key(expected or ''):failures.append(check)
        printed_range = extracted["Range:"]
        numeric=re.fullmatch(r'(\d[\d,]*) (feet|mile|miles)',printed_range,re.I)
        if numeric:
            distance=int(numeric[1].replace(',',''))*(5280 if numeric[2].lower().startswith('mile') else 1)
            compare('range',distance,printed_range);compare('range_unit','feet',printed_range)
        elif printed_range in ['Self','Touch','Sight','Special','Unlimited']:
            # Zero with no unit is the retained nonnumeric sentinel, not zero feet.
            compare('range',0,printed_range);compare('range_unit',None,printed_range)
        else:unresolved.append(dict(entry=row['pk'],field='$range',page=page,reason='No independent numeric/nonnumeric range grammar',printed=printed_range))
        if key(fields["range_text"]) != key(printed_range):
            failures.append(dict(entry=row["pk"], field="range_text", observed=fields["range_text"], expected=printed_range, page=page, printed=printed_range))
        checks.append(dict(entry=row["pk"], field="range_text", observed=fields["range_text"], expected=printed_range, page=page, printed=printed_range))
    return dict(formatVersion=1, sourceCommit=COMMIT, pdfSha256=PDF_SHA, correctionRevision=corrections["revision"],
                correctionFileSha256=hashlib.sha256((ROOT / "data/corrections/srd-5.2.1/corrections.json").read_bytes()).hexdigest(),
                scope="All 339 spell headers: level, school, class list, V/S/M, consumption, priced material lower bound, ritual, concentration, maximum duration, complete casting-time choices/reaction trigger and textual/numeric range with mile conversion. Zero and null unit denote a nonnumeric range sentinel, whose meaning is in range_text. No body/target/damage/casting-option or other-category semantic certification.",
                spells=len(starts), checkCount=len(checks), failures=failures, unresolved=unresolved,
                failureFields=dict(sorted(Counter(f["field"] for f in failures).items())),
                checks=checks, baselineComplete=False)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--pdf", type=Path, default=ROOT / ".cache/s01/SRD_CC_v5.2.1.pdf")
    parser.add_argument("--write", action="store_true")
    args = parser.parse_args()
    result = evidence(args.pdf)
    expected = json.dumps(result, ensure_ascii=False, indent=2) + "\n"
    path = HERE / "s03-spell-parity.json"
    if args.write: path.write_text(expected, encoding="utf-8", newline="\n")
    elif path.read_text(encoding="utf-8") != expected: raise SystemExit("Spell parity evidence differs; review before --write")
    print(json.dumps({k: result[k] for k in ["spells", "checkCount", "failureFields", "unresolved", "baselineComplete"]}))
