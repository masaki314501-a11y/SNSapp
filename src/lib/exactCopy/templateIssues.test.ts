import { describe, expect, it } from "vitest";
import { addTemplateIssue, openTemplateIssues, readTemplateIssues, setTemplateIssueStatus } from "./templateIssues";

describe("型ごとの悪い所リスト", () => {
  it("同じ文は2つ足さず、直っても消さずに残す", async () => {
    const id = `test-${Date.now()}`;
    await addTemplateIssue(id, { text: "字幕が顔に重なる", part: "顔" });
    const list = await addTemplateIssue(id, { text: "字幕が顔に重なる" });
    expect(list.items).toHaveLength(1);
    await setTemplateIssueStatus(id, list.items[0].id, "fixed", "顔をクリップごとに測った");
    expect(await openTemplateIssues(id)).toHaveLength(0);
    const after = await readTemplateIssues(id);
    expect(after.items[0]).toMatchObject({ status: "fixed", fixNote: "顔をクリップごとに測った" });
    // 直った後に同じ悪い所がまた見つかれば、新しく足せる
    expect((await addTemplateIssue(id, { text: "字幕が顔に重なる" })).items).toHaveLength(2);
  });
});
