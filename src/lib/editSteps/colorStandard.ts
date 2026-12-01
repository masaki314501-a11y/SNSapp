import { contrastRatio, hueDistance, toPccs, type PccsColor } from "./pccs";

/**
 * 色の進め方の②(内藤さん 12/1 の訂正): 色彩検定(PCCS)は「測れなかった時の予備」ではなく、色の選び方の基準を作るためにやる。
 * ①RGBで手本の色を測る → ②測った色をPCCS(色相とトーン)で読み、手本の色の選び方を基準にまとめる。
 * 基準は次の4つ。生成の色がこの基準に入っているかを確かめるのにも使う。
 * - 使う色相(有彩色。1〜24の番号)
 * - 使うトーン(v・s・dp… と、無彩色の W・Bk など)
 * - 字と縁(帯)の組み方: 色相の差の種類(同一・隣接・類似・中差・対照・補色)と、無彩色と有彩色の組
 * - 字と縁(帯)の明るさの比(読みやすさ)の下限
 */

export type ColorRole = { id: string; text: string; edge: string | null; edgeKind: "縁" | "帯" | null };

export type ColorPairing = {
  id: string;
  text: string;
  edge: string | null;
  edgeKind: "縁" | "帯" | null;
  /** 組み方の名前(字W×縁v2 のような形と、色相の差の種類)。 */
  relation: string;
  contrast: number | null;
};

export type ColorStandard = {
  hues: { hue: number; symbol: string; count: number }[];
  tones: { tone: string; count: number }[];
  pairings: ColorPairing[];
  /** 組み方の種類ごとの数(「無彩色の字×有彩色の縁」など)。 */
  relationKinds: { kind: string; count: number }[];
  /** 字と縁・帯の明るさの比の、手本でいちばん小さい値。 */
  minContrast: number | null;
  /** 人が読む形の決まり。 */
  rules: string[];
};

const HEX = /^#[0-9A-Fa-f]{6}$/;

/** 色相の差(番号の差)を、色彩検定の配色の種類に直す。 */
export const hueRelation = (distance: number): string =>
  distance === 0 ? "同一色相" : distance === 1 ? "隣接色相" : distance <= 3 ? "類似色相" : distance <= 7 ? "中差色相" : distance <= 10 ? "対照色相" : "補色色相";

const kindOf = (a: PccsColor, b: PccsColor): string => {
  if (a.isAchromatic && b.isAchromatic) return "無彩色の字×無彩色";
  if (a.isAchromatic) return "無彩色の字×有彩色";
  if (b.isAchromatic) return "有彩色の字×無彩色";
  return `有彩色どうし(${hueRelation(hueDistance(a.hue, b.hue))})`;
};

const countBy = <T,>(items: T[], key: (item: T) => string) => {
  const map = new Map<string, number>();
  for (const item of items) map.set(key(item), (map.get(key(item)) ?? 0) + 1);
  return [...map.entries()].sort((a, b) => b[1] - a[1]);
};

/** 型(手本から測った物)の中から、字と縁・帯の色の組を集める。字の色は color か textColor、縁は strokeColor、帯は bandColor か backgroundColor。 */
export const colorRolesOf = (value: unknown, skipKeys: string[] = ["snapshots"]): ColorRole[] => {
  const roles: ColorRole[] = [];
  const walk = (node: unknown, path: string) => {
    if (Array.isArray(node)) return node.forEach((child, i) => walk(child, `${path}[${i}]`));
    if (!node || typeof node !== "object") return;
    const record = node as Record<string, unknown>;
    const text = [record.textColor, record.color].find((c): c is string => typeof c === "string" && HEX.test(c));
    if (text) {
      const stroke = typeof record.strokeColor === "string" && HEX.test(record.strokeColor) ? record.strokeColor : null;
      const band = [record.bandColor, record.backgroundColor].find((c): c is string => typeof c === "string" && HEX.test(c)) ?? null;
      roles.push({ id: path || "(根)", text: text.toUpperCase(), edge: (stroke ?? band)?.toUpperCase() ?? null, edgeKind: stroke ? "縁" : band ? "帯" : null });
    }
    for (const [key, child] of Object.entries(record)) if (!skipKeys.includes(key)) walk(child, path ? `${path}.${key}` : key);
  };
  walk(value, "");
  return roles;
};

