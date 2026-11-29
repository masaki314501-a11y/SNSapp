import { describe, expect, it } from "vitest";
import { groupSpeechChunks, phrasesFromChunks, splitLongSpans } from "./speechCaptions";
import { reattachDanglingStarts, splitLongCaption } from "./speechCaptions";

describe("工程9 字幕の秒数を音から測る", () => {
  it("0.4秒以上の間でかたまりを分け、短いかたまりは次とつなげる", () => {
    const chunks = groupSpeechChunks([
      [0, 2],
      [2.2, 3],
      [3.6, 3.9],
      [4, 6],
      [7, 9],
    ]);
    expect(chunks.map((c) => [c.start, c.end])).toEqual([
      [0, 3],
      [3.6, 6],
      [7, 9],
    ]);
  });

  it("4秒を超えて続く話は、中のいちばん静かな所で分ける", () => {
    const levels = new Float32Array(1000).fill(-20);
    levels[500] = -60;
    expect(splitLongSpans([[0, 9]], levels)).toEqual([
      [0, 2.5],
      [2.5, 5],
      [5, 9],
    ]);
  });

  it("字幕はかたまりの声の出始めに出し、次の字幕までの短い間は出したまま", () => {
    const chunks = groupSpeechChunks([
      [1, 2.5],
      [3, 5],
    ]);
    const phrases = phrasesFromChunks(chunks, [["はじめ"], ["つぎ"]]);
    expect(phrases).toEqual([
      { start: 0.95, end: 2.95, text: "はじめ" },
      { start: 2.95, end: 5, text: "つぎ" },
    ]);
  });

  it("話していないかたまりには字幕を出さない", () => {
    const chunks = groupSpeechChunks([[1, 2.5]]);
    expect(phrasesFromChunks(chunks, [[]])).toEqual([]);
  });

  it("0.6秒未満の字幕は、隣との境目をずらして0.6秒にする。ずらせない時だけ空白を入れてまとめる", () => {
    const chunks = groupSpeechChunks([[1, 4]]);
    // 文字数で分けると「八重歯」は短すぎる → 次との境目をずらす
    const shifted = phrasesFromChunks(chunks, [["八重歯", "八重歯は2位ですねこれは多いです"]]);
    expect(shifted.map((p) => p.text)).toEqual(["八重歯", "八重歯は2位ですねこれは多いです"]);
    expect(shifted[0].end - shifted[0].start).toBeGreaterThanOrEqual(0.6 - 1e-9);
    // かたまりが短く、ずらせない時はまとめる
    const short = groupSpeechChunks([[1, 2]]);
    expect(phrasesFromChunks(short, [["八重歯", "2位"]]).map((p) => p.text)).toEqual(["八重歯　2位"]);
  });
});

describe("字幕が意味の途中で分かれない", () => {
  it("「奥歯で|しか噛んでないんで」は、「奥歯で」を次の字幕へ移す", () => {
    const out = reattachDanglingStarts(
      [
        { start: 0, end: 2, text: "状態なんで奥歯で" },
        { start: 2, end: 3.5, text: "しか噛んでないんで" },
      ],
      14
    );
    expect(out.map((p) => p.text)).toEqual(["状態なんで", "奥歯でしか噛んでないんで"]);
    expect(out[1].start).toBeLessThan(2);
    expect(out[0].end).toBe(out[1].start);
  });
  it("「はい」は前にくっつけない", () => {
    const out = reattachDanglingStarts([{ start: 0, end: 2, text: "わかりましたか" }, { start: 2, end: 3, text: "はいそうです" }], 14);
    expect(out.map((p) => p.text)).toEqual(["わかりましたか", "はいそうです"]);
  });
  it("長すぎる字幕は文節の切れ目で分ける", () => {
    const parts = splitLongCaption("出っ歯も併発することも多いし", 10);
    expect(parts.length).toBe(2);
    expect(parts.join("")).toBe("出っ歯も併発することも多いし");
  });
});
