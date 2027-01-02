"""新しい測り方(比較試験用・本番の仕組みには入れない。2027-01-02)。

物の四角を、次の4つを組み合わせてプログラムが出す:
  1. 場面ごとの中央値 … カットからカットまでの絵の中央値(動く人が消え、その場面で出ている物が残る)
  2. 場面をまたいで残る物 … 動画全体の中央値(ずっと出ている枠・タイトル・カード)
  3. 出る前と後の差 … その瞬間の絵と場面の中央値の差(字幕・大きく出した絵など短く出る物)。
     前後の絵から、フェードの途中(半透明)かも出す
  4. RapidOCR の文字の位置 … 字のかたまりと行数
クロードには、切り抜いた絵を渡して、種類と役目だけを答えさせる(四角・数・行数はプログラムが出す)。

使い方: measure_new.py <scenes.jsonのキー> <出すjson> [--no-claude]
"""
import sys, os, json, time, subprocess, glob
import cv2, numpy as np

HERE = os.path.dirname(os.path.abspath(__file__))
MATERIAL = os.path.expanduser("~/Downloads/動画生成/1231生成 全動画/_材料_作業用の写し")
STILLS = os.path.expanduser("~/Downloads/動画生成/0102測り方の比較/静止画15枚")

# ---- 調整できる数(調整に使ってよいのは ranking・byoin の10枚だけ) ----
P = dict(
    step=0.5,         # 動画を見る間隔(秒)
    scale=0.5,        # 時間の比べは半分の大きさで
    cut_diff=18.0,    # カットとみなす前の絵との差
    diff_thr=40,      # 差があるとみなす色の差
    min_side=0.08,    # 物の短い辺の最少(画面の幅に対して)
    max_area=0.45,    # 物の広さの最大(画面に対して)
    rectness=0.80,    # 四角らしさ(形の広さ÷外の四角の広さ)
    present_diff=30,  # 出ている物の元の絵と今の絵の差がこれより大きければ、今は出ていない
    semi_alpha=0.75,  # フェードの途中とみなす濃さ
    plate_ratio=3.0,  # 字を囲む板とみなす広さの比
    merge_iou=0.6,    # 同じ物とみなす重なり
)

KINDS = {"band": "タイトルの帯・板", "title": "タイトルの文字", "caption": "ふつうの字幕", "emphasis": "強調した字幕", "frame": "ランキングの枠",
         "frame_label": "枠の番号・名前の文字", "frame_image": "枠の中の絵・写真", "popup": "大きく出した絵", "popup_name": "大きく出した絵の名前",
         "card": "比べるカード", "card_label": "カードの見出し", "card_image": "カードの中の絵", "topic_label": "話題の札", "topic_image": "話題の絵",
         "watermark": "TikTokの透かし", "none": "重ねた物ではない(背景・人・家具・壁の張り紙など)"}

# ------------------------------------------------------------------ 動画の下ごしらえ
def sample(video):
    cap = cv2.VideoCapture(video); fps = cap.get(5); n = int(cap.get(7)); dur = n / fps
    frames, times = [], []; t = 0.0
    while t < dur - 0.05:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap.read()
        if ok:
            frames.append(cv2.resize(f, None, fx=P["scale"], fy=P["scale"], interpolation=cv2.INTER_AREA)); times.append(round(t, 2))
        t += P["step"]
    return np.stack(frames), np.array(times), dur

def prepare(video):
    t0 = time.time()
    frames, times, dur = sample(video)
    g = frames.astype(np.int16)
    d = np.abs(g[1:] - g[:-1]).mean(axis=(1, 2, 3))
    cuts = [0] + [i + 1 for i, v in enumerate(d) if v > P["cut_diff"]] + [len(frames)]
    segs = [(a, b) for a, b in zip(cuts[:-1], cuts[1:]) if b > a]
    meds = [np.median(frames[a:b], axis=0).astype(np.uint8) for a, b in segs]
    glob_med = np.median(frames, axis=0).astype(np.uint8)
    return dict(frames=frames, times=times, dur=dur, segs=segs, meds=meds, glob=glob_med, secs=time.time() - t0)

def seg_of(L, t):
    i = int(np.argmin(np.abs(L["times"] - t)))
    for k, (a, b) in enumerate(L["segs"]):
        if a <= i < b: return k, i
    return len(L["segs"]) - 1, i

