"""固有名の一覧と、読みの照らし合わせ(2026-12-29 MASAKIさんの決め 1〜5)。

一覧の作り(build):
  - 手本の画面の文字(Apple Vision で読んだ物。glossary/<id>.json の screenTexts)の名詞のつながりのうち、固有名詞を含む物。
    読み違いを避けるため、画面に 3回以上(0.5秒ごとに数えて 1.5秒以上)出た物だけ
  - 本人の入力(data/local-gen/proper-nouns-input.json。全部の素材に入る)
  - 素材の Gemini 版の答えからは取らない
  各語に、正式な表記の出どころ(source)を書く。
  使い方: .local-tools/venv/bin/python scripts/local/proper_nouns.py build <id>  → data/local-gen/proper-nouns/<id>.json

読み(reading): 標準入力の JSON {"texts": [...]} → {"readings": [...]}(カタカナ。「。」と空白は除く)

題・項目名の枠の直し(fix): 標準入力の JSON {"texts": [...], "names": [{"official": ..., "source": ...}]}
  → {"texts": [...], "fixes": [{"index", "from", "to", "source"}]}
  文の中に、読みが一覧の名前と同じで、表記(「。」と空白を除く)が違う所があれば、一覧の表記に置き換える。
  特定の言葉だけを直す決まりは書かない(一覧と読みだけで決める)。
"""
import json, re, sys
from pathlib import Path
import fugashi

ROOT = Path(__file__).resolve().parents[2]
tagger = fugashi.Tagger()
MIN_COUNT = 3
STRIP = re.compile(r"[。．\s　]")


def norm(text: str) -> str:
    return STRIP.sub("", text)


def to_kata(text: str) -> str:
    return "".join(chr(ord(c) + 0x60) if "ぁ" <= c <= "ゖ" else c for c in text)


def tokens(text: str):
    out = []
    for w in tagger(norm(text)):
        kana = w.feature.kana if getattr(w.feature, "kana", None) not in (None, "*") else None
        out.append((w.surface, to_kata(kana or w.surface)))
    return out


def reading(text: str) -> str:
    return "".join(r for _, r in tokens(text))


def proper_runs(text: str):
    """名詞のつながりのうち、固有名詞を1つ以上含む物。"""
    runs, run, has = [], [], False
    for w in tagger(text):
        if w.feature.pos1 == "名詞" and w.feature.pos2 not in ("数詞", "代名詞", "非自立可能"):
            run.append(w.surface)
            has = has or w.feature.pos2 == "固有名詞"
        else:
            if run and has:
                runs.append("".join(run))
            run, has = [], False
    if run and has:
        runs.append("".join(run))
    return [r for r in runs if len(r) >= 2 and re.search(r"[ぁ-んァ-ヶ一-龠]", r)]


def build(vid: str):
    glossary = json.loads((ROOT / "data/local-gen/glossary" / f"{vid}.json").read_text())
    entries = {}
    for t in glossary["screenTexts"]:
        if t["count"] < MIN_COUNT:
            continue
        for run in proper_runs(t["text"]):
            e = entries.setdefault(run, {"official": run, "reading": reading(run), "source": "手本の画面の文字(Apple Vision で読んだ物)", "firstSeconds": t["first"], "count": 0})
            e["count"] += t["count"]
    names = list(entries.values())
    user = ROOT / "data/local-gen/proper-nouns-input.json"
    if user.exists():
        for e in json.loads(user.read_text()).get("entries", []):
            names = [n for n in names if norm(n["official"]) != norm(e["official"])]
            names.append({"official": e["official"], "reading": reading(e["official"]), "source": f"本人の入力{'(' + e['note'] + ')' if e.get('note') else ''}"})
    out = ROOT / "data/local-gen/proper-nouns" / f"{vid}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps({"id": vid, "names": names, "note": "手本の画面の文字(3回以上)と本人の入力だけから作った。素材の Gemini 版の答えは使っていない"}, ensure_ascii=False, indent=1))
    print(f"{out}: {len(names)}語 {[n['official'] for n in names]}")


def fix(payload):
    names = [dict(n, reading=n.get("reading") or reading(n["official"])) for n in payload["names"]]
    texts, fixes = [], []
    for i, text in enumerate(payload["texts"]):
        toks = tokens(text)
        new = text
        for n in names:
            target = n["reading"]
            if not target:
                continue
            for a in range(len(toks)):
                acc, surf = "", ""
                for b in range(a, len(toks)):
                    acc += toks[b][1]
                    surf += toks[b][0]
                    if len(acc) >= len(target):
                        break
                if acc == target and surf != norm(n["official"]) and surf in new:
                    new = new.replace(surf, n["official"], 1)
                    fixes.append({"index": i, "from": surf, "to": n["official"], "source": n["source"]})
        texts.append(new)
    return {"texts": texts, "fixes": fixes}


if __name__ == "__main__":
    mode = sys.argv[1]
    if mode == "build":
        build(sys.argv[2])
    elif mode == "reading":
        print(json.dumps({"readings": [reading(t) for t in json.load(sys.stdin)["texts"]]}, ensure_ascii=False))
    elif mode == "fix":
        print(json.dumps(fix(json.load(sys.stdin)), ensure_ascii=False))
