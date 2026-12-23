import { describe, expect, it } from "vitest";
import { mergeEmphasisPicks, middleSpeakerAnswer, samePicks, selfReviewOf, speakerAgreement, voteImageChecks } from "./firstRun";
import type { CheckItem } from "./checklist";

const pick = (index: number, tone: "positive" | "negative" = "positive") => ({ index, reason: "", style: 0, tone });

describe("初回の二重の判断(2026-12-23)", () => {
  it("強調は、字幕ごとに選んだ回が多い物だけ。ネガ/ポジも多い方", () => {
    const merged = mergeEmphasisPicks([[pick(1), pick(3, "negative")], [pick(1), pick(5)], [pick(3, "negative"), pick(5, "negative")]]);
    expect(merged.map((p) => `${p.index}:${p.tone}`)).toEqual(["1:positive", "3:negative", "5:positive"]);
    expect(samePicks([pick(1), pick(2)], [pick(2), pick(1)])).toBe(true);
    expect(samePicks([pick(1)], [pick(1, "negative")])).toBe(false);
  });
  it("話す人は、名前でなく字幕ごとの役・性別で比べ、ほかと一番合う回を使う", () => {
    const a = { speakers: [{ id: "A", gender: "female", role: "performer" }], lines: [{ index: 0, speaker: "A" }, { index: 1, speaker: "A" }] };
    const b = { speakers: [{ id: "X", gender: "female", role: "performer" }, { id: "Y", gender: "male", role: "camera" }], lines: [{ index: 0, speaker: "X" }, { index: 1, speaker: "Y" }] };
    const c = { speakers: [{ id: "P", gender: "female", role: "performer" }], lines: [{ index: 0, speaker: "P" }, { index: 1, speaker: "P" }] };
    expect(speakerAgreement(a, c, 2)).toBe(1);
    expect(speakerAgreement(a, b, 2)).toBe(0.5);
    expect(middleSpeakerAnswer([b, a, c], 2)).toBe(a);
  });
  it("枠の絵は、割れた項目だけ3回目を聞いて多い方", async () => {
    const answers = [
      [{ label: "歯", result: "ok" }, { label: "炭酸", result: "ok" }],
      [{ label: "歯", result: "ok" }, { label: "炭酸", result: "mismatch" }],
      [{ label: "炭酸", result: "mismatch" }],
    ];
    let n = 0;
    const asked: string[][] = [];
    const notes: string[] = [];
    const check = async (labels: string[]) => (asked.push(labels), answers[n++]);
    const result = await voteImageChecks(check, notes)(["歯", "炭酸"], {});
    expect(asked[2]).toEqual(["炭酸"]);
    expect(result.map((r) => r.result)).toEqual(["ok", "mismatch"]);
  });
});

describe("初回の自己見直しの工程", () => {
  const item = (id: string, status: CheckItem["status"]): CheckItem => ({ id, group: "クオリティ", label: id, status, detail: "" });
  it("作り直すと直る見込みの項目だけ。字幕と声・字幕の重なり・型で決まる所(隠れる所・色・書体の数)では作り直さない", () => {
    expect(selfReviewOf([item("safe-zone", "ng"), item("colors", "ng"), item("fonts", "ng")])).toBeNull();
    expect(selfReviewOf([item("typo", "ng"), item("colors", "ng")])?.fromStep).toBe(5);
    expect(selfReviewOf([item("speech-match", "ng"), item("caption-face", "ng"), item("first-caption-object", "review")])).toBeNull();
    expect(selfReviewOf([item("image-label", "ng"), item("colors", "ng")])?.fromStep).toBe(6);
    expect(selfReviewOf([item("first-empty-frame", "ng")])?.fromStep).toBe(6);
  });
});
