"""scenes.json の場面を元の大きさで取り出す。使い方: stills.py <材料の写しのフォルダー> <出すフォルダー>"""
import sys, json, os, subprocess
FF = "/Users/naito/SNSapp/node_modules/@remotion/compositor-darwin-arm64"; ENV = dict(os.environ, DYLD_LIBRARY_PATH=FF)
src, out = sys.argv[1:3]; os.makedirs(out, exist_ok=True)
sc = json.load(open(os.path.join(os.path.dirname(__file__), "scenes.json")))
for key, v in sc["videos"].items():
    for t in v["seconds"]:
        p = os.path.join(out, f"{key}_{t:05.1f}.png")
        subprocess.run([f"{FF}/ffmpeg", "-v", "error", "-y", "-ss", f"{t:.3f}", "-i", os.path.join(src, v["file"]), "-frames:v", "1", p], env=ENV, check=True)
        print(p)
