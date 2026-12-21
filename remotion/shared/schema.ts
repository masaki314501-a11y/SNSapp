import { z } from "zod";
import { zColor } from "@remotion/zod-types";
import { DEFAULT_CLIP_DURATION_IN_SECONDS } from "./constants";

// "remotion" / "@remotion/google-fonts" 等はReactのクライアント実行を前提にしており、
// スキーマ定義(Node.jsのAPIルートからも読み込まれる)に混ぜるとRSC環境で例外になる。
// そのためフォント名はここでは文字列リテラルの列挙として持つ(実際の読み込みは font.ts が担う)。
export const captionFontFamilySchema = z
  .enum([
    "Noto Sans JP",
    "M PLUS Rounded 1c",
    "Zen Maru Gothic",
    "Kosugi Maru",
    "Zen Kaku Gothic New",
    "Dela Gothic One",
    "Yusei Magic",
    "Potta One",
    "Reggae One",
    "RocknRoll One",
    "Mochiy Pop One",
    "Noto Serif JP",
    "Shippori Mincho",
    "Yomogi",
    "Kaisei Decol",
  ])
  .default("Noto Sans JP")
  .describe("テロップに使うフォント");

export type CaptionFontFamily = z.infer<typeof captionFontFamilySchema>;

export const CAPTION_FONT_FAMILY_OPTIONS: { value: CaptionFontFamily; label: string }[] = [
  { value: "Noto Sans JP", label: "標準ゴシック" },
  { value: "M PLUS Rounded 1c", label: "丸ゴシック(やわらか)" },
  { value: "Zen Maru Gothic", label: "まる字(やさしい)" },
  { value: "Kosugi Maru", label: "丸ゴシック(カジュアル)" },
  { value: "Zen Kaku Gothic New", label: "モダンゴシック" },
  { value: "Dela Gothic One", label: "極太インパクト" },
  { value: "Yusei Magic", label: "マーカー太字" },
  { value: "Potta One", label: "ポップな極太" },
  { value: "Reggae One", label: "アウトライン・ポップ" },
  { value: "RocknRoll One", label: "スタイリッシュ太字" },
  { value: "Mochiy Pop One", label: "キュート・ポップ" },
  { value: "Noto Serif JP", label: "上品な明朝体" },
  { value: "Shippori Mincho", label: "繊細な明朝体" },
  { value: "Yomogi", label: "手書き風" },
  { value: "Kaisei Decol", label: "装飾的な明朝(エレガント)" },
];

/**
 * 実際にCSSへ渡す際のフォールバックスタック。選択フォント→Noto Sans JP→システムの
 *日本語フォントの順に倒す(選択フォントのグリフ網羅性が低い場合の保険)。
 */
export const resolveFontFamilyStack = (family: CaptionFontFamily): string =>
  family === "Noto Sans JP"
    ? `"Noto Sans JP", "Hiragino Sans", sans-serif`
    : `"${family}", "Noto Sans JP", "Hiragino Sans", sans-serif`;

export const captionPositionSchema = z
  .enum(["top", "middle", "bottom"])
  .default("bottom")
  .describe("テロップを画面のどこに配置するか");

export type CaptionPosition = z.infer<typeof captionPositionSchema>;

export const CAPTION_POSITION_OPTIONS: { value: CaptionPosition; label: string }[] = [
  { value: "top", label: "上部" },
  { value: "middle", label: "中央" },
  { value: "bottom", label: "下部" },
];

export const captionFontSizeSchema = z
  .enum(["small", "medium", "large", "xlarge"])
  .default("medium")
  .describe("テロップの文字サイズ");

export type CaptionFontSize = z.infer<typeof captionFontSizeSchema>;

export const CAPTION_FONT_SIZE_OPTIONS: { value: CaptionFontSize; label: string }[] = [
  { value: "small", label: "小" },
  { value: "medium", label: "中" },
  { value: "large", label: "大" },
  { value: "xlarge", label: "特大" },
];

/** captionFontSizeSchemaの各値に対する、基準フォントサイズ(px)への倍率。 */
export const CAPTION_FONT_SIZE_SCALE: Record<CaptionFontSize, number> = {
  small: 0.75,
  medium: 1,
  large: 1.3,
  // 話している言葉をそのまま大きく出す字幕(比較・解説のショート動画によくある、画面中央の太い縁取り字幕)。
  xlarge: 1.55,
};

