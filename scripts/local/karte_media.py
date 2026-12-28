"""素材カルテの「測る所」(無料のプログラムだけ。2026-12-28〜)。

使い方: .local-tools/venv/bin/python scripts/local/karte_media.py <動画> <出力フォルダー>
出す物(<出力フォルダー>/media.json と stills/):
  - audio: 0.1秒ごとの音量(dB)・無音の区間(0.1秒ごとの音量が -40dB 未満の所が0.3秒以上)
  - faces: 顔の番号ごとの位置の動き(YuNet で 0.2秒ごと。位置は画面の % )
  - stills: 1秒ごとの静止画(横360px)の一覧
時刻と座標はカルテだけが持つ(Claude の答えには書かせない)。
"""
import json
import math
import re
import subprocess
import sys
import tempfile
import wave
from pathlib import Path

import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]
FFMPEG = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffmpeg"
ENV = {"DYLD_LIBRARY_PATH": str(FFMPEG.parent)}
YUNET = ROOT / ".local-tools/models/face_detection_yunet_2023mar.onnx"
FACE_STEP = 0.2
STILL_STEP = 1.0


def audio(video: str):
    with tempfile.TemporaryDirectory() as tmp:
        wav = Path(tmp) / "a.wav"
        subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-i", video, "-vn", "-ac", "1", "-ar", "16000", str(wav)], check=True, env=ENV)
        with wave.open(str(wav)) as handle:
            pcm = np.frombuffer(handle.readframes(handle.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    hop = 1600  # 0.1秒
    levels = []
    for i in range(0, len(pcm), hop):
        chunk = pcm[i:i + hop]
        rms = math.sqrt(float(np.mean(chunk * chunk))) if len(chunk) else 0.0
        levels.append(round(20 * math.log10(rms) if rms > 1e-6 else -120.0, 1))
    # 無音: 0.1秒ごとの音量が -40dB 未満の所が 0.3秒以上続く区間(Remotion の ffmpeg には silencedetect の書き出し先が無いので自分で数える)
    duration = len(pcm) / 16000
    quiet, run_start = [], None
    for i, level in enumerate(levels + [0.0]):
        if level < -40 and run_start is None:
            run_start = i
        elif level >= -40 and run_start is not None:
            if (i - run_start) * 0.1 >= 0.3:
                quiet.append({"start": round(run_start * 0.1, 2), "end": round(min(i * 0.1, duration), 2)})
            run_start = None
    return {"duration": round(duration, 2), "levelStep": 0.1, "levelsDb": levels, "silences": quiet}


def faces_and_stills(video: str, out: Path):
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = int(cap.get(cv2.CAP_PROP_FRAME_COUNT))
    width, height = int(cap.get(cv2.CAP_PROP_FRAME_WIDTH)), int(cap.get(cv2.CAP_PROP_FRAME_HEIGHT))
    scale = 640 / max(width, height)
    small = (int(width * scale), int(height * scale))
    detector = cv2.FaceDetectorYN.create(str(YUNET), "", small, 0.7)
    stills_dir = out / "stills"
    stills_dir.mkdir(parents=True, exist_ok=True)
    tracks, stills = [], []
    next_still = 0.0
    t = 0.0
    while t * fps < total:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
        ok, frame = cap.read()
        if not ok:
            break
        img = cv2.resize(frame, small)
        _, found = detector.detect(img)
        boxes = []
        for row in found if found is not None else []:
            x, y, w, h = row[:4]
            boxes.append({"x": float((x + w / 2) / small[0] * 100), "y": float((y + h / 2) / small[1] * 100), "w": float(w / small[0] * 100), "h": float(h / small[1] * 100), "score": float(row[14])})
        # 近い顔を同じ番号につなぐ(直前0.6秒以内に見えた顔の中心との距離が、顔の幅より近ければ同じ人)
        used = set()
        for box in sorted(boxes, key=lambda b: -b["w"]):
            best, best_d = None, None
            for track in tracks:
                if track["id"] in used or t - track["points"][-1][0] > 0.6:
                    continue
                last = track["points"][-1]
                d = math.hypot(last[1] - box["x"], last[2] - box["y"])
                if d < max(last[3], box["w"]) and (best_d is None or d < best_d):
                    best, best_d = track, d
            if best is None:
                best = {"id": len(tracks) + 1, "points": []}
                tracks.append(best)
            used.add(best["id"])
            best["points"].append([round(t, 2), round(box["x"], 1), round(box["y"], 1), round(box["w"], 1), round(box["h"], 1)])
        if t >= next_still - 1e-6:
            name = f"{int(round(t)):04d}.jpg"
            cv2.imwrite(str(stills_dir / name), cv2.resize(frame, (360, int(360 * height / width))), [cv2.IMWRITE_JPEG_QUALITY, 80])
            stills.append({"sec": round(t, 2), "file": f"stills/{name}"})
            next_still += STILL_STEP
        t = round(t + FACE_STEP, 3)
    cap.release()
    # 0.6秒未満しか見えなかった顔は誤検出として落とす
    kept = [tr for tr in tracks if len(tr["points"]) * FACE_STEP >= 0.6]
    for i, tr in enumerate(kept, 1):
        tr["id"] = i
        tr["seconds"] = round(len(tr["points"]) * FACE_STEP, 1)
        tr["from"], tr["to"] = tr["points"][0][0], tr["points"][-1][0]
    return {"video": {"width": width, "height": height, "fps": round(fps, 2)}, "faceStep": FACE_STEP, "faces": kept, "stills": stills}


def main():
    video, out = sys.argv[1], Path(sys.argv[2])
    out.mkdir(parents=True, exist_ok=True)
    result = {"audio": audio(video), **faces_and_stills(video, out)}
    (out / "media.json").write_text(json.dumps(result, ensure_ascii=False))
    print(f"{out}/media.json: 長さ{result['audio']['duration']}秒・無音{len(result['audio']['silences'])}か所・顔{len(result['faces'])}人分・静止画{len(result['stills'])}枚")


if __name__ == "__main__":
    main()
