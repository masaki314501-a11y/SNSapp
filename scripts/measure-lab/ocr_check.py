"""RapidOCR で日本語の字幕が読めるかを確かめる。使い方: ocr_check.py <lang> <静止画>..."""
import sys, time
from rapidocr import RapidOCR, LangRec, OCRVersion, ModelType
lang = sys.argv[1]
P = {"v4jp": {"Rec.lang_type": LangRec.JAPAN, "Rec.ocr_version": OCRVersion.PPOCRV4, "Rec.model_type": ModelType.MOBILE},
     "v5": {"Det.ocr_version": OCRVersion.PPOCRV5, "Rec.ocr_version": OCRVersion.PPOCRV5},
     "v6jp": {"Det.ocr_version": OCRVersion.PPOCRV6, "Rec.ocr_version": OCRVersion.PPOCRV6, "Rec.lang_type": LangRec.JAPAN, "Det.lang_type": LangRec.JAPAN}}[lang]
eng = RapidOCR(params=P)
for path in sys.argv[2:]:
    t = time.time(); r = eng(path); dt = time.time() - t
    print("==", path.split("/")[-1], f"{dt:.2f}秒")
    if r.boxes is None: continue
    for box, txt, sc in zip(r.boxes, r.txts, r.scores):
        xs = [p[0] for p in box]; ys = [p[1] for p in box]
        print(f"  {int(min(xs))},{int(min(ys))},{int(max(xs))},{int(max(ys))}\t{sc:.2f}\t{txt}")
