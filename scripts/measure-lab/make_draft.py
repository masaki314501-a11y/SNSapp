"""正解の下書き(Claude が目盛り付きの静止画を目で読んだ物)を JSON に書く。新しい測り方・今の測り方の結果は使っていない。
人(ピースさん)が label.html で直し、MASAKIさんが確かめるまで正解として使わない。使い方: make_draft.py <出すjson>"""
import json, sys
def B(x0, y0, x1, y1): return [x0, y0, x1, y1]
out = {}
# ---- ランキング(576x1024) ----
def rk_common(o, filled, semi=()):
    o += [dict(kind="band", box=B(0, 80, 576, 158)),
          dict(kind="title", box=B(58, 90, 522, 150), lines=2, text="原先生のカウンセリングで\n「こんな歯になりたい」芸能人ランキング")]
    for i in range(5):
        y = 178 + 153 * i
        o.append(dict(kind="frame", box=B(44, y, 244, y + 140), rank=i + 1))
        o.append(dict(kind="frame_label", box=B(52, y + 100, 108, y + 134), text=f"{i+1}位", lines=1))
        if i + 1 in filled: o.append(dict(kind="frame_image", box=B(48, y + 4, 240, y + 136), rank=i + 1, visible="semi" if i + 1 in semi else "full"))
    return o
WM_R = dict(kind="watermark", box=B(428, 722, 562, 786))
POP_R = B(272, 652, 544, 842)
out["ranking_008.0.png"] = rk_common([], []) + [dict(kind="popup", box=POP_R), dict(kind="popup_name", box=B(336, 856, 494, 900), text="GACKT", lines=1),
    dict(kind="caption", box=B(290, 508, 528, 582), lines=2, text="あのぐらい\n白くしたい方が"), WM_R]
out["ranking_027.0.png"] = rk_common([], [5]) + [dict(kind="popup", box=POP_R), dict(kind="popup_name", box=B(308, 856, 518, 902), text="新田真剣佑", lines=1),
    dict(kind="emphasis", box=B(282, 492, 530, 580), lines=2, text="僕が\n芸能に疎い…", note="白黒の場面・白い明朝"), WM_R]
out["ranking_042.8.png"] = rk_common([], [3, 4, 5], semi=[3]) + [dict(kind="popup", box=POP_R, visible="semi"), dict(kind="popup_name", box=B(328, 858, 500, 902), text="新垣結衣", lines=1),
    dict(kind="emphasis", box=B(292, 512, 520, 598), lines=2, text="ズラッ並んだ\n歯が綺麗", note="紺の字・白い縁"), WM_R]
out["ranking_066.0.png"] = rk_common([], [2, 3, 4, 5], semi=[2]) + [dict(kind="popup_name", box=B(288, 858, 532, 906), text="aespa カリナ", lines=1),
    dict(kind="caption", box=B(332, 522, 484, 594), lines=2, text="ものすごく\n綺麗です"), dict(kind="watermark", box=B(428, 722, 562, 786), visible="semi")]