export const hookSchema = z.object({
  headline: z.string().describe("結論・数字を先出しするメインテロップ(0-3秒)"),
  subline: z.string().optional().describe("補足テロップ(任意)"),
});

export const ctaSchema = z.object({
  text: z.string().default("詳しくはプロフィールへ"),
});

export const captionStyleSchema = z
  .enum(["pill", "outline"])
  .default("pill")
  .describe(
    "テロップの見た目。pill=アクセントカラーの角丸背景、outline=背景無しの白文字+黒縁取り(バズ動画で定番)"
  );

export type CaptionStyle = z.infer<typeof captionStyleSchema>;

export const CAPTION_STYLE_OPTIONS: { value: CaptionStyle; label: string }[] = [
  { value: "pill", label: "カラー背景(ボックス)" },
  { value: "outline", label: "縁取り文字(背景なし)" },
];

export const themeSchema = z.object({
  primaryColor: zColor().default("#FF3366"),
  fontFamily: captionFontFamilySchema,
  captionStyle: captionStyleSchema,
  captionPosition: captionPositionSchema,
  fontSize: captionFontSizeSchema,
  fadeInOut: z.boolean().default(false).describe("動画の先頭・末尾をフェードイン/アウトさせる"),
  /**
   * 字幕(基本テロップ)の文字スタイル(textStylePresets.tsのid)。動画全体で1つ。指定した時は、見た目(captionStyle)・
   * 配色の代わりにこのスタイルで字幕を描く(書体もスタイルの書体)。
   */
  captionTextStyleId: z.string().optional(),
  /**
   * 文字スタイルを選んだ後に、フォントを選び直したか。trueならスタイルの書体ではなく、選んだフォント(fontFamily)で描く。
   * (以前は文字スタイルを選んでいるとフォントを変えても何も変わらなかった)
   */
  captionFontPinned: z.boolean().optional(),
  /**
   * 字幕の上端の位置(画面の高さに対する%)。指定した時は、上・中央・下の決まった位置ではなく、動画全体でこの高さに固定する
   * (自動編集が、話している人の顎のすぐ下に決める)。クリップごとに位置を変えたクリップ(clipCaptionPosition)はそちらが優先。
   */
  captionYPercent: z.number().min(0).max(100).optional(),
  /**
   * 字幕の横の位置・幅・文字の色(見た目の手本の型に合わせる時。ランキングの枠を避けて右寄りに出す等)。
   * 省略時は、画面の真ん中・画面の幅の74%まで・白い文字。
   */
  captionLayout: z.lazy(() => captionLayoutSchema).optional(),
  /** 映像の明るさ・コントラスト・彩度(光の補正)。省略時はそのまま。 */
  videoAdjust: z.lazy(() => videoAdjustSchema).optional(),
  /** 字幕を話している言葉に合わせて見せるか(wordSync.ts)。省略時は合わせない。 */
  captionWordSync: z.enum(["none", "highlight", "reveal"]).optional(),
  /** 今話している言葉を光らせる時の色。 */
  captionWordHighlightColor: zColor().optional(),
  /** 重大ワード。全クリップの字幕で、この言葉を指定の色で大きく見せる。 */
  keywordHighlights: z
    .array(z.object({ word: z.string().min(1), color: zColor() }))
    .max(30)
    .optional(),
});

export const captionAnimationSchema = z
  .enum([
    "slide-up",
    "fade",
    "pop",
    "zoom-in",
    "highlight-sweep",
    "shake-in",
    "blur-in",
    "slide-side",
    "flip-in",
    // 完全模倣だけ: 手本から測った出方(選ぶ一覧 CAPTION_ANIMATION_OPTIONS には入れない。今までの作り方では使わない)
    "bounce-in",
    "blur-expand",
    // 手本の型を使う時の普通の字幕: 動きも透けもなく、1コマでパッと出す(手本の字幕はふわっと出ずに切り替わる)
    "cut",
    // 前のクリップと同じ字幕が続く時(カットの切れ目が言葉の途中にある時)に、出し直しの動きをせず、そのまま出しておく
    "none",
  ])
  .default("slide-up")
  .describe("テロップの出現アニメーション");

