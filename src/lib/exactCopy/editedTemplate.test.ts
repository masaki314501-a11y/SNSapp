import { describe, expect, it } from "vitest";
import { readEditedTemplate, saveEditedTemplate } from "./editedTemplate";
import type { ReferenceTemplate } from "@/lib/editSteps/template";

describe("手で直した型の保存(2026-12-16)", () => {
  it("保存した型を読み直せ、「自動の型に戻す」で template が null になる", async () => {
    const id = `test_${Date.now()}`;
    expect(await readEditedTemplate(id)).toBeNull();
    const template = { name: "テスト", kind: "none", caption: { fontFamily: "Noto Sans JP", textColor: "#FFFFFF" } } as unknown as ReferenceTemplate;
    await saveEditedTemplate(id, template, "abc");
    expect((await readEditedTemplate(id))?.template).toEqual(template);
    await saveEditedTemplate(id, null, "abc");
    expect((await readEditedTemplate(id))?.template).toBeNull();
  });
});
