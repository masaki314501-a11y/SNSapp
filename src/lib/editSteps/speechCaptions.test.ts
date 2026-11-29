import { describe, expect, it } from "vitest";
import { groupSpeechChunks, phrasesFromChunks, splitLongSpans } from "./speechCaptions";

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

  it("0.6秒未満の字幕は、同じ声のかたまりの隣の字幕とまとめる", () => {
    const chunks = groupSpeechChunks([[1, 4]]);
    const phrases = phrasesFromChunks(chunks, [["あいうえおかきくけこさしすせそたち", "つて"]]);
    expect(phrases).toHaveLength(1);
    expect(phrases[0]).toMatchObject({ start: 0.95, end: 4, text: "あいうえおかきくけこさしすせそたちつて" });
  });
});