export type CaptionAnimation = z.infer<typeof captionAnimationSchema>;

export const CAPTION_ANIMATION_OPTIONS: {
  value: CaptionAnimation;
  label: string;
}[] = [
  { value: "slide-up", label: "下からスライドイン" },
  { value: "fade", label: "フェードイン" },
  { value: "pop", label: "ポップイン(拡大)" },
  { value: "zoom-in", label: "ズームイン(縮小)" },
  { value: "highlight-sweep", label: "マーカーで塗る" },
  { value: "shake-in", label: "揺れて強調" },
  { value: "blur-in", label: "ぼかしからくっきり" },
  { value: "slide-side", label: "横からスライドイン" },
  { value: "flip-in", label: "回転してめくれる" },
  { value: "none", label: "動きなし(前の字幕の続き)" },
];

/**
 * カット中の「寄り」。自動編集(Gemini)が強調したい瞬間に使う。候補から選ばせるのではなく
 * 倍率・寄る位置を数値で自由に決めさせ、描画側はその値をそのまま使う。
 * punch=カット頭で一気に寄る(バズ動画定番のジャンプズーム)、slow=カットの間じわじわ寄る、
 * pan=寄った倍率のまま、カットの間に横へゆっくり動く(2択の動画などで、単調にならない程度の動きを付ける)。
 */
export const clipZoomSchema = z.object({
  scale: z.number().min(1).max(2).describe("最終的な拡大率(1=等倍)"),
  style: z.enum(["punch", "slow", "pan"]).default("punch"),
  focusXPercent: z.number().min(0).max(100).default(50).describe("寄る中心の横位置(左端0〜右端100)"),
  focusYPercent: z.number().min(0).max(100).default(40).describe("寄る中心の縦位置(上端0〜下端100)"),
});

export type ClipZoom = z.infer<typeof clipZoomSchema>;

/**
 * 字幕とは別に画面へ重ねる強調テキスト(「実は3倍!」「ここ重要」など)。文言・位置・色・
 * 大きさ・傾きはすべて自動編集(Gemini)が自由に決めた値をそのまま描く。
 */
