import { describe, expect, it } from "vitest";
import type { ProjectSegment } from "@/lib/videoProject";
import { estimateOverlayBox } from "@video/shared/textWrap";
import {
  applyEmphasis,
  buildObjects,
  emphasisStrokeColor,
  chinCaptionY,
  emphasisEffects,
  framingForFace,
  framingToMatch,
  referenceCaptionY,
  toReferenceLayout,
  placeMainFootage,
  removeLongSilences,
  removeRanges,
  smoothJoins,
  splitByCaptions,
  trimBeforeSpeech,
  placeFrameFills,
  captionRuns,
  markContinuedCaptions,
  tooLongCaptions,
  withContinuedKeys,
  FACE_TARGET_Y_PERCENT,
  FRAME_FILL_X_PERCENT,
} from "./logic";

let counter = 0;
const newKey = () => `k${++counter}`;
const seg = (start: number, end: number, key = newKey()): ProjectSegment => ({
  key,
  caption: "",
  startFromSeconds: start,
  durationInSeconds: end - start,
  captionAnimation: "pop",
  volume: 1,
});
const ranges = (segments: ProjectSegment[]) =>
  segments.map((s) => [s.startFromSeconds, Math.round((s.startFromSeconds + s.durationInSeconds) * 100) / 100]);

