"use client";

import { useEffect, useState } from "react";
import { toFriendlyErrorMessage } from "@/lib/friendlyError";

/**
 * 型ごとの悪い所リスト(2026-12-17)。full=型のプレビュー画面(一覧・足す・直った/まだ)、
 * compact=入れる画面(生成の前。直っていない物だけを出す)。
 */
type Issue = { id: string; text: string; part?: string; foundAt: string; source?: string; status: "open" | "fixed"; fixedAt?: string; fixNote?: string };

const request = async (method: string, body?: unknown, ref?: string): Promise<Issue[]> => {
  const response = await fetch(ref ? `/api/template-issues?ref=${encodeURIComponent(ref)}` : "/api/template-issues", {
    method,
    headers: body ? { "Content-Type": "application/json" } : undefined,
    body: body ? JSON.stringify(body) : undefined,
  });
  const json = (await response.json().catch(() => null)) as { items?: Issue[]; error?: string } | null;
  if (!response.ok) throw new Error(json?.error ?? `返事の番号 ${response.status}`);
  return json?.items ?? [];
};

const CHANGED = "template-issues-changed";

export const TemplateIssuesPanel: React.FC<{ referencePath: string; compact?: boolean }> = ({ referencePath, compact }) => {
  const [items, setItems] = useState<Issue[] | null>(null);
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [showFixed, setShowFixed] = useState(false);

  useEffect(() => {
    if (!referencePath) return;
    let alive = true;
    const load = () =>
      request("GET", undefined, referencePath)
        .then((list) => alive && setItems(list))
        .catch((caught: unknown) => alive && setError(toFriendlyErrorMessage(caught, "悪い所リストを読めませんでした")));
    void load();
    // 同じ画面の別のリスト(上の短い表示)も、足した・直した時に読み直す
    window.addEventListener(CHANGED, load);
    return () => {
      alive = false;
      window.removeEventListener(CHANGED, load);
    };
  }, [referencePath]);

  if (!referencePath || items === null) return error ? <p className="text-xs" style={{ color: "var(--danger-text)" }}>{error}</p> : null;
  const open = items.filter((item) => item.status === "open");
  const fixed = items.filter((item) => item.status === "fixed");

  if (compact) {
    if (open.length === 0) return null;
    return (
      <div className="text-xs" style={{ border: "1px solid var(--danger-text)", borderRadius: 8, padding: "6px 8px" }}>
        <p style={{ color: "var(--danger-text)" }}>この手本の型に、直っていない悪い所が{open.length}件あります(人が見つけた物)</p>
        <ul className="ml-4 list-disc">
          {open.slice(0, 5).map((item) => (
            <li key={item.id}>
              {item.part ? `【${item.part}】` : ""}
              {item.text}
            </li>
          ))}
        </ul>
        {open.length > 5 ? <p>ほか{open.length - 5}件。「型を見る・直す」で全部見られます</p> : null}
      </div>
    );
  }

  const add = async () => {
    setError(null);
    try {
      setItems(await request("POST", { referencePath, text }));
      window.dispatchEvent(new Event(CHANGED));
      setText("");
    } catch (caught) {
      setError(toFriendlyErrorMessage(caught, "足せませんでした"));
    }
  };
  const mark = async (id: string, status: Issue["status"]) => {
    setError(null);
    try {
      setItems(await request("PATCH", { referencePath, id, status }));
      window.dispatchEvent(new Event(CHANGED));
    } catch (caught) {
      setError(toFriendlyErrorMessage(caught, "付け替えられませんでした"));
    }
  };

  return (
    <section className="flex flex-col gap-2">
      <h2 className="text-sm font-bold">悪い所リスト(直っていない物 {open.length}件)</h2>
      {open.length === 0 ? <p className="text-xs">この型には、直っていない悪い所はありません</p> : null}
      <ul className="flex flex-col gap-2">
        {open.map((item) => (
          <li key={item.id} className="flex items-start justify-between gap-2 text-sm">
            <span>
              {item.part ? <strong>【{item.part}】</strong> : null}
              {item.text}
              <span className="block text-xs" style={{ color: "var(--muted)" }}>
                {item.foundAt}
                {item.source ? ` ${item.source}` : ""}
              </span>
            </span>
            <button type="button" className="btn-outline shrink-0 px-2 py-1 text-xs" onClick={() => void mark(item.id, "fixed")}>
              直った
            </button>
          </li>
        ))}
      </ul>
      <div className="flex gap-2">
        <input className="field-input flex-1 text-sm" placeholder="見つけた悪い所を書く(例: カードの絵が小さい)" value={text} onChange={(event) => setText(event.target.value)} />
        <button type="button" className="btn-primary px-3 py-1 text-sm" disabled={!text.trim()} onClick={() => void add()}>
          足す
        </button>
      </div>
      {fixed.length > 0 ? (
        <button type="button" className="self-start text-xs underline" onClick={() => setShowFixed((value) => !value)}>
          {showFixed ? "直った物を隠す" : `直った物(${fixed.length}件)を見る`}
        </button>
      ) : null}
      {showFixed ? (
        <ul className="flex flex-col gap-1">
          {fixed.map((item) => (
            <li key={item.id} className="flex items-start justify-between gap-2 text-xs" style={{ color: "var(--muted)" }}>
              <span>
                {item.part ? `【${item.part}】` : ""}
                {item.text}(直った {item.fixedAt}
                {item.fixNote ? `・${item.fixNote}` : ""})
              </span>
              <button type="button" className="btn-outline shrink-0 px-2 py-1 text-xs" onClick={() => void mark(item.id, "open")}>
                まだ
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      {error ? <p className="text-xs" style={{ color: "var(--danger-text)" }}>{error}</p> : null}
    </section>
  );
};