export const textOverlaySchema = z.object({
  text: z.string(),
  startOffsetSeconds: z.number().min(0).default(0).describe("カット先頭から何秒後に出すか"),
  // 動画全体に重ねる文字(globalOverlays)は話題の間ずっと出すことがあるので、カットの上限(30秒)より長く取れるようにする。
  durationInSeconds: z.number().min(0.2).max(600).optional().describe("表示秒数。省略時はカットの終わりまで"),
  xPercent: z.number().min(0).max(100).default(50).describe("文字の中心の横位置(左端0〜右端100)"),
  yPercent: z.number().min(0).max(100).default(30).describe("文字の中心の縦位置(上端0〜下端100)"),
  fontSizePx: z.number().min(20).max(220).default(80),
  color: zColor().default("#FFFFFF"),
  strokeColor: zColor().optional().describe("縁取りの色。省略時は縁取り無し"),
  backgroundColor: zColor().optional().describe("文字の後ろの帯の色。省略時は帯無し"),
  rotationDeg: z.number().min(-30).max(30).default(0),
  animation: captionAnimationSchema,
  /** この文字だけ書体を変える(「チャーミング」だけ明朝にする等)。省略時はテロップと同じ書体。 */
  fontFamily: captionFontFamilySchema.removeDefault().optional(),
  /** 文字の周りの光(にじみ)の色。省略時は光らせず、帯の無い文字には読みやすさのため黒い影を付ける。 */
  glowColor: zColor().optional(),
  /** 斜体にする(タイトルの小見出し等)。 */
  italic: z.boolean().optional(),
  /** 字の太さ(書かなければ900)。手本の見出しが中くらいの太さの時に400(2026-12-17 このワードの枠の名前)。 */
  fontWeight: z.union([z.literal(400), z.literal(900)]).optional(),
  /** 縦書きにする(手本のタイトルが縦書きの時)。改行はせず、縦に収まる大きさまで字を小さくする。 */
  vertical: z.boolean().optional(),
  /** 複数行の時の行のそろえ方。省略時は中央。左上のタイトルは左にそろえる。 */
  textAlign: z.enum(["left", "center"]).optional(),
  /** 見える縁取りの太さ(横1080pxの画面でのpx)。省略時は文字の大きさの約8%。 */
  strokeWidthPx: z.number().min(1).max(40).optional(),
  /** 言葉ごとに色を変える時の、文字の区切りと色(つなげると text と同じ。手本のタイトル「日本(赤)vs韓国(青)」など)。 */
  parts: z.array(z.object({ text: z.string(), color: zColor(), strokeColor: zColor().optional() })).optional(),
  /** 縁の外側のもう1本の線(手本のタイトルの「白い字・青い縁・外に細い白の線」等)。 */
  outerStroke: z.object({ color: zColor(), widthPx: z.number().min(1).max(30) }).optional(),
  /** 字の塗りを上から下へ変える色(手本のランキングの金・銀の「1位」「2位」)。ある時は color の代わりに使う。 */
  fillGradient: z.object({ top: zColor(), bottom: zColor() }).optional(),
  /**
   * 文字のスタイル(textStylePresets.tsのid)。指定した時は、色・縁取り・光・帯・書体の代わりにスタイルの見た目で描く。
   */
  textStyleId: z.string().optional(),
  /** 工程の中で付ける目印(型どおりに入れた項目名など。入れ直す時に、前に入れた物を見分けて外すため)。画面には出ない。 */
  tag: z.string().optional(),
  /**
   * 出る時に、この位置・大きさから今の位置・大きさへ動いてくる(冒頭に中央へ大きく出したタイトルが、縮みながら上へ移る等)。
   * 指定した時は出現アニメーション(animation)の代わりにこの動きを使う。
   */
  moveFrom: z
    .object({
      xPercent: z.number().min(0).max(100),
      yPercent: z.number().min(0).max(100),
      fontSizePx: z.number().min(20).max(220),
    })
    .optional(),
});

export type TextOverlay = z.infer<typeof textOverlaySchema>;

/**
 * 画面に重ねる画像(ロゴ・商品写真・図など)。利用者がアップロードした画像を、位置・大きさ・
 * 表示タイミング・出現演出を指定して重ねる。src は public/ 配下の相対パス("images/xxx.png")かURL。
 */
export const imageOverlaySchema = z.object({
  src: z.string(),
  startOffsetSeconds: z.number().min(0).default(0).describe("カット先頭(動画全体の場合は動画先頭)から何秒後に出すか"),
  durationInSeconds: z.number().min(0.2).max(600).optional().describe("表示秒数。省略時は最後まで"),
  xPercent: z.number().min(0).max(100).default(50).describe("画像の中心の横位置(左端0〜右端100)"),
  yPercent: z.number().min(0).max(100).default(50).describe("画像の中心の縦位置(上端0〜下端100)"),
  widthPercent: z.number().min(5).max(100).default(50).describe("画像の幅(画面幅に対する割合)"),
  /** 画像の高さ(画面の高さに対する割合)。指定すると、その大きさの枠いっぱいに画像を切り抜いて収める(ランキングの枠など)。 */
  heightPercent: z.number().min(2).max(100).optional().describe("画像の高さ(画面の高さに対する割合)。省略時は画像の縦横比のまま"),
  /**
   * 出る時に、この位置・大きさから今の位置・大きさへ動いてくる(大きく出していた写真が、縮みながらランキングの枠へ入る等)。
   * 指定した時は出現アニメーション(animation)の代わりにこの動きを使う。
   */
  moveFrom: z
    .object({
      xPercent: z.number().min(0).max(100),
      yPercent: z.number().min(0).max(100),
      widthPercent: z.number().min(5).max(100),
      heightPercent: z.number().min(2).max(100).optional(),
    })
    .optional(),
  rotationDeg: z.number().min(-45).max(45).default(0),
  cornerRadiusPx: z.number().min(0).max(200).default(0),
  animation: captionAnimationSchema,
  /**
   * 高さも決めた時(heightPercent)の収め方。contain=絵の全体が見えるよう枠の中に収める(省略時)、
   * cover=枠いっぱいに広げてはみ出た所を切る。以前は常にcoverで、横長の画像を横長の枠に入れると上下が切れ、
   * 絵の半分しか見えないことがあった。
   */
  fit: z.enum(["contain", "cover"]).optional(),
});