# ------------------------------------------------------------------ 四角の候補
def rect_ok(w, h, W, H, area):
    side = P["min_side"] * W
    return w >= side and h >= side * 0.6 and w * h <= P["max_area"] * W * H and area / max(1, w * h) >= P["rectness"]

def rects_from_edges(img):
    H, W = img.shape[:2]
    e = np.max([cv2.Canny(img[:, :, c], 50, 140) for c in range(3)], axis=0)
    e = cv2.dilate(e, np.ones((3, 3), np.uint8)); e = cv2.morphologyEx(e, cv2.MORPH_CLOSE, np.ones((7, 7), np.uint8))
    cs, _ = cv2.findContours(e, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cs:
        x, y, w, h = cv2.boundingRect(c)
        if rect_ok(w, h, W, H, cv2.contourArea(cv2.convexHull(c))): out.append([x, y, x + w, y + h])
    return out

def hsegments(img, thr=28, min_len=0.12):
    """横に長い境目の線(y, 左, 右)。縦の隣との色の差が大きい画素が横に続く所。"""
    H, W = img.shape[:2]; f = img.astype(np.int16)
    g = np.zeros((H, W), bool); g[1:-1] = np.abs(f[2:] - f[:-2]).max(axis=2) > thr
    segs = []
    for y in range(1, H - 1):
        row = g[y]
        if row.sum() < min_len * W: continue
        xs = np.flatnonzero(row); start = xs[0]; prev = xs[0]
        for x in list(xs[1:]) + [10 ** 9]:
            if x - prev > 3:
                if prev - start >= min_len * W: segs.append([y, int(start), int(prev)])
                start = x
            prev = x
    # 隣の行の同じ線をまとめる
    segs.sort(); out = []
    for y, a, b in segs:
        m = next((o for o in out if y - o[0] <= 2 and abs(o[1] - a) < 0.03 * W and abs(o[2] - b) < 0.03 * W), None)
        if m: m[0] = y; m[1] = min(m[1], a); m[2] = max(m[2], b)
        else: out.append([y, a, b])
    return out

def rects_from_hpairs(img):
    """左右の端がそろう上下の線の組を四角にする(枠・カード・大きく出した絵・帯・板)。"""
    H, W = img.shape[:2]; segs = hsegments(img); out = []
    for i, (y1, a1, b1) in enumerate(segs):
        for (y2, a2, b2) in segs[i + 1:]:
            h = y2 - y1; tol = 0.035 * W
            if h < 0.6 * P["min_side"] * W or h > 0.5 * H: continue
            if abs(a1 - a2) < tol and abs(b1 - b2) < tol:
                out.append([min(a1, a2), y1, max(b1, b2), y2])
    # 同じ物(縁の内と外)は大きい方、2つ以上の物をまたぐ四角は外す
    out.sort(key=area, reverse=True); keep = []
    for b in out:
        if any(iou(b, k) > 0.75 for k in keep): continue
        keep.append(b)
    keep = [b for b in keep if not any(k is not b and inside(k, b) > 0.9 and area(k) < 0.75 * area(b) and (k[3] - k[1]) < 0.75 * (b[3] - b[1]) for k in keep)]
    return keep

def rects_from_flat(img, lo=240):
    """ほぼ白のかたまり(白い板・白い地の絵)。"""
    H, W = img.shape[:2]
    m = (img.min(axis=2) > lo).astype(np.uint8)
    # 白い縁の長い直線(カードの縁など)を除いて、中の白い四角とつながらないようにする(四角の辺より長い線だけ)
    L_ = max(31, int(0.2 * W)) | 1
    lines_ = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((1, L_), np.uint8)) | cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((L_, 1), np.uint8))
    m = m & (1 - cv2.dilate(lines_, np.ones((3, 3), np.uint8)))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)   # 中の絵の所は穴として埋めて、外の形で見る
    out = []
    for c in cs:
        x, y, w, h = cv2.boundingRect(c)
        if rect_ok(w, h, W, H, cv2.contourArea(c)): out.append([x, y, x + w, y + h])
    return out

