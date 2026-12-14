import { mkdtemp, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { expect, it } from "vitest";
import { usageBetween } from "./reproUsage";

it("その時間に、その印の仕事が頼んだ分だけを数えて円にする", async () => {
  const file = path.join(await mkdtemp(path.join(os.tmpdir(), "usage-")), "usage.jsonl");
  const line = (at: string, model: string, tag?: string) => JSON.stringify({ at, model, input: 10_000, output: 1_000, thoughts: 1_000, ...(tag ? { tag } : {}) });
  await writeFile(file, [line("2026-01-01T00:00:01.000Z", "gemini-pro-latest", "a"), line("2026-01-01T00:00:02.000Z", "gemini-pro-latest"), line("2026-01-01T01:00:00.000Z", "gemini-pro-latest", "a"), "こわれた行"].join("\n"));
  const from = new Date("2026-01-01T00:00:00Z");
  const to = new Date("2026-01-01T00:10:00Z");
  expect(await usageBetween(from, to, { file })).toEqual({ calls: 2, yen: 13.2 });
  expect(await usageBetween(from, to, { file, tag: "a" })).toEqual({ calls: 1, yen: 6.6 });
});
