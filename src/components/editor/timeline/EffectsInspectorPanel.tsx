"use client";

import { useState } from "react";
import type { ProjectSegment, VideoProject } from "@/lib/videoProject";
import { SettingsSection } from "../SettingsSection";
import { CAMERA_RULES, findCameraRule, type CameraRuleId } from "@/lib/cameraRules";

export type SegmentEffectsPatch = Partial<
  Pick<
    ProjectSegment,
    | "zoom"
    | "overlays"
    | "images"
    | "emphasisWords"
    | "emphasisColor"
    | "clipCaptionPosition"
    | "captionEmphasis"
    | "emphasisSfxPresetId"
  >
>;
export type ProjectEffectsPatch = Partial<
  Pick<VideoProject, "hook" | "cta" | "globalOverlays" | "globalImages" | "captionTextStyleId" | "captionFontPinned" | "captionYPercent" | "videoAdjust" | "keywordHighlights" | "cameraRuleId" | "captionWordSync" | "captionWordHighlightColor">
>;
type Props = {
  segments: ProjectSegment[];
  selectedSegmentKey: string | null;
  selectedCount: number;
  onUpdateSegmentEffects: (key: string, patch: SegmentEffectsPatch) => void;
  /** 今のカメラワークのルール(cameraRules.tsのid)。 */
  cameraRuleId: string | undefined;
  /** 全場面の寄りを、ルールで付け直す。 */
  onApplyCameraRule: (ruleId: CameraRuleId) => void;
};

/**
 * 「演出」タブのパネル。2026-12-22 内藤さん「演出タブ 機能ズームだけでいい」で、寄り(ズーム)だけにした。
 * 選んだ場面の寄りと、全場面の寄りをルールで付け直す所だけを出す。
 * 画面に出す文字・画像はオブジェクトタブで直す。見出し・締めの一言・明るさ・フェードは、ここでは直さない(作った時の値のまま書き出す)。
 */
export const EffectsInspectorPanel: React.FC<Props> = ({
  segments,
  selectedSegmentKey,
  selectedCount,
  onUpdateSegmentEffects,
  cameraRuleId: savedCameraRuleId,
  onApplyCameraRule,
}) => {
  const [cameraRuleId, setCameraRuleId] = useState<CameraRuleId>(findCameraRule(savedCameraRuleId) ?? "two-choice");
  const selectedIndex = selectedSegmentKey ? segments.findIndex((s) => s.key === selectedSegmentKey) : -1;
  const selected = selectedIndex >= 0 ? segments[selectedIndex] : null;

  return (
    <div className="editor-inspector">
      <div className="editor-inspector-body">
        <div className="editor-inspector-fields">
          {selectedCount > 1 ? (
            <div className="editor-inspector-empty">
              <p>{selectedCount}件の場面を選択中です。寄りは1場面ずつ編集してください</p>
            </div>
          ) : selected ? (
            <SettingsSection title="寄り(ズーム)">
              <label className="flex items-center gap-2">
                <input
                  type="checkbox"
                  checked={selected.zoom !== undefined}
                  onChange={(e) =>
                    onUpdateSegmentEffects(selected.key, {
                      zoom: e.target.checked
                        ? { scale: 1.3, style: "punch", focusXPercent: 50, focusYPercent: 40 }
                        : undefined,
                    })
                  }
                />
                <span className="field-label">寄り(ズーム)を入れる</span>
              </label>
              {selected.zoom ? (
                <>
                  <div className="editor-field-row">
                    <label className="editor-field">
                      <span>倍率 {selected.zoom.scale.toFixed(2)}倍</span>
                      <input
                        type="range"
                        min={1.05}
                        max={2}
                        step={0.05}
                        value={selected.zoom.scale}
                        onChange={(e) =>
                          onUpdateSegmentEffects(selected.key, { zoom: { ...selected.zoom!, scale: Number(e.target.value) } })
                        }
                      />
                    </label>
                    <label className="editor-field">
                      <span>寄り方</span>
                      <select
                        value={selected.zoom.style}
                        onChange={(e) =>
                          onUpdateSegmentEffects(selected.key, {
                            zoom: { ...selected.zoom!, style: e.target.value as "punch" | "slow" | "pan" },
                          })
                        }
                      >
                        <option value="punch">一気に寄る</option>
                        <option value="slow">じわじわ寄る</option>
                        <option value="pan">寄って横に流す</option>
                      </select>
                    </label>
                  </div>
                  <div className="editor-field-row">
                    <label className="editor-field">
                      <span>寄る中心(横) {Math.round(selected.zoom.focusXPercent)}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={selected.zoom.focusXPercent}
                        onChange={(e) =>
                          onUpdateSegmentEffects(selected.key, {
                            zoom: { ...selected.zoom!, focusXPercent: Number(e.target.value) },
                          })
                        }
                      />
                    </label>
                    <label className="editor-field">
                      <span>寄る中心(縦) {Math.round(selected.zoom.focusYPercent)}%</span>
                      <input
                        type="range"
                        min={0}
                        max={100}
                        value={selected.zoom.focusYPercent}
                        onChange={(e) =>
                          onUpdateSegmentEffects(selected.key, {
                            zoom: { ...selected.zoom!, focusYPercent: Number(e.target.value) },
                          })
                        }
                      />
                    </label>
                  </div>
                </>
              ) : null}
            </SettingsSection>
          ) : (
            <div className="editor-inspector-empty">
              <p>場面を選択すると、その場面の寄り(ズーム)を編集できます</p>
            </div>
          )}

          <SettingsSection title="全場面の寄り">
            <label className="editor-field">
              <span>動画の形式に合わせたルール</span>
              <select value={cameraRuleId} onChange={(e) => setCameraRuleId(e.target.value as CameraRuleId)}>
                {CAMERA_RULES.map((rule) => (
                  <option key={rule.id} value={rule.id}>
                    {rule.label}
                  </option>
                ))}
              </select>
            </label>
            <span className="text-xs" style={{ color: "var(--muted-2)" }}>
              {CAMERA_RULES.find((rule) => rule.id === cameraRuleId)?.description}
              。全場面の寄りを、このルールで付け直します(手で直した寄りも置き換わります)。
            </span>
            <button
              type="button"
              className="editor-toolbar-btn self-start"
              disabled={cameraRuleId === "ai"}
              onClick={() => onApplyCameraRule(cameraRuleId)}
            >
              このルールで寄りを付け直す
            </button>
          </SettingsSection>
        </div>
      </div>
    </div>
  );
};
