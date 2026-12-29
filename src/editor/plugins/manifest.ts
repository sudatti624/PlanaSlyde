/** A plugin is one JavaScript file. It begins with a comment that says what it is and what it needs. */
import { z } from "zod";
import type { McpPermission } from "@/platform";

/** Everything a plugin may ask for. Files, exports, pictures and the network are not among them. */
export const PLUGIN_PERMISSIONS = ["read", "slides", "objects", "flow", "deleteObjects", "deleteSlides"] as const satisfies readonly McpPermission[];
export type PluginPermission = (typeof PLUGIN_PERMISSIONS)[number];

export const PLUGIN_LIMITS = { source: 100_000, plugins: 20 } as const;

/** Invisible characters could make a name look like another one. */
const label = (max: number) => z.string().trim().min(1).max(max).refine((s) => !/[\p{Cc}\p{Cf}]/u.test(s), "contains invisible characters");
const id = z.string().regex(/^[a-z0-9][a-z0-9-]{0,39}$/);
const unique = (values: readonly string[]) => new Set(values).size === values.length;

const manifestSchema = z.strictObject({
  api: z.literal(1),
  id,
  name: label(60),
  version: z.string().regex(/^\d+(\.\d+){0,2}$/),
  author: label(60).optional(),
  description: label(300).optional(),
  permissions: z.array(z.enum(PLUGIN_PERMISSIONS)).refine(unique, "repeated"),
  commands: z.array(z.strictObject({ id, name: label(60) })).min(1).max(20).refine((c) => unique(c.map((x) => x.id)), "repeated"),
});
export type PluginManifest = z.output<typeof manifestSchema>;

const HEADER = /^\uFEFF?\s*\/\*\s*planaslyde-plugin\s*(\{[\s\S]*?\})\s*\*\//;

/** Null when the text is no plugin that this version understands. */
export function readManifest(source: string): PluginManifest | null {
  if (source.length > PLUGIN_LIMITS.source) return null;
  const header = HEADER.exec(source)?.[1];
  if (!header) return null;
  try {
    return manifestSchema.parse(JSON.parse(header));
  } catch (e) {
    console.warn(e);
    return null;
  }
}
