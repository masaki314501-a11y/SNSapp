import type {
  CaptionAnimation,
  CaptionFontFamily,
  CaptionFontSize,
  CaptionLayout,
  ImageOverlay,
  ShapeOverlay,
  TextOverlay,
} from "@video/shared/schema";
import { estimateOverlayBox, estimateTextWidthPx } from "@video/shared/textWrap";
import { GUIDE_BOX, fitIntoGuide } from "./guide";
import type { SpeechGrasp } from "./ai";
import type { FrameFill, StepState } from "./logic";

/**
 * 見た目の手本の「型」。お客様が添付した手本動画から、アプリが自動で読み取る(src/lib/exactCopy/extract.ts)。
 * 型には、手本の見た目と「並べ方・出し方の決まり」だけを入れる。動画ごとに変わる物(タイトルの文言・項目の数と名前・
 * 枠に入れる画像・強調する字幕・丸を付けるカード・最後の一言の文言)は、型には入れず、今回の動画の話からAIが決める。
 * 手本と話の内容が合わない時(手本はランキングなのに話は比べる内容など)は、話の内容を優先する(route.ts の工程8)。
 * AIに手本を見せて真似させるだけのやり方では、色・位置が毎回ずれて手本と別物になったため(2026-11 先方確認)。
 */

/** 文字の見た目。 */
export type TemplateTextLook = {
  fontFamily?: CaptionFontFamily;
  /** 字の太さ(書かなければ900)。再現テストで、細めの方が手本に重なった時だけ400。 */
  fontWeight?: 400 | 900;
  color: string;
  strokeColor?: string;
  strokeWidthPx?: number;
  /** 文字の後ろの帯の色(帯が無ければ省く)。 */
  bandColor?: string;
  /** 文字の周りの光(にじみ)の色。 */
  glowColor?: string;
  /** 縁の外側のもう1本の線(手本から測った物)。 */
  outerStroke?: { color: string; widthPx: number };
  /**
   * タイトルの行の中で、一部の言葉だけ色を変える時の、色を変える言葉の見た目(手本の「日本(赤)vs韓国(青)」なら、赤と青の2つ)。
   * role はその言葉の役目(「比べる物の1つ目」など)。文言は、工程8のAIが {番号:言葉} の印で決める。
   */
  parts?: { role: string; color: string; strokeColor?: string }[];
  /** タイトルの行の、1行目に対する字の大きさの倍(手本の「1行目は小さい問いかけ、2〜3行目は大きいテーマ」など)。 */
  sizeScale?: number;
  /** 字の塗りを上から下へ変える色(手本から測った時だけ。ランキングの金・銀の番号)。 */
  gradient?: { top: string; bottom: string };
};

/** 箱(中心の位置と大きさ。画面に対する%)。 */
export type TemplateBox = { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number };

/** 枠・カードの見た目。 */
export type TemplateShape = {
  borderColor?: string;
  borderWidthPx: number;
  fillColor?: string;
  fillOpacity: number;
  cornerRadiusPx: number;
};

/** 強調した字幕の見た目の1種類。手本に何種類かある時は、役割(何を言う時に使うか)ごとに持つ。 */
/** タイトルの後ろの帯を描くか(2026-12-08 MASAKIさんの確認で描かないにしたが、2026-12-10 内藤さん「手本が全て」で手本どおり描くに戻した)。 */
const DRAW_TITLE_BAND = true;

export type TemplateEmphasisStyle = {
  /** どんな字幕に使うか(例「比べた結果、選ばれた方の名前」「強い言葉・決め台詞」)。AIが字幕ごとに選ぶ時に見る。 */
  role: string;
  fontFamily: CaptionFontFamily;
  textColor: string;
  bandColor: string | null;
  strokeColor?: string;
  glowColor?: string;
  /** 基本の字幕に対する文字の大きさ(倍)。手本から測った時だけ。無ければ描く部品の決まった倍率。 */
  scale?: number;
  /** 縁の外側にもう1本ある、くっきりした線の色と太さ(横1080pxでのpx)。手本から測った時だけ。 */
  outerStroke?: { color: string; widthPx: number };
  /** 手本から測った時だけ: 手本から測った、この強調が出る時の動き。 */
  animation?: CaptionAnimation;
  /** 手本から測った時だけ: この強調で寄る時に鳴らす、手本から切り出した効果音の id(手本で鳴っていなければ無し)。 */
  sound?: string;
};

export type ReferenceTemplate = {
  /** 型の名前(手本の名前)。 */
  name: string;
  /** この型を使う手本(保存した手本のファイル名から拡張子を除いた物)。 */
  referenceIds: string[];
  /** 出し方: ranking=枠を縦に並べて項目を入れていく、compare=カードを横に並べて比べる、none=タイトルだけ。 */
  kind: "ranking" | "compare" | "none";
  /** 手本の人物の顔(中心の位置と顔の高さ。%)。 */
  face?: { xPercent: number; yPercent: number; heightPercent: number };
  /** 基本の字幕。topPercent は字幕の上端。 */
  caption: {
    topPercent: number;
    /** 字幕の下の端(%)。あれば下の端を固定し、2行になると上へ伸ばす(下に置いた見出し・カードに重ならないように)。 */
    bottomPercent?: number;
    xPercent: number;
    maxWidthPercent: number;
    fontSize: CaptionFontSize;
    fontFamily: CaptionFontFamily;
    style: "outline" | "pill";
    textColor: string;
    /** 縁取り(outline)か帯(pill)の色。 */
    accentColor: string;
    /** 手本から測った時だけ: 手本から測った、ふつうの字幕が出る時の動き。 */
    animation?: CaptionAnimation;
    /** 手本から測った時だけ: 手本から測った、ふつうの字幕の縁の太さの倍率と影(CSSの text-shadow)。 */
    strokeScale?: number;
    textShadow?: string;
    /** 手本から測った時だけ: 字幕の大きさの段階(fontSize)に掛ける倍率(手本の字の高さに合わせる)。 */
    sizeScale?: number;
    /** 手本の字幕が、いつも同じ大きさの板の上の字の時だけ: 板の幅(%)と角の丸み(px)。 */
    box?: { widthPercent: number; heightPercent: number; radiusPx: number };
    /** 手本に話した言葉の字幕が無く、縦書きの言葉だけだった時の印(位置・幅・大きさは手本から取れないので、ふつうの横書きの置き方にしてある)。 */
    fromVertical?: boolean;
    /** 手本の字幕で、大事な言葉だけ色を変えている時の色と、どんな言葉に使っているか(工程10で言葉を選ぶ)。 */
    accentWords?: { color: string; when: string };
    /**
     * 2026-12-08 MASAKIさん: 手本の通常テロップの、いつもの見た目とは別の見た目(ランキングの手本の白い字・黒い縁など)。
     * 強調ではなく、話の中身に合わせて使い分けるふつうの字幕。examples は手本でその見た目だった字幕の文言。
     */
    variants?: { textColor: string; edgeColor: string | null; fontFamily: CaptionFontFamily; examples: string[] }[];
  };
  /** 強調した字幕の見た目(1つ目がふだん使う物。手本に何種類かあれば役割ごとに)。 */
  emphasisStyles: TemplateEmphasisStyle[];
  /** 型を作る流れを2回(違えば3回)まわして突き合わせた時の、回ごとの秒と違った所(ブレ)。2026-12-17 鈴木さんの提案。 */
  measureWobble?: { runs: number; seconds: number[]; items: { path: string; values: unknown[]; chosen: unknown; spread?: number }[] };
  /**
   * サブタイトル(2026-12-22 MASAKIさんの定義: タイトルの表示の後に、ずっと表示されているもの)。
   * 名前は title のまま(前からの型と指示文に合わせる)。intro が、定義のタイトル(最初に中心に表示されるもの)。
   */
  title: {
    align: "left" | "center";
    /** 中央寄せは中心、左寄せは左端の横位置(%)。 */
    xPercent: number;
    /** タイトル全体(全部の行)の中心の縦位置(%)。 */
    yPercent: number;
    fontSizePx: number;
    /** 1行の幅の上限(画面の幅に対する%)。長いタイトルはここに収まるまで文字を小さくする。 */
    maxWidthPercent: number;
    /** 何行で書くか(AIにタイトルを考えてもらう時に伝える)。 */
    lineCount: number;
    /** 行ごとの見た目(1行目・2行目…。行が多い時は最後の見た目を使う)。 */
    lines: TemplateTextLook[];
    /** 言い回しの型(例「1行目に話題、2行目に問いかけ」)。手本の文言は持ち込まず、言い回しの形だけまねる。 */
    wording?: string;
    /** 画面の端から端までの帯(タイトルの後ろ)。 */
    band?: { color: string; topPercent: number; heightPercent: number; opacity?: number; xPercent?: number; widthPercent?: number };
    /** 縦書きのタイトル: 1行を1列として、列ごとの横の中心・上端(%)と字の大きさ(px)。seconds は手本でタイトルが消えた秒(最後まで出ていれば無し)。 */
    columns?: { xPercent: number; topPercent: number; fontSizePx: number }[];
    seconds?: number;
    /** 手本の再現テストで測った、行ごとの置き場所のずれ(%。行の間隔が、いつもの間隔と違う手本で使う)。 */
    lineShift?: { xPercent: number; yPercent: number }[];
    /** 手本の再現テストで測った、タイトル(と帯)が消えてから動画の終わりまでの秒(手本で最後まで出ていれば無し)。 */
    hideBeforeEndSeconds?: number;
    /** 手本の再現テストで測った、タイトル(と帯)が出始める秒(手本で冒頭から出ていれば無し。2026-12-17 有名人の手本は約2秒から出る)。 */
    startSeconds?: number;
    /** タイトル(定義: 最初に中心に表示されるもの)。冒頭に、画面の真ん中あたりへ大きく出してから、サブタイトルの位置へ縮みながら動く。 */
    intro?: {
      seconds: number;
      xPercent: number;
      yPercent: number;
      fontSizePx: number;
      /** 冒頭だけの、行ごとの字の大きさの倍率(手本の冒頭で、行の大きさの比がいつもの所と違う時)。 */
      lineScales?: number[];
      /** 冒頭だけの、行ごとの縁の太さの倍率(字と同じ倍率で太くした縁に掛ける)。 */
      strokeScales?: number[];
      /** 冒頭だけの、行ごとの縦のずれ(%。再現テストで測る)。 */
      lineDy?: number[];
    };
  };
  /** ランキングの枠(kind=ranking)。 */
  frames?: {
    xPercent: number;
    widthPercent: number;
    /** 枠を並べる範囲(1つ目の枠の上端〜最後の枠の下端。%)。 */
    topPercent: number;
    bottomPercent: number;
    gapPercent: number;
    /** 枠1つの高さの上限(%)。項目が少ない時に大きくしすぎない。 */
    maxHeightPercent: number;
    /** AIが数を決められなかった時の枠の数。 */
    defaultCount: number;
    /**
     * 枠ごとの上下の辺のずれ(%。上の枠から順。再現テストで測る。2026-12-20)。
     * 手本の枠の高さが1つずつ違う時(NG習慣の手本は上から11.0・12.9・14.9・13.4・12.8%)、同じ高さで並べた後に、この分だけ辺を動かす。
     */
    edges?: { top?: number; bottom?: number }[];
    shape: TemplateShape;
    /** 番号。{n}を番号に置き換える(例「{n}位」)。枠の左下に置く。looks は順位ごとの見た目(足りない順位は最後の見た目)。 */
    number: {
      format: string;
      fontSizePx: number;
      looks: TemplateTextLook[];
      /** 手本の再現テストで大きさを測った(枠の高さの4割で頭打ちにせず、この大きさで描く)。 */
      measuredSize?: boolean;
      /** 順位ごとの大きさの倍率(手本で順位によって少し違う時。再現テストで測る)。 */
      scales?: number[];
      /** 枠の左下の決まった所からのずれ(%。再現テストで測る)。 */
      dxPercent?: number;
      dyPercent?: number;
      /** 順位ごとの縦のずれ(%。dyPercent に足す。再現テストで測る。2026-12-20) */
      dys?: number[];
      /** 手本に番号が無い(再現テストで、手本の文言に番号が1つも無かった)。 */
      hidden?: boolean;
      /**
       * 番号の代わりに、枠ごとに決まった言葉を出す(上の枠から順。このワードの手本の「ガチ危険」「危険」「プチ危険」「まぁ耐え」。2026-12-16)。
       * 枠の真ん中に出し(position=center)、untilFilled なら項目を言った時に消す。
       */
      texts?: string[];
      position?: "center";
      untilFilled?: boolean;
    };
    /** 話している枠(項目を言ってから次の項目まで)の線の色(このワードの手本の赤い線)。 */
    activeBorderColor?: string;
    /**
     * 項目を言う前の枠に出す絵(NG習慣の手本の歯のアイコン。手本の1つ目の枠から切り出した絵を data: で持つ)。
     * 枠の中の、上から top〜bottom(枠の高さに対する割合)、左右は inset(枠の幅に対する割合)だけ内側に置く。
     */
    placeholder?: { src: string; top: number; bottom: number; inset: number };
    /** 枠の中身: image=項目の絵・写真を枠いっぱいに入れる、text=項目名の文字を入れる。 */
    content: "image" | "text";
    /**
     * 項目名の文字(content=text の時と、合う画像が無かった時に使う)。
     * position があれば、枠の上(top)・下(bottom)の内側に置き、絵があっても出す(NG習慣の手本の「A4」、このワードの手本の「出っ歯」)。
     * fromStart なら、項目を言う前(動画の始め)から出す。dyPercent は決まった所からの縦のずれ(再現テストで測る)。
     */
    label: { fontSizePx: number; look: TemplateTextLook; position?: "top" | "bottom"; fromStart?: boolean; measuredSize?: boolean; dxPercent?: number; dyPercent?: number; /** 枠ごとの大きさの倍率(再現テストで測る)。 */ scales?: number[]; /** 枠ごとの縦のずれ(%。dyPercent に足す。再現テストで測る。2026-12-20) */ dys?: number[] };
    /** 項目を言った時に、まずこの所に大きく出してから、縮みながら枠へ入る(無ければ、いきなり枠に出す)。 */
    popup?: TemplateBox & { seconds: number; itemSeconds?: number[]; nameUntilNext?: boolean; name?: { fontSizePx: number; look: TemplateTextLook; yPercent: number } };
  };
  /** 横に並べて比べるカード(kind=compare)。カードの数は話の内容で決め、この範囲に等しい幅で並べる。 */
  compare?: {
    row: { yPercent: number; heightPercent: number; leftPercent: number; rightPercent: number; gapPercent: number };
    /**
     * 箱を縦に積む手本(看護師の「一般用語」「医療用語」の2つの白い箱。2026-12-16)。あれば row の代わりに、手本で測ったこの箱を上から順にそのまま使う。
     * 名前(札)は箱の左上の外、中身の文字は箱の真ん中に出す。
     */
    boxes?: TemplateBox[];
    /** 手本の札の言葉(上の箱から順。例「一般用語」「医療用語」)。札の役目をAIに伝えるためだけに使い、動画には持ち込まない。 */
    tagWords?: string[];
    /** 手本の最後の場面(締め)には、縦に積んだ箱・札・番号が出ていない。最後の話題が終わったら箱と札を消す(番号は締めまで残す)。 */
    leaveBeforeEnd?: boolean;
    /** 手本は、箱を出している間はふつうの字幕を出さない(言葉は箱の中だけ)。箱が消えた後は字幕を出す。 */
    hideCaptions?: boolean;
    shape: TemplateShape;
    /** カードの中身: image=比べる物の絵(名前の上)、text=話題ごとの中身の文字、none=名前だけ。 */
    content: "image" | "text" | "none";
    /** 比べる物の名前(カードの下の方。カードの下端からこの%だけ上に、文字の中心を置く)。 */
    name: {
      fontSizePx: number;
      look: TemplateTextLook;
      fromBottomPercent: number;
      /** 名前を箱の外(札)に出す手本だけ: 名前の文字の真ん中の、箱の左上の角からのずれ(%)。 */
      at?: { dxPercent: number; dyPercent: number };
    };
    /** カードごとに色が違う時(左は赤・右は青など): 中の色と透けない度合い、名前の字の色。足りないカードは先頭から繰り返す。 */
    cards?: { fill?: { color: string; opacity: number }; nameColor?: string; /** 名前の後ろの札の色(看護師の手本の赤と青)。 */ nameBand?: string; /** このカードだけの名前の字の大きさの倍率(手本でカードごとに少し違う時。再現テストで測る)。 */ nameScale?: number; /** このカードだけの辺のずれ(%。手本でカードごとに上の辺の高さなどが違う時。再現テストで測る)。 */ edges?: { top?: number; bottom?: number; left?: number; right?: number } }[];
    /** 話題ごとの中身の文字(content=text の時)。 */
    contentText?: { fontSizePx: number; look: TemplateTextLook };
    /** 今の話題の見出し(カードの上。話題ごとに入れ替わる)。 */
    topic?: {
      xPercent: number;
      yPercent: number;
      fontSizePx: number;
      look: TemplateTextLook;
      /**
       * 見出しを話題の名前ではなく番号で出す手本だけ: 番号の書き方({n}=何番目、{total}=全部の数。看護師の手本は「{n}/{total}問」)。
       * 文字の位置は左端(xPercent は左端)。
       */
      format?: string;
    };
    /** 選ばれた方のカードの絵に重ねる丸(話題ごとに、どちらが良いか言い切った時だけ、その字幕の間だけ出す)。 */
    /**
     * 選ばれた方の丸。diameterRatio(丸の直径がカードの幅の何倍か)・centerFromTopRatio(丸の中心がカードの上から高さの何割の所か)は、
     * 手本の画面から測った時だけ。無ければ、絵の所に収まる大きさ・絵の真ん中。
     */
    marker?: {
      color: string;
      strokeWidthPx: number;
      diameterRatio?: number;
      centerFromTopRatio?: number;
      /**
       * 縦に積んだ箱の手本だけ: 丸を重ねる箱(0から。看護師の手本の、下の箱の答えに重ねる赤い丸)。
       * この箱の言葉が出てから delaySeconds 後に出し、次の問題まで残す(AIに選ばせない)。
       */
      boxIndex?: number;
      delaySeconds?: number;
    };
  };
  /**
   * 手本から測った時だけ: 写真を出す入れ物(有名人の手本の、芸能人の写真の場所)。
   * 用意した写真がある時だけ出し、無い時は何も出さない(2026-12-16 内藤さん「用意した写真があれば使って、なければこっち側でなんとかする」)。
   */
  photo?: { xPercent: number; yPercent: number; widthPercent: number; heightPercent: number };
  /** 最後の一言(予約への案内など)。文言は動画ごとにAIが決める。 */
  cta?: {
    xPercent: number;
    yPercent: number;
    fontSizePx: number;
    look: TemplateTextLook;
    seconds: number;
    maxWidthPercent: number;
    /** 行ごとの字の大きさの倍率(手本で、行によって大きさが少し違う時。再現テストで測る)。 */
    lineScales?: number[];
  };
  /** 手本から測った時だけ: 締めの段(手本の終わりに、ふつうの字幕の後に続く見た目の違う字幕を、出た順に。最後の段に動画ごとの最後の一言を入れる)。 */
  ctaStages?: { text: string; look: TemplateTextLook; yPercent: number; seconds: number; fontSizePx?: number }[];
  /** 手本から測った時だけ: 手本から切り出した効果音(id は「exact:<置き場所>」、label は音の感じ)。 */
  sounds?: { id: string; label: string }[];
  /** 手本から測った時だけ: 手本で、画面が切り替わらずに続いたいちばん長い秒数(画面から測定)。これより長く続く所に寄りを入れる。 */
  longestShotSeconds?: number;
  /** 手本から測った時だけ: 手本の、10秒あたりの画面の切り替わりの回数(画面から測定)。 */
  changesPerTenSeconds?: number;
  /** 手本から測った時だけ: 生成で、寄り以外(字幕・強調の出入り)で切り替わりと数えられる、10秒あたりの回数(生成を測った値)。 */
  otherChangesPerTenSeconds?: number;
  /** 手本から測った時だけ: 締めに入る時に鳴らす、手本から切り出した効果音の id。 */
  closingSound?: string;
  /** 手本で、見出し・次の項目・写真が出るたびに毎回同じに鳴らしていた効果音の id(手本から切り出した物)。 */
  structureSound?: string;
  /** 手本の、10秒あたりの効果音の数(画面が変わった時に鳴った音だけ)。工程11で、強調に鳴らす音の数をこれに合わせる。 */
  sfxPerTenSeconds?: number;
  /** 手本から測った時だけ: 手本の字幕(締めの段より前)のうち、ふつうの字幕と違う見た目にしていた割合(0〜1)。工程10で強調する数をこれに合わせる。 */
  emphasisShare?: number;
  /** 手本から測った時だけ: 手本から測った寄りの倍率(手本では、寄るのは強調の字幕の時だけだった)。 */
  zoomScale?: number;
  /** 手本から測った時だけ: 手本から取り出したBGM(置き場所と、声に対する音量)。 */
  bgm?: { src: string; volume: number };
  /** 手本から測った時だけ: 型を測る前に把握した手本の音声(2026-12-22 MASAKIさん。話の内容・ランキングの発表の順・挙げた項目)。 */
  speech?: SpeechGrasp;
};

