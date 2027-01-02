"""目で読むための目盛り付きの絵(下書き用)。使い方: grid.py <静止画> <出すpng> [x0 y0 x1 y1 倍率]"""
import sys, cv2
im = cv2.imread(sys.argv[1]); out = sys.argv[2]
if len(sys.argv) > 3:
    x0, y0, x1, y1 = map(int, sys.argv[3:7]); k = float(sys.argv[7]); im = im[y0:y1, x0:x1]; im = cv2.resize(im, None, fx=k, fy=k, interpolation=cv2.INTER_NEAREST)
else:
    x0 = y0 = 0; k = 1.0
h, w = im.shape[:2]; step = 20 if k >= 2 else 32
for px in range((x0 // step) * step, x0 + int(w / k) + 1, step):
    X = int((px - x0) * k)
    if 0 <= X < w: cv2.line(im, (X, 0), (X, h), (255, 0, 255) if px % (step*5) == 0 else (180, 0, 180), 1)
    if px % (step*5) == 0 and 0 <= X < w: cv2.putText(im, str(px), (X + 2, 12), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1)
for py in range((y0 // step) * step, y0 + int(h / k) + 1, step):
    Y = int((py - y0) * k)
    if 0 <= Y < h: cv2.line(im, (0, Y), (w, Y), (255, 0, 255) if py % (step*5) == 0 else (180, 0, 180), 1)
    if py % (step*5) == 0 and 0 <= Y < h: cv2.putText(im, str(py), (2, Y - 2), cv2.FONT_HERSHEY_SIMPLEX, 0.4, (0, 255, 255), 1)
cv2.imwrite(out, im)
