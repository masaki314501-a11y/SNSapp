"""字幕の見た目を動画から数字で測る(2026-12-29 ピース 指示1: 手本の実測・型データ・書き出した動画・Gemini 版の動画を同じ物差しで比べる)。

使い方: .local-tools/venv/bin/python scripts/local/caption_look.py <動画> <帯の上端%> <帯の下端%> <横の中心%> <横の幅%> <出力.json> [秒の間隔=0.5]
- 秒の間隔ごとにコマを取り、Apple Vision で文字の行を読む。帯(字幕の出る範囲)の中の、日本語を含む行だけを測る
- 1行ごとに、行の箱の中の画素を3つの色の組に分ける(k-means)。箱のふちに一番多い組 = 背景、背景と多く接する組 = 縁、残り = 字
  - 縁の太さ = 縁の画素の数 ÷ 字のふちの長さ(画素)。字の高さ(行の箱の高さ)に対する % でも出す
  - 影 = 字と縁を右下に 3画素ずらした所だけの明るさが、左上に 3画素ずらした所より 25 以上暗い
  - 板 = 箱の中の背景の色が揃っていて(ばらつき 14 未満)、箱の外の輪の色と 40 以上違う
- 同じ時に帯にある行の数 = 行の数
出力: 1行ごとの測り(lines)と、字の色の近い物でまとめた組(groups。多い順)
"""
import json, os, re, subprocess, sys, tempfile
from pathlib import Path
import cv2
import numpy as np

ROOT = Path(__file__).resolve().parents[2]


def hexof(bgr):
    b, g, r = [int(round(v)) for v in bgr]
    return f"#{r:02X}{g:02X}{b:02X}"