export type ImageOverlay = z.infer<typeof imageOverlaySchema>;

/**
 * 画面に重ねる図形(角の丸い四角)。ランキングの空の枠のように、文字でも画像でもない飾りを描く。
 * 枠線だけ(fillColor無し)なら、後から同じ位置に入れた画像の縁取りとしても見える。
 */
export const shapeOverlaySchema = z.object({
  /** rect=角の丸い四角、circle=丸(widthPercentを直径として描き、heightPercentは使わない。正解・おすすめの丸印など)。 */
  kind: z.enum(["rect", "circle"]).default("rect"),
  startOffsetSeconds: z.number().min(0).default(0).describe("カット先頭(動画全体の場合は動画先頭)から何秒後に出すか"),
  durationInSeconds: z.number().min(0.2).max(600).optional().describe("表示秒数。省略時は最後まで"),
  xPercent: z.number().min(0).max(100).default(50).describe("図形の中心の横位置(左端0〜右端100)"),
  yPercent: z.number().min(0).max(100).default(50).describe("図形の中心の縦位置(上端0〜下端100)"),
  widthPercent: z.number().min(1).max(100).default(30).describe("図形の幅(画面幅に対する割合)"),
  heightPercent: z.number().min(1).max(100).default(10).describe("図形の高さ(画面の高さに対する割合)"),
  borderColor: zColor().optional().describe("枠線の色。省略時は枠線無し"),
  borderWidthPx: z.number().min(0).max(40).default(8),
  fillColor: zColor().optional().describe("塗りの色。省略時は透明"),
  fillOpacity: z.number().min(0).max(1).default(1),
  cornerRadiusPx: z.number().min(0).max(200).default(24),
  animation: captionAnimationSchema,
  /** 飾り(タイトルの後ろの帯など)。ランキングの枠・比べるカードとして数えない。 */
  decorative: z.boolean().optional(),
});

export type ShapeOverlay = z.infer<typeof shapeOverlaySchema>;

/**
 * 動画全体の画角。全クリップの映像をこの倍率で、この点を中心に寄せる(クリップごとの寄りはこの上に重なる)。
 * 人物を画面の片側に寄せて、空いた側にランキングの枠などを置くために使う
 * (例: 中心を左上寄りにして1.3倍にすると、人物が右へ寄る)。文字・画像・図形は寄せない。
 */
export const videoFramingSchema = z.object({
  scale: z.number().min(1).max(2).default(1),
  focusXPercent: z.number().min(0).max(100).default(50),
  focusYPercent: z.number().min(0).max(100).default(50),
});

export type VideoFraming = z.infer<typeof videoFramingSchema>;

export const captionLayoutSchema = z.object({
  /** 字幕の中心の横位置(左端0〜右端100)。 */
  xPercent: z.number().min(0).max(100).optional(),
  /** 字幕の下の端の高さ(%)。指定した時は、下の端をここに固定し、行が増えると上へ伸びる(上端の固定より優先)。 */
  bottomPercent: z.number().min(0).max(100).optional(),
  /** 字幕の縦の真ん中(%)。あれば真ん中を固定し、2行になると上下へ半分ずつ伸ばす(上に見出し・下にカードがある手本)。 */
  centerPercent: z.number().min(0).max(100).optional(),
  /** 字幕の1行の最大幅(画面の幅に対する%)。 */
  maxWidthPercent: z.number().min(20).max(100).optional(),
  /** 字幕の文字の色(縁取り文字・帯の字幕)。 */
  textColor: zColor().optional(),
  /** 完全模倣だけ: ふつうの字幕の縁の太さの倍率(1=いつもの太さ)。手本から測った時だけ。 */
  strokeScale: z.number().min(0.2).max(4).optional(),
  /** 完全模倣だけ: ふつうの字幕の影(CSSの text-shadow)。手本から測った時だけ。 */
  textShadow: z.string().max(200).optional(),
  /** 手本から測った時だけ: 字の大きさ(段階)に掛ける倍率。強調の字幕にも掛ける(強調の大きさは、ふつうの字幕に対する倍で測っているため)。 */
  sizeScale: z.number().min(0.5).max(2).optional(),
  /** 手本の字幕が、いつも同じ大きさの板の上の字の時だけ: 板の幅(画面の幅に対する%)と角の丸み(px)。板の幅は字の長さで変えない。 */
  boxWidthPercent: z.number().min(20).max(100).optional(),
  boxRadiusPx: z.number().min(0).max(60).optional(),
  boxHeightPercent: z.number().min(2).max(30).optional(),
});

