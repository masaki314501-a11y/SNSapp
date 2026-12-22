import { describe, expect, it } from "vitest";
import { confirmedImageSrc, parseConfirmedImages } from "@/lib/imageLibrary";
import { skipConfirmedImages } from "./fillImageCheck";
import type { ImageLabelCheck } from "./imageMatch";

describe("人が決めた絵(confirmed.json)", () => {
  it("項目名の空白を除いて、決めた絵の場所を返す", () => {
    const confirmed = parseConfirmedImages(JSON.stringify({ "開 咬": "1e13.jpg", 悪い: "../x.jpg", 数: 3 }));
    expect(confirmedImageSrc("開咬", confirmed)).toBe("images/library/1e13.jpg");
    expect(confirmedImageSrc("悪い", confirmed)).toBeUndefined();
    expect(confirmedImageSrc("数", confirmed)).toBeUndefined();
    expect(parseConfirmedImages("壊れた")).toEqual({});
  });

  it("決めた絵はAIに確かめさせず「合う」にし、残りだけ確かめる", async () => {
    const asked: string[][] = [];
    const check = async (labels: string[], srcs: Record<string, string>): Promise<ImageLabelCheck[]> => {
      asked.push(labels);
      return labels.map((label) => ({ label, src: srcs[label] ?? null, result: "mismatch" }));
    };
    const run = skipConfirmedImages(check, { 開咬: "images/library/a.jpg", 八重歯: "images/library/b.jpg" });
    const result = await run(["開咬", "八重歯", "出っ歯"], {
      開咬: "images/library/a.jpg",
      八重歯: "images/library/other.jpg",
      出っ歯: "images/library/c.jpg",
    });
    expect(asked).toEqual([["八重歯", "出っ歯"]]);
    expect(result.map((item) => item.result)).toEqual(["ok", "mismatch", "mismatch"]);
  });
});