def measure(frame, box):
    H, W = frame.shape[:2]
    x, y, w, h = box
    pad = int(h * 0.25)
    x0, y0 = max(0, int(x - w / 2) - pad), max(0, int(y - h / 2) - pad)
    x1, y1 = min(W, int(x + w / 2) + pad), min(H, int(y + h / 2) + pad)
    crop = frame[y0:y1, x0:x1]
    if crop.size == 0 or crop.shape[0] < 8 or crop.shape[1] < 8:
        return None
    K = 4
    lab = cv2.cvtColor(crop, cv2.COLOR_BGR2LAB).reshape(-1, 3).astype(np.float32)
    _, labels, centers = cv2.kmeans(lab, K, None, (cv2.TERM_CRITERIA_EPS + cv2.TERM_CRITERIA_MAX_ITER, 20, 1.0), 3, cv2.KMEANS_PP_CENTERS)
    labels = labels.reshape(crop.shape[:2])
    border = np.concatenate([labels[0, :], labels[-1, :], labels[:, 0], labels[:, -1]])
    border_share = np.bincount(border, minlength=K) / len(border)
    # 字: 行の箱の真ん中の横帯に多く、箱のふちに少ない組(背景が2色の時も取り違えない)
    cy0, cy1 = int(crop.shape[0] * 0.35), int(crop.shape[0] * 0.65)
    cx0, cx1 = pad, max(pad + 1, crop.shape[1] - pad)
    inner = labels[cy0:cy1, cx0:cx1].ravel()
    inner_share = np.bincount(inner, minlength=K) / max(1, len(inner))
    score = [inner_share[k] / (border_share[k] + 0.02) if inner_share[k] >= 0.08 else 0 for k in range(K)]
    kernel = np.ones((3, 3), np.uint8)
    # 字と縁の候補: 真ん中に多い2つの組。背景(残りの組)に多く接する方が縁、もう片方が字(縁は字を囲み、外の背景に接する)
    top2 = [k for k in np.argsort(score)[::-1][:2] if score[k] > 0]
    fill_k = int(top2[0])
    if len(top2) == 2:
        cand = np.isin(labels, top2)
        background = (~cand).astype(np.uint8)
        near_bg = cv2.dilate(background, kernel) > 0

        def touch_bg(k):
            m = (labels == k).astype(np.uint8)
            edge = (m - cv2.erode(m, kernel)) > 0
            return float(near_bg[edge].mean()) if edge.any() else 0.0

        a, b = int(top2[0]), int(top2[1])
        outer_k, inner_k = (a, b) if touch_bg(a) >= touch_bg(b) else (b, a)
        # 内側の組のまわりを外側の組が囲んでいれば、内側が字。囲んでいなければ、真ん中に一番多い組を字(縁なし)とする
        inner_mask = (labels == inner_k).astype(np.uint8)
        around = labels[(cv2.dilate(inner_mask, kernel) - inner_mask) > 0]
        if len(around) and (around == outer_k).mean() >= 0.45:
            fill_k = inner_k
    # 字の画素は、文字読み取りの行の箱の内側だけで数える(同じ色の別の物が、余白に入っていることがある)
    inbox = np.zeros(labels.shape, bool)
    inbox[pad:max(pad + 1, crop.shape[0] - pad), pad:max(pad + 1, crop.shape[1] - pad)] = True
    fill = ((labels == fill_k) & inbox).astype(np.uint8)
    # 縁: 字のふちのすぐ外の輪で一番多い組。数えるのは字から 字の高さの3割 以内の画素だけ
    fill_edge = cv2.dilate(fill, kernel) - fill
    perimeter = max(1, int(fill_edge.sum()))
    ring_labels = labels[fill_edge > 0]
    ring_counts = np.bincount(ring_labels, minlength=K)
    ring_counts[fill_k] = 0
    stroke_k = int(np.argmax(ring_counts))
    ring = ring_counts[stroke_k] / max(1, len(ring_labels))
    reach = max(2, int(h * 0.3))
    near_fill = cv2.dilate(fill, np.ones((2 * reach + 1, 2 * reach + 1), np.uint8))
    stroke = ((labels == stroke_k) & (near_fill > 0)).astype(np.uint8)
    has_stroke = ring >= 0.45
    # 縁の太さ: 字のふちから外へ1画素ずつ広げ、縁の組で埋まっている割合が半分を切るまでの画素数
    width = 0
    grown = fill.copy()
    if has_stroke:
        for step in range(1, reach + 1):
            nxt = cv2.dilate(grown, kernel)
            band = (nxt - grown) > 0
            if band.sum() == 0 or (labels[band] == stroke_k).mean() < 0.5:
                break
            width = step
            grown = nxt
    # 字の高さの3割まで広げても同じ組が続く時は、縁ではなく、字のまわりがたまたまその色の背景だった(縁なし)
    if width >= reach:
        has_stroke, width = False, 0
    stroke_px = float(width)
    bgmask = ((labels != fill_k) & ~((labels == stroke_k) & (near_fill > 0))).astype(np.uint8)
    color_of = lambda m: np.median(crop[m > 0], axis=0) if m.sum() else np.array([0, 0, 0])
    # 影
    ink = ((fill + stroke) > 0).astype(np.uint8) if has_stroke else fill
    gray = cv2.cvtColor(crop, cv2.COLOR_BGR2GRAY).astype(np.float32)
    shift = 3
    M_dn = np.float32([[1, 0, shift], [0, 1, shift]])
    M_up = np.float32([[1, 0, -shift], [0, 1, -shift]])
    dn = cv2.warpAffine(ink, M_dn, (ink.shape[1], ink.shape[0])) & (1 - ink)
    up = cv2.warpAffine(ink, M_up, (ink.shape[1], ink.shape[0])) & (1 - ink)
    shadow = bool(dn.sum() > 20 and up.sum() > 20 and gray[up > 0].mean() - gray[dn > 0].mean() >= 25)
    # 板
    bg_pixels = crop[bgmask > 0].astype(np.float32)
    bg_spread = float(bg_pixels.std(axis=0).mean()) if len(bg_pixels) else 99.0
    outer = frame[max(0, y0 - pad):min(H, y1 + pad), max(0, x0 - pad):min(W, x1 + pad)].astype(np.float32)
    ring_mask = np.ones(outer.shape[:2], bool)
    ring_mask[(y0 - max(0, y0 - pad)):(y0 - max(0, y0 - pad)) + crop.shape[0], (x0 - max(0, x0 - pad)):(x0 - max(0, x0 - pad)) + crop.shape[1]] = False
    outside = np.median(outer[ring_mask], axis=0) if ring_mask.any() else color_of(bgmask)
    plate = bool(bg_spread < 14 and np.abs(outside - color_of(bgmask)).mean() >= 40)
    return {
        "fill": hexof(color_of(fill)),
        "stroke": hexof(color_of(stroke)) if has_stroke else None,
        "strokePx": round(float(stroke_px), 1),
        "strokePercentOfHeight": round(float(stroke_px) / h * 100, 1),
        "shadow": shadow,
        "plate": hexof(color_of(bgmask)) if plate else None,
        "heightPercent": round(h / H * 100, 2),
    }