out["ranking_104.0.png"] = rk_common([], [1, 2, 3, 4, 5]) + [dict(kind="caption", box=B(292, 516, 522, 642), lines=3, text="有名人の写真\n持ってきて\nもらえると"), WM_R]
# ---- 病院(576x1024) ----
CELL = {"L": [72, 168], "R": [326, 422]}; ROWS = [618, 712, 806]
def cells(side, n): return [dict(kind="card_image", box=B(CELL[side][k % 2], ROWS[k // 2], CELL[side][k % 2] + 86, ROWS[k // 2] + 84), side=side) for k in range(n)]
def by_common(topic, topic_box):
    return [dict(kind="band", box=B(60, 94, 516, 188), note="タイトルの板"),
            dict(kind="title", box=B(88, 104, 492, 180), lines=2, text="マウスピース矯正が\n向いている・向いていない人"),
            dict(kind="card", box=B(42, 546, 286, 926), side="L", visible="semi"), dict(kind="card", box=B(292, 546, 534, 926), side="R", visible="semi"),
            dict(kind="card_label", box=B(72, 562, 246, 600), text="向いている", lines=1), dict(kind="card_label", box=B(308, 562, 514, 600), text="向いていない", lines=1),
            dict(kind="topic_label", box=topic_box, text=topic, lines=1)]
WM_B = dict(kind="watermark", box=B(398, 722, 562, 786))
out["byoin_003.1.png"] = by_common("食べ歩きが趣味", B(60, 398, 280, 438)) + [dict(kind="topic_image", box=B(220, 438, 336, 546), note="カードへ飛んでいく途中"),
    dict(kind="emphasis", box=B(152, 474, 418, 524), lines=1, text="向いていない", note="絵に一部隠れている"), dict(kind="watermark", box=B(14, 476, 178, 540))]
out["byoin_008.0.png"] = by_common("食べ歩きが趣味", B(60, 398, 280, 438)) + cells("R", 1) + [dict(kind="caption", box=B(82, 456, 496, 534), lines=2, text="都度、店の鏡で装着できる\nならいいけど"), WM_B]
out["byoin_020.0.png"] = by_common("人前で喋る仕事", B(60, 398, 280, 438)) + cells("L", 1) + cells("R", 1) + [dict(kind="emphasis", box=B(112, 462, 462, 522), lines=1, text="外すことも可能", note="橙の字・光"), dict(kind="watermark", box=B(398, 722, 562, 786), visible="semi")]
out["byoin_052.0.png"] = by_common("虫歯になりやすい", B(48, 398, 290, 438)) + [dict(kind="topic_image", box=B(90, 222, 254, 382))] + cells("L", 2) + cells("R", 4) + [dict(kind="caption", box=B(124, 454, 456, 532), lines=2, text="正直ワイヤーより\nマウスピースの方が"), WM_B]
out["byoin_083.0.png"] = by_common("スポーツ選手", B(74, 398, 264, 438)) + cells("L", 5) + cells("R", 4) + [dict(kind="caption", box=B(108, 482, 466, 526), lines=1, text="筋トレなら大丈夫です"), WM_B]
# ---- NG(720x1280) ----
LBL = ["A4", "A3", "A2", "A1", "BL1"]
def ng_common(photo, semi=()):
    o = [dict(kind="band", box=B(0, 120, 720, 200)), dict(kind="title", box=B(142, 138, 578, 186), lines=1, text="歯の白さ別 印象解説")]
    for i in range(5):
        y = 222 + 192 * i
        o.append(dict(kind="frame", box=B(54, y, 260, y + 176), rank=i + 1))
        lx = (122, 194) if i == 4 else (130, 186)
        o.append(dict(kind="frame_label", box=B(lx[0], y + 128, lx[1], y + 164), text=LBL[i], lines=1))
        o.append(dict(kind="frame_image", box=B(58, y + 4, 256, y + 172), rank=i + 1, visible="semi" if i + 1 in semi else "full", note="写真" if i + 1 in photo else "歯の絵"))
    return o
POP_N = B(378, 836, 636, 1062)
out["ng_007.0.png"] = ng_common([]) + [dict(kind="popup", box=POP_N), dict(kind="popup_name", box=B(470, 996, 552, 1044), text="A4", lines=1), dict(kind="emphasis", box=B(340, 702, 662, 780), lines=1, text="若干濃い", note="白い明朝・黒い影")]
out["ng_013.0.png"] = ng_common([1], semi=[1]) + [dict(kind="popup", box=POP_N), dict(kind="popup_name", box=B(470, 996, 552, 1044), text="A4", lines=1), dict(kind="caption", box=B(340, 706, 662, 806), lines=2, text="嗜好している方\nが多い")]
out["ng_054.0.png"] = ng_common([1, 2, 3, 4]) + [dict(kind="popup", box=POP_N), dict(kind="popup_name", box=B(452, 992, 558, 1046), text="BL1", lines=1), dict(kind="emphasis", box=B(394, 676, 608, 806), lines=2, text="ほとんど\n黄色0", note="赤い字")]
out["ng_066.0.png"] = ng_common([1, 2, 3, 4, 5], semi=[5]) + [dict(kind="popup", box=POP_N, visible="semi", note="2枚の絵のクロスフェード"), dict(kind="popup_name", box=B(452, 992, 558, 1046), text="BL1", lines=1, visible="semi"), dict(kind="caption", box=B(348, 706, 622, 806), lines=2, text="BLの中でも\n1〜4ありますが")]
out["ng_076.0.png"] = ng_common([1, 2, 3, 4, 5]) + [dict(kind="popup", box=POP_N), dict(kind="emphasis", box=B(356, 700, 642, 806), lines=2, text="BL2、3は\n自然感が出る", note="橙の字")]
SIZE = {"ranking": (576, 1024), "byoin": (576, 1024), "ng": (720, 1280)}
doc = {"status": "下書き・未確認(2027-01-02 Claude が目盛り付きの静止画を目で読んだ。誤差は数px〜10px。ピースさんが直し、MASAKIさんが確かめるまで正解に使わない)",
       "kinds": {"band": "タイトルの帯・板", "title": "タイトルの文字(まとまり1つ)", "caption": "ふつうの字幕", "emphasis": "強調した字幕", "frame": "ランキングの枠", "frame_label": "枠の番号・名前の文字",
                 "frame_image": "枠の中の絵・写真", "popup": "大きく出した絵", "popup_name": "大きく出した絵の名前", "card": "比べるカード", "card_label": "カードの見出し",
                 "card_image": "カードの中の絵", "topic_label": "話題の札", "topic_image": "話題の絵", "watermark": "TikTokの透かし(採点しない)"},
       "box": "左上x,左上y,右下x,右下y(元の大きさのpx)", "visible": "full=はっきり / semi=半透明・フェードの途中",
       "stills": {}}
import copy
for name, objs in out.items():
    objs = copy.deepcopy(objs)
    w, h = SIZE[name.split("_")[0]]
    for k, o in enumerate(objs): o.setdefault("visible", "full"); o["id"] = f"o{k+1}"
    doc["stills"][name] = {"width": w, "height": h, "objects": objs}
json.dump(doc, open(sys.argv[1], "w"), ensure_ascii=False, indent=1)
print(sum(len(v["objects"]) for v in doc["stills"].values()), "個")