def rects_from_diff(a, b):
    H, W = a.shape[:2]
    m = (np.abs(a.astype(np.int16) - b.astype(np.int16)).max(axis=2) > P["diff_thr"]).astype(np.uint8)
    m = cv2.morphologyEx(m, cv2.MORPH_CLOSE, np.ones((5, 5), np.uint8)); m = cv2.morphologyEx(m, cv2.MORPH_OPEN, np.ones((3, 3), np.uint8))
    cs, _ = cv2.findContours(m, cv2.RETR_EXTERNAL, cv2.CHAIN_APPROX_SIMPLE)
    out = []
    for c in cs:
        x, y, w, h = cv2.boundingRect(c)
        if rect_ok(w, h, W, H, cv2.contourArea(cv2.convexHull(c))): out.append([x, y, x + w, y + h])
    return out

def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1])); i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u else 0

def inside(a, b):  # a の何割が b の中か
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return ix * iy / max(1, (a[2] - a[0]) * (a[3] - a[1]))

def area(b): return (b[2] - b[0]) * (b[3] - b[1])

def bands(img):
    """画面の端から端までの帯(タイトルの帯)。横いっぱいの境目の線が、ほどよい間をあけて2本続く所。帯が半透明でも拾えるよう、色はそろえない。"""
    H, W = img.shape[:2]; f = img.astype(np.int16)
    strong = (np.abs(f[1:] - f[:-1]).max(axis=2) > 25).mean(axis=1)
    ys = [y + 1 for y in range(len(strong)) if strong[y] > 0.9]
    ys = [y for k, y in enumerate(ys) if k == 0 or y - ys[k - 1] > 2]
    return [[0, a, W, b] for a, b in zip(ys[:-1], ys[1:]) if 0.03 * H <= b - a <= 0.16 * H]

def vline_between(img, a, b):
    """2つの四角の間に、縦の縁の線があるか(あれば別の物)。"""
    H, W = img.shape[:2]; f = img.astype(np.int16)
    x0 = max(1, min(a[2], b[2]) - 3); x1 = min(W - 1, max(a[0], b[0]) + 3)
    y0 = max(a[1], b[1]); y1 = min(a[3], b[3])
    if x1 <= x0 or y1 - y0 < 4: return False
    g = np.abs(f[y0:y1, x0 + 1:x1 + 1] - f[y0:y1, x0 - 1:x1 - 1]).max(axis=2) > 30
    return bool((g.mean(axis=0) > 0.9).any())

def join_split(boxes, img):
    """縁が途中で切れて割れた四角をつなぐ。上の端か下の端がそろい、横に接していて、間に縦の縁の線が無い物どうし。"""
    boxes = [list(b) for b in boxes]; W = img.shape[1]; changed = True
    while changed:
        changed = False
        for i in range(len(boxes)):
            for j in range(i + 1, len(boxes)):
                a, b = boxes[i], boxes[j]
                h = max(a[3] - a[1], b[3] - b[1])
                aligned = abs(a[1] - b[1]) < 0.05 * h or abs(a[3] - b[3]) < 0.05 * h
                gap = max(a[0], b[0]) - min(a[2], b[2])
                if aligned and gap <= 0.03 * W and min(a[3], b[3]) - max(a[1], b[1]) > 0.5 * min(a[3] - a[1], b[3] - b[1]) and not vline_between(img, a, b):
                    boxes[i] = [min(a[0], b[0]), min(a[1], b[1]), max(a[2], b[2]), max(a[3], b[3])]; boxes.pop(j); changed = True; break
            if changed: break
    return boxes

def ring_diff(a, b, box, t=3):
    x0, y0, x1, y1 = box
    m = np.zeros(a.shape[:2], bool); m[y0:y1, x0:x1] = True; m[y0 + t:y1 - t, x0 + t:x1 - t] = False
    return np.abs(a[m].astype(np.int16) - b[m].astype(np.int16)).mean() if m.any() else 999

# ------------------------------------------------------------------ 文字(RapidOCR)
_OCR = None
def ocr_lines(path):
    global _OCR
    if _OCR is None:
        from rapidocr import RapidOCR, LangRec, OCRVersion
        _OCR = RapidOCR(params={"Det.ocr_version": OCRVersion.PPOCRV6, "Rec.ocr_version": OCRVersion.PPOCRV6, "Rec.lang_type": LangRec.JAPAN, "Det.lang_type": LangRec.JAPAN})
    r = _OCR(path); out = []
    if r.boxes is None: return out
    for box, txt, sc in zip(r.boxes, r.txts, r.scores):
        xs = [p[0] for p in box]; ys = [p[1] for p in box]
        out.append(dict(box=[int(min(xs)), int(min(ys)), int(max(xs)), int(max(ys))], text=txt, score=float(sc)))
    return out

