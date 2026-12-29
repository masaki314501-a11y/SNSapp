"""書き出した動画と手本を比べる(2026-12-29 ピース: 再現テストに、書き出した動画と手本の比較を加える)。

使い方: .local-tools/venv/bin/python scripts/local/render_vs_reference.py <手本の動画> <書き出した動画> <型 .json> <手本の字幕の見た目 .json> <出来た動画の字幕の見た目 .json> <出力 .json>
  字幕の見た目の .json は scripts/local/caption_look.py の出力(回4が data/local-gen/look/<id>/ に作る)
比べる物(言葉は動画ごとに違うので、形だけ。AI は使わない):
  - 字幕: 字の色・縁の色(色ごとに40より大きい差)・縁の太さ(字の高さ比 2ポイント)・影(0.2)・同時の行の数・字の高さ(15%)
  - 題: 0.5・1.0・1.5・6.0秒の画面のうち題の行がいちばん多い画面を Apple Vision で読み、型の題の位置の近く(縦 型±12%)の字の行の数・1行目の縦横の真ん中(2%)・字の高さ(15%)
  - 枠: 動画の5・6・7・8割の場面のうち枠の列に字がいちばん多い場面で、型の枠の列(横 型の枠の幅・縦 型の枠の上〜下)の中の字の数・字の高さの真ん中(15%)・横の真ん中(2%)
  許しの幅はこの比べのために決めた物(再現テストの LIMITS より広い。動画は圧縮で字の縁がにじむため)。
"""
import json
import statistics
import subprocess
import sys
import tempfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
FFMPEG = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffmpeg"
FFPROBE = ROOT / "node_modules/@remotion/compositor-darwin-arm64/ffprobe"
ENV = {"DYLD_LIBRARY_PATH": str(FFMPEG.parent)}


