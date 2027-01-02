"""動画全体から「場面ごとの中央値」と「場面をまたいで残る物」を出す(新しい測り方の下ごしらえ)。
使い方(試し): layers.py <動画> <出すフォルダー>"""
import sys, os, json, time
import cv2, numpy as np

STEP = 0.5          # 見る間隔(秒)
CUT_DIFF = 18.0     # カットとみなす、前の絵との差の平均(0〜255)
MIN_SEG = 2         # 場面の最少の枚数
AGREE = 14.0        # 場面どうしで同じ色とみなす差

def sample(video, step=STEP, scale=0.5):
    cap = cv2.VideoCapture(video); fps = cap.get(5); n = int(cap.get(7)); dur = n / fps
    frames, times = [], []; t = 0.0
    while t < dur - 0.05:
        cap.set(cv2.CAP_PROP_POS_MSEC, t * 1000); ok, f = cap.read()
        if ok:
            frames.append(cv2.resize(f, None, fx=scale, fy=scale, interpolation=cv2.INTER_AREA)); times.append(round(t, 2))
        t += step
    return np.stack(frames), np.array(times), dur

def segments(frames):
    g = frames.astype(np.int16)
    d = np.abs(g[1:] - g[:-1]).mean(axis=(1, 2, 3))
    # 上下の端(字幕やタイトルが出入りする所)の変化でなく、画面全体の大きな変化をカットとみる
    cuts = [0] + [i + 1 for i, v in enumerate(d) if v > CUT_DIFF] + [len(frames)]
    segs = [(a, b) for a, b in zip(cuts[:-1], cuts[1:]) if b - a >= 1]
    return segs, d

def build(video):
    t0 = time.time()
    frames, times, dur = sample(video)
    segs, d = segments(frames)
    meds = [np.median(frames[a:b], axis=0).astype(np.uint8) for a, b in segs]
    weights = np.array([b - a for a, b in segs], float)
    M = np.stack(meds).astype(np.int16)
    glob = np.median(frames, axis=0).astype(np.int16)        # 全体の中央値(残る物の色)
    agree = (np.abs(M - glob[None]).max(axis=3) < AGREE)      # 場面ごとに、全体の色と同じか
    share = (agree * weights[:, None, None]).sum(0) / weights.sum()
    return dict(frames=frames, times=times, dur=dur, segs=segs, meds=meds, glob=glob.astype(np.uint8), share=share, secs=time.time() - t0)

if __name__ == "__main__":
    L = build(sys.argv[1]); out = sys.argv[2]; os.makedirs(out, exist_ok=True)
    print("枚数", len(L["frames"]), "場面", len(L["segs"]), "秒", round(L["secs"], 1))
    cv2.imwrite(os.path.join(out, "global_median.png"), L["glob"])
    cv2.imwrite(os.path.join(out, "persistent_share.png"), (L["share"] * 255).astype(np.uint8))