def text_blocks(lines):
    """行をまとめて字のかたまりにする。行数はまとめた行の数(プログラムが数える)。"""
    ls = sorted(lines, key=lambda l: l["box"][1]); blocks = []
    for l in ls:
        x0, y0, x1, y1 = l["box"]; h = y1 - y0; cx = (x0 + x1) / 2
        best = None
        for b in blocks:
            last = b["lines"][-1]["box"]; lh = last[3] - last[1]
            gap = y0 - last[3]
            overlap = min(x1, b["box"][2]) - max(x0, b["box"][0])
            centered = abs(cx - (b["box"][0] + b["box"][2]) / 2) < 0.25 * max(x1 - x0, b["box"][2] - b["box"][0])
            if -0.6 * h < gap < 0.15 * max(h, lh) and 1 / 1.3 < h / max(1, lh) < 1.3 and (overlap > 0.5 * min(x1 - x0, b["box"][2] - b["box"][0]) or centered):
                best = b; break
        if best:
            best["lines"].append(l); bb = best["box"]; best["box"] = [min(bb[0], x0), min(bb[1], y0), max(bb[2], x1), max(bb[3], y1)]
        else:
            blocks.append(dict(box=[x0, y0, x1, y1], lines=[l]))
    return [dict(box=b["box"], lines=len(b["lines"]), text="\n".join(x["text"] for x in b["lines"])) for b in blocks]

# ------------------------------------------------------------------ 出る前と後の差(半透明かどうか)
def alpha_of(L, t, box_half):
    x0, y0, x1, y1 = box_half; k, i = seg_of(L, t)
    F = L["frames"][:, y0:y1, x0:x1].astype(np.float32)
    lo, hi = max(0, i - 12), min(len(F), i + 13)
    win = F[lo:hi]; cur = F[i]
    dcur = np.abs(win - cur[None]).mean(axis=(1, 2, 3))
    ab = win[int(np.argmax(dcur))]                       # 一番違う絵 = 出ていない時
    dab = np.abs(win - ab[None]).mean(axis=(1, 2, 3))
    fu = win[int(np.argmax(dab))]                        # 出ていない時から一番違う絵 = はっきり出ている時
    full = np.abs(fu - ab).mean()
    if full < 25: return 1.0
    return float(min(1.0, np.abs(cur - ab).mean() / full))