describe("工程ごとの編集(機械でやる工程)", () => {
  it("1. カットで残した範囲を順に並べる", () => {
    const placed = placeMainFootage(
      [
        { startFromSeconds: 0, durationInSeconds: 10 },
        { startFromSeconds: 15, durationInSeconds: 5 },
      ],
      newKey
    );
    expect(ranges(placed)).toEqual([
      [0, 10],
      [15, 20],
    ]);
  });

  it("2. 話し始める前を切る(話し声の無い先頭のクリップは外す)", () => {
    const { segments, removedSeconds } = trimBeforeSpeech([seg(0, 2), seg(3, 10)], [[4.2, 6]]);
    expect(ranges(segments)).toEqual([[4.05, 10]]);
    expect(removedSeconds).toBeCloseTo(3.05, 2);
  });

  it("3. 言い間違いの範囲を取り除くと、クリップが前後に分かれる", () => {
    const segments = removeRanges([seg(0, 10)], [{ start: 3, end: 4.5 }], newKey);
    expect(ranges(segments)).toEqual([
      [0, 3],
      [4.5, 10],
    ]);
  });

  it("4. 0.5秒以上の無音を、前後に少し余白を残して切る(短い間は残す)", () => {
    const { segments, count } = removeLongSilences(
      [seg(0, 10)],
      [
        [0, 2],
        [2.3, 4],
        [6, 9],
      ],
      newKey
    );
    // 2〜2.3秒の間(0.3秒)は残し、4〜6秒と9秒〜最後の無音を切る
    expect(count).toBe(2);
    expect(ranges(segments)).toEqual([
      [0, 4.12],
      [5.88, 9.12],
    ]);
  });

  it("5. 切れ目を静かな所へ寄せ、短すぎるクリップを外し、続いているクリップはまとめる", () => {
    const { segments, dropped, merged } = smoothJoins(
      [seg(0, 3), seg(3, 3.1), seg(3.1, 6), seg(8, 10)],
      (seconds) => seconds
    );
    expect(dropped).toBe(1);
    expect(merged).toBe(0);
    expect(ranges(segments)).toEqual([
      [0, 3],
      [3.1, 6],
      [8, 10],
    ]);
    const joined = smoothJoins([seg(0, 3), seg(3, 6)], (seconds) => seconds);
    expect(joined.merged).toBe(1);
    expect(ranges(joined.segments)).toEqual([[0, 6]]);
  });

  it("6. 顔が低い時だけ、顔の中心が縦40%に来るように寄せる", () => {
    expect(framingForFace({ xPercent: 50, yPercent: 40, widthPercent: 30, heightPercent: 20 })).toBeNull();
    const face = { xPercent: 50, yPercent: 55, widthPercent: 30, heightPercent: 20 };
    const framing = framingForFace(face)!;
    const movedY = framing.focusYPercent + (face.yPercent - framing.focusYPercent) * framing.scale;
    expect(movedY).toBeCloseTo(FACE_TARGET_Y_PERCENT, 1);
    expect(framing.scale).toBeGreaterThan(1);
  });

  it("7. テロップは顎先から0.5cm(画面の高さの4%)下に固定する(収まらなければnull)", () => {
    const look = { style: "outline" as const, fontSize: "medium" as const };
    const y = chinCaptionY({ xPercent: 50, yPercent: 35, widthPercent: 30, heightPercent: 20 }, null, look)!;
    // 顎先は顔の範囲の下の端 35 + 10 = 45%。その4%下
    expect(y).toBeCloseTo(49, 1);
    // 1.2倍に拡大(中心の高さ30%)した時は、顎先も拡大した後の所 30 + (45 - 30)×1.2 = 48% から4%下
    expect(chinCaptionY({ xPercent: 50, yPercent: 35, widthPercent: 30, heightPercent: 20 }, { scale: 1.2, focusXPercent: 50, focusYPercent: 30 }, look)).toBeCloseTo(52, 1);
    expect(chinCaptionY({ xPercent: 50, yPercent: 85, widthPercent: 30, heightPercent: 20 }, null, look)).toBeNull();
  });

  it("8. タイトルとランキングの枠を、テロップの帯より上に並べる", () => {
    const { globalOverlays, globalShapes } = buildObjects({ title: "医療用語5選", layout: "ranking", frameCount: 5, captionTopPercent: 55, accentColor: "#FF3366" });
    expect(globalOverlays[0].text).toBe("医療用語5選");
    expect(globalShapes).toHaveLength(5);
    expect(globalOverlays.slice(1).map((o) => o.text)).toEqual(["1", "2", "3", "4", "5"]);
    const lowest = Math.max(...globalShapes.map((s) => s.yPercent + s.heightPercent / 2));
    expect(lowest).toBeLessThanOrEqual(53.01);
    expect(buildObjects({ title: "解説", layout: "none", frameCount: 0, captionTopPercent: 55, accentColor: "#FF3366" }).globalShapes).toHaveLength(0);
  });

  it("8. 帯付きの長いタイトルも、チェック項目と同じ見積もりで、アプリのボタンで隠れる所に入らない", () => {
    for (const bandColor of ["#00BFFF", null]) {
      const { globalOverlays } = buildObjects({
        title: "ラミネートベニア治療採点",
        layout: "none",
        frameCount: 0,
        captionTopPercent: 55,
        accentColor: "#FF3366",
        style: { title: { textColor: "#FFFFFF", strokeColor: "#000000", bandColor, animation: "fade" } },
      });
      const box = estimateOverlayBox(globalOverlays[0]);
      expect(box.left).toBeGreaterThanOrEqual(5);
      expect(box.right).toBeLessThanOrEqual(87);
    }
  });

  it("8. テロップが顎の下(画面の途中)にある時は、枠をテロップの上と下に分けて並べ、帯には置かない", () => {
    const { globalShapes } = buildObjects({ title: "医療用語5選", layout: "ranking", frameCount: 5, captionTopPercent: 45, captionBottomPercent: 52, accentColor: "#FF3366" });
    expect(globalShapes).toHaveLength(5);
    for (const shape of globalShapes) {
      const top = shape.yPercent - shape.heightPercent / 2;
      const bottom = shape.yPercent + shape.heightPercent / 2;
      expect(bottom <= 43.01 || top >= 53.99, `枠(${top}〜${bottom})がテロップの帯にかかっている`).toBe(true);
      expect(bottom).toBeLessThanOrEqual(77.01);
    }
    // 帯の上だけに詰めた時(1つ約4%)より、ずっと大きい
    expect(globalShapes[0].heightPercent).toBeGreaterThan(7);
  });

  it("9. 書き起こしのかたまりごとにクリップを分けて字幕を入れる", () => {
    const segments = splitByCaptions(
      [seg(0, 6)],
      [
        { start: 0.2, end: 2.5, text: "こんにちは" },
        { start: 2.6, end: 5.8, text: "今日は歯の話です" },
      ],
      newKey
    );
    expect(segments.map((s) => s.caption)).toEqual(["こんにちは", "今日は歯の話です"]);
    expect(ranges(segments)).toEqual([
      [0, 2.6],
      [2.6, 6],
    ]);
  });

  it("10・11. 強調テロップにしたクリップだけ、効果音と少しの寄りを付ける", () => {
    const a = seg(0, 2, "a");
    const b = seg(2, 4, "b");
    const emphasized = applyEmphasis([a, b], new Set(["b"]));
    const { segments, count } = emphasisEffects(emphasized);
    expect(count).toBe(1);
    expect(segments[0].captionEmphasis).toBeUndefined();
    expect(segments[0].zoom).toBeUndefined();
    expect(segments[1].captionEmphasis?.band).toBe(true);
    expect(segments[1].emphasisSfxPresetId).toBe("pop");
    expect(segments[1].zoom?.scale).toBe(1.1);
  });

  it("11. 寄りはネガティブ/ポジティブのテロップの時だけ(カメラマンの字幕・強調でない場面の寄りは外す)", () => {
    const plain = { ...seg(0, 2, "a"), zoom: { scale: 1.2, style: "punch" as const, focusXPercent: 50, focusYPercent: 40 } };
    const camera = { ...seg(2, 4, "b"), captionSpeakerRole: "camera" as const };
    const host = seg(4, 6, "c");
    const emphasized = applyEmphasis([plain, camera, host], new Set(["b", "c"]));
    const { segments } = emphasisEffects(emphasized);
    expect(segments[0].zoom).toBeUndefined();
    expect(segments[1].zoom).toBeUndefined();
    expect(segments[2].zoom?.scale).toBe(1.1);
  });
});