def summarize(lines):
    groups = []
    for l in lines:
        for g in groups:
            if np.abs(rgb(g["fill"]) - rgb(l["fill"])).max() <= 40:
                g["items"].append(l)
                break
        else:
            groups.append({"fill": l["fill"], "items": [l]})
    summary = []
    for g in sorted(groups, key=lambda g: -len(g["items"])):
        items = g["items"]
        strokes = [i["stroke"] for i in items if i["stroke"]]
        summary.append({
            "fill": hexof(np.median([rgb(i["fill"])[::-1] for i in items], axis=0)),
            "count": len(items),
            "stroke": hexof(np.median([rgb(s)[::-1] for s in strokes], axis=0)) if len(strokes) >= len(items) / 2 else None,
            "strokeShare": round(len(strokes) / len(items), 2),
            "strokePercentOfHeight": round(float(np.median([i["strokePercentOfHeight"] for i in items if i["stroke"]] or [0])), 1),
            "shadowShare": round(sum(i["shadow"] for i in items) / len(items), 2),
            "plateShare": round(sum(1 for i in items if i["plate"]) / len(items), 2),
            "heightPercent": round(float(np.median([i["heightPercent"] for i in items])), 2),
            "linesAtOnce": round(float(np.median([i["linesAtOnce"] for i in items])), 1),
            "examples": list(dict.fromkeys(i["text"] for i in items))[:4],
        })
    return summary


def rgb(hexstr):
    return np.array([int(hexstr[i:i + 2], 16) for i in (1, 3, 5)], float)


def remeasure(file):
    """保存した行の箱で、測りだけをやり直して書き直す(文字の読み取りはしない)。"""
    d = json.loads(Path(file).read_text())
    cap = cv2.VideoCapture(d["video"])
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    if os.environ.get("VERTICAL") == "1":
        raise SystemExit("縦書きの測り直しは、まだ作っていない")
    lines = []
    for l in d["all"]:
        cap.set(cv2.CAP_PROP_POS_FRAMES, int(l["seconds"] * fps))
        ok, frame = cap.read()
        if not ok:
            continue
        H, W = frame.shape[:2]
        x, y, w, h = l["box"]
        m = measure(frame, (x / 100 * W, y / 100 * H, w / 100 * W, h / 100 * H))
        if m:
            lines.append({**{k: l[k] for k in ("seconds", "text", "box", "linesAtOnce")}, **m})
    d.update({"lines": len(lines), "groups": summarize(lines), "all": lines})
    Path(file).write_text(json.dumps(d, ensure_ascii=False, indent=1))
    print(json.dumps({"lines": len(lines), "groups": d["groups"][:3]}, ensure_ascii=False))


def main():
    if sys.argv[1] == "--remeasure":
        return remeasure(sys.argv[2])
    video, top, bottom, cx, width, out = sys.argv[1], *map(float, sys.argv[2:6]), sys.argv[6]
    step = float(sys.argv[7]) if len(sys.argv) > 7 else 0.5
    cap = cv2.VideoCapture(video)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    total = cap.get(cv2.CAP_PROP_FRAME_COUNT) / fps
    frames = {}
    with tempfile.TemporaryDirectory() as tmp:
        files = []
        t = 0.25
        while t < total:
            cap.set(cv2.CAP_PROP_POS_FRAMES, int(t * fps))
            ok, frame = cap.read()
            if not ok:
                break
            # 縦書きの字幕(環境変数 VERTICAL=1): 絵を左へ90度回して、縦の行を横の行にしてから読む(帯の指定は回した後の絵で)
            if os.environ.get("VERTICAL") == "1":
                frame = cv2.rotate(frame, cv2.ROTATE_90_COUNTERCLOCKWISE)
            name = f"{tmp}/{int(t * 100):06d}.png"
            cv2.imwrite(name, frame)
            files.append((t, name))
            frames[t] = name
            t += step
        result = subprocess.run(["osascript", "-l", "JavaScript", str(ROOT / "scripts/local/ocr.js"), *[f for _, f in files]], capture_output=True, text=True, check=True).stdout
        lines = []
        for (t, name), row in zip(files, result.strip().split("\n")):
            frame = cv2.imread(name)
            H, W = frame.shape[:2]
            inband = [l for l in json.loads(row)["lines"] if l["conf"] >= 0.5 and top <= l["y"] <= bottom and abs(l["x"] - cx) <= width / 2 + 5 and re.search(r"[ぁ-んァ-ヶ一-龠]", l["text"])]
            for l in inband:
                m = measure(frame, (l["x"] / 100 * W, l["y"] / 100 * H, l["w"] / 100 * W, l["h"] / 100 * H))
                if m:
                    lines.append({"seconds": round(t, 2), "text": l["text"], "box": [round(l[k], 2) for k in ("x", "y", "w", "h")], "linesAtOnce": len(inband), **m})
    summary = summarize(lines)
    Path(out).parent.mkdir(parents=True, exist_ok=True)
    Path(out).write_text(json.dumps({"video": video, "band": [top, bottom, cx, width], "lines": len(lines), "groups": summary, "all": lines}, ensure_ascii=False, indent=1))
    print(json.dumps({"lines": len(lines), "groups": summary[:4]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
