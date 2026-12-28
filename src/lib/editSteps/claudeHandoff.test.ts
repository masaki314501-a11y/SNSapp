import { mkdtemp, readdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { z } from "zod";
import { askViaFile, handoffDirFor } from "./claudeHandoff";

const keep = { dir: process.env.CLAUDE_HANDOFF_DIR, labels: process.env.CLAUDE_HANDOFF_LABELS };
afterEach(() => {
  if (keep.dir === undefined) delete process.env.CLAUDE_HANDOFF_DIR;
  else process.env.CLAUDE_HANDOFF_DIR = keep.dir;
  if (keep.labels === undefined) delete process.env.CLAUDE_HANDOFF_LABELS;
  else process.env.CLAUDE_HANDOFF_LABELS = keep.labels;
});

describe("claudeHandoff", () => {
  it("環境変数が無い時は差し替えない", () => {
    delete process.env.CLAUDE_HANDOFF_DIR;
    expect(handoffDirFor("強調テロップ")).toBeNull();
  });
  it("決めた名前の呼び出しだけ差し替える", () => {
    process.env.CLAUDE_HANDOFF_DIR = "/tmp/x";
    delete process.env.CLAUDE_HANDOFF_LABELS;
    expect(handoffDirFor("強調テロップ")).toBe("/tmp/x");
    expect(handoffDirFor("誤字・脱字の確認")).toBeNull();
  });
  it("形の崩れた答えは数えて待ち直し、正しい答えを返す", async () => {
    const dir = await mkdtemp(path.join(os.tmpdir(), "handoff-"));
    const asking = askViaFile(dir, { model: "m", label: "強調テロップ", parts: [{ text: "頼む文" }], schema: {}, parse: z.object({ picks: z.array(z.number()) }) });
    const answerPath = async () => {
      for (;;) {
        const request = (await readdir(dir)).find((name) => name.endsWith("_request.json"));
        if (request) return path.join(dir, request.replace("_request.json", "_answer.json"));
        await new Promise((resolve) => setTimeout(resolve, 50));
      }
    };
    const answer = await answerPath();
    await writeFile(answer, JSON.stringify({ picks: "x" }));
    for (;;) {
      if ((await readdir(dir)).some((name) => name.includes("_bad1"))) break;
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    await writeFile(answer, JSON.stringify({ picks: [1, 2] }));
    await expect(asking).resolves.toEqual({ picks: [1, 2] });
    const log = JSON.parse((await readFile(path.join(dir, "handoff-log.jsonl"), "utf8")).trim());
    expect(log.badAnswers).toBe(1);
  }, 20_000);
});