# ------------------------------------------------------------------ 1枚を測る
def measure_still(L, t, still_path, work):
    t0 = time.time()
    full = cv2.imread(still_path); H, W = full.shape[:2]; s = P["scale"]
    still = cv2.resize(full, (L["frames"].shape[2], L["frames"].shape[1]), interpolation=cv2.INTER_AREA)
    k, i = seg_of(L, t); seg = L["meds"][k]; G = L["glob"]
    cands = []
    for b in bands(G): cands.append(("残る物", b, G))                        # 画面の端から端までの帯
    for b in join_split(rects_from_edges(G), G): cands.append(("残る物", b, G))            # 場面をまたいで残る物
    for b in join_split(rects_from_edges(seg), seg): cands.append(("場面の中央値", b, seg))  # その場面で出ている物
    for b in join_split(rects_from_diff(seg, G), seg): cands.append(("場面の中央値", b, seg))   # 途中から出て、この場面で残っている物
    for b in join_split(rects_from_edges(still), still): cands.append(("今の絵", b, still))
    for b in rects_from_flat(still): cands.append(("今の絵", b, still))
    for lag in (2.0, 4.0, 8.0):                                            # 数秒前の絵との差(出る前と後の差)
        j = int(np.argmin(np.abs(L["times"] - (t - lag))))
        if L["times"][j] < t - 0.5:
            for b in join_split(rects_from_diff(still, L["frames"][j]), still): cands.append(("出る前と後の差", b, still))
    for b in join_split(rects_from_diff(still, seg), still): cands.append(("出る前と後の差", b, still))  # 短く出ている物
    objs = []
    for src, b, img in cands:
        x0, y0, x1, y1 = b
        if src not in ("出る前と後の差", "今の絵"):
            # 今も出ているかは、四角の縁で見る(枠の中の絵が入れ替わっても、枠は出ている)
            if ring_diff(still, img, b) > P["present_diff"]:
                continue                                                      # 今は出ていない
        fb = [int(v / s) for v in b]
        if any(iou(fb, o["box"]) > P["merge_iou"] for o in objs): continue
        objs.append(dict(box=fb, source=src))
    # 枠の線の内と外で2つ取れた物は、外の四角だけにする
    objs = [o for o in objs if not any(o is not p and inside(o["box"], p["box"]) > 0.9 and area(p["box"]) < area(o["box"]) * 1.25 for p in objs)]
    # 枠・カードの内側は、中に絵が入っているかをクロードに見てもらう候補にする(縁の太さの分だけ内へ)
    for o in list(objs):
        x0, y0, x1, y1 = o["box"]; w, h = x1 - x0, y1 - y0
        if o["source"] in ("残る物", "場面の中央値", "今の絵") and w > 0.15 * W and h > 0.06 * H:
            m = max(3, int(min(w, h) * 0.03))
            inner = [x0 + m, y0 + m, x1 - m, y1 - m]
            if not any(iou(inner, p["box"]) > 0.9 and p is not o for p in objs): objs.append(dict(box=inner, source="内側"))
    # 文字
    lines = ocr_lines(still_path); blocks = text_blocks(lines)
    for bl in blocks:
        plate = [o for o in objs if inside(bl["box"], o["box"]) > 0.85 and area(o["box"]) < P["plate_ratio"] * area(bl["box"])]
        if plate:   # 字を囲む板は、板の四角を物の四角にし、字と行数を付ける
            p = min(plate, key=lambda o: area(o["box"])); p.update(text=bl["text"], lines=bl["lines"], text_box=bl["box"])
            continue
        # 字の所だけを差で取った四角は、字のかたまりに置き換える
        objs = [o for o in objs if not (inside(o["box"], bl["box"]) > 0.6)]
        objs.append(dict(box=bl["box"], source="文字(OCR)", text=bl["text"], lines=bl["lines"]))
    for o in objs:
        hb = [int(v * s) for v in o["box"]]
        a = alpha_of(L, t, hb) if (hb[2] - hb[0]) > 2 and (hb[3] - hb[1]) > 2 else 1.0
        o["alpha"] = round(a, 2); o["visible"] = "semi" if a < P["semi_alpha"] else "full"
    for n, o in enumerate(objs): o["id"] = f"c{n+1}"
    return objs, time.time() - t0

# ------------------------------------------------------------------ クロードに種類と役目だけ聞く
def claude_bin():
    if os.environ.get("CLAUDE_BIN"): return os.environ["CLAUDE_BIN"]
    for d in os.environ.get("PATH", "").split(":"):
        if d and os.path.exists(os.path.join(d, "claude")): return os.path.join(d, "claude")
    ext = os.path.expanduser("~/.vscode/extensions")
    found = sorted(glob.glob(os.path.join(ext, "anthropic.claude-code-*", "resources", "native-binary", "claude")), key=os.path.getmtime, reverse=True)
    return found[0]

