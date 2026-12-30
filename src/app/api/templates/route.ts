import { readdir, readFile, writeFile, mkdir } from "node:fs/promises";
import path from "node:path";
import { NextResponse } from "next/server";
import { z } from "zod";
import { REFERENCE_STORE_DIR } from "@/lib/referenceStore";
import { isStyleReferencePath } from "@/lib/styleReference";
import { isLocalMode } from "@/lib/local/localMode";

export const runtime = "nodejs";

/**
 * 「前に作った型を使う」の一覧(2026-12-30 MASAKIさん「作る画面を1画面1つに」)。
 * 型の作り方・中身には触らず、保存してある型(grown-templates/<鍵>/current.json)と、手本の動画がまだある物を並べるだけ。
 * 手本の名前はアップロードで消えるので、入れた時に名前だけ別のファイルに覚える(POST)。覚えていない型は名前なしで出す。
 */
const GROWN_DIR = path.join(REFERENCE_STORE_DIR, "grown-templates");
const NAMES_FILE = path.join(REFERENCE_STORE_DIR, "reference-names.json");
const VIDEOS_DIR = path.join(process.cwd(), "public", "videos");

/** 今の設定で読まれる型だけ(ローカルで型を作る時は local_ の付いた物、それ以外は付いていない物。templateStore.ts と同じ決め)。 */
const localTemplates = () => isLocalMode() && process.env.LOCAL_TEMPLATE === "1";

const readNames = async (): Promise<Record<string, string>> => {
  try {
    return JSON.parse(await readFile(NAMES_FILE, "utf8")) as Record<string, string>;
  } catch {
    return {};
  }
};

export type SavedTemplateItem = {
  referencePath: string;
  name: string | null;
  /** 型を最後に作った・直した時刻。 */
  at: string | null;
  /** 再現テストで残った違いの数(テストしていなければ null)。 */
  differences: number | null;
};

export async function GET() {
  const names = await readNames();
  const videos = await readdir(VIDEOS_DIR).catch(() => [] as string[]);
  const dirs = await readdir(GROWN_DIR).catch(() => [] as string[]);
  const items: SavedTemplateItem[] = [];
  for (const dir of dirs) {
    const isLocal = dir.startsWith("local_");
    if (isLocal !== localTemplates()) continue;
    const id = dir.replace(/^local_/, "");
    const video = videos.find((file) => file.replace(/\.[^.]+$/, "") === id);
    if (!video) continue;
    const current = await readFile(path.join(GROWN_DIR, dir, "current.json"), "utf8")
      .then((text) => JSON.parse(text) as { at?: string; differences?: string[] | null; template?: unknown })
      .catch(() => null);
    if (!current?.template) continue;
    const referencePath = `videos/${video}`;
    items.push({
      referencePath,
      name: names[referencePath] ?? null,
      at: current.at ?? null,
      differences: Array.isArray(current.differences) ? current.differences.length : null,
    });
  }
  items.sort((a, b) => (b.at ?? "").localeCompare(a.at ?? ""));
  return NextResponse.json({ items });
}

/** 入れた手本の名前を覚える(一覧に出すためだけ)。 */
export async function POST(request: Request) {
  const parsed = z
    .object({ referencePath: z.string().min(1).max(300).refine(isStyleReferencePath), name: z.string().min(1).max(200) })
    .safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ error: "リクエスト内容が不正です" }, { status: 400 });
  const names = await readNames();
  names[parsed.data.referencePath] = parsed.data.name;
  await mkdir(REFERENCE_STORE_DIR, { recursive: true });
  await writeFile(NAMES_FILE, JSON.stringify(names, null, 1));
  return NextResponse.json({ ok: true });
}