export type CaptionLayout = z.infer<typeof captionLayoutSchema>;

/** 映像の明るさ・コントラスト・彩度(1=そのまま)。人が明るく見えるように整える(光の補正)。 */
export const videoAdjustSchema = z.object({
  brightness: z.number().min(0.5).max(1.5).default(1),
  contrast: z.number().min(0.5).max(1.5).default(1),
  saturation: z.number().min(0).max(2).default(1),
});

export type VideoAdjust = z.infer<typeof videoAdjustSchema>;

/** 字幕の強調(シェイプテロップ・書体・色)。 */
export const captionEmphasisSchema = z.object({
  band: z.boolean().default(false),
  bandColor: zColor().optional(),
  textColor: zColor().optional(),
  /** 縁取り文字の時の縁取りの色。無ければ基本の字幕と同じ色。 */
  strokeColor: zColor().optional(),
  fontFamily: captionFontFamilySchema.removeDefault().optional(),
  textStyleId: z.string().optional(),
  /** 強調した字幕の文字の大きさ(倍。基本の字幕に対して)。無ければ決まった倍率(1.15倍)。完全模倣で手本の大きさに合わせる時に使う。 */
  scale: z.number().min(0.5).max(3).optional(),
  /** 縁の外側にもう1本引く線(色と、横1080pxでの太さ)。完全模倣で手本に二重の縁がある時だけ。 */
  outerStroke: z.object({ color: zColor(), widthPx: z.number().min(1).max(30) }).optional(),
});

export type CaptionEmphasis = z.infer<typeof captionEmphasisSchema>;

/**
 * 映像の中の顔の位置(元の動画の画面に対する割合。寄り・画角を付ける前)。xPercent/yPercentは顔の中心。
 * 自動編集(Gemini)が動画を見て書き、文字・画像を顔に重ねない配置や、顔を中心にした寄りに使う。
 */
export const faceBoxSchema = z.object({
  xPercent: z.number().min(0).max(100),
  yPercent: z.number().min(0).max(100),
  widthPercent: z.number().min(1).max(100),
  heightPercent: z.number().min(1).max(100),
});

export type FaceBox = z.infer<typeof faceBoxSchema>;

/**
 * 動画/画像+テロップで構成されるカットの共通フィールド。
 * テンプレート固有のフィールド(例: ランキングのtitle)は各テンプレートのschemaでextendする。
 */