describe("比べる動画(型がcompare)", () => {
  it("8. 番号を付けずに、2枚のカードを同じ高さで横に並べ、テロップの帯より上に置く", () => {
    const { globalOverlays, globalShapes } = buildObjects({ title: "日本と韓国", layout: "compare", frameCount: 2, captionTopPercent: 70, accentColor: "#FF3366" });
    expect(globalOverlays.map((o) => o.text)).toEqual(["日本と韓国"]);
    expect(globalShapes).toHaveLength(2);
    expect(globalShapes[0].yPercent).toBe(globalShapes[1].yPercent);
    expect(globalShapes[0].xPercent).toBeLessThan(globalShapes[1].xPercent);
    expect(globalShapes[0].yPercent + globalShapes[0].heightPercent / 2).toBeLessThanOrEqual(68.01);
    // 左右の端が、左の余白からTikTokの右側のボタンの手前までに収まる
    expect(globalShapes[0].xPercent - globalShapes[0].widthPercent / 2).toBeGreaterThanOrEqual(7);
    expect(globalShapes[1].xPercent + globalShapes[1].widthPercent / 2).toBeLessThanOrEqual(86);
  });

  it("8. テロップが顎の下にあり、その下が空いていれば、カードはテロップの下に置く", () => {
    const { globalShapes } = buildObjects({ title: "日本と韓国", layout: "compare", frameCount: 2, captionTopPercent: 45, captionBottomPercent: 52, accentColor: "#FF3366" });
    for (const shape of globalShapes) {
      expect(shape.yPercent - shape.heightPercent / 2).toBeGreaterThanOrEqual(53.99);
      expect(shape.yPercent + shape.heightPercent / 2).toBeLessThanOrEqual(77.01);
    }
  });

  it("10. 項目名は、それぞれのカードの真ん中に入れ、呼び直しても二重にならない", () => {
    const objects = buildObjects({ title: "日本と韓国", layout: "compare", frameCount: 2, captionTopPercent: 70, accentColor: "#FF3366" });
    const base = { framing: null, captionYPercent: 70, ...objects, segments: [seg(0, 2, "a"), seg(2, 5, "b")] };
    const fills = [
      { frame: 1, key: "a", sourceSeconds: 0, label: "日本" },
      { frame: 2, key: "b", sourceSeconds: 2, label: "韓国" },
    ];
    const once = placeFrameFills({ ...base, frameFills: fills });
    const twice = placeFrameFills(once);
    const labels = twice.globalOverlays.filter((o) => o.text === "日本" || o.text === "韓国");
    expect(labels.map((o) => [o.text, o.xPercent, o.yPercent])).toEqual([
      ["日本", objects.globalShapes[0].xPercent, objects.globalShapes[0].yPercent],
      ["韓国", objects.globalShapes[1].xPercent, objects.globalShapes[1].yPercent],
    ]);
    // 白いカードの上は、読めるよう黒っぽい文字にする(線の色で書くと、灰色の線の時に薄くて読めなかった)
    expect(labels[0].color).toBe("#111111");
  });

  it("10. 名前の後に入れた話題ごとの中身は、上の行に名前を残した2行で出し、次の中身が出たら前の中身を消す", () => {
    const objects = buildObjects({ title: "日本と韓国", layout: "compare", frameCount: 2, captionTopPercent: 70, accentColor: "#FF3366" });
    const segments = [seg(0, 2, "a"), seg(2, 4, "b"), seg(4, 6, "c"), seg(6, 8, "d"), seg(8, 10, "e")];
    const base = { framing: null, captionYPercent: 70, ...objects, segments };
    const fills = [
      { frame: 1, key: "a", sourceSeconds: 0, label: "日本" },
      { frame: 2, key: "b", sourceSeconds: 2, label: "韓国" },
      { frame: 1, key: "c", sourceSeconds: 4, label: "約100万円" },
      { frame: 2, key: "c", sourceSeconds: 4, label: "約50万円" },
      { frame: 1, key: "e", sourceSeconds: 8, label: "2年" },
    ];
    const placed = placeFrameFills(placeFrameFills({ ...base, frameFills: fills }));
    const cards = placed.globalOverlays.filter((o) => o.text !== "日本と韓国");
    expect(cards.map((o) => [o.text, o.xPercent, o.startOffsetSeconds, o.durationInSeconds])).toEqual([
      ["日本", objects.globalShapes[0].xPercent, 0, 4],
      ["日本\n約100万円", objects.globalShapes[0].xPercent, 4, 4],
      ["日本\n2年", objects.globalShapes[0].xPercent, 8, undefined],
      ["韓国", objects.globalShapes[1].xPercent, 2, 2],
      ["韓国\n約50万円", objects.globalShapes[1].xPercent, 4, undefined],
    ]);
    // 2行の文字もカードの中に収まる
    for (const card of cards) {
      const rect = objects.globalShapes[card.xPercent === objects.globalShapes[0].xPercent ? 0 : 1];
      const box = estimateOverlayBox(card);
      expect(box.left).toBeGreaterThanOrEqual(rect.xPercent - rect.widthPercent / 2);
      expect(box.right).toBeLessThanOrEqual(rect.xPercent + rect.widthPercent / 2);
      expect(box.bottom - box.top).toBeLessThanOrEqual(rect.heightPercent + 0.5);
    }
  });
});

