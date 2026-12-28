"""Whisper A・B と Gemini 版の聞き取りを、Whisper Aのかたまりごとに並べる(人が読んで誤りを数えるため)。
使い方: python scripts/local/side_by_side.py <id>"""
import json, sys
from pathlib import Path
ROOT = Path(__file__).resolve().parents[2]
vid = sys.argv[1]
base = {i["id"]: i for i in json.loads((ROOT / "data/local-gen/baseline.json").read_text())["items"]}[vid]
A = json.loads((ROOT / f"data/local-gen/transcripts/{vid}_A.json").read_text())["segments"]
B = json.loads((ROOT / f"data/local-gen/transcripts/{vid}_{sys.argv[2] if len(sys.argv) > 2 else 'B'}.json").read_text())["segments"]
G = json.loads((ROOT / base["project"]).read_text())["segments"]
def within(items, a, b, start, end):
    return "".join(x[2] for x in items if a <= (x[0] + x[1]) / 2 < b)
bw = [(w["start"], w["end"], w["word"]) for s in B for w in s["words"]] or [(s["start"], s["end"], s["text"]) for s in B]  # 言葉ごとの時刻が無い時(kotoba)は文ごと
gw = [(g["startFromSeconds"], g["startFromSeconds"] + g["durationInSeconds"], g.get("speechText") or "") for g in G]
for i, s in enumerate(A):
    a, b = s["start"], (A[i + 1]["start"] if i + 1 < len(A) else 1e9)
    print(f"{i+1:>2} {s['start']:6.2f} A: {s['text']}")
    print(f"          {sys.argv[2] if len(sys.argv) > 2 else 'B'}: {within(bw, a, b, 0, 0)}")
    print(f"          G: {within(gw, a, b, 0, 0)}")
