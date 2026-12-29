/** Messages to the page that other programs show, e.g. as a browser source of OBS. */
import { z } from "zod";
import { documentMetaSchema, flowSchema, slideSchema } from "@/engine/model";

const time = z.number().finite().min(0);

export const cueSchema = z.object({
  entry: z.number().int(),
  slideId: z.string(),
  steps: z.number().int().min(1),
  settled: z.boolean(),
  ended: z.boolean(),
  edgeId: z.string().nullable(),
  skips: z.number().int(),
  media: z.record(z.string(), z.object({ state: z.enum(["waiting", "playing", "paused", "ended"]), time })),
  toggles: z.record(z.string(), z.boolean()).default({}),
  at: time,
});

export const liveOptionsSchema = z.object({
  /** Only the objects, without backgrounds. */
  transparent: z.boolean(),
  sound: z.boolean(),
});
export type LiveOptions = z.infer<typeof liveOptionsSchema>;

export const liveMessageSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("clear") }),
  z.object({
    type: z.literal("document"),
    document: documentMetaSchema.extend({ slides: z.record(z.string(), slideSchema), flow: flowSchema }),
    options: liveOptionsSchema,
  }),
  z.object({ type: z.literal("cue"), cue: cueSchema }),
]);
export type LiveMessage = z.infer<typeof liveMessageSchema>;

/** The server closes the connection with this code when the key is not valid. */
export const BAD_KEY = 4401;