describe("強調字幕の縁取り(工程10)", () => {
  it("文字も縁取りも暗い時(赤や青の文字に黒の縁取り)は、白の縁取りにする", () => {
    expect(emphasisStrokeColor("#FF0000", "#000000")).toBe("#FFFFFF");
    expect(emphasisStrokeColor("#1E50FF", "#111111")).toBe("#FFFFFF");
  });
  it("文字も縁取りも明るい時は黒の縁取り、見分けがつく時はそのまま", () => {
    expect(emphasisStrokeColor("#FFE600", "#FFFFFF")).toBe("#000000");
    expect(emphasisStrokeColor("#FFE600", "#000000")).toBeUndefined();
    expect(emphasisStrokeColor("#FF0000", "#FFFFFF")).toBeUndefined();
  });
  it("帯の無い強調字幕で、基本の字幕が縁取り文字の時だけ縁取りの色を付ける", () => {
    const a = seg(0, 2, "a");
    const red = { textColor: "#FF0000", bandColor: null };
    expect(applyEmphasis([a], new Set(["a"]), red, { style: "outline", accentColor: "#000000" })[0].captionEmphasis?.strokeColor).toBe("#FFFFFF");
    expect(applyEmphasis([a], new Set(["a"]), red, { style: "pill", accentColor: "#000000" })[0].captionEmphasis?.strokeColor).toBeUndefined();
    expect(
      applyEmphasis([a], new Set(["a"]), { textColor: "#FF0000", bandColor: "#FFFFFF" }, { style: "outline", accentColor: "#000000" })[0].captionEmphasis?.strokeColor
    ).toBeUndefined();
  });
});

