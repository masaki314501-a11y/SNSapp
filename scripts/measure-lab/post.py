"""新しい測り方の答えの後の決まり(調整1回目・2027-01-02。調整に使ったのは ranking・byoin の10枚の絵だけで、正解の数字は使っていない)。
1. 同じ種類で、一方がもう一方の中に8割以上入っている四角は、大きい方だけ残す(枠の内と外・割れた切れ端が2つに数えられていた)
2. 画面の3割より広い「大きく出した絵」は外す(動く人との差を拾った物)
数は、この後の四角からプログラムが数える。使い方: post.py <結果json> <出すjson>"""
import sys, json
def inside(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1]))
    return ix * iy / max(1, (a[2] - a[0]) * (a[3] - a[1]))
area = lambda b: (b[2] - b[0]) * (b[3] - b[1])
d = json.load(open(sys.argv[1])); SIZE = {"ranking": (576, 1024), "byoin": (576, 1024), "ng": (720, 1280)}
for name, st in d["stills"].items():
    W, H = SIZE[name.split("_")[0]]
    objs = [o for o in st["objects"] if not (o.get("kind") == "popup" and area(o["box"]) > 0.3 * W * H)]
    objs.sort(key=lambda o: area(o["box"]), reverse=True); keep = []
    for o in objs:
        if any(k.get("kind") == o.get("kind") and inside(o["box"], k["box"]) > 0.8 for k in keep): continue
        keep.append(o)
    counts = {}
    for o in keep: counts[o["kind"]] = counts.get(o["kind"], 0) + 1
    st["objects"], st["counts"], st["post"] = keep, counts, "post.py の決まり1・2を当てた"
json.dump(d, open(sys.argv[2], "w"), ensure_ascii=False, indent=1)