const round2 = (value: number) => Math.round(value * 100) / 100;
const VIDEO_WIDTH = 1080;
const VIDEO_HEIGHT = 1920;
/** 行の間隔(文字の大きさに対する倍)。 */
const LINE_HEIGHT = 1.25;
/** 型どおりに置いた物の目印(入れ直す時に、前に入れた物を見分けて外すため)。 */
export const TEMPLATE_FILL_TAG = "template-fill";

/** 文字の幅(em)。帯がある時は左右の余白0.8文字、縁取りだけの時は0.3文字を足す。 */
const widthEm = (text: string, look: TemplateTextLook) => estimateTextWidthPx(text, 1) + (look.bandColor ? 0.8 : 0.3);

/** 幅に収まる文字の大きさ(px)。大きくても base まで。 */
export const fitFontSize = (texts: { text: string; look: TemplateTextLook }[], base: number, maxWidthPercent: number, min = 28) => {
  const maxWidthPx = (maxWidthPercent / 100) * VIDEO_WIDTH;
  const longest = Math.max(1, ...texts.map(({ text, look }) => widthEm(text, look)));
  return Math.max(min, Math.min(base, Math.floor(maxWidthPx / longest)));
};

/**
 * 手本の白い字・白い縁を、灰色がかった色に測ってしまった物を白に戻す(2026-12-10 MASAKIさん「サブタイトルがくすんで見える」)。
 * 日韓の手本(576×1024の画質の低い動画)のタイトルは、白い字を #CFDAE3・#E3E3E3、白い外側の線を #CCD2D7 と測っていた。
 * 赤・緑・青のどれも190以上で、一番明るい色と一番暗い色の差が40以下の色だけを白にする(銀の「2位」#9E9EA0 などは変えない)。
 */
export const whitenMeasured = (hex: string): string => {
  const m = /^#([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})$/i.exec(hex);
  if (!m) return hex;
  const rgb = m.slice(1).map((v) => parseInt(v, 16));
  return Math.min(...rgb) >= 190 && Math.max(...rgb) - Math.min(...rgb) <= 40 ? "#FFFFFF" : hex;
};

/** タイトルの1行の見た目の、字・縁・外側の線・言葉ごとの色を whitenMeasured で直す。 */
const whitenLook = <T extends TemplateTextLook>(look: T): T => ({
  ...look,
  color: whitenMeasured(look.color),
  ...(look.strokeColor ? { strokeColor: whitenMeasured(look.strokeColor) } : {}),
  ...(look.outerStroke ? { outerStroke: { ...look.outerStroke, color: whitenMeasured(look.outerStroke.color) } } : {}),
  ...(look.parts ? { parts: look.parts.map((part) => ({ ...part, color: whitenMeasured(part.color), ...(part.strokeColor ? { strokeColor: whitenMeasured(part.strokeColor) } : {}) })) } : {}),
});

export const textOverlay = (
  text: string,
  look: TemplateTextLook,
  at: { xPercent: number; yPercent: number; fontSizePx: number }
): TextOverlay => ({
  text,
  startOffsetSeconds: 0,
  xPercent: round2(at.xPercent),
  yPercent: round2(at.yPercent),
  fontSizePx: Math.round(Math.min(220, Math.max(20, at.fontSizePx))),
  color: look.color,
  ...(look.strokeColor ? { strokeColor: look.strokeColor } : {}),
  ...(look.strokeColor ? { strokeWidthPx: look.strokeWidthPx ?? Math.max(3, Math.round(at.fontSizePx * 0.08)) } : {}),
  ...(look.bandColor ? { backgroundColor: look.bandColor } : {}),
  ...(look.glowColor ? { glowColor: look.glowColor } : {}),
  ...(look.outerStroke ? { outerStroke: look.outerStroke } : {}),
  ...(look.gradient ? { fillGradient: look.gradient } : {}),
  ...(look.fontFamily ? { fontFamily: look.fontFamily } : {}),
  ...(look.fontWeight ? { fontWeight: look.fontWeight } : {}),
  rotationDeg: 0,
  animation: "fade",
  textAlign: "center",
});

const shapeOf = (box: TemplateBox, shape: TemplateShape, extra: Partial<ShapeOverlay> = {}): ShapeOverlay => ({
  kind: "rect",
  startOffsetSeconds: 0,
  xPercent: round2(box.xPercent),
  yPercent: round2(box.yPercent),
  widthPercent: round2(box.widthPercent),
  heightPercent: round2(box.heightPercent),
  ...(shape.borderColor && shape.borderWidthPx > 0 ? { borderColor: shape.borderColor } : {}),
  borderWidthPx: shape.borderWidthPx,
  ...(shape.fillColor ? { fillColor: shape.fillColor } : {}),
  fillOpacity: shape.fillOpacity,
  cornerRadiusPx: shape.cornerRadiusPx,
  animation: "fade",
  ...extra,
});

