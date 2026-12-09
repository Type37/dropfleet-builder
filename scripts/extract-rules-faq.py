#!/usr/bin/env python3
"""Lift the question-and-answer half of TTCombat's FAQ and Errata into data.

    PYTHONUTF8=1 python scripts/extract-rules-faq.py
    PYTHONUTF8=1 python scripts/extract-rules-faq.py --pdf <faq.pdf> --out data/rules-faq.json --dry

Only the FAQ half is taken. The Errata half amends the printed rulebook, and the
rulebook the app reproduces (data/rules-wiki.json, edition 2.4.1) already carries
those amendments: on 2026-12-09, 116 of the 120 quoted replacement texts in the
v1.4.1 errata were found word for word in it. The four that were not: the two
Gather Intel amendments (the book merges them), Orbital Decay (in a table, same
5+), and 14.1.21 Reinforced Armour, where the FAQ and the rulebook disagree (see
REVIEW below).

What is kept
------------
Only the questions TTCombat marks as new to the current edition of the
document (printed in blue; earlier answers are green), and of those only the
ones whose answer is not already written in the rulebook or on the card in
question.

What is left out, and why
-------------------------
  * Every green question: answered in an earlier edition of the FAQ.
  * Anything TTCombat struck through. The PDF marks a withdrawn entry with a
    strikethrough (a thin horizontal rule drawn across the text) and usually an
    "r1.x" prefix. pdftotext loses the rule, so lines are read with PyMuPDF and
    any line a rule crosses through its middle is dropped. Three withdrawn
    answers carry no "r" prefix at all (Weapons Hack to 0 uses, Boarding Pods on
    your own Ships, the old Mine explosion point), so the prefix alone is not
    enough.
  * Miscellaneous Questions: bases, starter ships and the printed cover. Product
    questions, not rules.
  * OMIT below: answers still printed as current that the 2.4.1 rulebook now
    contradicts. Each names the section that overrules it.
  * ALREADY below: blue answers the rulebook or a card already gives. Each
    names where.
  * A question printed twice with the same answer appears once.

Everything kept is copied, not paraphrased.
"""
import argparse
import json
import re
import sys
import unicodedata

import fitz

SRC_DEFAULT = "Rules-Mechanics-PDFs/Dropfleet_Commander_FAQ_v1.4.1.pdf"
OUT_DEFAULT = "data/rules-faq.json"
VERSION = "1.4.1"

OMIT_GROUPS = {
    "Miscellaneous Questions": "Product and hobby questions, not rules.",
}

# Question (as printed, curly apostrophes and all, whitespace collapsed) -> why.
OMIT = {
    "Which player allocates damage from attacks, for example when there’s damage from a high damage focused weapon and a lot of weaker non-focused weapons?":
        "Rulebook 7.3.5 now fixes the allocation order (greatest damage first, to the Ship with the least Hull left); the attacker no longer chooses.",
    "When do Fighters and Bombers form wings?":
        "Rulebook 8.3.3 and 8.3.4 now form Wings first, before movement; this answer says after.",
    "When Fighters and Bombers deploy, can they immediately form a wing or join another in range?":
        "Built on forming Wings after movement, which 8.3.3 and 8.3.4 reversed.",
    "When do Fighters and Bombers divide into separate wings?":
        "Rulebook 8.3.2 now divides Wings in the Form Wings step, placed in base contact; this answer places them within Thrust at the start of movement (the matching erratum was struck in v1.4, this answer was not).",
    "Are tokens gained from the Status rule Crippling Effect tokens?":
        "Rulebook 14.2.27 Status now says these tokens are counted separately from normal Crippling Effects; this answer says yes.",
    "Can I use a Shield Save against a Core hit?":
        "Rulebook 14.1.16 Shield-X now bars Shield saves against Core hits from Boarding Actions and Saturation Fire; this answer says any damage type.",
    "How much of an attack can a Shield Save be used against, a single weapon, or the entire attack?":
        "Asks about declaring Shield saves per attack; 14.1.16 replaced that with a shields token raised at the start of an activation.",
}

