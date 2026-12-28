import { Type } from "@google/genai";
import { describe, expect, it } from "vitest";
import { geminiToJsonSchema } from "./askByClaude";

describe("Gemini の答えの形を JSON Schema に直す(手順8)", () => {
  it("型・必須・列・選択肢・null を直す", () => {
    const schema = geminiToJsonSchema({
      type: Type.OBJECT,
      properties: {
        kind: { type: Type.STRING, format: "enum", enum: ["a", "b"] },
        color: { type: Type.STRING, nullable: true },
        items: { type: Type.ARRAY, items: { type: Type.NUMBER }, minItems: "1" },
      },
      required: ["kind"],
    });
    expect(schema).toEqual({
      type: "object",
      properties: {
        kind: { type: "string", enum: ["a", "b"] },
        color: { type: ["string", "null"] },
        items: { type: "array", items: { type: "number" }, minItems: 1 },
      },
      additionalProperties: false,
      required: ["kind"],
    });
  });
});