const imageOf = (src: string, box: TemplateBox, extra: Partial<ImageOverlay> = {}): ImageOverlay => ({
  src,
  startOffsetSeconds: 0,
  xPercent: round2(box.xPercent),
  yPercent: round2(box.yPercent),
  widthPercent: round2(Math.max(5, box.widthPercent)),
  heightPercent: round2(Math.max(2, box.heightPercent)),
  rotationDeg: 0,
  cornerRadiusPx: 0,
  animation: "pop",
  fit: "contain",
  ...extra,
});

/** タイトルの「{1:日本}vs{2:韓国}」の印。番号は、その行の parts の何番目の見た目か(1から)。 */
const TITLE_MARK = /\{(\d+):([^{}]*)\}/g;

/** 印を外したタイトルの文字。 */
export const plainTitle = (title: string): string => title.replace(TITLE_MARK, "$2");

/** タイトルの1行を、印のある言葉と無い言葉に分ける(part は parts の番号。0始まり。印が無ければ null)。 */
export const titleSegments = (line: string): { text: string; part: number | null }[] => {
  const out: { text: string; part: number | null }[] = [];
  let at = 0;
  for (const match of line.matchAll(TITLE_MARK)) {
    if (match.index! > at) out.push({ text: line.slice(at, match.index), part: null });
    if (match[2]) out.push({ text: match[2], part: Number(match[1]) - 1 });
    at = match.index! + match[0].length;
  }
  if (at < line.length) out.push({ text: line.slice(at), part: null });
  return out;
};

/** 文字の高さ(%)。 */
export const lineStepPercent = (fontSizePx: number) => ((fontSizePx * LINE_HEIGHT) / VIDEO_HEIGHT) * 100;

/** ランキングの枠の箱(上から順)。 */
export const templateFrameBoxes = (frames: NonNullable<ReferenceTemplate["frames"]>, count: number): TemplateBox[] => {
  const n = Math.max(1, count);
  const height = Math.min(frames.maxHeightPercent, (frames.bottomPercent - frames.topPercent - frames.gapPercent * (n - 1)) / n);
  return Array.from({ length: n }, (_, i) => {
    const top = frames.topPercent + i * (height + frames.gapPercent) + (frames.edges?.[i]?.top ?? 0);
    const bottom = frames.topPercent + i * (height + frames.gapPercent) + height + (frames.edges?.[i]?.bottom ?? 0);
    return { xPercent: frames.xPercent, yPercent: (top + bottom) / 2, widthPercent: frames.widthPercent, heightPercent: bottom - top };
  });
};

/** 枠の番号の文字(枠ごとに決まった言葉があればその言葉。足りない枠は最後の言葉)。 */
export const frameNumberText = (frames: NonNullable<ReferenceTemplate["frames"]>, index: number): string => {
  const texts = frames.number.texts;
  return texts?.length ? texts[Math.min(index, texts.length - 1)] : frames.number.format.replace("{n}", String(index + 1));
};

/** 比べるカードの箱(左から順)。手本の並べ方の範囲に、数に合わせて等しい幅で並べる。 */
export const templateCardBoxes = (compare: NonNullable<ReferenceTemplate["compare"]>, count: number): TemplateBox[] => {
  // 箱を縦に積む手本は、手本で測った箱をそのまま(数は手本どおり)
  if (compare.boxes?.length) return compare.boxes.map((box) => ({ ...box }));
  const n = Math.max(2, Math.min(4, count));
  const { row } = compare;
  const width = (row.rightPercent - row.leftPercent - row.gapPercent * (n - 1)) / n;
  return Array.from({ length: n }, (_, i) => {
    const e = compare.cards?.length ? compare.cards[i % compare.cards.length]?.edges : undefined;
    const left = row.leftPercent + i * (width + row.gapPercent) + (e?.left ?? 0);
    const right = row.leftPercent + i * (width + row.gapPercent) + width + (e?.right ?? 0);
    const top = row.yPercent - row.heightPercent / 2 + (e?.top ?? 0);
    const bottom = row.yPercent + row.heightPercent / 2 + (e?.bottom ?? 0);
    return { xPercent: (left + right) / 2, yPercent: (top + bottom) / 2, widthPercent: right - left, heightPercent: bottom - top };
  });
};

/** カードの中で、名前の文字の中心の高さ(%)と、その上の絵を入れる所。 */
const cardInside = (compare: NonNullable<ReferenceTemplate["compare"]>, card: TemplateBox, nameSize: number) => {
  const top = card.yPercent - card.heightPercent / 2;
  // 名前が箱の外の札の手本: 中身は箱の真ん中
  if (compare.name.at)
    return {
      nameY: top + compare.name.at.dyPercent,
      image: { xPercent: card.xPercent, yPercent: card.yPercent, widthPercent: card.widthPercent * 0.86, heightPercent: card.heightPercent * 0.8 },
    };
  const nameY = card.yPercent + card.heightPercent / 2 - compare.name.fromBottomPercent;
  const nameHalf = ((nameSize * 0.7) / VIDEO_HEIGHT) * 100;
  // 名前がカードの上の方にある手本(マウスピースの「向いている」「向いていない」)では、絵は名前の下に入れる
  const nameOnTop = nameY < card.yPercent - card.heightPercent * 0.1;
  const imageTop = nameOnTop ? nameY + nameHalf + card.heightPercent * 0.06 : top + card.heightPercent * 0.06;
  const imageBottom = nameOnTop ? card.yPercent + card.heightPercent / 2 - card.heightPercent * 0.06 : nameY - nameHalf - card.heightPercent * 0.03;
  const image: TemplateBox = {
    xPercent: card.xPercent,
    yPercent: (imageTop + imageBottom) / 2,
    widthPercent: card.widthPercent * 0.86,
    heightPercent: Math.max(2, imageBottom - imageTop),
  };
  return { nameY, image };
};

/**
 * 話題ごとの絵を、その話題が入る方のカードにためていく手本か(マウスピースの「向いている/向いていない」。2026-12-13)。
 * 名前がカードの上の方にあり、その下が広く空いていて、カードの上に今の話題の見出しがある形。
 */
export const pilesPictures = (compare: ReferenceTemplate["compare"]): boolean =>
  !!compare && compare.content === "image" && !!compare.topic && compare.name.fromBottomPercent > compare.row.heightPercent * 0.6;

/**
 * 絵をためていく手本の、カード index(0から)の名前。AIが1つ目に話題の方を答えて「すぐ受診」のカードが「高熱・意識」になったことがあるので、
 * タイトルの行が分け先の名前を並べた形(「すぐ受診・早めに受診」)で、AIの1つ目がそれと違う時は、タイトルの言葉を名前にする(2026-12-13)。
 * fill は名前として使った答え(タイトルから取った時は無し。その時は、答えは全部が中身)。
 */
export const pileCardName = (fills: FrameFill[], index: number, title: string, count: number): { label: string; fill?: FrameFill } | null => {
  const own = fills.filter((fill) => fill.frame === index + 1);
  const named = title
    .split("\n")
    .map((line) => plainTitle(line).split(/[・･/／]|vs\.?/i).map((part) => part.trim()).filter(Boolean))
    .find((parts) => parts.length === count && count >= 2);
  if (!named) return own[0] ? { label: own[0].label, fill: own[0] } : null;
  const match = own.find((fill) => named[index].includes(fill.label) || fill.label.includes(named[index]));
  return match ? { label: match.label, fill: match } : { label: named[index] };
};

/** カードにためていく小さな絵の置き場所(左上から2列ずつ。手本と同じく、絵の幅はカードの36%の正方形)。 */
export const pileTiles = (area: TemplateBox, card: TemplateBox, count: number): TemplateBox[] => {
  const columns = 2;
  const rows = Math.max(3, Math.ceil(count / columns));
  const top = area.yPercent - area.heightPercent / 2;
  const pitchY = area.heightPercent / rows;
  const heightOf = (widthPercent: number) => (widthPercent * VIDEO_WIDTH) / VIDEO_HEIGHT;
  const width = Math.min(card.widthPercent * 0.36, (pitchY * 0.92 * VIDEO_HEIGHT) / VIDEO_WIDTH);
  return Array.from({ length: count }, (_, i) => ({
    xPercent: card.xPercent + ((i % columns) - 0.5) * card.widthPercent * 0.4,
    yPercent: top + pitchY * (Math.floor(i / columns) + 0.5),
    widthPercent: width,
    heightPercent: heightOf(width),
  }));
};

/** その動画で使う出し方(工程8で、話の内容が手本と合わなかった時は none にしてある)。 */
export const effectiveKind = (state: Pick<StepState, "templateKind">, template: ReferenceTemplate): ReferenceTemplate["kind"] =>
  state.templateKind ?? template.kind;

/**
 * 2026-12-22 MASAKIさん「ランキング形式の場合、上のサブタイトルと、ランキングの枠の間の位置を先に固定してから、ランキングの枠の数を調整する」。
 * 1. サブタイトル(と帯)を、描く時と同じ決まり(画面の内側の線。guide.ts)で先に置く
 * 2. 枠の上端 = 置いたサブタイトルの下端 + 手本のすき間(手本の枠の上端 − 手本のサブタイトルの下端)
 * 3. 枠を並べる範囲の下端は手本のまま(線より下なら線まで)。枠の数は話の項目の数で、残った高さに入る大きさにする
 * 枠の列が横に線からはみ出す時は、縮めずに線の中へずらす。
 * (前は枠とサブタイトルを、描く直前にそれぞれ線へ寄せていて、12/21 のNG習慣では帯が2.4%下がり、枠とのすき間が手本の1.7%から0%近くになった)
 */
export const framesBelowSubtitle = (
  template: ReferenceTemplate,
  frames: NonNullable<ReferenceTemplate["frames"]>,
  subtitle: { overlays: TextOverlay[]; shapes: ShapeOverlay[] }
): { frames: NonNullable<ReferenceTemplate["frames"]>; overlays: TextOverlay[]; shapes: ShapeOverlay[] } => {
  const title = template.title;
  const fitted = fitIntoGuide({ globalOverlays: subtitle.overlays, globalShapes: subtitle.shapes, clips: [] });
  const overlays = fitted.globalOverlays ?? [];
  const shapes = fitted.globalShapes ?? [];
  // サブタイトル(ずっと出ている物)の下端。帯があれば帯の下端、無ければ字の下端。冒頭だけ真ん中に出す大きい字(長さのある物)は数えない
  const band = title.band ? shapes.find((shape) => shape.decorative) : undefined;
  const textBottom = (list: TextOverlay[]) =>
    Math.max(0, ...list.filter((text) => text.durationInSeconds === undefined && text.text.trim()).map((text) => estimateOverlayBox(text).bottom));
  const placedBottom = band ? band.yPercent + band.heightPercent / 2 : textBottom(overlays);
  const referenceBottom = title.band
    ? title.band.topPercent + title.band.heightPercent
    : title.yPercent + (title.lineCount * lineStepPercent(title.fontSizePx)) / 2;
  const gap = frames.topPercent - referenceBottom;
  const topPercent = round2(placedBottom + gap);
  const bottomPercent = round2(Math.max(topPercent + 5, Math.min(frames.bottomPercent, GUIDE_BOX.bottom - 0.5)));
  const left = frames.xPercent - frames.widthPercent / 2;
  const right = frames.xPercent + frames.widthPercent / 2;
  const dx = left < GUIDE_BOX.left + 0.5 ? GUIDE_BOX.left + 0.5 - left : right > GUIDE_BOX.right - 0.5 ? GUIDE_BOX.right - 0.5 - right : 0;
  const xPercent = frames.widthPercent <= GUIDE_BOX.right - GUIDE_BOX.left - 1 ? round2(frames.xPercent + dx) : frames.xPercent;
  return { frames: { ...frames, topPercent, bottomPercent, xPercent }, overlays, shapes };
};

/**
 * 8. 型どおりに、タイトル(と帯)・ランキングの枠と番号・比べるカードを置く。
 * 文言(タイトル)と数(枠・カードの数)だけが動画ごとに変わる。
 */
