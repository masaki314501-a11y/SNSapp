"""区間を細かく並べる。使い方: fine.py <動画> <出すpng> <始め秒> <終わり秒> <間隔>"""
import sys, cv2, numpy as np
v, out, a, b, s = sys.argv[1], sys.argv[2], float(sys.argv[3]), float(sys.argv[4]), float(sys.argv[5])
cap = cv2.VideoCapture(v); tiles = []; t = a
while t <= b + 1e-6:
    cap.set(cv2.CAP_PROP_POS_MSEC, t*1000); ok, f = cap.read()
    if ok:
        f = cv2.resize(f, (216, 384)); cv2.putText(f, f"{t:.1f}", (3, 20), cv2.FONT_HERSHEY_SIMPLEX, 0.7, (0,255,255), 2); tiles.append(f)
    t += s
cols = 10; rows = [np.hstack(tiles[i:i+cols] + [np.zeros_like(tiles[0])]*(cols-len(tiles[i:i+cols]))) for i in range(0, len(tiles), cols)]
cv2.imwrite(out, np.vstack(rows))