# Blue questions whose answer the app already shows: question prefix -> where.
# Matched on letters and digits only, so curly quotes and dashes don't matter.
ALREADY = {
    "Is a Space Station a City?":
        "Rulebook 11 Dropsites: Dropsites are either Space Stations or Cities.",
    "How do modifiers work?":
        "Rulebook 2.1.1 Dice Roll Modifiers: total every modifier before rolling, never better than 2+ or worse than 6+.",
    "When a Ship in Atmosphere moves, does it move 2":
        "Rulebook 3.1.2.1 Atmospheric Penalties, Drag: a Ship in Atmosphere moves at most 2 inches.",
    "When I move a Group and a Ship is directly in front of it":
        "Rulebook 7.2 Move: Ships move through other Ships, and only stop short when there is no room within the Order's distance.",
    "Can you choose an Order which you know will cause Ships to move out of coherency":
        "Rulebook 3.2.1.2 Coherency: a Group may not end its movement out of Coherency if it is possible not to.",
    "Do you have to re-roll all dice in the hit roll when using the Scourge Point Blank Death":
        "The Point Blank Death card: re-roll the hit roll for all weapons assigned to that enemy Group.",
    "Does Esoteric Ammunition increase the Critical value":
        "The Esoteric Ammunition card: a weapon that already has Critical raises its X value by 1.",
    "If a Crippled Ship is brought back above half Hull":
        "Rulebook 7.3.6 Roll for Crippling Effects: a Crippled Ship stays Crippled for the rest of the game.",
    "When I have to deploy Battalions to a Dropsite, can I put them on a Feature":
        "Rulebook 7.4.1 Deploying Battalions: you may deploy them to a specific Feature on that Dropsite.",
    "Do you have to deal all of the damage to a dropsite for the Priority Target":
        "Rulebook 11.1 Control and Contest: the player that destroys a Dropsite has Levelled it.",
    "What happens when an opponent destroys a dropsite you have chosen for the Priority Target":
        "Rulebook 11.1 and 12.3.2: Priority Target scores a Dropsite you Levelled, and only the player that destroys it Levels it.",
    "Do you roll each dice for a Burnthrough-X weapon":
        "Rulebook 14.2.7 Burnthrough-X: roll attacks separately for each Burnthrough Weapon.",
}

NEW_COLOUR = 0x0092C8  # TTCombat's blue: "new to that edition of this document"


def letters(s):
    return re.sub(r"[^a-z0-9]+", "", s.lower())


def already(heading):
    h = letters(heading)
    return next((k for k in ALREADY if h.startswith(letters(k))), None)


# Kept, but worth a person's look.
REVIEW = {
    "14.1.21 Reinforced Armour":
        "FAQ errata: criticals need 1 more than usual. Rulebook 2.4.1: criticals only on 3 higher than Lock. "
        "Same result for a plain weapon, different for a weapon that already crits early. Both files carry "
        "the same upload stamp, so neither is clearly newer.",
}


def clean(s):
    s = "".join(ch for ch in s if not (0xE000 <= ord(ch) <= 0xF8FF))  # icon-font glyphs
    return re.sub(r"\s+", " ", s).strip()


def slug(s, n=60):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = re.sub(r"[^a-z0-9]+", "-", s).strip("-")
    return s[:n].rstrip("-")


def struck_rules(page):
    rules = []
    for d in page.get_drawings():
        for it in d["items"]:
            if it[0] == "l":
                a, b = it[1], it[2]
                if abs(a.y - b.y) < 1.5 and abs(a.x - b.x) > 4:
                    rules.append(fitz.Rect(min(a.x, b.x), a.y - 0.5, max(a.x, b.x), a.y + 0.5))
            elif it[0] == "re" and it[1].height < 2.0 and it[1].width > 4:
                rules.append(it[1])
    return rules


def is_struck(bb, rules):
    h = bb.height
    for r in rules:
        cy = (r.y0 + r.y1) / 2
        if min(r.x1, bb.x1) - max(r.x0, bb.x0) > 0.5 * bb.width and bb.y0 + 0.25 * h < cy < bb.y1 - 0.2 * h:
            return True
    return False


def lines_in_order(doc):
    """Every text line, left column then right, page by page, struck lines dropped."""
    for pno, page in enumerate(doc, 1):
        mid = page.rect.width / 2
        rules = struck_rules(page)
        out = []
        for block in page.get_text("dict")["blocks"]:
            for line in block.get("lines", []):
                spans = [s for s in line["spans"] if s["text"].strip()]
                if not spans:
                    continue
                bb = fitz.Rect(line["bbox"])
                first = spans[0]
                out.append({
                    "page": pno, "col": 0 if bb.x0 < mid - 5 else 1, "y": bb.y0, "y1": bb.y1,
                    "text": "".join(s["text"] for s in line["spans"]),
                    "font": first["font"], "size": round(first["size"], 1),
                    "white": first["color"] == 0xFFFFFF, "color": first["color"], "struck": is_struck(bb, rules),
                })
        out.sort(key=lambda l: (l["col"], l["y"]))
        yield from out


def kind_of(l):
    if l["white"]:
        return "skip"
    if l["font"].startswith("Arkhip"):
        return "group" if l["size"] >= 16 else "sub"
    if "SemiBold" in l["font"] or "Bold" in l["font"]:
        return "q"
    return "a"


