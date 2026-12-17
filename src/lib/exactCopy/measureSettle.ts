/**
 * 同じ手本を2回(違えば3回)測った型を突き合わせる(2026-12-17 鈴木さんの提案・MASAKIさん承知)。
 * - 同じになった所(数字は小さな差まで同じとみる)は、1回目の値のまま。
 * - 違った所は、3回目があれば、数字は真ん中の値、言葉・書体・有無は多数決。3回目が無ければ1回目の値。
 * - 違った所(ブレ)は、どの値がどれだけ違ったかを残す(型の measureWobble)。
 */

/** 型を作る流れをまわす回数(2回で違いがあれば3回目)。 */
export const MEASURE_RUNS = Number(process.env.REFERENCE_MEASURE_RUNS ?? 2);

export type WobbleItem = {
  /** 型の中の場所(例 "title.yPercent"・"compare.row.heightPercent")。 */
  path: string;
  /** 回ごとの値(大きい物は短くした文字)。 */
  values: unknown[];
  /** 使った値。 */
  chosen: unknown;
  /** 数字の時の、いちばん大きい値と小さい値の差。 */
  spread?: number;
};

/** 同じとみなす数字の差。名前から決める(%は0.5・pxは2か5%・秒は0.3・割合は0.05・それ以外は2%)。 */
export const toleranceOf = (key: string, value: number): number => {
  if (/Percent$|percent$/.test(key) || /^(dx|dy)Percent/.test(key)) return 0.5;
  if (/Px$/.test(key)) return Math.max(2, Math.abs(value) * 0.05);
  if (/[Ss]econds$/.test(key) || key === "start" || key === "end") return 0.3;
  if (/opacity|Opacity|scale|Scale|ratio|Ratio/.test(key)) return 0.05;
  return Math.max(0.01, Math.abs(value) * 0.02);
};

/** 比べない所(回ごとに必ず変わる・中身の比べに意味が無い物)。 */
const SKIP = new Set(["measureWobble", "extractNote"]);

const short = (value: unknown): unknown => {
  if (typeof value === "string") return value.startsWith("data:") ? `data:…(${value.length}字)` : value.length > 60 ? `${value.slice(0, 60)}…` : value;
  if (value && typeof value === "object") {
    const text = JSON.stringify(value);
    return text.length > 60 ? `${text.slice(0, 60)}…` : value;
  }
  return value;
};

const kindOf = (value: unknown) => (value === undefined ? "undefined" : value === null ? "null" : Array.isArray(value) ? "array" : typeof value);

/** 2つの値が同じか(数字は小さな差まで)。 */
const same = (a: unknown, b: unknown, key: string): boolean => {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) <= toleranceOf(key, a);
  if (typeof a === "string" && typeof b === "string" && a.startsWith("data:") && b.startsWith("data:")) return true;
  const ka = kindOf(a);
  if (ka !== kindOf(b)) return false;
  if (ka === "array") {
    const x = a as unknown[];
    const y = b as unknown[];
    return x.length === y.length && x.every((v, i) => same(v, y[i], key));
  }
  if (ka === "object") {
    const x = a as Record<string, unknown>;
    const y = b as Record<string, unknown>;
    const keys = new Set([...Object.keys(x), ...Object.keys(y)].filter((k) => !SKIP.has(k)));
    return [...keys].every((k) => same(x[k], y[k], k));
  }
  return a === b;
};

/** いちばん多くの回と同じ値(同じ数なら先の回)。 */
const majority = (values: unknown[], key: string): unknown => {
  let best = values[0];
  let bestCount = 0;
  for (const value of values) {
    const count = values.filter((other) => same(value, other, key)).length;
    if (count > bestCount) {
      best = value;
      bestCount = count;
    }
  }
  return best;
};

const median = (values: number[]) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

const settleValue = (values: unknown[], path: string, key: string, wobble: WobbleItem[]): unknown => {
  const first = values[0];
  if (values.every((value) => same(first, value, key))) {
    // 中まで同じ形の物は、中を1つずつ突き合わせる(小さな差の数字は1回目の値)
    return first;
  }
  const kinds = new Set(values.map(kindOf));
  if (kinds.size === 1 && kinds.has("number")) {
    const numbers = values as number[];
    const chosen = numbers.length >= 3 ? Math.round(median(numbers) * 100) / 100 : numbers[0];
    wobble.push({ path, values: numbers, chosen, spread: Math.round((Math.max(...numbers) - Math.min(...numbers)) * 100) / 100 });
    return chosen;
  }
  if (kinds.size === 1 && kinds.has("object")) {
    const objects = values as Record<string, unknown>[];
    const keys = [...new Set(objects.flatMap((object) => Object.keys(object)))].filter((k) => !SKIP.has(k));
    const result: Record<string, unknown> = {};
    for (const k of keys) {
      const settled = settleValue(objects.map((object) => object[k]), path ? `${path}.${k}` : k, k, wobble);
      if (settled !== undefined) result[k] = settled;
    }
    return result;
  }
  if (kinds.size === 1 && kinds.has("array") && values.every((value) => (value as unknown[]).length === (first as unknown[]).length)) {
    return (first as unknown[]).map((_, i) => settleValue(values.map((value) => (value as unknown[])[i]), `${path}[${i}]`, key, wobble));
  }
  // 言葉・有無・形(行の数など)の違い: 多数決(3回目が無ければ1回目)
  const chosen = values.length >= 3 ? majority(values, key) : first;
  wobble.push({ path, values: values.map(short), chosen: short(chosen) });
  return chosen;
};

/** 回ごとの型を突き合わせて、使う型と違った所を返す。 */
export const settleMeasurements = <T>(templates: T[]): { template: T; wobble: WobbleItem[] } => {
  if (templates.length <= 1) return { template: templates[0], wobble: [] };
  const wobble: WobbleItem[] = [];
  const template = settleValue(templates, "", "", wobble) as T;
  return { template, wobble };
};

/** 回ごとの型の違った所(3回目を測るかの判断に使う)。 */
export const wobbleOf = <T>(templates: T[]): WobbleItem[] => settleMeasurements(templates).wobble;
