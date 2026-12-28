"""素材ごとの言葉の一覧(2026-12-28 決め3)。手本の字幕・タイトル(画面の文字を Apple Vision で読む)と歯科の一覧から作る。
その素材の Gemini 版の答えから取った言葉は入れない(正解を見て解く形になるため)。

使い方: .local-tools/venv/bin/python scripts/local/glossary.py <id>  → data/local-gen/glossary/<id>.json
"""
import json, re, subprocess, sys, tempfile
from pathlib import Path
import cv2, fugashi

ROOT = Path(__file__).resolve().parents[2]
tagger = fugashi.Tagger()
STEP = 0.5


def screen_texts(video: str):
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        t = 0.0
        while t * fps < total:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, frame = cap.read()
            if not ok:
                break
            name = f"{tmp}/{int(t * 10):05d}.jpg"
            cv2.imwrite(name, frame)
            files.append((t, name))
            t += STEP
        out = subprocess.run(["osascript", "-l", "JavaScript", str(ROOT / "scripts/local/ocr.js"), *[f for _, f in files]], capture_output=True, text=True, check=True).stdout
    seen = {}
    for (t, _), line in zip(files, out.strip().split("\n")):
        for item in json.loads(line)["lines"]:
            if item["conf"] < 0.5 or len(item["text"]) < 2:
                continue
            entry = seen.setdefault(item["text"], {"text": item["text"], "first": t, "count": 0, "y": round(item["y"], 1), "h": round(item["h"], 1)})
            entry["count"] += 1
    return sorted(seen.values(), key=lambda e: e["first"])


def words_of(text: str):
    """名詞のつながり(例: 矯正 治療 → 矯正治療)とカタカナ語を取り出す。"""
    words, run = [], []
    for w in tagger(text):
        if w.feature.pos1 == "名詞" and w.feature.pos2 not in ("数詞", "代名詞", "非自立可能"):
            run.append(w.surface)
        else:
            if run:
                words.append("".join(run))
            run = []
    if run:
        words.append("".join(run))
    # 日本語を含まない言葉(TikTok の名前・英字の読み崩れ)は外す
    return [w for w in words if len(w) >= 2 and re.search(r"[ぁ-んァ-ヶ一-龠]", w)]


def main():
    vid = sys.argv[1]
    items = {i["id"]: i for i in json.loads((ROOT / "data/local-gen/baseline.json").read_text())["items"]}
    # 比べる元の一覧に無い素材(アプリから入れた物。手順9)は data/local-gen/sources/<id>.json から引く
    item = items[vid] if vid in items else json.loads((ROOT / "data/local-gen/sources" / f"{vid}.json").read_text())
    texts = screen_texts(item["reference"])
    # タイトル: 画面の上の方(30%より上)に長く出ている文字
    longest = max((t["count"] for t in texts), default=0)
    title = [t["text"] for t in texts if t["y"] < 30 and t["count"] >= max(4, longest * 0.5)]
    dental = [w.strip() for w in (ROOT / "data/local-gen/glossary-dental.txt").read_text().replace("\n", "").split("、") if w.strip()]
    from_reference = []
    for t in texts:
        for w in words_of(t["text"]):
            if w not in from_reference:
                from_reference.append(w)
    words = []
    for w in title + from_reference + dental:
        if w not in words:
            words.append(w)
    result = {"id": vid, "reference": item["reference"], "title": title, "screenTexts": texts, "fromReference": from_reference, "dental": dental, "words": words,
              "note": "手本の画面の文字(Apple Vision)と歯科の一覧だけから作った。素材の Gemini 版の答えは使っていない"}
    out = ROOT / "data/local-gen/glossary" / f"{vid}.json"
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(json.dumps(result, ensure_ascii=False, indent=1))
    print(f"{out}: 画面の文字 {len(texts)}種・タイトル {title}・手本から {len(from_reference)}語・合わせて {len(words)}語")


if __name__ == "__main__":
    main()