export const buildTemplateObjects = (params: {
  template: ReferenceTemplate;
  title: string;
  frameCount: number;
  /** 話の内容に合わせた出し方(手本と違う時は none)。省略時は手本どおり。 */
  kind?: ReferenceTemplate["kind"];
  /**
   * 生成の時だけ true: 画面の内側の線(guide.ts)に入れた後のサブタイトルの位置を先に決め、ランキングの枠をその下に並べる
   * (2026-12-22 MASAKIさん)。再現テスト(手本と同じかを見る)では線に寄せないので、省く。
   */
  guide?: boolean;
}): { globalOverlays: TextOverlay[]; globalShapes: ShapeOverlay[] } => {
  const { template } = params;
  const kind = params.kind ?? template.kind;
  const title = template.title;
  const written = params.title.split("\n").map((line) => line.trim()).filter((line) => plainTitle(line).trim());
  // 手本のタイトルが帯の上の1行なら、2行に分かれた文言も、字が手本の8割より小さくならない限り1行にする
  // (看護師の手本で、2行のタイトルが1行ぶんの赤い帯からはみ出した。2026-12-13)
  const joined = written.join("");
  const oneLine = title.band && title.lines.length === 1 && written.length > 1 && fitFontSize([{ text: plainTitle(joined), look: title.lines[0] }], title.fontSizePx, 92) >= title.fontSizePx * 0.8;
  const marked = oneLine ? [joined] : written;
  const lookOf = (index: number) => whitenLook(title.lines[Math.min(index, title.lines.length - 1)]);
  const items = marked.map((line, index) => ({ text: plainTitle(line), look: lookOf(index) }));
  // 言葉ごとに色を変える行(手本の行に色を変える言葉があり、AIが印を付けた時だけ)
  const partsOf = (index: number): TextOverlay["parts"] => {
    const look = lookOf(index);
    const segments = titleSegments(marked[index]);
    if (!look.parts?.length || !segments.some((segment) => segment.part !== null)) return undefined;
    return segments.map((segment) => {
      const part = segment.part !== null ? look.parts![Math.min(segment.part, look.parts!.length - 1)] : null;
      const strokeColor = part ? (part.strokeColor ?? look.strokeColor) : look.strokeColor;
      return { text: segment.text, color: part ? part.color : look.color, ...(strokeColor ? { strokeColor } : {}) };
    });
  };
  // 行ごとの字の大きさの倍(手本で行ごとに大きさが違う時)。いちばん幅を取る行が、手本の幅に収まる大きさにする
  const scaleOf = (look: TemplateTextLook) => look.sizeScale ?? 1;
  const fitWithScale = (base: number, maxWidthPercent: number) => {
    const maxWidthPx = (maxWidthPercent / 100) * VIDEO_WIDTH;
    const longest = Math.max(1, ...items.map(({ text, look }) => widthEm(text, look) * scaleOf(look)));
    return Math.max(20, Math.min(base, Math.floor(maxWidthPx / longest)));
  };
  // 幅は、手本の幅(手本の文字の長さで決まった幅)より、画面に収まる所まで(手本の1.35倍まで)広げてよい。
  // 手本の幅に縮めると、文字が手本より多い時に字が手本の約3/4まで小さくなった(日韓の手本で、手本の字の大きさは同じなのに)
  const room = title.align === "left" ? 100 - title.xPercent - 3 : 2 * Math.min(title.xPercent, 100 - title.xPercent) - 4;
  const widthLimit = Math.max(title.maxWidthPercent, Math.min(room, title.maxWidthPercent * 1.35));
  const fontSizePx = items.some(({ look }) => scaleOf(look) !== 1) ? fitWithScale(title.fontSizePx, widthLimit) : fitFontSize(items, title.fontSizePx, widthLimit);
  // 行の縦の中心: 行の高さを足していき、全体の真ん中を title.yPercent にする(大きさが同じ行なら、今までと同じ位置)
  const centersOf = (base: number, centerY: number) => {
    const heights = items.map(({ look }) => lineStepPercent(base * scaleOf(look)));
    const total = heights.reduce((sum, h) => sum + h, 0);
    let top = centerY - total / 2;
    return heights.map((h) => {
      const center = top + h / 2;
      top += h;
      return center;
    });
  };
  const centers = centersOf(fontSizePx, title.yPercent);
  const shapes: ShapeOverlay[] = [];
  const overlays: TextOverlay[] = [];
  // 手本にタイトルの後ろの帯があれば描く(2026-12-10 内藤さん: 正解動画と食い違っても手本が優先)
  if (title.band && DRAW_TITLE_BAND) {
    // 手本より行が多い時は、増えた行の分だけ帯を上下に広げる(真ん中は同じ所)
    const extraLines = title.columns?.length ? 0 : Math.max(0, items.length - title.lines.length);
    const grow = extraLines * lineStepPercent(fontSizePx);
    // 帯より文字が広い時は、手本の帯と文字の幅の差と同じだけ余白を取って帯を広げる(画面の幅まで)
    // (12/17 見比べ: このワードで、手本より2文字多いタイトルが白い帯の左右からはみ出した)
    // 描いた字の幅は見積もり(1字1文字分)の約0.9倍(このワードの生成: 15字・63pxで画面の78.5%)。少し広めに0.92を掛ける
    const textWidth = Math.max(0, ...items.map(({ text, look }) => (estimateTextWidthPx(text, fontSizePx * scaleOf(look)) * 0.92 * 100) / VIDEO_WIDTH));
    const measuredBand = title.band.widthPercent ?? 100;
    const bandMargin = Math.max(5, measuredBand - title.maxWidthPercent);
    const bandWidth = measuredBand >= 100 ? 100 : round2(Math.min(100, Math.max(measuredBand, textWidth + bandMargin)));
    shapes.push(
      shapeOf(
        {
          xPercent: title.band.xPercent ?? 50,
          yPercent: title.band.topPercent + title.band.heightPercent / 2,
          widthPercent: bandWidth,
          heightPercent: title.band.heightPercent + grow,
        },
        // 手本から測った透けない度合い(測っていない型は今まで通り透けない帯)
        { fillColor: title.band.color, fillOpacity: title.band.opacity ?? 1, borderWidthPx: 0, cornerRadiusPx: 0 },
        { decorative: true, animation: "none" }
      )
    );
  }
  // 縦書きのタイトルは、1行を1列として手本の列の所に置く(手本でタイトルが途中で消えていれば、同じ秒で消す)
  if (title.columns?.length) {
    items.forEach(({ text, look }, index) => {
      const column = title.columns![Math.min(index, title.columns!.length - 1)];
      const chars = [...text].length;
      const size = Math.max(40, Math.min(column.fontSizePx, Math.floor(((90 - column.topPercent) / 100) * VIDEO_HEIGHT / Math.max(1, chars))));
      overlays.push({
        ...textOverlay(text, look, { xPercent: column.xPercent, yPercent: column.topPercent + ((chars * size) / VIDEO_HEIGHT) * 50, fontSizePx: size }),
        vertical: true,
        ...(title.seconds ? { durationInSeconds: title.seconds } : {}),
      });
    });
  }
  const intro = title.intro;
  const introFont = intro ? (items.some(({ look }) => scaleOf(look) !== 1) ? fitWithScale(intro.fontSizePx, 92) : fitFontSize(items, intro.fontSizePx, 92)) : 0;
  const introCenters = intro ? centersOf(introFont, intro.yPercent) : [];
  (title.columns?.length ? [] : items).forEach(({ text, look }, index) => {
    const lineFont = Math.round(fontSizePx * scaleOf(look));
    const width = (widthEm(text, look) * lineFont * 100) / VIDEO_WIDTH;
    const shift = title.lineShift?.[index] ?? { xPercent: 0, yPercent: 0 };
    // 字が手本より小さく収まった時は、行のずれも同じ割合で小さくする
    const shiftScale = Math.min(1, fontSizePx / Math.max(1, title.fontSizePx));
    const xPercent = (title.align === "center" ? title.xPercent : title.xPercent + width / 2) + shift.xPercent * shiftScale;
    const yPercent = centers[index] + shift.yPercent * shiftScale;
    const parts = partsOf(index);
    const placed = { ...textOverlay(text, look, { xPercent, yPercent, fontSizePx: lineFont }), ...(parts ? { parts } : {}) };
    if (!intro) {
      overlays.push(placed);
      return;
    }
    // 冒頭は真ん中に大きく出し、その後いつもの位置へ縮みながら動く
    const introY = introCenters[index] + shift.yPercent * (introFont / Math.max(1, title.fontSizePx)) + (intro.lineDy?.[index] ?? 0);
    const introLineFont = Math.round(introFont * scaleOf(look) * (intro.lineScales?.[index] ?? 1));
    // 縁の太さは、いつもの所の小さい字で測った物。大きく出す間は、字と同じ倍率で太くする(細いままで、黒い字が暗い服に溶けた。2026-12-13)
    const grow = Math.max(1, introLineFont / Math.max(1, lineFont)) * (intro.strokeScales?.[index] ?? 1);
    const introLook: TemplateTextLook = {
      ...look,
      ...(look.strokeWidthPx ? { strokeWidthPx: Math.round(look.strokeWidthPx * grow * 10) / 10 } : {}),
      ...(look.outerStroke ? { outerStroke: { ...look.outerStroke, widthPx: Math.min(30, Math.round(look.outerStroke.widthPx * grow * 10) / 10) } } : {}),
    };
    overlays.push({
      ...textOverlay(text, introLook, { xPercent: intro.xPercent, yPercent: introY, fontSizePx: introLineFont }),
      ...(parts ? { parts } : {}),
      durationInSeconds: intro.seconds,
      animation: "pop",
    });
    overlays.push({
      ...placed,
      startOffsetSeconds: intro.seconds,
      moveFrom: { xPercent: round2(intro.xPercent), yPercent: round2(introY), fontSizePx: introLineFont },
    });
  });

  if (kind === "ranking" && template.frames) {
    const count = Math.min(10, Math.max(2, params.frameCount >= 2 ? params.frameCount : template.frames.defaultCount));
    let frames = template.frames;
    if (params.guide && !title.columns?.length) {
      const placed = framesBelowSubtitle(template, template.frames, { overlays, shapes });
      frames = placed.frames;
      overlays.splice(0, overlays.length, ...placed.overlays);
      shapes.splice(0, shapes.length, ...placed.shapes);
    }
    const boxes = templateFrameBoxes(frames, count);
    boxes.forEach((box, index) => {
      shapes.push(shapeOf(box, frames.shape));
      if (frames.number.hidden) return;
      const label = frameNumberText(frames, index);
      const look = frames.number.looks[Math.min(index, frames.number.looks.length - 1)];
      const size = Math.round(
        (frames.number.measuredSize ? frames.number.fontSizePx : Math.min(frames.number.fontSizePx, Math.round((box.heightPercent / 100) * VIDEO_HEIGHT * 0.4))) *
          (frames.number.scales?.[index] ?? 1)
      );
      if (frames.number.position === "center") {
        // 枠の真ん中(幅に収まるよう縮める)
        const fitted = Math.min(size, fitFontSize([{ text: label, look }], size, box.widthPercent - 4, 16));
        overlays.push(textOverlay(label, look, { xPercent: box.xPercent + (frames.number.dxPercent ?? 0), yPercent: box.yPercent + (frames.number.dyPercent ?? 0) + (frames.number.dys?.[index] ?? 0), fontSizePx: fitted }));
        return;
      }
      const width = (widthEm(label, look) * size * 100) / VIDEO_WIDTH;
      const left = box.xPercent - box.widthPercent / 2;
      const bottom = box.yPercent + box.heightPercent / 2;
      overlays.push(
        textOverlay(label, look, {
          xPercent: left + 1.5 + width / 2 + (frames.number.dxPercent ?? 0),
          yPercent: bottom - ((size * 0.65) / VIDEO_HEIGHT) * 100 - 0.4 + (frames.number.dyPercent ?? 0) + (frames.number.dys?.[index] ?? 0),
          fontSizePx: size,
        })
      );
    });
  }
  if (kind === "compare" && template.compare) {
    const compare = template.compare;
    templateCardBoxes(compare, params.frameCount).forEach((card, index) => {
      const own = compare.cards?.length ? compare.cards[index % compare.cards.length].fill : undefined;
      shapes.push(shapeOf(card, own ? { ...compare.shape, fillColor: own.color, fillOpacity: own.opacity } : compare.shape));
    });
  }
  return { globalOverlays: overlays, globalShapes: shapes };
};

/**
 * 話題の見出しの文字。番号の書き方(format)がある時は番号にする。ただし AI や再現テストが、すでに番号の形(「3/8問」)で
 * 渡した時はそのまま(再現テストは手本と同じ番号で描くため)。
 */
export const topicLabel = (format: string | undefined, label: string, index: number, total: number): string =>
  !format || /^\s*\d+\s*[\/／]\s*\d+/.test(label) ? label : format.replace("{n}", String(index + 1)).replace("{total}", String(total));

/** 文字の幅(画面の幅に対する%。目安)。 */
const estimateTextWidthPercent = (text: string, fontSizePx: number): number => (estimateTextWidthPx(text, fontSizePx) / VIDEO_WIDTH) * 100;

