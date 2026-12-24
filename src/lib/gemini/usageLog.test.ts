import { readFile, rm } from "node:fs/promises";
import { Models } from "@google/genai";
import { afterAll, describe, expect, it } from "vitest";

// 本物のGeminiは呼ばない。記録の包みを付ける前に、偽の呼び出しに入れ替えておく
const proto = Models.prototype as unknown as { generateContentInternal: (params: { model?: string; contents?: unknown }) => Promise<unknown> };
proto.generateContentInternal = async (params) => {
  if (params.model === "fails") throw new Error("混んでいます");
  return { modelVersion: "gemini-3.1-pro-preview", usageMetadata: { promptTokenCount: 1000, candidatesTokenCount: 1000, serviceTier: "standard" }, text: "{}" };
};
const { USAGE_LOG, markUsage, withUsageLabel } = await import("./usageLog");
const lastRows = async (count: number) =>
  (await readFile(USAGE_LOG, "utf8")).trim().split("\n").slice(-count).map((line) => JSON.parse(line) as Record<string, unknown>);

afterAll(() => rm(USAGE_LOG, { force: true }));

describe("Geminiの使用記録", () => {
  it("工程・動画・呼び出し名・答えたモデル・枠・費用を1行に残し、答えはそのまま返す", async () => {
    const answer = await (async () => {
      markUsage({ step: "工程5", video: "/videos/a.mp4" });
      return withUsageLabel("タイトルと枠", () => proto.generateContentInternal({ model: "gemini-pro-latest", contents: [] }));
    })();
    expect(answer).toMatchObject({ text: "{}" });
    const [row] = await lastRows(1);
    expect(row).toMatchObject({ model: "gemini-pro-latest", step: "工程5", video: "/videos/a.mp4", label: "タイトルと枠", version: "gemini-3.1-pro-preview", tier: "standard", input: 1000, output: 1000, yen: 2.1 });
  });
  it("失敗した呼び出しも ok:false で残し、誤りはそのまま投げる", async () => {
    await expect(withUsageLabel("顔の位置", () => proto.generateContentInternal({ model: "fails", contents: [] }))).rejects.toThrow("混んでいます");
    const [row] = await lastRows(1);
    expect(row).toMatchObject({ model: "fails", label: "顔の位置", ok: false, error: "混んでいます" });
  });
  it("印の無い呼び出しには工程も名前も付けない", async () => {
    await proto.generateContentInternal({ model: "gemini-pro-latest", contents: [] });
    const [row] = await lastRows(1);
    expect(row.step).toBeUndefined();
    expect(row.label).toBeUndefined();
  });
});
