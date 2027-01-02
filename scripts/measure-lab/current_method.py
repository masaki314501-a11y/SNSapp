"""今の測り方の答え(保存した型)を、場面ごとの物の四角に直す(比較試験用)。
今の型は動画に1つの数字(枠の並び・字幕の範囲など)で、場面ごとの有無・行数は持っていない。
- 有無: 型に有る物は、その場面の正解に同じ種類の物がある時だけ「出ている」とする(今の測り方に有利な扱い。報告に書く)
- 字幕の行数: 型の字幕の範囲の高さ ÷ 1行の高さ(型の字幕の大きさの字の高さ×1.3)を丸めた、動画に1つの値
使い方: current_method.py <正解json(種類の有無だけ使う)> <出すjson>
"""
import sys, json, os

TEMPLATES = os.path.expanduser("~/SNSapp/data/reference-templates/sns-exact-copy-templates")
FILES = {  # 1/1・12/31 の作り直しで使った型(今の測り方の答え)。measureWobble.seconds は測り3回の秒
    "ranking": "local_v85_60ff737fd592b55d53ec60b3b30da090_eed7272f4a6a.json",
    "byoin": "local_v85_84bdf373534db6880898c27098c9d6b1_89169690962c.json",
    "ng": "local_v85_dba53277d482772479a8d1f16e8ce33b_45cd94c331f7.json",
}
# 字幕の大きさ(remotion/shared/schema.ts の倍率 × 基準 64px/1920)
SIZE_SCALE = {"small": 0.8, "medium": 1.0, "large": 1.25, "xlarge": 1.55}

def boxes_of(t, W, H, kinds_present):
    X = lambda p: p / 100 * W; Y = lambda p: p / 100 * H
    out = []
    def add(kind, x0, y0, x1, y1, **kw):
        if kind in kinds_present: out.append(dict(kind=kind, box=[round(X(x0)), round(Y(y0)), round(X(x1)), round(Y(y1))], **kw))
    ti = t["title"]
    if ti.get("band"):
        b = ti["band"]; bx = b.get("xPercent", 50); bw = b.get("widthPercent", 100)
        add("band", bx - bw / 2, b["topPercent"], bx + bw / 2, b["topPercent"] + b["heightPercent"])
    lh = ti["fontSizePx"] / 1920 * 100 * 1.25; n = ti.get("lineCount", len(ti.get("lines", [])))
    x0 = ti["xPercent"] - ti["maxWidthPercent"] / 2 if ti["align"] == "center" else ti["xPercent"]
    add("title", x0, ti["yPercent"] - lh * n / 2, x0 + ti["maxWidthPercent"], ti["yPercent"] + lh * n / 2, lines=n)
    c = t["caption"]
    ch = 64 * SIZE_SCALE.get(c.get("fontSize", "medium"), 1.0) * c.get("sizeScale", 1.0) / 1920 * 100
    lines = max(1, round((c["bottomPercent"] - c["topPercent"]) / (ch * 1.3)))
    for kind in ("caption", "emphasis"):
        add(kind, c["xPercent"] - c["maxWidthPercent"] / 2, c["topPercent"], c["xPercent"] + c["maxWidthPercent"] / 2, c["bottomPercent"], lines=lines)
    f = t.get("frames")
    if f:
        n = f.get("defaultCount", 5); each = (f["bottomPercent"] - f["topPercent"] - f["gapPercent"] * (n - 1)) / n
        each = min(each, f.get("maxHeightPercent", each))
        for i in range(n):
            y = f["topPercent"] + i * (each + f["gapPercent"])
            add("frame", f["xPercent"] - f["widthPercent"] / 2, y, f["xPercent"] + f["widthPercent"] / 2, y + each, rank=i + 1)
        p = f.get("popup")
        if p:
            add("popup", p["xPercent"] - p["widthPercent"] / 2, p["yPercent"] - p["heightPercent"] / 2, p["xPercent"] + p["widthPercent"] / 2, p["yPercent"] + p["heightPercent"] / 2)
            nh = p["name"]["fontSizePx"] / 1920 * 100 * 1.3
            add("popup_name", p["xPercent"] - p["widthPercent"] / 2, p["name"]["yPercent"] - nh / 2, p["xPercent"] + p["widthPercent"] / 2, p["name"]["yPercent"] + nh / 2)
    cm = t.get("compare")
    if cm:
        r = cm["row"]; w = (r["rightPercent"] - r["leftPercent"] - r["gapPercent"]) / 2
        for k in range(2):
            x = r["leftPercent"] + k * (w + r["gapPercent"])
            add("card", x, r["yPercent"] - r["heightPercent"] / 2, x + w, r["yPercent"] + r["heightPercent"] / 2, side="LR"[k])
        tp = cm.get("topic")
        if tp:
            th = tp["fontSizePx"] / 1920 * 100 * 1.3
            add("topic_label", tp["xPercent"] - 20, tp["yPercent"] - th / 2, tp["xPercent"] + 20, tp["yPercent"] + th / 2, note="幅は型に無いので40%とした")
    return out

if __name__ == "__main__":
    ans = json.load(open(sys.argv[1])); res = {"note": __doc__, "stills": {}}
    for name, st in ans["stills"].items():
        key = name.split("_")[0]; t = json.load(open(os.path.join(TEMPLATES, FILES[key])))
        present = {o["kind"] for o in st["objects"]}
        res["stills"][name] = {"objects": boxes_of(t, st["width"], st["height"], present),
                               "template_seconds": t.get("measureWobble", {}).get("seconds"), "template_file": FILES[key]}
    json.dump(res, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
    print("書いた", sys.argv[2])
