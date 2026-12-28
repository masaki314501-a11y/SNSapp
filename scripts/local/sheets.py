"""動画を一定の秒ごとに切り出し、秒を書いた一覧の絵(4列×2行)にする(回4 仕上がり確認で Claude に見せるため。2026-12-29)。

使い方: .local-tools/venv/bin/python scripts/local/sheets.py <動画> <出力フォルダー> <名前の頭> [秒の間隔=2]
出力: <出力フォルダー>/<名前の頭>_01.png ...(1枚に8場面。1場面は幅270px)
"""
import sys
from pathlib import Path
import cv2
import numpy as np

COLS, ROWS, WIDTH = 4, 2, 270


def main():
    video, out, prefix = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    step = float(sys.argv[4]) if len(sys.argv) > 4 else 2.0
    out.mkdir(parents=True, exist_ok=True)
    for old in out.glob(f"{prefix}_*.png"):
        old.unlink()
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
    tiles = []
    t = 0.5
    while t < total:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
        ok, frame = cap.read()
        if not ok:
            break
        h = int(frame.shape[0] * WIDTH / frame.shape[1])
        tile = cv2.resize(frame, (WIDTH, h))
        cv2.rectangle(tile, (0, 0), (78, 26), (0, 0, 0), -1)
        cv2.putText(tile, f"{t:.1f}s", (4, 19), cv2.FONT_HERSHEY_SIMPLEX, 0.6, (255, 255, 255), 2)
        tiles.append(tile)
        t += step
    files = []
    for n in range(0, len(tiles), COLS * ROWS):
        group = tiles[n : n + COLS * ROWS]
        h = max(tile.shape[0] for tile in group)
        blank = np.zeros((h, WIDTH, 3), dtype=np.uint8)
        group = [cv2.copyMakeBorder(tile, 0, h - tile.shape[0], 0, 0, cv2.BORDER_CONSTANT) for tile in group]
        group += [blank] * (COLS * ROWS - len(group))
        rows = [np.hstack(group[r * COLS : (r + 1) * COLS]) for r in range(ROWS)]
        sheet = np.vstack(rows)
        name = out / f"{prefix}_{n // (COLS * ROWS) + 1:02d}.png"
        cv2.imwrite(str(name), sheet)
        files.append(str(name))
    print("\n".join(files))


if __name__ == "__main__":
    main()
