"""書き出し直前のデータ比べ(2026-12-29 ピース: 検査をデータ比べに変える)。

使い方: .local-tools/venv/bin/python scripts/local/precheck.py <id> <書き出す中身(プロジェクト .json か render の props)> <型 current.json か auto か -> [出力 .json]
  auto: 手本の動画の sha256 の頭32字から、育てた型(data/reference-templates/grown-templates/<それ>/current.json。LOCAL_TEMPLATE=1 なら local_ の付いた方)を引く
比べる物(AI は使わない):
  1. 字幕の文字: 字幕を順につないだ物と、確認済みの字幕(回1の表示用の字幕 round1_phrases.json)をつないだ物を並べて比べる
     - 違う字・入った字 → 「文字の違い」、確認済みにあって字幕に無い → 「抜け」
     - 同じ字でも、確認済みの字幕の時刻と字幕の時刻(素材の時間)が重ならない → 「時刻のずれ」
     - 確認済みの字幕のうち、どの字幕の時間にも重ならない物(切った所)は比べない
  2. 字幕の読み: 字幕ごとの読み(MeCab)を、同じ時間の Whisper A・B(・聞き直しD)の読みと比べる。どれとも8割未満しか合わない → 「読みの違い」
  3. 色・形: 強調でない字幕を話す人ごとに分け、いちばん多い値と違う字幕 → 「色・形の違い」(字の色は除く。出演者が2人いれば色が2つあるため)。
     字の色は、話す人ごとの決まった色(水色・緑・ピンク・オレンジ・黒。12/15 の決め)のどれでもない字幕 → 「話す人の色でない」。
     手本・型の字幕の色とは比べない(2026-12-29 MASAKIさんの決め: 字幕の色は話す人ごとの色固定。型には字幕の色を含めない)。
     字幕が板の上の字(captionStyle が pill)の時は、板ごと手本のまま(12/15 の決め)なので比べない
  3b. 強調の見た目: 確認済みの強調で同じ見た目の番号を選んだ字幕どうしで、見た目(textStyleId)がいちばん多い物と違う字幕
  4. 題: 確認済みの題(回2 round2_final.json)の行と言葉が近い重ねた文字を題とみなし、行ごとに同じか比べる
  5. 枠・重ねた文字: 題でない重ねた文字が、確認済みの枠の言葉・型の枠の言葉・番号・最後の一言・話した言葉のどれにも無い → 「枠の言葉の違い」
  6. 枠の言葉の出る時刻: 確認済みの枠の言葉が、その項目を話した時刻から3秒より離れて出る
秒は出来た動画の時間(字幕を順に並べた時間)。
"""
import difflib
import hashlib
import json
import os
import re
import sys
from pathlib import Path

import fugashi

ROOT = Path(__file__).resolve().parents[2]
LOCAL = ROOT / "data/local-gen"
tagger = fugashi.Tagger()
DROP = re.compile(r"[\s　、。,.!?！？「」『』()（）・…〜~\-ー]")
NEAR = 0.8
WIDE = 1.0  # 読みを比べる時は、字幕の時間の前後1秒まで A・B の言葉を見る(字幕と言葉の秒が少しずれる)


def norm(text: str) -> str:
    return DROP.sub("", text or "")


def reading(text: str) -> str:
    return norm("".join((w.feature.kana or w.surface) for w in tagger(text)))


def covered(part: str, whole: str) -> float:
    """part の字のうち、whole の中に順に見つかる割合。"""
    if not part:
        return 1.0
    blocks = difflib.SequenceMatcher(None, part, whole, autojunk=False).get_matching_blocks()
    return sum(b.size for b in blocks) / len(part)


def words_in(transcript: dict, start: float, end: float) -> str:
    out = []
    for seg in transcript.get("segments", []):
        for w in seg.get("words") or []:
            mid = (w["start"] + w["end"]) / 2
            if start <= mid < end:
                out.append(w["word"])
    return "".join(out)


