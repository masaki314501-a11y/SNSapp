import { SE_SOUNDS } from "@/lib/seCatalog";

/**
 * 効果音/BGMの選択肢。効果音は11分類の48個(lib/seCatalog.ts)。
 * 前のCC0プリセットの出典・ライセンスは public/audio/presets/CREDITS.md を参照。
 * BGM_PRESETS は現時点では未収録(適切な長さ・雰囲気のCC0楽曲を選定中のため空)。
 */

export type AudioPreset = {
  id: string;
  label: string;
  src: string;
};

/**
 * 効果音の選択肢: 11分類の48個だけ(2026-12-22 MASAKIさんの決め・内藤さん「選べないようにしといて」)。
 * 前のプリセット(public/audio/presets/sfx の33個。CC0)は、ファイルは残すが選べないようにした。
 * id は工程で付ける音と同じ「exact:<置き場所>」。label は「分類: 音の名前」。
 */
export const SFX_PRESETS: AudioPreset[] = SE_SOUNDS.map((sound) => ({
  id: sound.id,
  label: `${sound.category.name}: ${sound.label}`,
  src: sound.id.slice("exact:".length),
}));

export const BGM_PRESETS: AudioPreset[] = [];
