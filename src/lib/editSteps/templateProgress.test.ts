import { describe, expect, it } from "vitest";
import { describeTemplateProgress, finishTemplateProgress, setTemplateDetail, setTemplateStage, startTemplateProgress } from "./templateProgress";

describe("型づくりの進み具合", () => {
  it("段階・何回目か・種類を覚え、終わったら消える", async () => {
    const id = "test-progress-ref";
    expect((await describeTemplateProgress(id)).running).toBe(false);
    startTemplateProgress(id);
    let view = await describeTemplateProgress(id);
    expect(view.running && view.step).toBe(1);
    // 保存した型を読むだけの間は、あとどれくらいを出さない
    expect(view.running && view.remainingSeconds).toBeNull();
    setTemplateStage(id, "test");
    setTemplateDetail(id, "2回目(最大6回)");
    view = await describeTemplateProgress(id);
    expect(view.running && [view.kind, view.step, view.detail]).toEqual(["test", 3, "2回目(最大6回)"]);
    expect(view.running && typeof view.remainingSeconds).toBe("number");
    // 測る段階に入ったら、一番重い種類(new)になり、後の段階でも戻らない
    setTemplateStage(id, "measure");
    setTemplateStage(id, "retest");
    view = await describeTemplateProgress(id);
    expect(view.running && [view.kind, view.step, view.detail]).toEqual(["new", 4, null]);
    // 失敗で終わった時は記録しない(ファイルを書かない)
    await finishTemplateProgress(id, false);
    expect((await describeTemplateProgress(id)).running).toBe(false);
  });
});