describe("枠に項目名を入れる(工程10・12)", () => {
  const objects = buildObjects({ title: "医療用語5選", layout: "ranking", frameCount: 3, captionTopPercent: 55, accentColor: "#FF3366" });
  const a = seg(0, 2, "a");
  const b = seg(2, 5, "b");
  const c = seg(5, 7, "c");
  const base = { framing: null, captionYPercent: 50, ...objects };
  const fills = [
    { frame: 1, key: "b", sourceSeconds: 2, label: "糖尿病" },
    { frame: 2, key: "c", sourceSeconds: 5, label: "静脈注射" },
  ];
  const labelsOf = (state: ReturnType<typeof placeFrameFills>) => state.globalOverlays.filter((o) => o.xPercent === FRAME_FILL_X_PERCENT);

  it("項目を言い始めたクリップの時刻から、その番号の枠の高さに出す", () => {
    const placed = labelsOf(placeFrameFills({ ...base, segments: [a, b, c], frameFills: fills }));
    expect(placed.map((o) => [o.text, o.startOffsetSeconds])).toEqual([["糖尿病", 2], ["静脈注射", 5]]);
    expect(placed[0].yPercent).toBe(objects.globalShapes[0].yPercent);
    expect(placed[1].yPercent).toBe(objects.globalShapes[1].yPercent);
  });

  it("場面を外した後に呼び直すと、時刻を合わせ直し、項目名は二重にならない", () => {
    const first = placeFrameFills({ ...base, segments: [a, b, c], frameFills: fills });
    const again = placeFrameFills({ ...first, segments: [b, c] });
    expect(labelsOf(again).map((o) => [o.text, o.startOffsetSeconds])).toEqual([["糖尿病", 0], ["静脈注射", 3]]);
  });

  it("言い始めのクリップが外された時は、その後の最初のクリップから出す", () => {
    const placed = labelsOf(placeFrameFills({ ...base, segments: [a, c], frameFills: fills }));
    expect(placed.map((o) => [o.text, o.startOffsetSeconds])).toEqual([["糖尿病", 2], ["静脈注射", 2]]);
  });
});

describe("カットの切れ目をまたいで続く字幕", () => {
  const cap = (start: number, end: number, caption: string, key?: string) => ({ ...seg(start, end, key), caption });
  const segments = [cap(0, 0.9, "早急に病院に行った方がいいです", "x"), cap(1.5, 2.1, "早急に病院に行った方がいいです", "y"), cap(2.1, 3, "脳梗塞の危険", "z")];

  it("続いている同じ字幕は1つにまとめて、時間を足す", () => {
    expect(captionRuns(segments).map((run) => [run.text, Math.round(run.durationInSeconds * 10) / 10])).toEqual([
      ["早急に病院に行った方がいいです", 1.5],
      ["脳梗塞の危険", 0.9],
    ]);
  });

  it("2つ目は出し直しの動きをしない。続きでなくなったら元の動きに戻す", () => {
    const marked = markContinuedCaptions(segments);
    expect(marked.map((s) => s.captionAnimation)).toEqual(["pop", "none", "pop"]);
    expect(markContinuedCaptions([marked[1], marked[2]]).map((s) => s.captionAnimation)).toEqual(["pop", "pop"]);
  });

  it("強調は、続きのクリップにもそろえる", () => {
    expect([...withContinuedKeys(segments, new Set(["x"]))].sort()).toEqual(["x", "y"]);
  });

  it("とても速い字幕(1秒に14文字を超える)だけを言い換える字幕とし、読める文字数(1秒に10文字)を出す", () => {
    // 15文字を1.5秒(1秒に10文字)・1.2秒(12.5文字)は言い換えない
    expect(tooLongCaptions(segments)).toEqual([]);
    expect(tooLongCaptions(segments.map((segment) => ({ ...segment, durationInSeconds: segment.durationInSeconds * 0.8 })))).toEqual([]);
    // 1秒(15文字)は言い換える
    const fast = segments.map((segment) => ({ ...segment, durationInSeconds: segment.durationInSeconds * (2 / 3) }));
    expect(tooLongCaptions(fast).map((run) => [run.text, run.maxChars])).toEqual([["早急に病院に行った方がいいです", 10]]);
  });
});

