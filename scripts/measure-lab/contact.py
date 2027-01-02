"""手本を1秒ごとに縮小して並べる(場面選び用)。使い方: contact.py <動画> <出すpng> [間隔秒]"""
import sys, subprocess, json, os, cv2, numpy as np
FF = "/Users/naito/SNSapp/node_modules/@remotion/compositor-darwin-arm64"; ENV = dict(os.environ, DYLD_LIBRARY_PATH=FF)
v, out = sys.argv[1:3]; step = float(sys.argv[3]) if len(sys.argv) > 3 else 1.0
dur = float(json.loads(subprocess.run([f"{FF}/ffprobe","-v","error","-show_entries","format=duration","-of","json",v],env=ENV,capture_output=True,text=True).stdout)["format"]["duration"])
cap = cv2.VideoCapture(v); tiles = []; t = 0.0
while t < dur:
    cap.set(cv2.CAP_PROP_POS_MSEC, t*1000); ok, f = cap.read()
    if ok:
        f = cv2.resize(f, (135, 240)); cv2.putText(f, f"{t:.0f}", (3, 16), cv2.FONT_HERSHEY_SIMPLEX, 0.5, (0,255,255), 2); tiles.append(f)
    t += step
cols = 15; rows = [np.hstack(tiles[i:i+cols] + [np.zeros_like(tiles[0])]*(cols-len(tiles[i:i+cols]))) for i in range(0, len(tiles), cols)]
cv2.imwrite(out, np.vstack(rows)); print(out, dur, len(tiles))
