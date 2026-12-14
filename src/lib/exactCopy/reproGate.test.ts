import { mkdir, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import type { ReferenceTemplate } from "@/lib/editSteps/template";
import { ReproMismatchError, acceptMismatch, passReproduction, reproNoteOf } from "./reproGate";
import { REPRO_VERSION, TESTS_DIR, hashOf, missingFromTemplate, type Finding, type ReproResult } from "./reproTest";

/** 作り物の型(手本ごとに違う名前)。テストの結果は、一時フォルダーに置く。 */
const typeOf = (name: string) => ({ name, kind: "none", title: { lines: [{ color: "#FFFFFF" }] }, caption: { style: "outline", topPercent: 60 } }) as unknown as ReferenceTemplate;
const file = { absolutePath: "/nothing.mp4", mimeType: "video/mp4", kind: "video" as const };
const finding = (result: Finding["result"]): Finding => ({ part: "字幕", what: "縦の位置", reference: "中心48%", drawn: "中心50%", result });
const save = async (id: string, status: ReproResult["status"], findings: Finding[]) => {
  const template = typeOf(id);
  const folder = path.join(TESTS_DIR, `${id}_${hashOf(template)}`);
  await mkdir(folder, { recursive: true });
  const fixed = { ...template, name: `${id}(直した後)` };
  const result: ReproResult = { version: REPRO_VERSION, referenceId: id, at: new Date(0).toISOString(), seconds: 1, status, rounds: [{ test: 1, findings, fixes: [] }], notInTemplate: [], usage: { calls: 0, yen: 0 }, template: fixed };
  await writeFile(path.join(folder, "結果.json"), JSON.stringify(result));
  folders.push(folder);
  return template;
};
const folders: string[] = [];
afterAll(async () => void (await Promise.all(folders.map((folder) => rm(folder, { recursive: true, force: true })))));

describe("手本の再現テストの門", () => {
  it("手本と合った型は、直した後の型で進む", async () => {
    const template = await save("gate-match", "match", [finding("ok")]);
    expect((await passReproduction(template, file, "videos/gate-match.mp4")).name).toBe("gate-match(直した後)");
    expect(reproNoteOf("videos/gate-match.mp4")).toContain("違う所が0");
  });

  it("違いが残った型は止まり、承知の印が付いた時だけ進む", async () => {
    const template = await save("gate-different", "different", [finding("different"), finding("rule")]);
    // 止まる前は、印を付けられない
    expect(await acceptMismatch("videos/gate-different.mp4")).toBe(false);
    await expect(passReproduction(template, file, "videos/gate-different.mp4")).rejects.toBeInstanceOf(ReproMismatchError);
    await expect(passReproduction(template, file, "videos/gate-different.mp4")).rejects.toThrow("違う所が1つ残っています");
    expect(await acceptMismatch("videos/gate-different.mp4")).toBe(true);
    expect((await passReproduction(template, file, "videos/gate-different.mp4")).name).toBe("gate-different(直した後)");
    expect(reproNoteOf("videos/gate-different.mp4")).toContain("承知のうえで進めました");
  });

  it("何場面にも出ているのに型に入れ物が無い物を数える", () => {
    const items = [1, 2, 3].flatMap((seconds) => [
      { seconds, part: "title" as const, text: "題名", xPercent: 50, yPercent: 10 },
      { seconds, part: "cardName" as const, text: "一般用語", xPercent: 25, yPercent: 52 },
    ]);
    expect(missingFromTemplate([...items, { seconds: 3, part: "other", text: "QRコード", xPercent: 50, yPercent: 67 }], typeOf("x"))).toEqual([{ text: "一般用語", xPercent: 25, yPercent: 52, shots: 3 }]);
  });
});