def auto_template(vid: str):
    own = LOCAL / "sources" / f"{vid}.json"
    if own.exists():
        reference = json.loads(own.read_text())["reference"]
    else:
        items = json.loads((LOCAL / "baseline.json").read_text())["items"]
        reference = next((i["reference"] for i in items if i["id"] == vid), None)
    if not reference or not Path(reference).exists():
        return None
    h = hashlib.sha256()
    with open(reference, "rb") as f:
        for chunk in iter(lambda: f.read(1 << 20), b""):
            h.update(chunk)
    name = h.hexdigest()[:32]
    if os.environ.get("LOCAL_TEMPLATE") == "1":
        name = "local_" + name
    path = ROOT / "data/reference-templates/grown-templates" / name / "current.json"
    return str(path) if path.exists() else None


def main():
    vid, props_file, template_file = sys.argv[1:4]
    if template_file == "auto":
        template_file = auto_template(vid) or "-"
    out_file = sys.argv[4] if len(sys.argv) > 4 else None
    props = json.loads(Path(props_file).read_text())
    template = None
    if template_file != "-" and Path(template_file).exists():
        t = json.loads(Path(template_file).read_text())
        template = t.get("template", t)
    rounds = LOCAL / "rounds" / vid
    phrases = json.loads((rounds / "round1_phrases.json").read_text())
    round2 = json.loads((rounds / "round2_final.json").read_text())
    tdir = LOCAL / "transcripts"
    A = json.loads((tdir / f"{vid}_A.json").read_text())
    B = json.loads((tdir / f"{vid}_B.json").read_text())
    D = json.loads((tdir / f"{vid}_D.json").read_text()) if (tdir / f"{vid}_D.json").exists() else {"targets": []}

    clips = props.get("clips") or props.get("segments") or []
    findings = []
    at = []
    t = 0.0
    for clip in clips:
        at.append(round(t, 2))
        t += float(clip.get("durationInSeconds", 0))
    windows = [(float(c.get("startFromSeconds", 0)), float(c.get("startFromSeconds", 0)) + float(c.get("durationInSeconds", 0))) for c in clips]

    def add(kind, i, detail, counted=True):
        findings.append({"kind": kind, "clip": None if i is None else i + 1, "seconds": None if i is None else at[i],
                         "caption": None if i is None else clips[i].get("caption"), "detail": detail, "counted": counted})

    # 1. 字幕の文字
    overlap = lambda p: sum(max(0.0, min(p["end"], e) - max(p["start"], s)) for s, e in windows)
    used = [k for k, p in enumerate(phrases) if overlap(p) >= 0.5 * max(p["end"] - p["start"], 0.05)]
    P, p_of = "", []
    for k in used:
        n = norm(phrases[k]["text"])
        P += n
        p_of += [k] * len(n)
    C, c_of = "", []
    for i, clip in enumerate(clips):
        n = norm(clip.get("caption", ""))
        C += n
        c_of += [i] * len(n)
    time_flagged = set()
    for op, i1, i2, j1, j2 in difflib.SequenceMatcher(None, P, C, autojunk=False).get_opcodes():
        if op == "equal":
            for a in range(i2 - i1):
                k, i = p_of[i1 + a], c_of[j1 + a]
                s, e = windows[i]
                if i not in time_flagged and not (phrases[k]["start"] < e + 0.7 and phrases[k]["end"] > s - 0.7):
                    time_flagged.add(i)
                    add("時刻のずれ", i, f"確認済みの字幕「{phrases[k]['text']}」は素材の {phrases[k]['start']:.1f}〜{phrases[k]['end']:.1f}秒、この字幕は {s:.1f}〜{e:.1f}秒")
        elif op in ("replace", "insert"):
            i = c_of[j1]
            add("文字の違い", i, f"確認済み「{P[i1:i2]}」→ 字幕「{C[j1:j2]}」")
        elif op == "delete":
            i = c_of[min(j1, len(c_of) - 1)] if c_of else None
            ks = sorted(set(p_of[i1:i2]))
            blank = [b for b, c in enumerate(clips) if not norm(c.get("caption", "")) and any(phrases[k]["start"] < windows[b][1] and phrases[k]["end"] > windows[b][0] for k in ks)]
            if blank:
                add("字幕を出していない所", blank[0], f"確認済みの「{P[i1:i2]}」の時間の字幕が空(字幕{blank[0] + 1}〜{blank[-1] + 1})。わざとか抜けかは人が見る", counted=False)
            else:
                add("抜け", i, f"確認済みの「{P[i1:i2]}」が字幕に無い(この字幕の前後)")

    # 2. 字幕の読み(A・B・D)
    read_stats = {"checked": 0, "notA": 0, "notB": 0, "notAny": 0}
    for i, clip in enumerate(clips):
        text = clip.get("caption", "")
        r = reading(text)
        if len(r) < 2:
            continue
        s, e = windows[i]
        ra = reading(words_in(A, s - WIDE, e + WIDE))
        rb = reading(words_in(B, s - WIDE, e + WIDE))
        rd = "".join(reading(tg.get("D", "")) for tg in D["targets"] if tg["start"] < e + WIDE and tg["end"] > s - WIDE)
        ca, cb, cd = covered(r, ra), covered(r, rb), covered(r, rd) if rd else 0.0
        read_stats["checked"] += 1
        read_stats["notA"] += ca < NEAR
        read_stats["notB"] += cb < NEAR
        if max(ca, cb, cd) < NEAR:
            read_stats["notAny"] += 1
            add("読みの違い", i, f"字幕の読み「{r}」が、同じ時間の A「{ra}」・B「{rb}」{'・D「' + rd + '」' if rd else ''}と合わない(合う割合 A {ca:.2f}・B {cb:.2f}{' ・D %.2f' % cd if rd else ''})")

    # 3. 色・形(強調でない字幕を話す人ごとに)
    STYLE_KEYS = sorted({k for c in clips for k in c if k.startswith("caption") and k not in ("caption", "captionSpeakerRole", "captionEmphasis", "captionShiftPercent", "captionFitScale", "captionWordColors", "captionTextColor")})
    by_role = {}
    for i, clip in enumerate(clips):
        if clip.get("captionEmphasis") or not norm(clip.get("caption", "")):
            continue
        by_role.setdefault(clip.get("captionSpeakerRole", "?"), []).append(i)
    for role, idx in by_role.items():
        for key in STYLE_KEYS:
            values = [json.dumps(clips[i].get(key), sort_keys=True) for i in idx]
            top, count = max(((v, values.count(v)) for v in set(values)), key=lambda x: x[1])
            if count < len(values) * 0.6:
                continue
            for i, v in zip(idx, values):
                if v != top:
                    add("色・形の違い", i, f"{key}: この字幕 {v} / 同じ話す人({role})のほかの字幕 {top}({count}/{len(values)})")
    # 字の色: 話す人ごとの決まった色か(2026-12-29 MASAKIさんの決め。手本・型の色とは比べない)
    speaker_colors = {"#D65C91", "#E78A20", "#2E9443", "#33B3C7", "#000000"}
    if (props.get("captionStyle") or "outline") != "pill":
        base_color = ((props.get("captionLayout") or {}).get("textColor") or "").upper()
        for role, idx in by_role.items():
            for i in idx:
                color = (clips[i].get("captionTextColor") or base_color).upper()
                if color not in speaker_colors:
                    add("話す人の色でない", i, f"字の色 {color or '無し'} が、話す人ごとの決まった色(水色・緑・ピンク・オレンジ・黒)のどれでもない(話す人 {role})")
        edge = (props.get("primaryColor") or "").upper()
        if edge and edge != "#FFFFFF":
            add("話す人の色でない", None, f"ふつうの字幕の縁の色 {edge} が白でない(話す人ごとの色の決まりでは縁は白)")

    # 4. 題 / 5. 枠・重ねた文字
    overlays = props.get("globalOverlays") or []
    title_lines = [norm(re.sub(r"\{\d+:([^}]*)\}", r"\1", line)) for line in round2["title"].split("\n") if line.strip()]
    # 題の行と言葉が近い(似かた0.5以上)重ねた文字を題とみなす(位置は型ごと・動きごとに違うので使わない)
    sim = lambda a, b: difflib.SequenceMatcher(None, a, b, autojunk=False).ratio()
    titles = [o for o in overlays if norm(o.get("text", "")) and max((sim(norm(o.get("text", "")), line) for line in title_lines), default=0) >= 0.5]
    for o in titles:
        n = norm(o.get("text", ""))
        if n not in title_lines:
            best = max(title_lines, key=lambda line: sim(n, line))
            add("題の違い", None, f"確認済みの題の行「{best}」→ 出す文字「{o.get('text')}」({o.get('startOffsetSeconds')}秒から)")
    for line in title_lines:
        if not any(norm(o.get("text", "")) == line for o in titles) and line not in norm("".join(o.get("text", "") for o in titles)):
            add("題の違い", None, f"確認済みの題の行「{line}」が出す文字に無い")
    allowed = set()
    for item in round2.get("frameItems", []):
        allowed.add(norm(item.get("label", "")))
    number = ((template or {}).get("frames") or {}).get("number") or {}
    for w in number.get("texts") or []:
        allowed.add(norm(w))
    if round2.get("cta"):
        allowed.add(norm(round2["cta"]))
    spoken = norm("".join(p["text"] for p in phrases))
    for o in overlays:
        if o in titles:
            continue
        n = norm(o.get("text", ""))
        if not n or n in allowed or n in spoken or re.fullmatch(r"(第)?\d+(位|番|つ目)?", n):
            continue
        if any(n in a or a in n for a in allowed if a):
            continue
        add("枠の言葉の違い", None, f"重ねた文字「{o.get('text')}」(縦 {o.get('yPercent')}%・{o.get('startOffsetSeconds')}秒から)が、確認済みの枠の言葉・型の枠の言葉・最後の一言・話した言葉のどれにも無い")

    # 3b. 強調の見た目: 確認済みの強調(回2)で同じ見た目の番号を選んだ字幕どうしは、同じ見た目(textStyleId)のはず。いちばん多い物と違う字幕 → 「強調の見た目の違い」
    picks_by_style = {}
    for pick in round2.get("emphasis", []):
        k = pick.get("caption")
        if not k or k > len(phrases):
            continue
        ph = phrases[k - 1]
        for i, clip in enumerate(clips):
            emph = clip.get("captionEmphasis")
            if not emph:
                continue
            s0, e0 = windows[i]
            if ph["start"] < e0 and ph["end"] > s0 and (norm(clip.get("caption", "")) in norm(ph["text"]) or norm(ph["text"]) in norm(clip.get("caption", ""))):
                picks_by_style.setdefault(pick.get("style"), []).append(i)
    for style_no, idx in picks_by_style.items():
        idx = sorted(set(idx))
        values = [clips[i]["captionEmphasis"].get("textStyleId") for i in idx]
        if len(values) < 2:
            continue
        top, count = max(((v, values.count(v)) for v in set(values)), key=lambda x: x[1])
        if count < len(values) * 0.6:
            continue
        for i, v in zip(idx, values):
            if v != top:
                add("強調の見た目の違い", i, f"確認済みの強調で見た目{style_no}番を選んだ字幕は {top}({count}/{len(values)})、この字幕は {v}")

    # 6. 枠の言葉の出る時刻: 確認済みの枠の言葉が、その項目を話した時刻(出来た動画の時間)から3秒より離れて出る → 「枠の言葉の時刻ずれ」
    def out_time(src_t):
        for i, (s0, e0) in enumerate(windows):
            if s0 - 0.05 <= src_t < e0:
                return at[i] + (src_t - s0)
        return None
    for item in round2.get("frameItems", []):
        k = item.get("caption")
        if not k or k > len(phrases):
            continue
        expected = out_time(phrases[k - 1]["start"])
        if expected is None:
            continue
        for o in overlays:
            if norm(o.get("text", "")) == norm(item.get("label", "")) and abs(float(o.get("startOffsetSeconds", 0)) - expected) > 3:
                add("枠の言葉の時刻ずれ", None, f"枠の言葉「{o.get('text')}」が {o.get('startOffsetSeconds')}秒から出る。この項目を話すのは {expected:.1f}秒ごろ")

    result = {"id": vid, "template": template_file, "clips": len(clips), "phrasesCompared": len(used), "reading": read_stats,
              "counts": {k: sum(1 for f in findings if f["kind"] == k) for k in sorted({f["kind"] for f in findings})},
              "findings": findings}
    text = json.dumps(result, ensure_ascii=False, indent=1)
    if out_file:
        Path(out_file).write_text(text)
    print(json.dumps({k: result[k] for k in ("id", "clips", "phrasesCompared", "reading", "counts")}, ensure_ascii=False))


if __name__ == "__main__":
    main()
