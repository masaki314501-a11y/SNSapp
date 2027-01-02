"""答え(正解・測った結果)の四角を静止画に描く。使い方: draw.py <答えjson> <静止画フォルダー> <出すフォルダー> [still名]"""
import sys, json, os, cv2
COL = {"band": (200, 200, 0), "title": (0, 200, 255), "caption": (0, 255, 0), "emphasis": (0, 128, 255), "frame": (255, 0, 0), "frame_label": (255, 0, 255),
       "frame_image": (255, 160, 0), "popup": (0, 0, 255), "popup_name": (128, 0, 255), "card": (255, 0, 0), "card_label": (255, 0, 255), "card_image": (255, 160, 0),
       "topic_label": (0, 255, 255), "topic_image": (0, 0, 255), "watermark": (128, 128, 128)}
doc = json.load(open(sys.argv[1])); src, out = sys.argv[2:4]; os.makedirs(out, exist_ok=True)
only = sys.argv[4] if len(sys.argv) > 4 else None
for name, st in doc["stills"].items():
    if only and name != only: continue
    im = cv2.imread(os.path.join(src, name))
    for o in st["objects"]:
        x0, y0, x1, y1 = map(int, o["box"]); c = COL.get(o["kind"], (255, 255, 255))
        cv2.rectangle(im, (x0, y0), (x1, y1), c, 1 if o.get("visible") == "semi" else 2)
        tag = o["kind"] + (f" {o['lines']}L" if o.get("lines") else "") + (" semi" if o.get("visible") == "semi" else "")
        cv2.putText(im, tag, (x0 + 2, y0 + 11), cv2.FONT_HERSHEY_SIMPLEX, 0.35, c, 1)
    cv2.imwrite(os.path.join(out, name), im)
