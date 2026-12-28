import { mkdtemp, readFile, readdir } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { z } from "zod";
import { runRound, type ClaudeRunner } from "./claudeCall";

const schema = z.object({ picks: z.array(z.number().int()) });
const check = (answer: { picks: number[] }) => {
  const problems: string[] = [];
  const seen = new Set<number>();
  for (const pick of answer.picks) {
    if (pick < 1 || pick > 5) problems.push(`字幕番号 ${pick} はカットにありません(1〜5)`);
    if (seen.has(pick)) problems.push(`字幕番号 ${pick} が重なっています`);
    seen.add(pick);
  }
  return problems;
};

const fakeRunner = (answers: unknown[]): { runner: ClaudeRunner; prompts: string[] } => {
  const prompts: string[] = [];
  return {
    prompts,
    runner: async ({ prompt }) => {
      prompts.push(prompt);
      const structured = answers[prompts.length - 1];
      return { ok: true, structured, text: "", costUsd: 0.01, models: ["fake"], seconds: 1 };
    },
  };
};

describe("runRound(Claude の呼び出しの共通部品)", () => {
  it("形が崩れた答え(数でない)を止め、理由を添えてやり直す", async () => {
    const workDir = await mkdtemp(path.join(os.tmpdir(), "round-"));
    const { runner, prompts } = fakeRunner([{ picks: ["1"] }, { picks: [1, 2] }]);
    const result = await runRound({ name: "r1", prompt: "選んで", schema, check, workDir, runner });
    expect(result.answer).toEqual({ picks: [1, 2] });
    expect(result.tries).toBe(2);
    expect(prompts[1]).toContain("答えの形");
  });

  it("検査に外れた答え(無い番号・重なり)を止め、2回で直らなければ人の確認の印を付ける", async () => {
    const workDir = await mkdtemp(path.join(os.tmpdir(), "round-"));
    const { runner, prompts } = fakeRunner([{ picks: [9] }, { picks: [2, 2] }]);
    const result = await runRound({ name: "r2", prompt: "選んで", schema, check, workDir, runner });
    expect(result.answer).toBeNull();
    expect(result.needsHuman).toBe(true);
    expect(prompts[1]).toContain("字幕番号 9 はカットにありません");
    expect(result.problems).toEqual(["字幕番号 2 が重なっています"]);
    expect(await readdir(workDir)).toContain("r2.needs-human.json");
  });

  it("済んだ回は残した答えを使い、claude を呼ばない(途中から再開)", async () => {
    const workDir = await mkdtemp(path.join(os.tmpdir(), "round-"));
    const first = fakeRunner([{ picks: [3] }]);
    await runRound({ name: "r3", prompt: "選んで", schema, check, workDir, runner: first.runner });
    const second = fakeRunner([]);
    const again = await runRound({ name: "r3", prompt: "選んで", schema, check, workDir, runner: second.runner });
    expect(again).toMatchObject({ answer: { picks: [3] }, fromSaved: true });
    expect(second.prompts).toHaveLength(0);
    expect(JSON.parse(await readFile(path.join(workDir, "r3.answer.json"), "utf8"))).toEqual({ picks: [3] });
  });
});
