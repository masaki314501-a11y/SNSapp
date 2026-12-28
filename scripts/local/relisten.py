"""聞き直し(候補D)。回1の前にプログラムで入れる(2026-12-28 決め2)。

使い方: .local-tools/venv/bin/python scripts/local/relisten.py <id>  → data/local-gen/transcripts/<id>_D.json
対象(Whisper A のかたまりごと):
  - A と B の読みが食い違う所
  - 一覧の言葉と読みが近いのに一致しない所(読み3字以上の言葉で、似かたが 0.75 以上1未満、その言葉が入っていない)
  - 短すぎる・空の所(読みが2字以下、または 1秒あたり3字未満)
聞き直し: 前後1.5秒広げて切り出し、large-v3 に一覧の言葉を hotwords として渡す(この短い聞き直しだけ。「誘導あり」の印)。
  切り出した中から、元のかたまりの時刻に入る言葉だけを候補Dにする。
選べる印: D の読みが A か B の読みと近い(似かた 0.5 以上)時だけ selectable=true。
"""
import difflib
import json
import subprocess
import sys
import tempfile
from pathlib import Path

import fugashi
from faster_whisper import WhisperModel

ROOT = Path(__file__).resolve().parents[2]
FFMPEG = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffmpeg"
ENV = {"DYLD_LIBRARY_PATH": str(FFMPEG.parent)}
PAD = 1.5
NEAR_GLOSSARY = 0.75  # 0.6 では「1位」「おじ」「ゴール」など短い言葉がどこにでも似て、41個中37個が対象になった
NEAR_AB = 0.5
tagger = fugashi.Tagger()
PUNCT = set("、。,.!?！？「」『』()（）・…ー〜~- 　")


def reading(text: str) -> str:
    return "".join(ch for ch in "".join((w.feature.kana or w.surface) for w in tagger(text)) if ch not in PUNCT)


def sim(a: str, b: str) -> float:
    return difflib.SequenceMatcher(None, a, b, autojunk=False).ratio() if (a or b) else 1.0


def near_miss(seg_reading: str, seg_text: str, glossary):
    """一覧の言葉で、かたまりの読みの中に似た並び(同じ長さ±1)があるのに、その言葉が入っていない物。"""
    hits = []
    for word, word_reading in glossary:
        if len(word_reading) < 3 or word in seg_text:  # 読み2字以下の言葉は似やすいので見ない
            continue
        n = len(word_reading)
        best = 0.0
        for size in (n - 1, n, n + 1):
            for i in range(0, max(1, len(seg_reading) - size + 1)):
                best = max(best, sim(seg_reading[i:i + size], word_reading))
        if NEAR_GLOSSARY <= best < 1.0:
            hits.append((word, round(best, 2)))
    return hits


def main():
    vid = sys.argv[1]
    items = {i["id"]: i for i in json.loads((ROOT / "data/local-gen/baseline.json").read_text())["items"]}
    # 比べる元の一覧に無い素材(アプリから入れた物。手順9)は data/local-gen/sources/<id>.json から引く
    item = items[vid] if vid in items else json.loads((ROOT / "data/local-gen/sources" / f"{vid}.json").read_text())
    video = ROOT / "public" / json.loads((ROOT / item["project"]).read_text())["videoPath"]
    tdir = ROOT / "data/local-gen/transcripts"
    A = json.loads((tdir / f"{vid}_A.json").read_text())["segments"]
    B = json.loads((tdir / f"{vid}_B.json").read_text())["segments"]
    words = json.loads((ROOT / "data/local-gen/glossary" / f"{vid}.json").read_text())["words"]
    glossary = [(w, reading(w)) for w in words]
    b_words = [w for s in B for w in s["words"]]
    targets = []
    for i, seg in enumerate(A):
        end = A[i + 1]["start"] if i + 1 < len(A) else 1e9
        b_text = "".join(w["word"] for w in b_words if seg["start"] <= (w["start"] + w["end"]) / 2 < end)
        ra, rb = reading(seg["text"]), reading(b_text)
        reasons = []
        if ra != rb:
            reasons.append("AとBの読みが食い違う")
        misses = near_miss(ra, seg["text"], glossary)
        if misses:
            reasons.append("一覧の言葉と読みが近いのに一致しない: " + "・".join(f"{w}({s})" for w, s in misses))
        duration = max(seg["end"] - seg["start"], 0.01)
        if len(ra) <= 2 or len(ra) / duration < 3:
            reasons.append(f"短すぎる・空(読み{len(ra)}字・{duration:.2f}秒)")
        if reasons:
            targets.append({"index": i + 1, "start": seg["start"], "end": seg["end"], "A": seg["text"], "B": b_text, "readingA": ra, "readingB": rb, "reasons": reasons,
                            "hint": [w for w, _ in misses]})
    print(f"{vid}: 聞き直す所 {len(targets)}", flush=True)
    model = WhisperModel("large-v3", device="cpu", compute_type="int8")
    title = json.loads((ROOT / "data/local-gen/glossary" / f"{vid}.json").read_text())["title"]
    with tempfile.TemporaryDirectory() as tmp:
        for target in targets:
            clip_start = max(0.0, target["start"] - PAD)
            wav = f"{tmp}/c.wav"
            subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-ss", str(clip_start), "-t", str(target["end"] + PAD - clip_start), "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", wav], check=True, env=ENV)
            # hotwords: 近かった言葉を先に、続けて一覧の言葉(長いと短い切り出しでも答えが長く続き遅くなったので 120字まで)
            hot = ""
            for w in target["hint"] + [w for w, _ in glossary]:
                if w not in hot and len(hot) + len(w) + 1 <= 120:
                    hot += w + " "
            segments, _ = model.transcribe(wav, language="ja", word_timestamps=True, beam_size=5, condition_on_previous_text=False, hotwords=hot.strip(), max_new_tokens=60)
            print(f"  {target['index']}: {target['reasons'][0][:20]}", flush=True)
            clip_words = [w for s in segments for w in (s.words or [])]
            d_text = "".join(w.word for w in clip_words if target["start"] - 0.3 <= clip_start + (w.start + w.end) / 2 < target["end"] + 0.3)
            rd = reading(d_text)
            target["D"] = d_text
            target["readingD"] = rd
            target["clipText"] = "".join(w.word for w in clip_words)
            target["guided"] = True
            target["similarityToA"] = round(sim(rd, target["readingA"]), 2)
            target["similarityToB"] = round(sim(rd, target["readingB"]), 2)
            target["selectable"] = max(target["similarityToA"], target["similarityToB"]) >= NEAR_AB
    (tdir / f"{vid}_D.json").write_text(json.dumps({"pad": PAD, "nearGlossary": NEAR_GLOSSARY, "nearAB": NEAR_AB, "title": title, "targets": targets}, ensure_ascii=False, indent=1))
    print(f"{vid}: 聞き直し {len(targets)}か所(Aのかたまり {len(A)}個のうち)・選べる {sum(t['selectable'] for t in targets)}")


if __name__ == "__main__":
    main()
