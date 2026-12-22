/**
 * 動画で鳴らしてよい効果音の一覧(2026-12-22 MASAKIさんの決め: 11分類の48個だけ)。
 * 工程(sfxPlan.ts)と、編集画面・「AIで直す」の効果音の選択肢(components/editor/audioPresets.ts)の両方がここを使う。
 * 画面からも読むので、サーバーだけの物は import しない。
 */
const naito = (file: string) => `exact:audio/naito-sfx/${file}.mp3`;

/** 分類の使い道。強調の字幕に使う分類・画面に物が出る時の分類・大事な所の分類。 */
export type SeUse = "emphasis" | "object" | "point";
export type SeSound = { id: string; label: string };
export type SeCategory = { key: string; name: string; use: SeUse; meaning: string; sounds: SeSound[] };

/** 内藤さんの効果音の分類(フォルダーの名前と中身のとおり)。meaning は、AIが言葉の意味から分類を選ぶための説明。 */
export const SE_CATEGORIES: SeCategory[] = [
  {
    key: "positive",
    name: "ポジティブ",
    use: "emphasis",
    meaning: "良さ・称賛・うれしい・うまくいった・おすすめ・前向きな言い切り",
    sounds: [
      { id: naito("n01"), label: "きらきら輝く1" },
      { id: naito("n02"), label: "きらきら輝く2" },
      { id: naito("n03"), label: "きらきら輝く3" },
      { id: naito("n04"), label: "きらーん" },
      { id: naito("n09"), label: "キラッ1" },
      { id: naito("n10"), label: "キラッ2" },
      { id: naito("n26"), label: "和太鼓でカカッ" },
      { id: naito("n27"), label: "和太鼓でドドン" },
      { id: naito("n28"), label: "和太鼓でドン" },
      { id: naito("n31"), label: "小鼓（こつづみ）" },
      { id: naito("n33"), label: "拍子木1" },
      { id: naito("n34"), label: "拍子木2" },
    ],
  },
  {
    key: "negative",
    name: "ネガティブ",
    use: "emphasis",
    meaning: "残念・不安・失敗・損・悪い知らせ・気をつけてほしいこと",
    sounds: [
      { id: naito("n23"), label: "ピアノの単音" },
      { id: naito("n25"), label: "不安（ピアノ演奏）" },
      { id: naito("n46"), label: "鈴を鳴らす" },
    ],
  },
  {
    key: "tsukkomi",
    name: "ツッコミ",
    use: "emphasis",
    meaning: "ツッコミ・打ち消し・「いやいや」「ダメ」と言い切る所",
    sounds: [
      { id: naito("n21"), label: "ビシッとツッコミ2" },
      { id: naito("n22"), label: "ビシッとツッコミ3" },
      { id: naito("n30"), label: "小パンチ" },
      { id: naito("n32"), label: "打撃6" },
    ],
  },
  {
    key: "quiz",
    name: "クイズ",
    use: "emphasis",
    meaning: "問いかけ(出題)・正解・不正解・答え合わせ",
    sounds: [
      { id: naito("n12"), label: "クイズ出題1" },
      { id: naito("n13"), label: "クイズ正解1" },
      { id: naito("n14"), label: "クイズ正解2" },
      { id: naito("n15"), label: "クイズ正解3" },
      { id: naito("n11"), label: "クイズ不正解1" },
    ],
  },
  {
    key: "ochame",
    name: "おちゃめ",
    use: "emphasis",
    meaning: "とぼけた・間抜け・ちょっとした失敗・笑える所",
    sounds: [
      { id: naito("n24"), label: "ポカンとげんこつ" },
      { id: naito("n47"), label: "間抜け1" },
      { id: naito("n48"), label: "間抜け3" },
      { id: naito("n49"), label: "間抜け4" },
      { id: naito("n50"), label: "間抜け5" },
    ],
  },
  {
    key: "cute",
    name: "かわいい",
    use: "emphasis",
    meaning: "かわいい・やわらかい・ほっこりする所",
    sounds: [
      { id: naito("n05"), label: "ぷにん" },
      { id: naito("n06"), label: "ぷよっ" },
      { id: naito("n07"), label: "ぷよん" },
    ],
  },
  {
    key: "aseru",
    name: "焦る",
    use: "emphasis",
    meaning: "焦り・ドキッとする・ひやっとする・まずいと気づく所",
    sounds: [
      { id: naito("n16"), label: "ニュッ1" },
      { id: naito("n17"), label: "ニュッ2" },
      { id: naito("n18"), label: "ニュッ3" },
    ],
  },
  {
    key: "gaya",
    name: "ガヤ、盛り上げ",
    use: "emphasis",
    meaning: "盛り上がり・拍手したくなる成果や発表",
    sounds: [{ id: naito("n29"), label: "大勢で拍手" }],
  },
  {
    key: "partial",
    name: "部分強調使用",
    use: "emphasis",
    meaning: "上のどれにも当たらない、ふつうの強調(大事な言葉・名前・数字の念押し)",
    sounds: [{ id: naito("n36"), label: "決定、ボタン押下28" }],
  },
  {
    key: "object",
    name: "オブジェクト表示",
    use: "object",
    meaning: "タイトル・見出し・次の項目・写真・図が画面に出る時",
    sounds: [
      { id: naito("n08"), label: "カーソル移動1" },
      { id: naito("n19"), label: "パッ" },
      { id: naito("n20"), label: "パパッ" },
      { id: naito("n40"), label: "決定ボタンを押す1" },
      { id: naito("n41"), label: "決定ボタンを押す13" },
    ],
  },
  {
    key: "point",
    name: "[オブジェクト表示]重要、まとめ、ポイント",
    use: "point",
    meaning: "大事な所・まとめ・ポイントが出る時(選ばれた方の印・点数・締めの一言)",
    sounds: [
      { id: naito("n35"), label: "決定、ボタン押下17" },
      { id: naito("n37"), label: "決定、ボタン押下3" },
      { id: naito("n39"), label: "決定、ボタン押下41" },
      { id: naito("n42"), label: "決定ボタンを押す26" },
      { id: naito("n43"), label: "決定ボタンを押す4" },
      { id: naito("n44"), label: "決定ボタンを押す5" },
    ],
  },
];

/** AIに見せる音の一覧(分類の順に通し番号。番号は1から)。 */
export const SE_SOUNDS: (SeSound & { category: SeCategory })[] = SE_CATEGORIES.flatMap((category) => category.sounds.map((sound) => ({ ...sound, category })));

/**
 * 動画で鳴らしてよい音か(2026-12-22 MASAKIさんの決め): MASAKIさんが分類した11分類の音(Downloads/動画生成/SE。SE_CATEGORIES の48個)だけ。
 * チームの音(team-sfx。完成動画から切り出した音のコピー)・プリセットの音(presets/sfx)・手本から切り出した音(exact-sfx)は鳴らさない(ファイルは残す)。
 */
const SE_IDS = new Set(SE_SOUNDS.map((sound) => sound.id));
export const isSeSound = (id: string) => SE_IDS.has(id);