/** 型の字幕の置き方(工程7)。 */
export const templateCaption = (template: ReferenceTemplate): { yPercent: number; fontSize: CaptionFontSize; layout: CaptionLayout } => ({
  yPercent: template.caption.topPercent,
  fontSize: template.caption.fontSize,
  layout: {
    xPercent: template.caption.xPercent,
    maxWidthPercent: template.caption.maxWidthPercent,
    textColor: template.caption.textColor,
    ...(template.caption.bottomPercent !== undefined ? { bottomPercent: template.caption.bottomPercent } : {}),
    // 2026-12-13: 字幕のすぐ上に見出し・すぐ下にカードがある手本(マウスピース)では、1行でも2行でも縦の真ん中が同じ所。
    // 下の端を固定すると、2行の字幕の1行目が見出しの後ろに隠れた
    ...(template.caption.bottomPercent !== undefined && template.compare?.topic && template.compare.topic.yPercent < template.caption.topPercent
      ? { centerPercent: round2((template.caption.topPercent + template.caption.bottomPercent) / 2) }
      : {}),
    // 手本から測った縁の太さ・影(測った型にだけある)
    ...(template.caption.strokeScale ? { strokeScale: template.caption.strokeScale } : {}),
    ...(template.caption.textShadow ? { textShadow: template.caption.textShadow } : {}),
    ...(template.caption.sizeScale ? { sizeScale: template.caption.sizeScale } : {}),
    ...(template.caption.box && template.caption.style === "pill" ? { boxWidthPercent: template.caption.box.widthPercent, boxHeightPercent: template.caption.box.heightPercent, boxRadiusPx: template.caption.box.radiusPx } : {}),
  },
});

/** 白・黒・灰色か(色の付いていない字)。 */
export const isColorless = (hex: string): boolean => {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  return Math.max(...rgb) - Math.min(...rgb) <= 40;
};

/**
 * 通常テロップの見た目(字の色・縁か板の色・描き方)。2026-12-13: 手本が優先。
 * - 手本の字に色が付いていれば、今まで通り、決めた5色のうち近い色の字と白い縁(toPalette)
 * - 手本の字が白・黒・灰色なら、5色に寄せず(白い字がピンクになっていた)、手本の字と縁の色のまま
 * - 手本の字幕が板の上の字なら、板ごと手本どおり
 */
export const plainCaptionLook = (
  caption: ReferenceTemplate["caption"],
  toPalette: (hex: string) => string
): { style: "outline" | "pill"; textColor: string; accentColor: string } => {
  if (caption.style === "pill" && caption.box) return { style: "pill", textColor: caption.textColor, accentColor: whitenMeasured(caption.accentColor) };
  if (isColorless(caption.textColor)) return { style: "outline", textColor: whitenMeasured(caption.textColor), accentColor: whitenMeasured(caption.accentColor) };
  return { style: "outline", textColor: toPalette(caption.textColor), accentColor: "#FFFFFF" };
};

/** 完成の動画で、各項目を出し始める時刻(秒)。言い始めのクリップが外されていたら、その後の最初のクリップから。 */
export const fillStartSeconds = (state: StepState): ((fill: Pick<FrameFill, "key" | "sourceSeconds">) => number | undefined) => {
  const starts = new Map<string, number>();
  let t = 0;
  for (const segment of state.segments) {
    starts.set(segment.key, t);
    t += segment.durationInSeconds;
  }
  return (fill) => {
    const direct = starts.get(fill.key);
    if (direct !== undefined) return direct;
    const after = state.segments.find((segment) => segment.startFromSeconds >= fill.sourceSeconds);
    return after ? starts.get(after.key) : undefined;
  };
};

/** from〜until の間で、順位(「1位」)を言う字幕が出る秒(出力の秒)。無ければ undefined。 */
export const rankSaidSeconds = (state: StepState, rankText: string, from: number, until: number): number | undefined => {
  const rank = rankText.replace(/\s/g, "").match(/\d+位/)?.[0];
  if (!rank) return undefined;
  let t = 0;
  for (const segment of state.segments) {
    const at = t;
    t += segment.durationInSeconds;
    if (at < from - 0.01) continue;
    if (at >= until) return undefined;
    const text = (segment.caption ?? "").replace(/\s/g, "").replace(/[０-９]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0));
    if (new RegExp(`(^|[^0-9])${rank}`).test(text)) return at;
  }
  return undefined;
};

/** その字幕(と、カットの切れ目の後に同じ字幕が続くクリップ。出し直しの動きをしない物)を出している長さ(秒)。 */
const captionSeconds = (state: StepState, key: string): number => {
  const index = state.segments.findIndex((segment) => segment.key === key);
  if (index < 0) return 1;
  let total = state.segments[index].durationInSeconds;
  for (
    let i = index + 1;
    i < state.segments.length && state.segments[i].caption === state.segments[index].caption && state.segments[i].captionAnimation === "none";
    i++
  ) {
    total += state.segments[i].durationInSeconds;
  }
  return total;
};

/** 比べるカードで、見出し(今の話題)を入れる番号。カードの番号(1〜)と重ならないよう、大きな番号にする。 */
export const TOPIC_FRAME = 9;

/**
 * 枠・カードの中身が絵の型で、絵を付ける項目の名前(工程6で画像の棚から選ぶ物と、工程10で確かめる物。同じ選び方にする)。
 * 絵をためていく手本では、カードの名前ではなく、後から足す話題に絵を付ける。
 */
export const imageLabelsOf = (params: { template: ReferenceTemplate | null | undefined; kind: ReferenceTemplate["kind"]; frameFills: FrameFill[]; title: string; frameCount: number }): string[] => {
  const { template, kind, frameFills } = params;
  const wantsImages = (kind === "ranking" && template?.frames?.content === "image") || (kind === "compare" && template?.compare?.content === "image");
  if (!wantsImages) return [];
  return [
    ...new Set(
      frameFills
        .filter((fill) => kind === "ranking" || fill.frame !== TOPIC_FRAME)
        .filter((fill, _, all) => {
          const first = all.find((other) => other.frame === fill.frame) === fill;
          return kind === "ranking" || (pilesPictures(template?.compare) ? pileCardName(frameFills, fill.frame - 1, params.title, params.frameCount)?.fill !== fill : first);
        })
        .map((fill) => fill.label)
    ),
  ];
};

/** 動画の長さ(秒)。 */
const totalSeconds = (state: StepState) => state.segments.reduce((sum, segment) => sum + segment.durationInSeconds, 0);

/** 手本でタイトル(と帯)が終わりより前に消えていれば、同じだけ前に消す(再現テストで測った hideBeforeEndSeconds がある時だけ)。 */
const hideTitleBeforeEnd = (state: StepState, template: ReferenceTemplate): StepState => {
  const before = template.title?.hideBeforeEndSeconds;
  if (!before) return state;
  const until = totalSeconds(state) - before;
  if (until < 3) return state;
  const lines = new Set((state.templateTitle ?? "").split("\n").map((line) => plainTitle(line).trim()).filter(Boolean));
  const joined = [...lines].join("");
  const hide = <T extends { startOffsetSeconds?: number; durationInSeconds?: number }>(item: T): T => {
    const start = item.startOffsetSeconds ?? 0;
    // 冒頭だけの大きなタイトルなど、もっと前に消える物はそのまま
    if (until - start < 0.2 || (item.durationInSeconds !== undefined && start + item.durationInSeconds < until && start + item.durationInSeconds < 8)) return item;
    return { ...item, durationInSeconds: round2(until - start) };
  };
  return {
    ...state,
    globalOverlays: state.globalOverlays.map((overlay) => (!overlay.tag && (lines.has(overlay.text) || overlay.text === joined) ? hide(overlay) : overlay)),
    globalShapes: state.globalShapes.map((shape) => (shape.decorative && template.title.band ? hide(shape) : shape)),
  };
};

/** 手本でタイトル(と帯)が途中から出ていれば、同じ秒から出す(再現テストで測った startSeconds がある時だけ)。 */
const delayTitleStart = (state: StepState, template: ReferenceTemplate): StepState => {
  const from = template.title?.startSeconds;
  if (!from || template.title.intro) return state;
  const lines = new Set((state.templateTitle ?? "").split("\n").map((line) => plainTitle(line).trim()).filter(Boolean));
  const joined = [...lines].join("");
  const delay = <T extends { startOffsetSeconds?: number; durationInSeconds?: number }>(item: T): T => {
    const start = item.startOffsetSeconds ?? 0;
    if (start >= from) return item;
    if (item.durationInSeconds === undefined) return { ...item, startOffsetSeconds: from };
    const rest = start + item.durationInSeconds - from;
    // 出始める前に消える物(冒頭だけの物)はそのまま
    return rest < 0.2 ? item : { ...item, startOffsetSeconds: from, durationInSeconds: round2(rest) };
  };
  return {
    ...state,
    globalOverlays: state.globalOverlays.map((overlay) => (!overlay.tag && (lines.has(overlay.text) || overlay.text === joined) ? delay(overlay) : overlay)),
    globalShapes: state.globalShapes.map((shape) => (shape.decorative && template.title.band && (shape.widthPercent ?? 0) >= 90 ? delay(shape) : shape)),
  };
};

/**
 * 2027-01-01 内藤さん「要確認のやつ 酷すぎてやり直し」: ランキングの大きく出す絵(手本は右の端まで)が内側の線からはみ出すと、
 * 書き出しの時に隣の枠の列と一まとまりで縮められ、サブタイトルと枠の間(12/22の決め)が崩れて枠が小さくなった。
 * 絵だけを、枠の列との間と線の間に収まるよう、同じ倍率で縮めて寄せる。名前の文字も絵の下の端に合わせて動かす。
 */
export const popupInGuide = <P extends TemplateBox & { name?: { yPercent: number } }>(popup: P, frame: TemplateBox): P => {
  const box = { left: popup.xPercent - popup.widthPercent / 2, right: popup.xPercent + popup.widthPercent / 2, top: popup.yPercent - popup.heightPercent / 2, bottom: popup.yPercent + popup.heightPercent / 2 };
  const inside = box.left >= GUIDE_BOX.left && box.right <= GUIDE_BOX.right && box.top >= GUIDE_BOX.top && box.bottom <= GUIDE_BOX.bottom;
  if (inside) return popup;
  const frameRight = frame.xPercent + frame.widthPercent / 2;
  const frameLeft = frame.xPercent - frame.widthPercent / 2;
  // 枠の列の右にある絵は、枠との間(手本のすき間。無ければ1%)より左へ行かない。左にある絵は、その逆
  const left = box.left >= frameRight ? Math.max(GUIDE_BOX.left, frameRight + Math.max(1, box.left - frameRight)) : GUIDE_BOX.left;
  const right = box.right <= frameLeft ? Math.min(GUIDE_BOX.right, frameLeft - Math.max(1, frameLeft - box.right)) : GUIDE_BOX.right;
  const scale = Math.min(1, (right - left) / popup.widthPercent, (GUIDE_BOX.bottom - GUIDE_BOX.top) / popup.heightPercent);
  const width = popup.widthPercent * scale;
  const height = popup.heightPercent * scale;
  const clamp = (v: number, lo: number, hi: number) => Math.min(Math.max(v, lo), hi);
  const xPercent = clamp(popup.xPercent, left + width / 2, right - width / 2);
  const yPercent = clamp(popup.yPercent, GUIDE_BOX.top + height / 2, GUIDE_BOX.bottom - height / 2);
  const moved = yPercent + height / 2 - box.bottom;
  return {
    ...popup,
    xPercent: round2(xPercent),
    yPercent: round2(yPercent),
    widthPercent: round2(width),
    heightPercent: round2(height),
    ...(popup.name ? { name: { ...popup.name, yPercent: round2(popup.name.yPercent + moved) } } : {}),
  };
};

/**
 * 10・12・14. 型どおりに、枠・カードへ項目を入れ、丸・最後の一言を置く(前に入れた物は外して入れ直す)。
 * ランキング: 項目を言った時に、手本どおり大きく出してから枠へ入れる(絵が無ければ項目名の文字)。
 * 比べる: カードの下に名前、その上に比べる物の絵(か話題ごとの中身の文字)、カードの上に今の話題の見出し、
 * 選ばれた方の絵に丸(言い切った字幕の間だけ)。
 */
