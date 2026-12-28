"""画像ごとの顔の位置(YuNet。無料)。ローカルだけの生成で、Gemini の「顔の位置」の答えの代わり。
使い方: .local-tools/venv/bin/python scripts/local/faces_on_images.py <画像> [...]  → JSON [{found, xPercent, yPercent, widthPercent, heightPercent, count, others}](いちばん大きい顔。
  count は、いちばん大きい顔の幅の4割以上の顔の数。2以上なら others にほかの顔。12/29 ピース: 顔が2つなら人が選ぶ印を付ける)
"""
import json
import sys
from pathlib import Path

import cv2

ROOT = Path(__file__).resolve().parents[2]
YUNET = ROOT / ".local-tools/models/face_detection_yunet_2023mar.onnx"
out = []
for path in sys.argv[1:]:
    img = cv2.imread(path)
    if img is None:
        out.append({"found": False})
        continue
    h, w = img.shape[:2]
    scale = 640 / max(w, h)
    small = cv2.resize(img, (int(w * scale), int(h * scale)))
    det = cv2.FaceDetectorYN.create(str(YUNET), "", (small.shape[1], small.shape[0]), 0.7)
    _, faces = det.detect(small)
    if faces is None or len(faces) == 0:
        out.append({"found": False})
        continue
    sw, sh = small.shape[1], small.shape[0]
    box = lambda f: {"xPercent": float((f[0] + f[2] / 2) / sw * 100), "yPercent": float((f[1] + f[3] / 2) / sh * 100), "widthPercent": float(f[2] / sw * 100), "heightPercent": float(f[3] / sh * 100)}
    ordered = sorted(faces, key=lambda f: -f[2] * f[3])
    big = [f for f in ordered if f[2] >= ordered[0][2] * 0.4]
    out.append({"found": True, **box(ordered[0]), "count": len(big), "others": [box(f) for f in big[1:]]})
print(json.dumps(out))