export const mediaItemBaseSchema = z.object({
  src: z
    .string()
    .optional()
    .describe(
      "動画ファイルのパス(public/配下、staticFile()で参照)またはURL。未指定ならプレースホルダー背景で代替表示"
    ),
  caption: z.string().describe("このカットに重ねるテロップ"),
  durationInSeconds: z
    .number()
    .min(0.3)
    .max(30)
    .default(DEFAULT_CLIP_DURATION_IN_SECONDS)
    .describe("このカットの尺(秒)"),
  startFromSeconds: z
    .number()
    .min(0)
    .default(0)
    .describe("元動画の何秒目から切り出すか"),
  captionAnimation: captionAnimationSchema,
  volume: z
    .number()
    .min(0)
    .max(2)
    .default(1)
    .describe("このカットの元動画の音量(0=ミュート、1=そのまま、2=倍量)"),
  /** テロップ中で色を変えて大きく見せる単語(数字・キーワード)。自動編集が決める。 */
  emphasisWords: z.array(z.string()).optional(),
  /** テロップ中で、大きさは変えずに色だけ変える言葉(手本の字幕の「日本で【全体矯正】」のように大事な言葉だけ赤くする)。 */
  captionWordColors: z.array(z.object({ word: z.string(), color: zColor() })).optional(),
  emphasisColor: zColor().optional(),
  /** このクリップだけテロップの差し色(縁取り/背景の色)を変える。結論の言葉だけ赤く縁取る等。省略時は全体の差し色。 */
  captionAccentColor: zColor().optional(),
  /** このクリップだけテロップの書体を変える(しみじみ語る所だけ明朝にする等)。 */
  captionFontFamily: captionFontFamilySchema.removeDefault().optional(),
  /** このクリップだけテロップの周りを光らせる(強い一言をオレンジに光らせる等)。 */
  captionGlowColor: zColor().optional(),
  /** このクリップだけ、ふつうの字幕の字の色を変える(手本の通常テロップの2つ目の見た目など)。強調した字幕には使わない。 */
  captionTextColor: zColor().optional(),
  zoom: clipZoomSchema.optional(),
  overlays: z.array(textOverlaySchema).max(20).optional(),
  images: z.array(imageOverlaySchema).max(20).optional(),
  /**
   * このクリップの字幕を強調する(本人が選ぶ)。band=字幕の後ろに帯を敷くシェイプテロップ。
   * 書体・文字色・文字スタイルは、指定した時だけ全体の設定から変える。
   */
  captionEmphasis: captionEmphasisSchema.optional(),
  /** このクリップの顔の位置。自動編集が書く。 */
  faceBox: faceBoxSchema.optional(),
  /** このクリップだけテロップの位置を変える(全体の位置だと顔に重なる時など)。省略時は全体の位置。 */
  clipCaptionPosition: captionPositionSchema.removeDefault().optional(),
  /** このクリップだけ字幕の文字スタイルを変える(textStylePresets.tsのid)。""=スタイル無し、省略時は全体の文字スタイル。 */
  clipTextStyleId: z.string().optional(),
  /** このクリップだけ字幕の見た目(背景あり/縁取り)・文字サイズを変える。省略時は全体の設定。 */
  clipCaptionStyle: captionStyleSchema.removeDefault().optional(),
  clipFontSize: captionFontSizeSchema.removeDefault().optional(),
  /**
   * このクリップだけ字幕を上下にずらす(画面の高さの%。+で下)。字幕が顔や画面の物(枠・写真・文字)に重なる時に、
   * 自動編集が重ならない一番近い高さを書く(2026-12-16 鈴木さん「2行の時にテロップが顔にかかる」「オブジェクトとテロップが重なる」)。
   */
  captionShiftPercent: z.number().min(-60).max(60).optional(),
  /**
   * このクリップだけ字幕を縮める倍率(位置は動かさない)。字幕が画面の物(枠・大きな絵・写真・文字)に重なる時に、
   * 自動編集が重ならない大きさを書く(2026-12-21 鈴木さん「テロップが移動する」「オブジェクトにテロップが被る」)。
   */
  captionFitScale: z.number().min(0.5).max(1).optional(),
});

export const sfxClipSchema = z.object({
  src: z.string().describe("効果音ファイルのパス(public/配下)またはURL"),
  label: z.string().default("効果音").describe("表示用のラベル(元ファイル名など)"),
  startFromSeconds: z
    .number()
    .min(0)
    .describe("書き出し後の動画上でこの効果音を鳴らし始める秒数"),
  volume: z.number().min(0).max(2).default(1),
  /**
   * この秒(書き出し後の動画上)までに音を消しきる。次のテロップに切り替わる時。省略時は最後まで鳴らす。
   * 2026-12-15 内藤さん: 効果音は、次のテロップに切り替わるまでにフェードアウトさせる。
   */
  fadeOutEndSeconds: z.number().min(0).optional(),
});

export type SfxClip = z.infer<typeof sfxClipSchema>;

export const bgmSchema = z.object({
  src: z.string().describe("BGMファイルのパス(public/配下)またはURL"),
  volume: z.number().min(0).max(1).default(0.4),
  fadeInSeconds: z.number().min(0).max(5).default(0).describe("先頭でBGM音量を0から立ち上げる秒数"),
  fadeOutSeconds: z.number().min(0).max(5).default(0).describe("末尾でBGM音量を0まで下げる秒数"),
});

export type Bgm = z.infer<typeof bgmSchema>;