export const placeTemplateFills = (given: StepState, template: ReferenceTemplate, options?: { guide?: boolean }): StepState => {
  const state = delayTitleStart(hideTitleBeforeEnd(given, template), template);
  const base = state.globalOverlays.filter((overlay) => overlay.tag !== TEMPLATE_FILL_TAG && overlay.tag !== CTA_STAGE_TAG);
  const fills = state.frameFills ?? [];
  const kind = effectiveKind(state, template);
  const startOf = fillStartSeconds(state);
  const imageOfLabel = (label: string) => state.fillImageSrcs?.[label];
  const texts: TextOverlay[] = [];
  const images: ImageOverlay[] = [];
  const marks: ShapeOverlay[] = [];
  const tagged = (overlay: TextOverlay, start: number, end?: number): TextOverlay => ({
    ...overlay,
    startOffsetSeconds: round2(start),
    ...(end !== undefined && end - start >= 0.2 ? { durationInSeconds: round2(end - start) } : {}),
    animation: "pop",
    tag: TEMPLATE_FILL_TAG,
  });
  /** 項目を言った時に消す、枠の言葉(文字 → 消す秒)。 */
  const numberUntil = new Map<string, number>();
  const placed = fills
    .map((fill) => ({ fill, start: startOf(fill) }))
    .filter((item): item is { fill: FrameFill; start: number } => item.start !== undefined)
    .sort((a, b) => a.start - b.start);
  const rects = state.globalShapes.filter((shape) => shape.kind === "rect" && !shape.decorative);

  if (kind === "ranking" && template.frames) {
    const frames = template.frames;
    const closingSeconds = template.ctaStages?.length ? template.ctaStages.reduce((sum, stage) => sum + stage.seconds, 0) : template.cta?.seconds ?? 0;
    const lastPopupEnd = totalSeconds(state) - Math.max(1.5, closingSeconds);
    for (const [index, { fill, start }] of placed.entries()) {
      const rect = rects[fill.frame - 1];
      if (!rect) continue;
      const src = frames.content === "image" ? imageOfLabel(fill.label) : undefined;
      // 大きく出す長さは手本から測った秒数。ただし次の項目が出る前に、枠へ入れる(2つ重ならないように)
      // 最後の項目は次が無いので、締めの段に入る前(締めが無ければ終わりの1.5秒前)までに枠へ入れる
      // (ランキングの正解を手本にした時、6位の写真が終わりまで大きく出たままで、6位の枠に入らなかった)
      const nextStart = placed[index + 1]?.start ?? lastPopupEnd;
      // 手本で項目ごとに測った長さがあれば、出た順に同じ番目の長さを使う(手本は項目ごとに1〜18秒と違う)。足りない分は真ん中の値
      const measured = frames.popup?.itemSeconds?.[index] ?? frames.popup?.seconds ?? 0;
      // 項目の途中で順位を言う字幕(「圧倒的に1位」)があれば、その時に枠へ入れる(12/17 見比べ: 1位と言っているのに1位の枠が空だった)。
      // 名前より前に順位を言う話し方(手本の「第5位、…」)は、名前が出る前なので使わない
      const rankSaid = /位/.test(frameNumberText(frames, 0)) ? rankSaidSeconds(state, `${fill.frame}位`, start + 0.6, nextStart) : undefined;
      const popupSeconds = frames.popup ? Math.max(0.6, Math.min(measured, nextStart - start, rankSaid !== undefined ? rankSaid - start : Infinity)) : 0;
      // 名前は、手本で次の項目まで残していれば次の項目まで(最後は締めの前まで)、そうでなければ写真と一緒に消す
      const nameEnd = frames.popup?.nameUntilNext ? Math.max(start + popupSeconds, nextStart) : start + popupSeconds;
      // 番号の代わりの枠の言葉は、項目を言った時に消す(このワードの手本)
      if (frames.number.untilFilled && !frames.number.hidden) numberUntil.set(frameNumberText(frames, fill.frame - 1), start);
      // 話している枠の線(次の項目まで。最後は締めの前まで)
      if (frames.activeBorderColor)
        marks.push({
          kind: "rect",
          xPercent: rect.xPercent,
          yPercent: rect.yPercent,
          widthPercent: rect.widthPercent,
          heightPercent: rect.heightPercent,
          borderColor: frames.activeBorderColor,
          borderWidthPx: frames.shape.borderWidthPx,
          fillOpacity: 1,
          cornerRadiusPx: frames.shape.cornerRadiusPx,
          startOffsetSeconds: round2(start),
          ...(nextStart - start >= 0.2 ? { durationInSeconds: round2(nextStart - start) } : {}),
          animation: "none",
          decorative: true,
        });
      const label = frames.label;
      const labelSize = label.measuredSize
        ? Math.round(Math.min(label.fontSizePx, fitFontSize([{ text: fill.label, look: label.look }], label.fontSizePx, rect.widthPercent - 4, 16)) * (label.scales?.[fill.frame - 1] ?? 1))
        : Math.min(fitFontSize([{ text: fill.label, look: label.look }], label.fontSizePx, rect.widthPercent - 6, 24), Math.round((rect.heightPercent / 100) * VIDEO_HEIGHT * 0.35));
      // 2行の名前(「深い\n噛み合わせ」)は、2行分の高さで枠の上・下に置く
      const labelLines = fill.label.split("\n").length;
      const labelHalf = ((labelSize * 0.65) / VIDEO_HEIGHT) * 100 + (lineStepPercent(labelSize) * (labelLines - 1)) / 2;
      const labelY =
        label.position === "top"
          ? rect.yPercent - rect.heightPercent / 2 + labelHalf + 0.8
          : label.position === "bottom"
            ? rect.yPercent + rect.heightPercent / 2 - labelHalf - 0.8
            : rect.yPercent - rect.heightPercent * 0.1;
      const labelText = () =>
        tagged(textOverlay(fill.label, label.look, { xPercent: rect.xPercent + (label.dxPercent ?? 0), yPercent: labelY + (label.dyPercent ?? 0) + (label.dys?.[fill.frame - 1] ?? 0), fontSizePx: labelSize }), label.fromStart ? 0 : start);
      // 名前を枠の上・下に置く手本は、絵があっても名前を出す
      if (src && label.position) texts.push(labelText());
      if (src) {
        // 枠の線(線だけの図形は画像の上に描かれる)の内側に、枠いっぱいに収める。名前を枠の上に置く手本は、名前の下に収める
        const below = label.position === "top" ? labelHalf * 2 + 1.2 : 0;
        const inFrame = imageOf(src, { ...rect, yPercent: rect.yPercent + below / 2, heightPercent: rect.heightPercent - below }, { fit: below > 0 ? "contain" : "cover", cornerRadiusPx: frames.shape.cornerRadiusPx });
        // 生成の時だけ: 大きく出す絵が画面の内側の線からはみ出す時は、絵だけを線の中へ縮めて寄せる(枠の列は動かさない)
        const popup = frames.popup && options?.guide ? popupInGuide(frames.popup, rect) : frames.popup;
        if (popup) {
          images.push(imageOf(src, popup, { startOffsetSeconds: round2(start), durationInSeconds: round2(popupSeconds), cornerRadiusPx: frames.shape.cornerRadiusPx, fit: "cover" }));
          images.push({
            ...inFrame,
            startOffsetSeconds: round2(start + popupSeconds),
            moveFrom: { xPercent: popup.xPercent, yPercent: popup.yPercent, widthPercent: popup.widthPercent, heightPercent: popup.heightPercent },
          });
          if (popup.name) {
            // 生成の時は、名前の字も内側の線からはみ出さない幅に収める(はみ出すと、書き出しで枠の列ごと縮められる)
            const room = options?.guide ? 2 * Math.min(popup.xPercent - GUIDE_BOX.left, GUIDE_BOX.right - popup.xPercent) - 7 : Infinity; // 帯の左右の余白(約5%)の分も引く
            const size = fitFontSize([{ text: fill.label, look: popup.name.look }], popup.name.fontSizePx, Math.min(room, Math.max(30, popup.widthPercent + 4)));
            texts.push(tagged(textOverlay(fill.label, popup.name.look, { xPercent: popup.xPercent, yPercent: popup.name.yPercent, fontSizePx: size }), start, nameEnd));
          }
        } else {
          images.push({ ...inFrame, startOffsetSeconds: round2(start) });
        }
        continue;
      }
      texts.push(labelText());
    }
  }

  if (kind === "compare" && template.compare) {
    const compare = template.compare;
    const byFrame = new Map<number, { fill: FrameFill; start: number }[]>();
    for (const item of placed) byFrame.set(item.fill.frame, [...(byFrame.get(item.fill.frame) ?? []), item]);
    const cards = rects.map((rect) => ({ xPercent: rect.xPercent, yPercent: rect.yPercent, widthPercent: rect.widthPercent, heightPercent: rect.heightPercent }));
    // 絵をためていく手本では、名前は答えの並びの1つ目(話題の方を先に言うことがあるので、出る順では決めない)
    if (pilesPictures(compare))
      cards.forEach((_, index) => {
        const items = byFrame.get(index + 1) ?? [];
        const name = pileCardName(fills, index, state.templateTitle ?? "", cards.length);
        if (!name) return;
        const first = items.find((item) => item.fill === name.fill) ?? { fill: { key: "", frame: index + 1, label: name.label, sourceSeconds: 0 }, start: 0 };
        byFrame.set(index + 1, [first, ...items.filter((item) => item !== first)]);
      });
    const names = cards.map((_, index) => byFrame.get(index + 1)?.[0]);
    // 名前の文字の大きさは、カード同士でそろえる
    const nameSize = Math.min(
      ...cards.map((card, index) => {
        const name = names[index];
        // 札の名前は、箱の幅より細い札の中なので、箱の幅には合わせない
        return name && !compare.name.at ? fitFontSize([{ text: name.fill.label, look: compare.name.look }], compare.name.fontSizePx, card.widthPercent - 4) : compare.name.fontSizePx;
      })
    );
    const topicStarts = (byFrame.get(TOPIC_FRAME) ?? []).map((item) => item.start);
    cards.forEach((card, index) => {
      const name = names[index];
      if (!name) return;
      const inside = cardInside(compare, card, nameSize);
      // 名前と絵は、手本と同じく、カードが出た時から入れておく(言った時に出すと、それまでカードが空になる)
      const shown = Math.min(name.start, rects[index].startOffsetSeconds ?? 0);
      const own = compare.cards?.length ? compare.cards[index % compare.cards.length] : undefined;
      const nameLook = { ...compare.name.look, ...(own?.nameColor ? { color: own.nameColor } : {}), ...(own?.nameBand ? { bandColor: own.nameBand } : {}) };
      const nameX = compare.name.at ? card.xPercent - card.widthPercent / 2 + compare.name.at.dxPercent : card.xPercent;
      texts.push(tagged(textOverlay(name.fill.label, nameLook, { xPercent: nameX, yPercent: inside.nameY, fontSizePx: Math.round(nameSize * (own?.nameScale ?? 1)) }), shown));
      const src = compare.content === "image" ? imageOfLabel(name.fill.label) : undefined;
      if (src) images.push(imageOf(src, inside.image, { startOffsetSeconds: round2(shown) }));
      const contents = (byFrame.get(index + 1) ?? []).slice(1);
      if (pilesPictures(compare)) {
        // 話題ごとの絵を、言った時に足していき、最後まで残す。合う絵が無い話題は、白い四角に文字
        pileTiles(inside.image, card, contents.length).forEach((tile, i) => {
          const item = contents[i];
          const picture = imageOfLabel(item.fill.label);
          // 絵の棚には背景が透けた絵もあるので、絵の後ろにも、同じ大きさの白い四角を敷く
          const plate = (box: TemplateBox, start: number, end?: number): ShapeOverlay => ({
            kind: "rect",
            startOffsetSeconds: round2(start),
            ...(end !== undefined ? { durationInSeconds: round2(end - start) } : {}),
            xPercent: round2(box.xPercent),
            yPercent: round2(box.yPercent),
            widthPercent: round2(box.widthPercent),
            heightPercent: round2(box.heightPercent),
            borderColor: "#FFFFFF",
            borderWidthPx: 0,
            fillColor: "#FFFFFF",
            fillOpacity: 1,
            cornerRadiusPx: 0,
            animation: "pop",
          });
          marks.push(plate(tile, item.start));
          if (picture) {
            // 手本と同じく、話題の見出しが出た時に見出しの上へ大きく出し、どちらに入るかを言った時に、縮みながらカードへ入れる
            const topic = compare.topic!;
            const asked = (byFrame.get(TOPIC_FRAME) ?? []).filter((other) => other.fill.label === item.fill.label && other.start <= item.start).at(-1);
            const big = { xPercent: topic.xPercent, yPercent: topic.yPercent - 11.5, widthPercent: 28, heightPercent: (28 * VIDEO_WIDTH) / VIDEO_HEIGHT };
            if (asked && item.start - asked.start >= 0.4) {
              marks.push(plate(big, asked.start, item.start));
              images.push(imageOf(picture, big, { startOffsetSeconds: round2(asked.start), durationInSeconds: round2(item.start - asked.start) }));
            }
            images.push({
              ...imageOf(picture, tile, { startOffsetSeconds: round2(item.start) }),
              ...(asked ? { moveFrom: { xPercent: round2(big.xPercent), yPercent: round2(big.yPercent), widthPercent: big.widthPercent, heightPercent: round2(big.heightPercent) } } : {}),
            });
            return;
          }
          const chars = [...item.fill.label];
          const half = Math.ceil(chars.length / 2);
          const lines = chars.length > 4 ? [chars.slice(0, half).join(""), chars.slice(half).join("")] : [item.fill.label];
          const look: TemplateTextLook = { fontFamily: "Noto Sans JP", color: "#111111" };
          const size = fitFontSize(lines.map((text) => ({ text, look })), 44, tile.widthPercent * 0.9, 18);
          lines.forEach((line, k) =>
            texts.push(tagged(textOverlay(line, look, { xPercent: tile.xPercent, yPercent: tile.yPercent + (k - (lines.length - 1) / 2) * lineStepPercent(size), fontSizePx: size }), item.start))
          );
        });
        return;
      }
      if (compare.content !== "text" || !compare.contentText || contents.length === 0) return;
      const contentText = compare.contentText;
      const contentSize = fitFontSize(contents.map((item) => ({ text: item.fill.label, look: contentText.look })), contentText.fontSizePx, card.widthPercent - 6);
      // 中身は、次の中身が出るか、話題の見出しが次へ変わった時に消す(前の話題の中身が残らないように)
      contents.forEach((item, i) => {
        const nextTopic = topicStarts.find((start) => start > item.start + 0.2);
        const ends = [contents[i + 1]?.start, nextTopic].filter((value): value is number => value !== undefined);
        texts.push(
          tagged(
            textOverlay(item.fill.label, contentText.look, { xPercent: card.xPercent, yPercent: inside.image.yPercent, fontSizePx: contentSize }),
            item.start,
            ends.length > 0 ? Math.min(...ends) : undefined
          )
        );
      });
    });
    const topics = byFrame.get(TOPIC_FRAME) ?? [];
    if (compare.topic && topics.length > 0) {
      const topic = compare.topic;
      const labelOf = (item: (typeof topics)[number], index: number) => topicLabel(topic.format, item.fill.label, index, topics.length);
      const size = fitFontSize(topics.map((item, index) => ({ text: labelOf(item, index), look: topic.look })), topic.fontSizePx, 80);
      topics.forEach((item, index) => {
        const label = labelOf(item, index);
        // 番号の見出しは左端をそろえる(文字の長さが変わっても、左端は手本の所)
        const x = topic.format ? topic.xPercent + estimateTextWidthPercent(label, size) / 2 : topic.xPercent;
        texts.push(tagged(textOverlay(label, topic.look, { xPercent: x, yPercent: topic.yPercent, fontSizePx: size }), item.start, topics[index + 1]?.start));
      });
    }
    // 選ばれた方の丸: 言い切った所から、その話題(「価格」など)が終わるまで、そのカードの絵(名前の上)に重ねる。
    // K-12: 正解の動画を0.5秒ごとに測ると、丸は言い切った所から話題の見出しが変わるまで出ていた(2.5〜22.5秒・34〜36.5秒など)。
    // 前は言い切った字幕の間だけ(0.7〜1.4秒)で、ほとんど見えなかった
    if (compare.marker) {
      const marker = compare.marker;
      // 縦に積んだ箱の手本: 決めた箱の言葉ごとに、言葉が出た少し後から丸を重ねる(看護師の手本の正解の赤い丸)
      const boxMarks =
        compare.boxes?.length && marker.boxIndex !== undefined
          ? (byFrame.get(marker.boxIndex + 1) ?? []).slice(1).map((item) => ({ frame: marker.boxIndex! + 1, start: item.start + (marker.delaySeconds ?? 0.5), key: item.fill.key }))
          : null;
      const allMarks = boxMarks ?? (state.templateMarks ?? []).map((mark) => ({ frame: mark.frame, start: startOf(mark), key: mark.key }));
      const markStarts = allMarks.map((mark) => mark.start).filter((value): value is number => value !== undefined);
      for (const mark of allMarks) {
        const card = cards[mark.frame - 1];
        const start = mark.start;
        if (!card || start === undefined) continue;
        const nextTopic = topicStarts.find((value) => value > start + 0.2);
        const nextMark = markStarts.find((value) => value > start + 0.2);
        const ends = [nextTopic, nextMark].filter((value): value is number => value !== undefined);
        const until = ends.length > 0 ? Math.min(...ends) : start + Math.max(2.5, captionSeconds(state, mark.key));
        const inside = cardInside(compare, card, nameSize);
        // 手本から丸の大きさと高さを測った時はそれ(正解の日韓では、丸はカードの幅の約8割で、名前にかかるくらい下にあった)
        const diameterPx = marker.diameterRatio
          ? (card.widthPercent / 100) * VIDEO_WIDTH * marker.diameterRatio
          : Math.min((card.widthPercent / 100) * VIDEO_WIDTH * 0.8, (inside.image.heightPercent / 100) * VIDEO_HEIGHT * 1.15);
        const circleY = marker.centerFromTopRatio !== undefined ? card.yPercent - card.heightPercent / 2 + card.heightPercent * marker.centerFromTopRatio : inside.image.yPercent;
        marks.push({
          kind: "circle",
          startOffsetSeconds: round2(start),
          durationInSeconds: round2(Math.max(0.6, until - start)),
          xPercent: round2(inside.image.xPercent),
          yPercent: round2(circleY),
          widthPercent: round2((diameterPx / VIDEO_WIDTH) * 100),
          heightPercent: round2((diameterPx / VIDEO_HEIGHT) * 100),
          borderColor: marker.color,
          borderWidthPx: marker.strokeWidthPx,
          fillOpacity: 1,
          cornerRadiusPx: 0,
          animation: "pop",
          decorative: true,
        });
      }
    }
  }

  // 最後の一言: 動画の終わりの手本と同じ秒数だけ、手本と同じ所に出す(手本に締めの段があれば、段ごとに出す)
  const cta = template.cta;
  let plainCtaStart: number | undefined;
  const ctaText = state.templateCta?.trim();
  const stageTexts = cta && template.ctaStages?.length ? ctaStageTexts(state, template, ctaText) : [];
  if (stageTexts.length > 0) {
    texts.push(...stageTexts);
  } else if (cta && ctaText) {
    const end = totalSeconds(state);
    // 始まりは字幕の切れ目に合わせる(最後の一言が出ている間は、同じ言葉の字幕を出さない。clearUnderCta)
    const planned = Math.max(0, end - cta.seconds);
    let edge = 0;
    const cuts = state.segments.map((segment) => {
      const at = edge;
      edge += segment.durationInSeconds;
      return round2(at);
    }).filter((at) => at > 0 && Math.abs(at - planned) <= 2.5 && end - at >= 1);
    const start = cuts.length > 0 ? cuts.reduce((best, at) => (Math.abs(at - planned) < Math.abs(best - planned) ? at : best)) : planned;
    const lines = ctaText.split("\n").map((line) => line.trim()).filter(Boolean);
    // 幅は、手本の幅(手本の文字の長さで決まった幅)より広げてよい(看護師の手本は幅40%で、少し長い文言の字が手本の6割になった)
    // 生成の時は、内側の線からはみ出さない幅にする(はみ出すと、書き出しで同じ時に出ている枠の列ごと縮められる。2027-01-01)
    const ctaRoom = options?.guide ? 2 * Math.min(cta.xPercent - GUIDE_BOX.left, GUIDE_BOX.right - cta.xPercent) - 5 : Infinity;
    const size = fitFontSize(lines.map((text) => ({ text, look: cta.look })), cta.fontSizePx, Math.min(ctaRoom, Math.max(cta.maxWidthPercent, 80)));
    lines.forEach((line, index) => {
      const offset = index - (lines.length - 1) / 2;
      const lineSize = Math.round(size * (cta.lineScales?.[index] ?? 1));
      texts.push(tagged(textOverlay(line, cta.look, { xPercent: cta.xPercent, yPercent: cta.yPercent + offset * lineStepPercent(size), fontSizePx: lineSize }), start));
    });
    plainCtaStart = start;
  }

  // 項目を言う前の枠の絵(言った時に消す)
  const holder = kind === "ranking" ? template.frames?.placeholder : undefined;
  if (holder)
    rects.forEach((rect, i) => {
      const first = placed.find((item) => item.fill.frame === i + 1)?.start;
      if (first !== undefined && first < 0.2) return;
      const top = rect.yPercent - rect.heightPercent / 2;
      images.unshift(
        imageOf(
          holder.src,
          { xPercent: rect.xPercent, yPercent: top + (rect.heightPercent * (holder.top + holder.bottom)) / 2, widthPercent: rect.widthPercent * (1 - holder.inset * 2), heightPercent: rect.heightPercent * (holder.bottom - holder.top) },
          { fit: "contain", ...(first !== undefined ? { durationInSeconds: round2(first) } : {}) }
        )
      );
    });
  const numbers = template.frames?.number.untilFilled
    ? base.map((overlay) => {
        if (overlay.tag || !(template.frames!.number.texts ?? []).includes(overlay.text)) return overlay;
        const until = numberUntil.get(overlay.text);
        const rest = { ...overlay };
        delete rest.durationInSeconds;
        return until !== undefined && until >= 0.2 ? { ...rest, durationInSeconds: round2(until - (overlay.startOffsetSeconds ?? 0)) } : until !== undefined ? { ...rest, durationInSeconds: 0.2 } : rest;
      })
    : base;
  const filled = { ...state, globalOverlays: [...numbers, ...texts], templateImages: images, templateShapes: marks };
  const cleared = template.ctaStages?.length ? clearUnderCta(filled, template) : plainCtaStart !== undefined ? clearUnderCta(filled, template, plainCtaStart) : filled;
  return hideCaptionsUnderBoxes(cleared, template, plainCtaStart ?? ctaStageStart(cleared));
};

