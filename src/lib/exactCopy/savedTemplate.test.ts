import { mkdtempSync, mkdirSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { soundFilesPresent } from "./extract";

describe("保存した型の効果音の確かめ", () => {
  const root = mkdtempSync(path.join(os.tmpdir(), "sfx-check-"));
  mkdirSync(path.join(root, "audio/exact-sfx/a"), { recursive: true });
  writeFileSync(path.join(root, "audio/exact-sfx/a/x.wav"), "");

  it("型が使う効果音が全部あれば使える", () => {
    expect(soundFilesPresent({ sounds: ["exact:audio/exact-sfx/a/x.wav"], bgm: { src: "audio/exact-sfx/a/x.wav" } }, root)).toBe(true);
  });
  it("1つでも消えていれば測り直す", () => {
    expect(soundFilesPresent({ sounds: ["exact:audio/exact-sfx/a/x.wav", "exact:audio/exact-sfx/a/gone.wav"] }, root)).toBe(false);
  });
  it("効果音を使わない型は使える", () => {
    expect(soundFilesPresent({ caption: { color: "#FFFFFF" } }, root)).toBe(true);
  });
});
