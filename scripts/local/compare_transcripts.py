"""書き起こしを、読み(カタカナ。MeCab)にして比べる。

使い方: .local-tools/venv/bin/python scripts/local/compare_transcripts.py <id>(baseline.json の id) [<id> ...]
比べる物: Whisper 設定A / 設定B / 今の Gemini の聞き取り(プロジェクトの segments の speechText)
  Gemini と比べる時は、Whisper の言葉のうち Gemini 版で残した範囲(言い間違いを切った後の segments)に入る物だけ
出す数: 読みの文字数、2つの間の食い違い(編集距離)と一致度、食い違う所の一覧(秒つき)
"""
import difflib
import json
import re
import sys
from pathlib import Path

import fugashi

ROOT = Path(__file__).resolve().parents[2]
tagger = fugashi.Tagger()  # MeCab + unidic-lite。文脈で読みを決める(pykakasi は「出っ歯」を「しゅつは」と読んだので替えた)
DROP = re.compile(r"[\s、。,.!?！？「」『』()（）・…ー〜~\-]")


def reading(text: str) -> str:
    return DROP.sub("", "".join((word.feature.kana or word.surface) for word in tagger(text)))


def kept_ranges(project: Path):
    data = json.loads(project.read_text())
    return [(seg["startFromSeconds"], seg["startFromSeconds"] + seg["durationInSeconds"]) for seg in data["segments"]]


def units_whisper(path: Path, ranges=None):
    """読みは文のまとまりごとに付ける(言葉ごとに読むと「矯」「正」が「タダシ」になる)。
    ranges があれば、その範囲(Gemini 版で残した所)に真ん中が入る言葉だけをつないだまとまりにする。"""
    data = json.loads(path.read_text())
    units = []
    for seg in data["segments"]:
        words = [w for w in seg["words"] if ranges is None or any(a <= (w["start"] + w["end"]) / 2 < b for a, b in ranges)]
        if words:
            units.append((words[0]["start"], "".join(w["word"] for w in words)))
    return units


def units_gemini(project: Path):
    data = json.loads(project.read_text())
    return [(seg["startFromSeconds"], seg.get("speechText") or seg.get("caption") or "") for seg in data["segments"]]


def flatten(units):
    """読みの文字列と、文字ごとの秒。"""
    chars, times = [], []
    for start, text in units:
        r = reading(text)
        chars.append(r)
        times.extend([start] * len(r))
    return "".join(chars), times


def compare(a, b):
    (sa, ta), (sb, tb) = a, b
    matcher = difflib.SequenceMatcher(None, sa, sb, autojunk=False)
    diffs = []
    distance = 0
    for op, i1, i2, j1, j2 in matcher.get_opcodes():
        if op == "equal":
            continue
        distance += max(i2 - i1, j2 - j1)
        at = ta[i1] if i1 < len(ta) else (tb[j1] if j1 < len(tb) else None)
        diffs.append({"sec": at, "a": sa[i1:i2], "b": sb[j1:j2]})
    base = max(len(sa), len(sb), 1)
    return {"lenA": len(sa), "lenB": len(sb), "distance": distance, "agreement": round(1 - distance / base, 3), "spots": len(diffs), "diffs": diffs}


def main():
    baseline = {item["id"]: item for item in json.loads((ROOT / "data/local-gen/baseline.json").read_text())["items"]}
    out = {}
    for vid in sys.argv[1:]:
        tdir = ROOT / "data/local-gen/transcripts"
        project = ROOT / baseline[vid]["project"]
        ranges = kept_ranges(project)
        wa = flatten(units_whisper(tdir / f"{vid}_A.json"))
        wb = flatten(units_whisper(tdir / f"{vid}_B.json"))
        gm = flatten(units_gemini(project))
        wa_kept = flatten(units_whisper(tdir / f"{vid}_A.json", ranges))
        wb_kept = flatten(units_whisper(tdir / f"{vid}_B.json", ranges))
        out[vid] = {"A_vs_B": compare(wa, wb), "A_vs_Gemini": compare(wa_kept, gm), "B_vs_Gemini": compare(wb_kept, gm)}
        for key, value in out[vid].items():
            print(vid, key, {k: value[k] for k in ("lenA", "lenB", "distance", "agreement", "spots")})
    (ROOT / "data/local-gen/transcripts/compare.json").write_text(json.dumps(out, ensure_ascii=False, indent=1))


if __name__ == "__main__":
    main()