def duration(video):
    out = subprocess.run([str(FFPROBE), "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video], capture_output=True, text=True, env=ENV).stdout
    return float(out.strip())


def ocr_at(video, times, tmp, tag):
    files = []
    for k, t in enumerate(times):
        f = f"{tmp}/{tag}_{k}.png"
        subprocess.run([str(FFMPEG), "-y", "-loglevel", "error", "-ss", str(t), "-i", video, "-frames:v", "1", "-vf", "scale=720:-2", f], check=True, env=ENV)
        files.append(f)
    out = subprocess.run(["osascript", "-l", "JavaScript", str(ROOT / "scripts/local/ocr.js"), *files], capture_output=True, text=True, check=True).stdout
    return [json.loads(line)["lines"] for line in out.strip().split("\n") if line.strip()]


def hexrgb(h):
    h = (h or "").lstrip("#")
    return tuple(int(h[i:i + 2], 16) for i in (0, 2, 4)) if len(h) >= 6 else None


def cdiff(a, b):
    a, b = hexrgb(a), hexrgb(b)
    return None if a is None or b is None else max(abs(x - y) for x, y in zip(a, b))


# 話す人ごとの字幕の色(src/lib/editSteps/captionPalette.ts の SPEAKER_CAPTION_COLORS と STAFF_CAPTION_COLOR)
SPEAKER_COLORS = ["#D65C91", "#E78A20", "#2E9443", "#33B3C7", "#000000"]


def row(part, what, ref, made, ok):
    return {"part": part, "what": what, "reference": ref, "rendered": made, "result": "ok" if ok else "different"}


def captions(ref_look, gen_look):
    rows = []
    r = (json.loads(Path(ref_look).read_text()).get("groups") or [None])[0]
    g = (json.loads(Path(gen_look).read_text()).get("groups") or [None])[0]
    if not r or not g:
        return [row("字幕", "見た目", "測れない" if not r else "測れた", "測れない" if not g else "測れた", False)]
    rs, gs = r.get("stroke"), g.get("stroke")
    if g.get("plateShare", 0) >= 0.5:
        # 板の上の字幕は、板ごと手本のまま(12/15 の決め)なので、手本と比べる
        d = cdiff(r["fill"], g["fill"])
        rows.append(row("字幕", "字の色", r["fill"], g["fill"], d is not None and d <= 40))
        rows.append(row("字幕", "縁の色", rs or "縁なし", gs or "縁なし", (rs is None) == (gs is None) and (rs is None or (cdiff(rs, gs) or 0) <= 40)))
    else:
        # 2026-12-29 MASAKIさんの決め: 字幕の色は話す人ごとの色固定。手本とは比べず、決まった色(縁は白)かを確かめる
        near = min((cdiff(g["fill"], c) for c in SPEAKER_COLORS), key=lambda v: 999 if v is None else v)
        rows.append({**row("字幕", "字の色(話す人ごとの色か)", "水色・緑・ピンク・オレンジ・黒のどれか", g["fill"], near is not None and near <= 40), "note": f"手本の字の色 {r['fill']} とは比べない(字幕の色は話す人ごとの色固定 12/29)"})
        rows.append({**row("字幕", "縁の色(白か)", "白", gs or "縁なし", gs is not None and (cdiff(gs, "#FFFFFF") or 0) <= 40), "note": f"手本の縁 {rs or '縁なし'} とは比べない"})
    rows.append(row("字幕", "縁の太さ(字の高さ比%)", r["strokePercentOfHeight"], g["strokePercentOfHeight"], abs(r["strokePercentOfHeight"] - g["strokePercentOfHeight"]) < 2))
    rows.append(row("字幕", "影(行の割合)", r["shadowShare"], g["shadowShare"], abs(r["shadowShare"] - g["shadowShare"]) < 0.2))
    rows.append(row("字幕", "同時の行の数", round(r["linesAtOnce"]), round(g["linesAtOnce"]), round(r["linesAtOnce"]) == round(g["linesAtOnce"])))
    rows.append(row("字幕", "字の高さ(画面の%)", r["heightPercent"], g["heightPercent"], abs(g["heightPercent"] / r["heightPercent"] - 1) < 0.15))
    return rows


def title(ref_lines, gen_lines, template):
    t = template.get("title") or {}
    if t.get("columns"):
        return [{"part": "題", "what": "縦書き", "reference": "縦書き", "rendered": "-", "result": "info", "note": "縦書きの字は Apple Vision で読めないので比べない"}]
    y = float(t.get("yPercent", 12))
    # 字の高さ2.5%未満は透かし(TikTok のロゴ・投稿者名)などなので外す
    pick = lambda shots: max(([l for l in shot if abs(l["y"] - y) <= 12 and l["h"] >= 2.5] for shot in shots), key=len)
    r, g = pick(ref_lines), pick(gen_lines)
    rows = [row("題", "行の数", len(r), len(g), len(r) == len(g))]
    if r and g:
        r0, g0 = min(r, key=lambda l: l["y"]), min(g, key=lambda l: l["y"])
        rows.append(row("題", "1行目の縦の真ん中(%)", round(r0["y"], 1), round(g0["y"], 1), abs(r0["y"] - g0["y"]) <= 2))
        rows.append(row("題", "1行目の横の真ん中(%)", round(r0["x"], 1), round(g0["x"], 1), abs(r0["x"] - g0["x"]) <= 2))
        rows.append(row("題", "1行目の字の高さ(%)", round(r0["h"], 2), round(g0["h"], 2), abs(g0["h"] / r0["h"] - 1) < 0.15))
    return rows


def frames(ref_lines, gen_lines, template):
    f = template.get("frames")
    if not f:
        return []
    x0, x1 = f["xPercent"] - f["widthPercent"] / 2, f["xPercent"] + f["widthPercent"] / 2
    inside = lambda shot: [l for l in shot if x0 <= l["x"] <= x1 and f["topPercent"] <= l["y"] <= f["bottomPercent"] and l["h"] >= 1]
    r, g = max((inside(shot) for shot in ref_lines), key=len), max((inside(shot) for shot in gen_lines), key=len)
    rows = [row("枠", "枠の列の中の字の数", len(r), len(g), len(r) == len(g))]
    if r and g:
        rh, gh = statistics.median(l["h"] for l in r), statistics.median(l["h"] for l in g)
        rx, gx = statistics.median(l["x"] for l in r), statistics.median(l["x"] for l in g)
        rows.append(row("枠", "字の高さの真ん中(%)", round(rh, 2), round(gh, 2), abs(gh / rh - 1) < 0.15))
        rows.append(row("枠", "字の横の真ん中(%)", round(rx, 1), round(gx, 1), abs(rx - gx) <= 2))
    return rows


def main():
    reference, rendered, template_file, ref_look, gen_look, out_file = sys.argv[1:7]
    t = json.loads(Path(template_file).read_text())
    template = t.get("template", t)
    with tempfile.TemporaryDirectory() as tmp:
        rt = ocr_at(reference, [0.5, 1.0, 1.5, 6.0], tmp, "rt")
        gt = ocr_at(rendered, [0.5, 1.0, 1.5, 6.0], tmp, "gt")
        # 枠: 動画の5〜8割の場面のうち、枠の列に字がいちばん多い場面(手本の終わりは TikTok の終わりの画面のことがある)
        rf = ocr_at(reference, [duration(reference) * k for k in (0.5, 0.6, 0.7, 0.8)], tmp, "rf")
        gf = ocr_at(rendered, [duration(rendered) * k for k in (0.5, 0.6, 0.7, 0.8)], tmp, "gf")
    rows = captions(ref_look, gen_look) + title(rt, gt, template) + frames(rf, gf, template)
    result = {"reference": reference, "rendered": rendered, "template": template_file, "different": sum(r["result"] == "different" for r in rows), "rows": rows}
    Path(out_file).write_text(json.dumps(result, ensure_ascii=False, indent=1))
    print(json.dumps({"different": result["different"], "rows": [f"{r['part']} {r['what']}: 手本 {r['reference']} / 書き出し {r['rendered']} {'← 違う' if r['result'] == 'different' else ''}" for r in rows]}, ensure_ascii=False))


if __name__ == "__main__":
    main()