/**
 * 縦に積んだ箱の手本(看護師): 最後の話題が終わったら箱と札を消し、箱が出ている間はふつうの字幕を出さない(手本どおり。2026-12-16 内藤さん
 * 「基本字幕なしで、必要そうなところはオブジェクトを消して字幕」)。字幕の文言は消さず、描かない印(captionHidden)を付ける。
 * 最後の話題の終わり: 最後の番号が出てから、前の話題の間隔の真ん中の長さが過ぎた後の、最初の字幕の切れ目(締めより後にはしない)。
 */
export const hideCaptionsUnderBoxes = (state: StepState, template: ReferenceTemplate, ctaFrom?: number): StepState => {
  const compare = template.compare;
  const boxes = compare?.boxes ?? [];
  if (boxes.length === 0 || (!compare?.leaveBeforeEnd && !compare?.hideCaptions)) return state;
  const end = totalSeconds(state);
  const edges: number[] = [];
  let at = 0;
  for (const segment of state.segments) edges.push(round2((at += segment.durationInSeconds)));
  const topicY = compare.topic?.yPercent;
  const inBoxes = (item: { yPercent: number }) => boxes.some((box) => item.yPercent >= box.yPercent - box.heightPercent / 2 - 5 && item.yPercent <= box.yPercent + box.heightPercent / 2);
  const isTopic = (overlay: TextOverlay) => overlay.tag === TEMPLATE_FILL_TAG && topicY !== undefined && Math.abs(overlay.yPercent - topicY) < 2;
  const starts = [...new Set(state.globalOverlays.filter((overlay) => isTopic(overlay) || (overlay.tag === TEMPLATE_FILL_TAG && inBoxes(overlay))).map((overlay) => overlay.startOffsetSeconds ?? 0))]
    .filter((value) => value > 0)
    .sort((a, b) => a - b);
  const ctaStart = ctaFrom ?? end;
  let boxesEnd = end;
  if (compare.leaveBeforeEnd && starts.length > 0) {
    const topicStarts = state.globalOverlays.filter(isTopic).map((overlay) => overlay.startOffsetSeconds ?? 0).sort((a, b) => a - b);
    const gaps = topicStarts.slice(1).map((value, i) => value - topicStarts[i]).sort((a, b) => a - b);
    const last = topicStarts.at(-1) ?? starts.at(-1)!;
    const target = last + (gaps.length > 0 ? gaps[Math.floor((gaps.length - 1) / 2)] : 3) - 0.3;
    const edge = edges.find((value) => value >= target && value > starts.at(-1)!) ?? end;
    boxesEnd = Math.min(edge, ctaStart);
  }
  const trim = <T extends { startOffsetSeconds?: number; durationInSeconds?: number; yPercent: number }>(item: T): T[] => {
    const from = item.startOffsetSeconds ?? 0;
    if (!inBoxes(item) || from >= boxesEnd - 0.01) return [item];
    const to = item.durationInSeconds !== undefined ? from + item.durationInSeconds : Infinity;
    return to > boxesEnd ? [{ ...item, durationInSeconds: round2(boxesEnd - from) }] : [item];
  };
  const boxed = boxesEnd < end - 0.01;
  // 字幕: 箱が出ている間(箱が消える切れ目まで)の区切りは描かない
  let edge = 0;
  const segments = compare.hideCaptions
    ? state.segments.map((segment) => {
        const from = edge;
        edge += segment.durationInSeconds;
        const hidden = from < boxesEnd - 0.05;
        return hidden ? { ...segment, captionHidden: true } : segment.captionHidden ? { ...segment, captionHidden: false } : segment;
      })
    : state.segments;
  return {
    ...state,
    segments,
    ...(boxed
      ? {
          globalOverlays: state.globalOverlays.flatMap((overlay) => (isTopic(overlay) ? [overlay] : trim(overlay))),
          globalShapes: state.globalShapes.flatMap((shape) => (shape.decorative ? [shape] : trim(shape))),
          templateShapes: state.templateShapes?.flatMap(trim),
          templateImages: state.templateImages?.flatMap(trim),
        }
      : {}),
  };
};

/**
 * 締めの段の行。改行があればそのまま。無くて、1行では字が型の大きさの8割未満に縮む時は、
 * 真ん中に近い助詞(は・から・を・に・で・が)の後ろで2行に分ける(手本の締めは「カウンセリングは/無料ですか?」のように2行)。
 */