describe("見た目の手本の配置に合わせる", () => {
  it("6. 顔が手本の人物と同じ位置・大きさに映るように寄せる", () => {
    const face = { xPercent: 50, yPercent: 50, widthPercent: 20, heightPercent: 10 };
    const target = { xPercent: 60, yPercent: 35, heightPercent: 15 };
    const framing = framingToMatch(face, target)!;
    expect(framing.scale).toBe(1.5);
    // 寄せた後の顔の位置 = focus + (face - focus) * scale
    expect(framing.focusXPercent + (face.xPercent - framing.focusXPercent) * framing.scale).toBeCloseTo(target.xPercent, 1);
    expect(framing.focusYPercent + (face.yPercent - framing.focusYPercent) * framing.scale).toBeCloseTo(target.yPercent, 1);
    // ほとんど同じなら寄せない
    expect(framingToMatch(face, { xPercent: 51, yPercent: 48, heightPercent: 10 })).toBeNull();
  });

  it("6. 型がある時は、拡大を顔の大きさの比だけで決め、位置はその倍率で届く所まで動かす", () => {
    // ランキング: カット動画の顔は真ん中・高さ15%、手本は右寄り(70%)・高さ19%
    const framing = framingToMatch({ xPercent: 48, yPercent: 33, widthPercent: 20, heightPercent: 15 }, { xPercent: 70, yPercent: 34, heightPercent: 19 }, { sizeFirst: true })!;
    expect(framing.scale).toBe(1.27);
    expect(framing.focusXPercent).toBe(0);
    // 大きさも位置もほぼ同じなら寄せない
    expect(framingToMatch({ xPercent: 50, yPercent: 30, widthPercent: 20, heightPercent: 15 }, { xPercent: 52, yPercent: 31, heightPercent: 15.2 }, { sizeFirst: true })).toBeNull();
  });

  it("手本の字幕の文字の高さを、一番近い大きさの段階にする", () => {
    const layout = toReferenceLayout({
      face: null,
      caption: { topPercent: 60, charHeightPercent: 3.9 },
      title: { align: "center", xPercent: 50, yPercent: 15, charHeightPercent: 4 },
      frames: null,
    });
    expect(layout.caption?.fontSize).toBe("xlarge");
    expect(layout.title?.fontSizePx).toBe(77);
  });

  it("7. 字幕は手本の高さに置くが、画面の下の見える所からははみ出さない", () => {
    expect(referenceCaptionY(60, { style: "outline", fontSize: "medium" })).toBe(60);
    expect(referenceCaptionY(99, { style: "outline", fontSize: "medium" })).toBeLessThan(90);
  });

  it("8. タイトルを手本と同じ中央寄せにし、枠を手本と同じ横の位置・幅に置く", () => {
    const { globalOverlays, globalShapes } = buildObjects({
      title: "医療用語5選",
      layout: "ranking",
      frameCount: 3,
      captionTopPercent: 70,
      accentColor: "#FF3366",
      placement: { title: { align: "center", xPercent: 50, yPercent: 15, fontSizePx: 80 }, frames: { xPercent: 70, widthPercent: 30 } },
    });
    expect(globalOverlays[0]).toMatchObject({ textAlign: "center", xPercent: 50, yPercent: 15, fontSizePx: 80 });
    expect(globalShapes.every((shape) => shape.xPercent === 70 && shape.widthPercent === 30)).toBe(true);
    // 枠に入れる項目名も、その枠の中に入る
    const filled = placeFrameFills({
      segments: [seg(0, 2, "a")],
      framing: null,
      captionYPercent: 70,
      globalShapes,
      globalOverlays,
      frameFills: [{ frame: 1, key: "a", sourceSeconds: 0, label: "DM" }],
    });
    expect(filled.globalOverlays.find((overlay) => overlay.text === "DM")?.xPercent).toBe(73);
  });
});

describe("工程9 字幕の出始めを話し始めに合わせる", () => {
  it("近くの話し始めに寄せ、前の字幕の終わりも合わせる。話し始めが無い所は静かな所へ", async () => {
    const { alignPhrasesToSpeech } = await import("./logic");
    const phrases = [
      { start: 0, end: 2, text: "a" },
      { start: 2, end: 4, text: "b" },
      { start: 4, end: 6, text: "c" },
    ];
    // 声は 0.3〜1.9 / 2.7〜6(bの話し始めはAIより0.7秒遅い。cの所は切れ目なく続く)
    const out = alignPhrasesToSpeech(phrases, [[0.3, 1.9], [2.7, 6]], (s) => (s === 4 ? 4.2 : s));
    expect(out.map((p) => [p.start, p.end])).toEqual([
      [0.25, 2.65],
      [2.65, 4.2],
      [4.2, 6],
    ]);
  });
  it("寄せると短くなりすぎる時は寄せない", async () => {
    const { alignPhrasesToSpeech } = await import("./logic");
    const out = alignPhrasesToSpeech([{ start: 1, end: 1.5, text: "a" }], [[1.4, 2]]);
    expect(out[0].start).toBe(1);
  });
});