def ask_kinds(still_path, objs, work, name):
    """切り抜いた絵を渡し、種類と役目だけを答えてもらう。四角・数・行数は渡すだけで、答えさせない。"""
    os.makedirs(work, exist_ok=True)
    full = cv2.imread(still_path); H, W = full.shape[:2]
    over = full.copy()
    for o in objs:
        x0, y0, x1, y1 = o["box"]; mx, my = int((x1 - x0) * 0.25) + 8, int((y1 - y0) * 0.25) + 8
        X0, Y0, X1, Y1 = max(0, x0 - mx), max(0, y0 - my), min(W, x1 + mx), min(H, y1 + my)
        crop = full[Y0:Y1, X0:X1].copy(); cv2.rectangle(crop, (x0 - X0, y0 - Y0), (x1 - X0, y1 - Y0), (0, 0, 255), 2)
        cv2.imwrite(os.path.join(work, f"{name}_{o['id']}.png"), crop)
        cv2.rectangle(over, (x0, y0), (x1, y1), (0, 0, 255), 2); cv2.putText(over, o["id"], (x0 + 2, y0 + 14), cv2.FONT_HERSHEY_SIMPLEX, 0.45, (0, 0, 255), 1)
    cv2.imwrite(os.path.join(work, f"{name}_全体.png"), over)
    items = "\n".join(f"- {o['id']}: 切り抜き {name}_{o['id']}.png" + (f"(字: {o['text'].replace(chr(10), '/')})" if o.get("text") else "") for o in objs)
    prompt = (f"縦長のショート動画の1場面を、プログラムが四角に分けました。全体の絵は {name}_全体.png(赤い四角と番号)。\n"
              f"四角ごとの切り抜き(赤い枠の中が、その物)を Read で見て、種類(kind)と役目(role。短い日本語)だけを答えてください。\n"
              f"四角の位置・大きさ・数・行数は答えないでください(プログラムが決めます)。\n\n種類:\n" + "\n".join(f"- {k}: {v}" for k, v in KINDS.items()) +
              f"\n\n四角:\n{items}\n")
    schema = {"type": "object", "properties": {"items": {"type": "array", "items": {"type": "object", "properties": {"id": {"type": "string"}, "kind": {"type": "string", "enum": list(KINDS)}, "role": {"type": "string"}}, "required": ["id", "kind", "role"], "additionalProperties": False}}}, "required": ["items"], "additionalProperties": False}
    args = [claude_bin(), "-p", "--output-format", "json", "--no-session-persistence", "--tools", "Read,Glob,Grep", "--allowedTools", "Read,Glob,Grep",
            "--append-system-prompt", "指示に出てくる絵は、同じフォルダーの画像ファイルです。Read で開いて見てください。決められた答えの形(JSON)だけで答えてください。",
            "--json-schema", json.dumps(schema, ensure_ascii=False)]
    env = dict(os.environ); env.pop("ANTHROPIC_API_KEY", None)
    t0 = time.time()
    r = subprocess.run(args, input=prompt, cwd=work, env=env, capture_output=True, text=True, timeout=900)
    secs = time.time() - t0
    try:
        out = json.loads(r.stdout); ans = out.get("structured_output") or {}
        cost = out.get("total_cost_usd")
    except Exception:
        ans, cost = {}, None
    json.dump(dict(prompt=prompt, answer=ans, seconds=secs, cost=cost), open(os.path.join(work, f"{name}_claude.json"), "w"), ensure_ascii=False, indent=1)
    got = {a["id"]: a for a in ans.get("items", [])}
    for o in objs:
        a = got.get(o["id"]); o["kind"] = a["kind"] if a else "none"; o["role"] = a["role"] if a else "(答え無し)"
    return secs, cost

# ------------------------------------------------------------------
if __name__ == "__main__":
    key, out_path = sys.argv[1], sys.argv[2]; use_claude = "--no-claude" not in sys.argv
    sc = json.load(open(os.path.join(HERE, "scenes.json")))["videos"][key]
    work = os.path.join(os.path.dirname(out_path), f"新しい測り方_作業_{key}")
    L = prepare(os.path.join(MATERIAL, sc["file"]))
    res = {"params": P, "video": sc["file"], "prepare_seconds": round(L["secs"], 2), "segments": len(L["segs"]), "stills": {}}
    for t in sc["seconds"]:
        name = f"{key}_{t:05.1f}"
        objs, secs = measure_still(L, t, os.path.join(STILLS, name + ".png"), work)
        csecs, cost = ask_kinds(os.path.join(STILLS, name + ".png"), objs, work, name) if use_claude else (0, None)
        kept = [o for o in objs if o.get("kind", "?") != "none"]
        counts = {}
        for o in kept: counts[o.get("kind", "?")] = counts.get(o.get("kind", "?"), 0) + 1
        res["stills"][name + ".png"] = {"objects": kept, "rejected": [o for o in objs if o.get("kind") == "none"], "counts": counts,
                                        "seconds_program": round(secs, 2), "seconds_claude": round(csecs, 1), "cost_usd": cost}
        print(name, "物", len(kept), "外した", len(objs) - len(kept), f"プログラム{secs:.1f}秒 クロード{csecs:.0f}秒", counts, flush=True)
    json.dump(res, open(out_path, "w"), ensure_ascii=False, indent=1)