export const linesOf = (text: string, fits: (line: string) => boolean): string[] => {
  const lines = text.split("\n").map((line) => line.trim()).filter(Boolean);
  if (lines.length !== 1 || fits(lines[0])) return lines;
  const chars = [...lines[0]];
  let best: number | null = null;
  for (const particle of ["から", "は", "を", "に", "で", "が"]) {
    for (let at = lines[0].indexOf(particle); at >= 0; at = lines[0].indexOf(particle, at + 1)) {
      const cut = [...lines[0].slice(0, at + particle.length)].length;
      if (cut < chars.length * 0.3 || cut > chars.length * 0.7) continue;
      if (best === null || Math.abs(cut - chars.length / 2) < Math.abs(best - chars.length / 2)) best = cut;
    }
  }
  const cut = best ?? Math.ceil(chars.length / 2);
  return [chars.slice(0, cut).join(""), chars.slice(cut).join("")];
};

/** 締めの段の文字の目印(締めの始まりを見分けるため)。 */
export const CTA_STAGE_TAG = "cta-stage";

/** 締めの段の文字が出始める秒(締めの段が無ければ無し)。 */
export const ctaStageStart = (state: Pick<StepState, "globalOverlays">): number | undefined => {
  const starts = state.globalOverlays.filter((overlay) => overlay.tag === CTA_STAGE_TAG).map((overlay) => overlay.startOffsetSeconds ?? 0);
  return starts.length > 0 ? Math.min(...starts) : undefined;
};

/**
 * 手本の終わりの「締めの段」(例: 問いかけ → 無料の案内 → 予約の案内)を、手本と同じ順番・長さ・見た目・位置で、動画の終わりに出す。
 * 最後の段は、この動画の最後の一言(finalText)。前の段は手本の文言のまま(同じ医院の案内)。
 * 始まりは近い方の字幕の切れ目に合わせる(字幕の途中から始めると、言いかけで字幕が消える)。ずれた分は1段目の長さで合わせる。
 */
const ctaStageTexts = (state: StepState, template: ReferenceTemplate, finalText: string | undefined): TextOverlay[] => {
  const stages = template.ctaStages ?? [];
  const cta = template.cta;
  if (stages.length === 0 || !cta) return [];
  const end = totalSeconds(state);
  const texts = stages.map((stage, i) => (i === stages.length - 1 && finalText ? finalText : stage.text).replace(/\\n/g, "\n"));
  const total = stages.reduce((sum, stage) => sum + stage.seconds, 0);
  const planned = Math.max(0, end - total);
  const cuts: number[] = [];
  let edge = 0;
  for (const segment of state.segments) {
    cuts.push(round2(edge));
    edge += segment.durationInSeconds;
  }
  const lastStart = end - (total - stages[0].seconds) - 0.8;
  const candidates = cuts.filter((cut) => cut <= lastStart + 0.05);
  const snapped = candidates.length > 0 ? candidates.reduce((best, cut) => (Math.abs(cut - planned) < Math.abs(best - planned) ? cut : best)) : planned;
  const durations = stages.map((stage, i) => (i === 0 ? stage.seconds + (planned - snapped) : stage.seconds));
  let at = snapped;
  return stages.flatMap((stage, i) => {
    const base = stage.fontSizePx ?? cta.fontSizePx;
    const lines = linesOf(texts[i], (text) => fitFontSize([{ text, look: stage.look }], base, cta.maxWidthPercent) >= base * 0.8);
    const size = fitFontSize(lines.map((text) => ({ text, look: stage.look })), base, cta.maxWidthPercent);
    const start = round2(at);
    at += durations[i];
    const duration = round2(i === stages.length - 1 ? end - start : durations[i]);
    return lines.map((line, index) => ({
      ...textOverlay(line, stage.look, { xPercent: cta.xPercent, yPercent: stage.yPercent + (index - (lines.length - 1) / 2) * lineStepPercent(size), fontSizePx: size }),
      startOffsetSeconds: start,
      durationInSeconds: duration,
      // 手本の締めの字幕は、ぱっと出る
      animation: "none" as const,
      tag: CTA_STAGE_TAG,
    }));
  });
};

/**
 * 締めの段が出ている間は、ふつうの字幕・話題の見出し・丸を出さない
 * (手本では、締めの字幕は字幕の所に出て、その間は字幕も見出しも出ていなかった。上のタイトルと、カードとその中身は出したまま)。
 * 締めの始まりにかかる字幕は、言いかけで消えないよう、まるごと出さない。
 */
const clearUnderCta = (state: StepState, template: ReferenceTemplate, from?: number): StepState => {
  const start = from ?? ctaStageStart(state);
  if (start === undefined) return state;
  let at = 0;
  const segments = state.segments.map((segment) => {
    const end = at + segment.durationInSeconds;
    at = end;
    return end > start + 0.05 && segment.caption.trim() ? { ...segment, caption: "", captionEmphasis: undefined } : segment;
  });
  const endAt = <T extends { startOffsetSeconds?: number; durationInSeconds?: number }>(item: T): T | null => {
    const from = item.startOffsetSeconds ?? 0;
    if (from >= start - 0.01) return null;
    const to = item.durationInSeconds !== undefined ? from + item.durationInSeconds : Infinity;
    return to > start ? { ...item, durationInSeconds: round2(start - from) } : item;
  };
  const topicY = template.compare?.topic?.yPercent;
  const isTopic = (overlay: TextOverlay) => overlay.tag === TEMPLATE_FILL_TAG && topicY !== undefined && Math.abs(overlay.yPercent - topicY) < 2;
  // 縦に積んだ箱が手本の締めに出ていない時: 締めより前に出始めた、箱(と上の札)の所の物を締めで消す(締めの文字は締めから出るので残る)
  const boxes = template.compare?.leaveBeforeEnd ? template.compare.boxes ?? [] : [];
  const inBoxes = (item: { yPercent: number; startOffsetSeconds?: number }) =>
    (item.startOffsetSeconds ?? 0) < start - 0.01 && boxes.some((box) => item.yPercent >= box.yPercent - box.heightPercent / 2 - 5 && item.yPercent <= box.yPercent + box.heightPercent / 2);
  const cut = <T extends { startOffsetSeconds?: number; durationInSeconds?: number }>(item: T): T[] => {
    const kept = endAt(item);
    return kept ? [kept] : [];
  };
  const globalOverlays = state.globalOverlays.flatMap((overlay) => (isTopic(overlay) || inBoxes(overlay) ? cut(overlay) : [overlay]));
  // 消すのは丸だけ。カードの中の白い四角は、カードの中身なので残す(締めに箱が無い手本は、箱も消す)
  const templateShapes = state.templateShapes?.flatMap((shape) => (shape.kind === "circle" || inBoxes(shape) ? cut(shape) : [shape]));
  const globalShapes = boxes.length > 0 ? state.globalShapes.flatMap((shape) => (inBoxes(shape) ? cut(shape) : [shape])) : state.globalShapes;
  const templateImages = boxes.length > 0 ? state.templateImages?.flatMap((image) => (inBoxes(image) ? cut(image) : [image])) : state.templateImages;
  return { ...state, segments, globalOverlays, templateShapes, globalShapes, templateImages };
};

/**
 * 型に手本から切り出した効果音がある時(手本を測って作った型)、効果音を手本どおりにする(工程11。sfxPlan.ts で置いた後)。
 * - 強調の字幕の音(isEmphasisSound の音)は、その見た目の種類で手本が鳴らしていた音にする。結び付いていない種類は、手本の強調で鳴っていた音にする
 * - 見出し・次の項目の音は、手本で毎回同じに鳴らしていた音(structureSound)があればそれにする
 * - 締めの音は、手本の締めの音があればそれにする
 * 手本の音が型に無い時は、そのまま(編集チームの効果音)。
 */
export const templateSounds = (
  state: StepState,
  template: ReferenceTemplate,
  sounds: {
    isEmphasisSound: (id: string) => boolean;
    stepSound: string;
    endingSound: string;
    /**
     * 動画で鳴らしてよい音か(2026-12-22 MASAKIさんの決め: MASAKIさんが分類した11分類の音だけ。sfxPlan.ts の isSeSound)。
     * 型の音(手本から切り出した音)がこれに当たらなければ使わない。
     */
    isAllowedSound: (id: string) => boolean;
    /** 手本の音が見た目と結び付かなかった強調を、選んだ音のままにする(2026-12-15 内藤さんの効果音の分類。前は手本の強調の音の最初の物にしていた)。 */
    keepUnmatched?: boolean;
  }
): StepState["segments"] => {
  const segments = state.segments;
  // 2026-12-22 MASAKIさん: 効果音は11分類の音だけ。手本から切り出した音(exact-sfx)・チームの音・プリセットの音は鳴らさない
  const tool = (id: string | undefined) => (id && sounds.isAllowedSound(id) ? id : undefined);
  const closingSound = tool(template.closingSound);
  const structureSound = tool(template.structureSound);
  const styleSoundOf = (style: TemplateEmphasisStyle | undefined) => tool(style?.sound);
  const hasStyleSounds = template.emphasisStyles.some((style) => styleSoundOf(style));
  if (!hasStyleSounds && !closingSound && !structureSound) return segments;
  const fallbackSound = template.emphasisStyles.map(styleSoundOf).find(Boolean);
  return segments.map((segment) => {
    const id = segment.emphasisSfxPresetId;
    if (!id) return segment;
    if (id === sounds.endingSound && closingSound) return { ...segment, emphasisSfxPresetId: closingSound };
    if (id === sounds.stepSound && structureSound) return { ...segment, emphasisSfxPresetId: structureSound };
    if (!hasStyleSounds || !sounds.isEmphasisSound(id)) return segment;
    const color = segment.captionEmphasis?.textColor?.toUpperCase();
    const style = template.emphasisStyles.find((candidate) => candidate.textColor.toUpperCase() === color && styleSoundOf(candidate));
    // 手本の音が結び付かなかった見た目は、手本の強調で鳴っていた音(型の強調の音のうち最初の物)を鳴らす
    // (2026-12-03 鈴木さん「SEが進歩していない」。結び付かない見た目を黙らせていて、日韓の生成が10秒あたり1.3個と、手本の2.3個より少なかった。
    // 結び付きは1秒ごとに読んだ字幕で決めていて、手本で鳴っていた強調でも結び付かないことが多い)
    return { ...segment, emphasisSfxPresetId: styleSoundOf(style) ?? (sounds.keepUnmatched ? id : fallbackSound) };
  });
};

/**
 * 強調の見た目(字・縁の色と書体)から、上司の完成動画16本でその見た目を何に使っていたかを返す(docs/boss-editing-tendencies.md の3)。
 * AIが字幕ごとに強調の種類を選ぶ時、型の役目の名前(AIが手本を見て付けた名前)だけでは、文の意味と色が合わなかった
 * (2026-11-30 内藤さん「文章の意味合いに合わせる選び方ができていない」)。
 * 白い字に色の縁の時は縁の色、色の字の時は字の色で決める。
 */
export const emphasisColorMeaning = (style: Pick<TemplateEmphasisStyle, "fontFamily" | "textColor" | "strokeColor" | "bandColor">): string => {
  const rgbOf = (value: string) => {
    const hex = value.replace("#", "");
    return [0, 2, 4].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
  };
  const hueOf = (value: string) => {
    const [r, g, b] = rgbOf(value).map((v) => v / 255);
    const max = Math.max(r, g, b);
    const min = Math.min(r, g, b);
    const chroma = max - min;
    if (chroma < 0.18) return { hue: -1, light: (max + min) / 2 };
    const hue = max === r ? (((g - b) / chroma) % 6) * 60 : max === g ? ((b - r) / chroma + 2) * 60 : ((r - g) / chroma + 4) * 60;
    return { hue: (hue + 360) % 360, light: (max + min) / 2 };
  };
  const fill = hueOf(style.textColor);
  const edge = style.strokeColor ? hueOf(style.strokeColor) : style.bandColor ? hueOf(style.bandColor) : null;
  const key = fill.hue < 0 && edge && edge.hue >= 0 ? edge.hue : fill.hue;
  const mincho = /Serif|Mincho/.test(style.fontFamily);
  if (key < 0) {
    if (mincho) return "本音・ツッコミ・注釈・淡々とした悪い事実(白い明朝体)";
    return fill.light > 0.5 ? "本音・ツッコミ・淡々とした事実・悪い事実(白い字・黒い縁)" : "注釈・補足";
  }
  if (key < 20 || key >= 335) return "用語・数字・金額・一番の良い所・問題の要点・強いすすめ(赤。言葉だけ赤にすることも多い)";
  if (key < 50) return "売り・一番推したい良さ・ほめ(オレンジ・金)";
  if (key < 70) return "売り・一番推したい良さ・たとえ(黄)";
  if (key < 160) return "これからの予定・前向きな話(緑)";
  if (key < 200) return "順位・数字の読み上げ・軽い驚き(水色。ふつうの字幕の色の大きい版)";
  if (key < 255) return "結論・良い結果・安心できる話(青)";
  if (key < 300) return "悪い結果・怖い話・がっかり(紫。画面を白黒にすることもある)";
  return "情・かわいい言葉・願い(ピンク)";
};
