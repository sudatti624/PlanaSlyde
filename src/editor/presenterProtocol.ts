/** Messages between the presentation and the window of the presenter. */
import { z } from "zod";

// This file is also used without the document model, see there.
z.config({ jitless: true });

export const presenterStateSchema = z.object({
  slideId: z.string(),
  name: z.string(),
  index: z.number(),
  total: z.number(),
  aspect: z.number(),
  notes: z.string(),
  next: z.object({ id: z.string(), name: z.string() }).nullable(),
  step: z.number(),
  steps: z.number(),
  ended: z.boolean(),
  canGoBack: z.boolean(),
  media: z.enum(["none", "paused", "playing"]),
  choices: z.array(z.string()),
  /** Milliseconds since the epoch. */
  startedAt: z.number(),
  displays: z.number(),
});
export type PresenterState = z.infer<typeof presenterStateSchema>;

export const toPresenterSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("state"), state: presenterStateSchema }),
  z.object({ type: z.literal("picture"), slideId: z.string(), url: z.string().startsWith("data:image/webp;base64,") }),
]);
export type ToPresenter = z.infer<typeof toPresenterSchema>;

export const presenterCommandSchema = z.discriminatedUnion("type", [
  /** hello asks for everything, bye tells that the window is gone. */
  z.object({ type: z.enum(["hello", "bye", "next", "back", "restart", "end", "swap", "media"]) }),
  z.object({ type: z.literal("choose"), index: z.number().int().min(0) }),
]);
export type PresenterCommand = z.infer<typeof presenterCommandSchema>;

export const channelName = (id: string) => `planaslyde-presenter-${id}`;
