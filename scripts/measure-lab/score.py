"""今の測り方と新しい測り方を、確かめた正解で採点する(比較試験用)。
正解のファイルに "confirmed_by"(確かめた人)が無いと動かない(下書きで採点しないため)。
使い方: score.py <確かめた正解json> <今の測り方json> <新しい測り方json>... --set tune|test <出すmd>
  --set tune … ranking・byoin の10枚だけ / test … ng の5枚だけ(最後に1回だけ)
"""
import sys, json

SKIP = {"watermark"}
TEXT = {"title", "caption", "emphasis", "frame_label", "popup_name", "card_label", "topic_label"}

def iou(a, b):
    ix = max(0, min(a[2], b[2]) - max(a[0], b[0])); iy = max(0, min(a[3], b[3]) - max(a[1], b[1])); i = ix * iy
    u = (a[2] - a[0]) * (a[3] - a[1]) + (b[2] - b[0]) * (b[3] - b[1]) - i
    return i / u if u else 0

def match(ans, pred, same_kind):
    """重なり(IoU)の大きい順に1対1で組にする。重なり0.3未満は組にしない。"""
    pairs = sorted(((iou(a["box"], p["box"]), i, j) for i, a in enumerate(ans) for j, p in enumerate(pred)
                    if (not same_kind or a["kind"] == p.get("kind"))), reverse=True)
    ua, up, out = set(), set(), []
    for v, i, j in pairs:
        if v < 0.3: break
        if i in ua or j in up: continue
        ua.add(i); up.add(j); out.append((ans[i], pred[j], v))
    return out

def score(answer, pred, names):
    r = dict(stills=0, ans=0, pred=0, matched=0, kind_ok=0, pos=[], size=[], lines_ok=0, lines_n=0, count_ok=0, count_n=0)
    for name in names:
        st = answer["stills"][name]; W, H = st["width"], st["height"]
        A = [o for o in st["objects"] if o["kind"] not in SKIP]
        Pp = [o for o in pred["stills"].get(name, {}).get("objects", []) if o.get("kind") not in SKIP]
        r["stills"] += 1; r["ans"] += len(A); r["pred"] += len(Pp)
        # 種類: 種類を問わず重なりで組にし、種類が同じか
        for a, p, v in match(A, Pp, False):
            r["matched"] += 1; r["kind_ok"] += a["kind"] == p.get("kind")
        # 位置・大きさ・行数: 同じ種類どうしで組にする
        for a, p, v in match(A, Pp, True):
            ax, ay = (a["box"][0] + a["box"][2]) / 2 / W * 100, (a["box"][1] + a["box"][3]) / 2 / H * 100
            px, py = (p["box"][0] + p["box"][2]) / 2 / W * 100, (p["box"][1] + p["box"][3]) / 2 / H * 100
            r["pos"].append(max(abs(ax - px), abs(ay - py)))
            aw, ah = a["box"][2] - a["box"][0], a["box"][3] - a["box"][1]; pw, ph = p["box"][2] - p["box"][0], p["box"][3] - p["box"][1]
            r["size"].append(max(abs(pw - aw) / aw, abs(ph - ah) / ah))
            if a["kind"] in TEXT and a.get("lines"):
                r["lines_n"] += 1; r["lines_ok"] += a.get("lines") == p.get("lines")
        # 数: 種類ごとの数が同じか
        for k in {o["kind"] for o in A} | {o.get("kind") for o in Pp}:
            r["count_n"] += 1; r["count_ok"] += sum(o["kind"] == k for o in A) == sum(o.get("kind") == k for o in Pp)
    return r

def pct(a, b): return f"{a / b * 100:.0f}%({a}/{b})" if b else "-"
def mean(v): return f"{sum(v) / len(v):.1f}" if v else "-"

if __name__ == "__main__":
    args = [a for a in sys.argv[1:] if not a.startswith("--")]
    which = sys.argv[sys.argv.index("--set") + 1]; out = args[-1]; files = [a for a in args[:-1] if a != which]
    answer = json.load(open(files[0]))
    if not answer.get("confirmed_by"): sys.exit("正解に confirmed_by が無いので採点しません(下書きでは採点しない)")
    names = [n for n in answer["stills"] if (n.startswith("ng_") if which == "test" else not n.startswith("ng_"))]
    rows = ["| 測り方 | 数が合った(種類ごと) | 位置のずれ 平均(画面の%) | 位置が3%以内 | 大きさの差 平均 | 大きさが10%以内 | 行数が合った | 種類が合った | 見つけた割合 | 余分の少なさ |", "|---|---|---|---|---|---|---|---|---|---|"]
    for f in files[1:]:
        pred = json.load(open(f)); r = score(answer, pred, names)
        rows.append(f"| {f.split('/')[-1]} | {pct(r['count_ok'], r['count_n'])} | {mean(r['pos'])} | {pct(sum(v <= 3 for v in r['pos']), len(r['pos']))} | "
                    f"{mean([v * 100 for v in r['size']])}% | {pct(sum(v <= 0.1 for v in r['size']), len(r['size']))} | {pct(r['lines_ok'], r['lines_n'])} | "
                    f"{pct(r['kind_ok'], r['matched'])} | {pct(r['matched'], r['ans'])} | {pct(r['matched'], r['pred'])} |")
    open(out, "w").write(f"# 採点({which}・{len(names)}枚・正解は {answer['confirmed_by']} が確かめた物)\n\n" + "\n".join(rows) + "\n")
    print("\n".join(rows))
