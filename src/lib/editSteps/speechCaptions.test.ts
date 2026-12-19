import { describe, expect, it } from "vitest";
import { groupSpeechChunks, mergeShortVoiced, phrasesFromChunks, splitLongSpans } from "./speechCaptions";
import { reattachDanglingStarts, splitLongCaption } from "./speechCaptions";

describe("工程9 字幕の秒数を音から測る", () => {
  it("0.2秒以上の間でかたまりを分け、0.6秒より短いかたまりは次とつなげる。3秒を超えてはつながない", () => {
    const chunks = groupSpeechChunks([
      [0, 2],
      [2.1, 2.5],
      [2.8, 3],
      [3.5, 5],
      [6, 6.3],
      [6.4, 9.5],
    ]);
    expect(chunks.map((c) => [c.start, c.end])).toEqual([
      [0, 2.5],
      [2.8, 5],
      [6, 6.3],
      [6.4, 9.5],
    ]);
  });

  it("3秒を超えて続く話は、中のいちばん静かな所で分ける", () => {
    const levels = new Float32Array(1000).fill(-20);
    levels[500] = -60;
    expect(splitLongSpans([[0, 9]], levels)).toEqual([
      [0, 2.5],
      [2.5, 5],
      [5, 7],
      [7, 9],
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

  it("声が0.8秒未満の字幕は、2行に入り手本の字幕の長さ以内なら隣とまとめる。まとめられない時は引き伸ばさない", () => {
    const spans: [number, number][] = [[0, 2]];
    const phrases = [
      { start: 0, end: 0.5, text: "八重歯" },
      { start: 0.5, end: 2, text: "2位ですね" },
    ];
    expect(mergeShortVoiced(phrases, spans, 14, 2.3)).toEqual([{ start: 0, end: 2, text: "八重歯　2位ですね" }]);
    // 手本の字幕1つの長さ(1.5秒)を超える時はまとめず、0.5秒のまま
    expect(mergeShortVoiced(phrases, spans, 14, 1.5)).toEqual(phrases);
    // 2行(8文字)に入らない時もまとめない
    expect(mergeShortVoiced(phrases, spans, 8, 2.3)).toEqual(phrases);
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
