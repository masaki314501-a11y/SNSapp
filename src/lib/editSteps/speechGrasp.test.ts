import { describe, expect, it } from "vitest";
import { cleanSpeechGrasp, OBJECTS_PROMPT, speechGraspNote, TITLE_DEFINITION_NOTE, TITLE_SUBTITLE_DEFINITION, type SpeechGrasp } from "./ai";
import { REFERENCE_TITLE_NOTE, referenceSpeechNote } from "@/lib/exactCopy/extract";

const ranking: SpeechGrasp = {
  summary: "矯正した方がいい歯の症状を5つ、下位から発表する。",
  format: "ranking",
  order: "lowToHigh",
  items: [
    { name: "すきっ歯", rank: 5 },
    { name: "八重歯", rank: 4 },
    { name: "出っ歯", rank: null },
  ],
};

describe("作り始める前に音声を把握する(2026-12-22 MASAKIさん)", () => {
  it("ランキングでない答えは、順位と発表の順を持たない", () => {
    const cleaned = cleanSpeechGrasp({ summary: " NG習慣を挙げる ", format: "list", order: "lowToHigh", items: [{ name: "歯ぎしり", rank: 3 }, { name: " ", rank: null }] });
    expect(cleaned).toEqual({ summary: "NG習慣を挙げる", format: "list", order: "none", items: [{ name: "歯ぎしり", rank: null }] });
  });
  it("ランキングで順の答えが無い時は順不同、順位が0以下なら無し", () => {
    const cleaned = cleanSpeechGrasp({ ...ranking, order: "none", items: [{ name: "a", rank: 0 }] });
    expect(cleaned.order).toBe("unordered");
    expect(cleaned.items[0].rank).toBeNull();
  });
  it("枠に入れる時の一文に、発表の順・項目の順位と、前の決め方より優先することが入る", () => {
    const note = speechGraspNote(ranking, "frames");
    expect(note).toContain("ランキング(下位から順番に発表)");
    expect(note).toContain("1. すきっ歯(5位)");
    expect(note).toContain("3. 出っ歯");
    expect(note).toContain("「順位を言っていない時だけ、挙げた順に1から」より、こちらを優先");
  });
  it("タイトルと枠を決める時の一文は、枠の数を挙げた項目の数にする", () => {
    expect(speechGraspNote(ranking, "objects")).toContain("枠の数は、挙げた項目の数");
  });
  it("型を測る時の一文にも、発表の順と項目が入る", () => {
    expect(referenceSpeechNote(ranking)).toContain("下位から順番に発表");
    expect(referenceSpeechNote(ranking)).toContain("すきっ歯(5位)・八重歯(4位)・出っ歯");
  });
});

describe("タイトルとサブタイトルの定義(2026-12-22 MASAKIさん)", () => {
  it("型を測る時も、動画を作る時も、同じ定義の文を足す", () => {
    expect(TITLE_SUBTITLE_DEFINITION).toContain("タイトル: 動画の最初に、画面の中心に表示されるもの");
    expect(TITLE_SUBTITLE_DEFINITION).toContain("サブタイトル: タイトルの表示の後に、ずっと表示されているもの");
    expect(REFERENCE_TITLE_NOTE).toContain(TITLE_SUBTITLE_DEFINITION);
    expect(TITLE_DEFINITION_NOTE(true)).toContain(TITLE_SUBTITLE_DEFINITION);
  });
  it("前からある指示文は変えない(定義は別の一文)", () => {
    expect(OBJECTS_PROMPT(null, true)).not.toContain("サブタイトル");
  });
  it("冒頭のタイトルがある手本と無い手本で、言い方を分ける", () => {
    expect(TITLE_DEFINITION_NOTE(true)).toContain("最初に画面の中心へ大きく出してから");
    expect(TITLE_DEFINITION_NOTE(false)).toContain("サブタイトルだけです");
  });
});
