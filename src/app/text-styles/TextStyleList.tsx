"use client";

import { useState } from "react";
import { StyledText } from "@video/shared/StyledText";
import { FREQUENT_TEXT_STYLE_IDS, USABLE_TEXT_STYLE_PRESETS, describeTextStyle, isFrequentTextStyle, textStyleNumber } from "@/lib/editSteps/textStyleCatalog";

/** 見本の後ろの色。白い文字も黒い文字も見えるよう、中くらいの灰色にする(編集画面の選ぶ欄と同じ)。 */
const SAMPLE_BACKGROUND = "#8a9aa8";

/** 見本と、番号・id・AIに渡している説明(工程6で使う)を並べる。消した物は出さない。番号は前と同じ(id の数字)。見本の言葉は変えられる。 */
export const TextStyleList: React.FC = () => {
  const [sample, setSample] = useState("テキスト");
  const [onlyFrequent, setOnlyFrequent] = useState(false);
  const shown = onlyFrequent ? USABLE_TEXT_STYLE_PRESETS.filter((preset) => isFrequentTextStyle(preset.id)) : USABLE_TEXT_STYLE_PRESETS;
  return (
    <main className="flow-main" style={{ maxWidth: 1100 }}>
      <p className="flow-lead">
        全部で{USABLE_TEXT_STYLE_PRESETS.length}個(番号の抜けは消した物)。工程6(大事な言葉を目立つ字幕に変える)で、AIはこの中から字幕の言葉に合う物を選びます。「よく使う」の印の付いた{FREQUENT_TEXT_STYLE_IDS.length}個を優先して選びます。説明の文は、AIに渡している物と同じです。
      </p>
      <label className="flex flex-col gap-2">
        <span className="field-label">見本の言葉</span>
        <input className="field-input" value={sample} maxLength={20} onChange={(e) => setSample(e.target.value)} />
      </label>
      <label className="flex items-center gap-2 text-sm" style={{ minHeight: 44 }}>
        <input type="checkbox" checked={onlyFrequent} onChange={(e) => setOnlyFrequent(e.target.checked)} />
        よく使う物({FREQUENT_TEXT_STYLE_IDS.length}個)だけ見る
      </label>
      <ol style={{ listStyle: "none", margin: 0, padding: 0, display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 12 }}>
        {shown.map((preset) => (
          <li
            key={preset.id}
            className="panel"
            style={{ overflow: "hidden", borderRadius: 12, ...(isFrequentTextStyle(preset.id) ? { outline: "2px solid var(--accent)", outlineOffset: -2 } : {}) }}
          >
            <div style={{ background: SAMPLE_BACKGROUND, height: 96, display: "flex", alignItems: "center", justifyContent: "center", overflow: "hidden" }}>
              <StyledText preset={preset} fontSizePx={30} lines={[sample || "テキスト"]} />
            </div>
            <div style={{ padding: "8px 10px", fontSize: 13, lineHeight: 1.5 }}>
              <div style={{ fontWeight: 600 }}>
                {textStyleNumber(preset.id)}. {preset.id}
                {isFrequentTextStyle(preset.id) ? (
                  <span style={{ background: "var(--accent)", color: "#fff", borderRadius: 6, padding: "1px 6px", marginLeft: 6, fontSize: 12 }}>よく使う</span>
                ) : null}
              </div>
              <div style={{ color: "var(--muted)" }}>{describeTextStyle(preset).replace(`${preset.id} `, "")}</div>
            </div>
          </li>
        ))}
      </ol>
    </main>
  );
};
