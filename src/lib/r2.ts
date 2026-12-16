import { AwsClient } from "aws4fetch";

/**
 * Cloudflare R2(本番でも消えない外部の置き場。無料の範囲: 保存10GBまで・読み書きの回数も月に数百万回まで無料)。
 * R2_* の環境変数がある時だけ使う(無ければ null)。画像の棚(imageLibrary.ts)と、手本の型の保存(referenceStore.ts)で使う。
 */
export type R2Store = {
  get: (key: string) => Promise<Buffer | null>;
  put: (key: string, body: Buffer | string, contentType: string) => Promise<void>;
};

export const r2Store: R2Store | null = (() => {
  const { R2_ACCOUNT_ID, R2_ACCESS_KEY_ID, R2_SECRET_ACCESS_KEY, R2_BUCKET } = process.env;
  if (!R2_ACCOUNT_ID || !R2_ACCESS_KEY_ID || !R2_SECRET_ACCESS_KEY || !R2_BUCKET) return null;
  const client = new AwsClient({
    accessKeyId: R2_ACCESS_KEY_ID,
    secretAccessKey: R2_SECRET_ACCESS_KEY,
    service: "s3",
    region: "auto",
  });
  const urlOf = (key: string) => `https://${R2_ACCOUNT_ID}.r2.cloudflarestorage.com/${R2_BUCKET}/${encodeURI(key)}`;
  return {
    get: async (key) => {
      const res = await client.fetch(urlOf(key));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2から読めませんでした(${res.status})`);
      return Buffer.from(await res.arrayBuffer());
    },
    put: async (key, body, contentType) => {
      const res = await client.fetch(urlOf(key), {
        method: "PUT",
        body: typeof body === "string" ? body : new Uint8Array(body),
        headers: { "Content-Type": contentType },
      });
      if (!res.ok) throw new Error(`R2に保存できませんでした(${res.status})`);
    },
  };
})();