def extract(pdf):
    doc = fitz.open(pdf)
    groups, report = [], {"struck": 0, "omitted": [], "dupes": [], "older": 0, "already": set()}
    started = False
    group = sub = q = None
    para, prev = None, None
    seen = set()

    def flush_para():
        nonlocal para
        if para and q is not None:
            text = clean(para["text"])
            if text:
                q["body"].append({"kind": para["kind"], "runs": [{"t": text}]})
        para = None

    def flush_q():
        nonlocal q
        flush_para()
        if q is None:
            return
        heading = clean(q["heading"])
        q["heading"] = heading
        target = sub if sub is not None else group
        why = OMIT_GROUPS.get(group["heading"]) if group else None
        why = why or OMIT.get(heading)
        hit = already(heading)
        if hit and not why:
            report["already"].add(hit)
            why = "Already in the app. " + ALREADY[hit]
        is_new = q.pop("new")
        key = (heading, json.dumps(q["body"], ensure_ascii=False))
        if why:
            report["omitted"].append({"q": heading, "why": why})
        elif not is_new:
            report["older"] += 1
        elif key in seen:
            report["dupes"].append(heading)
        elif target is not None and q["body"]:
            seen.add(key)
            q["id"] = f'{target["id"]}/{slug(heading)}'
            target["children"].append(q)
        q = None

    for l in lines_in_order(doc):
        k = kind_of(l)
        text = l["text"]
        if not started:
            if k == "group" and clean(text) == "Miscellaneous Questions":
                started = True
            else:
                continue
        if k == "skip":
            continue
        if l["struck"] or re.match(r"\s*r\.?\d", text):
            report["struck"] += 1
            # a struck question takes its (struck) answer with it; drop any open para
            continue
        if k == "group":
            flush_q()
            if prev == "group" and group is not None:
                group["heading"] = clean(group["heading"] + " " + text)
            else:
                group = {"id": "faq/" + slug(text), "heading": clean(text), "body": [], "children": []}
                groups.append(group)
                sub = None
        elif k == "sub":
            flush_q()
            if prev == "sub" and sub is not None:
                sub["heading"] = clean(sub["heading"] + " " + text)
                sub["id"] = f'{group["id"]}/{slug(sub["heading"])}'
            else:
                sub = {"id": f'{group["id"]}/{slug(text)}', "heading": clean(text), "body": [], "children": []}
                group["children"].append(sub)
        elif k == "q":
            if prev == "q" and q is not None and not q["body"] and para is None:
                q["heading"] += (" " if not q["heading"].endswith("-") else "") + text.strip()
            else:
                flush_q()
                q = {"heading": text.strip(), "body": [], "children": [], "new": l["color"] == NEW_COLOUR}
        else:
            if q is None:
                continue
            t = text.strip()
            bullet = bool(re.match(r"^[•●�]", t))
            light = "Light" in l["font"]
            # Body lines step 14.4pt; a paragraph break, an E.g. and each item of a
            # numbered list all step 17pt or more.
            gap = para is not None and (l["y"] - para["y"] > 16 or l["col"] != para["col"] or l["page"] != para["page"])
            new = (para is None or bullet or gap or (light != para["light"] and t[:4].lower() == "e.g."))
            if new:
                flush_para()
                para = {"kind": "li" if bullet else "p", "text": "", "light": light,
                        "col": l["col"], "page": l["page"], "y": l["y"]}
                if bullet:
                    t = t[1:].strip()
            if para["text"].endswith("-") and not para["text"].endswith(" -"):
                para["text"] += t
            else:
                para["text"] += (" " if para["text"] else "") + t
            para["y"], para["col"], para["page"] = l["y"], l["col"], l["page"]
        prev = k
    flush_q()
    groups = [g for g in groups if g["children"] and g["heading"] not in OMIT_GROUPS]
    for g in groups:
        g["children"] = [c for c in g["children"] if c.get("body") or c.get("children")]
    matched = {o["q"] for o in report["omitted"]}
    report["unmatched_omit"] = [q for q in OMIT if q not in matched] +         [k for k in ALREADY if k not in report["already"]]
    return groups, report


def main():
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--pdf", default=SRC_DEFAULT)
    ap.add_argument("--out", default=OUT_DEFAULT)
    ap.add_argument("--dry", action="store_true", help="write nothing")
    a = ap.parse_args()
    groups, report = extract(a.pdf)
    qs = sum(1 for g in groups for c in g["children"] for x in ([c] if c["body"] else c["children"]))
    data = {
        "game": "Dropfleet Commander", "book": "FAQ and Errata", "version": VERSION,
        "source": a.pdf.replace("\\", "/").rsplit("/", 1)[-1], "generator": "scripts/extract-rules-faq.py",
        "verbatim": True, "kept": "Questions new to this edition (blue) whose answer the rulebook and cards do not already give.",
        "omitted": report["omitted"], "review": REVIEW, "groups": groups,
    }
    print(f"{len(groups)} groups, {qs} questions kept, {len(report['omitted'])} omitted, "
          f"{report['older']} older (green) dropped, {report['struck']} struck lines dropped, "
          f"{len(report['dupes'])} duplicates")
    for d in report["dupes"]:
        print("  duplicate:", d)
    if report["unmatched_omit"]:
        print("OMIT entries that matched nothing:")
        for q in report["unmatched_omit"]:
            print("  ", q)
        sys.exit(1)
    if not a.dry:
        with open(a.out, "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
        print("wrote", a.out)


if __name__ == "__main__":
    main()
