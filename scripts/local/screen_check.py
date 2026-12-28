"""書き出した動画の字幕を、字幕ごとの真ん中のコマで読み、データの字幕と比べる(2026-12-29 ピース: 静止画が要る所は字幕ごとの真ん中のコマを使う)。

使い方: .local-tools/venv/bin/python scripts/local/screen_check.py <書き出した動画> <プロジェクト .json> <出力 .json>
- 字幕ごとに、出来た動画の時間の真ん中のコマを1枚取り、Apple Vision(scripts/local/ocr.js)で読む
- 強調でない字幕は字幕の位置のまわり(縦 -12〜+18%・横は字幕の幅+10%)だけを読む。強調の字幕は画面全体を読む
- 読めた字に、データの字幕の字が8割以上順に入っていなければ「画面の字幕の違い」
AI は使わない。読み取りの間違い(縁の太い字・飾りの字)も「違い」に出るので、出た物は人が見る。
"""
import difflib
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FFMPEG = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffmpeg"
ENV = {"DYLD_LIBRARY_PATH": str(FFMPEG.parent)}
DROP = re.compile(r"[\s　、。,.!?！？「」『』()（）・…〜~\-ー]")
NEAR = 0.8


def norm(text):
    return DROP.sub("", text or "")


def covered(part, whole):
    if not part:
        return 1.0
    return sum(b.size for b in difflib.SequenceMatcher(None, part, whole, autojunk=False).get_matching_blocks()) / len(part)


def main():
    video, project_file, out_file = sys.argv[1:4]
    project = json.loads(Path(project_file).read_text())
    clips = project.get("segments") or project.get("clips") or []
    y = float(project.get("captionYPercent") or 50)
    layout = project.get("captionLayout") or {}
    cx, width = float(layout.get("xPercent", 50)), min(100.0, float(layout.get("maxWidthPercent", 80)) + 10)
    items, t = [], 0.0
    for i, clip in enumerate(clips):
        d = float(clip.get("durationInSeconds", 0))
        if norm(clip.get("caption")):
            items.append({"clip": i + 1, "seconds": round(t + d / 2, 2), "caption": clip["caption"], "emphasis": bool(clip.get("captionEmphasis"))})
        t += d
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        for item in items:
            f = f"{tmp}/{item['clip']}.png"
            crop = "" if item["emphasis"] else f",crop=iw*{width / 100:.3f}:ih*0.30:iw*{max(0.0, cx - width / 2) / 100:.3f}:ih*{max(0.0, y - 12) / 100:.3f}"
            subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-ss", str(item["seconds"]), "-i", video, "-frames:v", "1", "-vf", "scale=iw:ih" + crop, f], check=True, env=ENV)
            files.append(f)
        lines = []
        for k in range(0, len(files), 40):
            out = subprocess.run(["osascript", "-l", "JavaScript", str(ROOT / "scripts/local/ocr.js"), *files[k:k + 40]], capture_output=True, text=True, check=True).stdout
            lines += [json.loads(line) for line in out.strip().split("\n") if line.strip()]
    by_file = {r["file"]: r["lines"] for r in lines}
    findings = []
    for item, f in zip(items, files):
        seen = "".join(l["text"] for l in by_file.get(f, []))
        c = covered(norm(item["caption"]), norm(seen))
        item["screen"] = seen
        item["match"] = round(c, 2)
        if c < NEAR:
            findings.append({"kind": "画面の字幕の違い", "clip": item["clip"], "seconds": item["seconds"], "caption": item["caption"],
                             "detail": f"データの字幕「{item['caption']}」/ 画面で読めた字「{seen}」(合う割合 {c:.2f})", "counted": True})
    result = {"video": video, "checked": len(items), "counts": {"画面の字幕の違い": len(findings)}, "findings": findings, "items": items}
    Path(out_file).write_text(json.dumps(result, ensure_ascii=False, indent=1))
    print(json.dumps({"checked": len(items), "counts": result["counts"]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