/** 手本の色の組から、色の選び方の基準を作る。 */
export const buildColorStandard = (roles: ColorRole[]): ColorStandard => {
  const colors = roles.flatMap((role) => [role.text, ...(role.edge ? [role.edge] : [])]).map(toPccs);
  const chromatic = colors.filter((c) => !c.isAchromatic);
  const hues = countBy(chromatic, (c) => String(c.hue)).map(([hue, count]) => ({
    hue: Number(hue),
    symbol: chromatic.find((c) => c.hue === Number(hue))!.hueSymbol,
    count,
  }));
  const tones = countBy(colors, (c) => String(c.tone)).map(([tone, count]) => ({ tone, count }));
  const pairings: ColorPairing[] = roles.map((role) => {
    const a = toPccs(role.text);
    const b = role.edge ? toPccs(role.edge) : null;
    return {
      ...role,
      relation: b ? `字${a.notation}×${role.edgeKind}${b.notation}・${kindOf(a, b)}` : `字${a.notation}だけ`,
      contrast: role.edge ? Math.round(contrastRatio(role.text, role.edge) * 10) / 10 : null,
    };
  });
  const relationKinds = countBy(
    roles.filter((role) => role.edge),
    (role) => kindOf(toPccs(role.text), toPccs(role.edge!))
  ).map(([kind, count]) => ({ kind, count }));
  const contrasts = pairings.map((p) => p.contrast).filter((c): c is number => c !== null);
  const minContrast = contrasts.length ? Math.min(...contrasts) : null;
  const rules = [
    `使う色相: ${hues.map((h) => `${h.symbol}(${h.count})`).join("・") || "なし(無彩色だけ)"}`,
    `使うトーン: ${tones.map((t) => `${t.tone}(${t.count})`).join("・")}`,
    `字と縁・帯の組み方: ${relationKinds.map((r) => `${r.kind}(${r.count})`).join("・") || "縁・帯なし"}`,
    ...(minContrast !== null ? [`字と縁・帯の明るさの比: ${minContrast}以上(手本でいちばん小さい組)`] : []),
  ];
  return { hues, tones, pairings, relationKinds, minContrast, rules };
};

export type StandardCheck = { id: string; hex: string; notation: string; problem: string };

/**
 * 生成の色が、手本の基準に入っているかを確かめる。
 * - 有彩色は、手本で使う色相から隣接(差1)まで。トーンは手本で使うトーン
 * - 無彩色は、手本で使う無彩色の段階
 * - 字と縁・帯の明るさの比は、手本の下限の9割以上
 */
export const checkColorStandard = (standard: ColorStandard, roles: ColorRole[]): StandardCheck[] => {
  const tones = new Set(standard.tones.map((t) => t.tone));
  const problems: StandardCheck[] = [];
  const seen = new Set<string>();
  for (const role of roles) {
    for (const hex of [role.text, ...(role.edge ? [role.edge] : [])]) {
      const key = `${role.id}:${hex}`;
      if (seen.has(key)) continue;
      seen.add(key);
      const c = toPccs(hex);
      if (!c.isAchromatic && !standard.hues.some((h) => hueDistance(h.hue, c.hue) <= 1))
        problems.push({ id: role.id, hex, notation: c.notation, problem: "手本で使わない色相" });
      else if (!tones.has(String(c.tone))) problems.push({ id: role.id, hex, notation: c.notation, problem: "手本で使わないトーン" });
    }
    if (role.edge && standard.minContrast !== null && contrastRatio(role.text, role.edge) < standard.minContrast * 0.9)
      problems.push({
        id: role.id,
        hex: `${role.text}/${role.edge}`,
        notation: `${toPccs(role.text).notation}/${toPccs(role.edge).notation}`,
        problem: `字と${role.edgeKind}の明るさの比が手本の下限(${standard.minContrast})より小さい`,
      });
  }
  return problems;
};
