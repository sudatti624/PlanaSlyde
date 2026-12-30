/** Carries out the calls of AI applications, one after the other, and keeps the user informed. */
import { createStore } from "zustand/vanilla";
import { platform, type McpBridge, type McpCall, type McpReply, type McpStatus } from "@/platform";
import { createId } from "@/engine/id";
import { MESSAGES, type MessageKey } from "@/i18n/messages";
import { t } from "../settings";
import { currentDocument, documentStore, sealHistory, undoChange } from "../documentStore";
import { editorStore } from "../editorStore";
import { describeTools, ToolError, TOOLS, type ToolContext } from "./tools";

export interface LogEntry { id: number; time: number; clientName: string; tool: string; outcome: "running" | "done" | "failed" | "refused"; detail: string | null }
export interface Approval { call: McpCall; answer: (allowed: boolean) => void }

export interface McpState {
  status: McpStatus | null;
  /** Newest first. */
  log: readonly LogEntry[];
  approvals: readonly Approval[];
}

export const mcpStore = createStore<McpState>()(() => ({ status: null, log: [], approvals: [] }));
export const setMcpStatus = (status: McpStatus) => mcpStore.setState({ status });

const LOG_LIMIT = 200;
const BUSY_WAIT = 5_000;

const updateLog = (id: number, patch: Partial<LogEntry>) =>
  mcpStore.setState((s) => ({ log: s.log.map((e) => (e.id === id ? { ...e, ...patch } : e)) }));

// Transactions

/** `split`: something else happened in between, so it is no longer a single step. */
interface Transaction { key: string; changes: number; split: boolean }
const transactions = new Map<string, Transaction>();

function contextFor(clientId: string): ToolContext {
  return {
    mergeKey: transactions.get(clientId)?.key ?? null,
    transaction(action) {
      const open = transactions.get(clientId);
      if (action === "begin") {
        if (open) throw new ToolError("A transaction is already running. Commit it or roll it back first.");
        transactions.set(clientId, { key: `mcp:${createId()}`, changes: 0, split: false });
        return;
      }
      if (!open) throw new ToolError("No transaction is running.");
      transactions.delete(clientId);
      if (action === "rollback" && open.changes > 0) {
        if (open.split || documentStore.getState().history?.mergeKey !== open.key)
          throw new ToolError("The user has edited the presentation in the meantime, so nothing was rolled back. The transaction has ended.");
        undoChange();
      }
      sealHistory();
    },
  };
}

/** Never changes the document while the user drags something or types. */
export async function untilIdle(): Promise<void> {
  const busy = () => documentStore.getState().preview !== null || editorStore.getState().editing !== null || editorStore.getState().confirm !== null;
  const end = Date.now() + BUSY_WAIT;
  while (busy()) {
    if (Date.now() > end) throw new ToolError("The user is editing right now. Try again shortly.");
    await new Promise((r) => setTimeout(r, 100));
  }
}

const cancelled = new Set<number>();
let queue: Promise<unknown> = Promise.resolve();

async function askUser(call: McpCall): Promise<boolean> {
  const allowed = await new Promise<boolean>((answer) => mcpStore.setState((s) => ({ approvals: [...s.approvals, { call, answer }] })));
  mcpStore.setState((s) => ({ approvals: s.approvals.filter((a) => a.call.id !== call.id) }));
  return allowed;
}

/** Exported for tests. */
export async function handleCall(call: McpCall): Promise<McpReply> {
  mcpStore.setState((s) => ({ log: [{ id: call.id, time: Date.now(), clientName: call.clientName, tool: call.tool, outcome: "running" as const, detail: null }, ...s.log].slice(0, LOG_LIMIT) }));
  const refuse = (message: string): McpReply => {
    updateLog(call.id, { outcome: "refused", detail: message });
    return { type: "error", message };
  };
  const tool = TOOLS.find((x) => x.name === call.tool);
  if (!tool) return refuse("There is no tool with this name.");
  if (call.ask && !(await askUser(call))) return refuse("The user refused this.");

  const work = queue.then(async (): Promise<McpReply> => {
    // The other side has stopped waiting, so the change would come as a surprise.
    if (cancelled.delete(call.id)) return refuse("Cancelled.");
    if (!tool.readOnly) await untilIdle();
    const before = documentStore.getState().history?.present;
    const running = transactions.get(call.clientId);
    if (running && running.changes > 0 && documentStore.getState().history?.mergeKey !== running.key) running.split = true;
    const result = await tool.run(call.arguments, contextFor(call.clientId));
    const open = transactions.get(call.clientId);
    if (open && documentStore.getState().history?.present !== before) open.changes++;
    updateLog(call.id, { outcome: "done" });
    return { type: "result", ...result };
  }).catch((e: unknown): McpReply => {
    if (!(e instanceof ToolError)) console.warn(e);
    const message = e instanceof ToolError ? e.message : "PlanaSlyde could not do this because of an internal error.";
    updateLog(call.id, { outcome: "failed", detail: message });
    return { type: "error", message };
  });
  queue = work;
  return work;
}

function cancel(id: number): void {
  const approval = mcpStore.getState().approvals.find((a) => a.call.id === id);
  if (approval) approval.answer(false);
  else if (mcpStore.getState().log.some((e) => e.id === id && e.outcome === "running")) cancelled.add(id);
}

export function startMcp(bridge: McpBridge | null = platform.mcp): void {
  if (!bridge) return;
  bridge.listen((event) => {
    if (event.type === "cancel") cancel(event.id);
    else void handleCall(event).then((reply) => bridge.reply(event.id, reply)).catch(console.warn);
  });
  bridge.ready(describeTools()).then(setMcpStatus, console.warn);
}

/** Switches the server off, which ends all connections at once. */
export const toolLabel = (name: string): string => {
  const key = `tool.${name}`;
  return key in MESSAGES.ja ? t(key as MessageKey) : name;
};

/** Names of the slides and objects a call is about. Ids alone mean nothing to people. */
export function affectedNames({ arguments: args }: McpCall): string[] {
  const doc = currentDocument(documentStore.getState());
  if (!doc || typeof args !== "object" || args === null) return [];
  const { slideId, slideIds, objectIds } = args as Record<string, unknown>;
  const list = (v: unknown) => (Array.isArray(v) ? v.filter((x): x is string => typeof x === "string") : []);
  // Every object has some names of its own, such as "constructor", and none of them is a slide.
  const slideOf = (id: unknown) => (typeof id === "string" && Object.hasOwn(doc.slides, id) ? doc.slides[id] : undefined);
  const slide = slideOf(slideId);
  const objects = slide?.nodes.filter((o) => list(objectIds).includes(o.id)) ?? [];
  const numbered = (id: string) => {
    const found = slideOf(id);
    return found ? [`${doc.slideOrder.indexOf(id) + 1}. ${found.name}`] : [];
  };
  return [...list(slideIds).flatMap(numbered), ...(slide ? numbered(slide.id) : []), ...objects.map((o) => (o.type === "text" ? `${o.name}: ${o.text.slice(0, 60)}` : o.name))];
}

export async function disconnectAll(): Promise<void> {
  const { status, approvals } = mcpStore.getState();
  approvals.forEach((a) => a.answer(false));
  if (platform.mcp && status) setMcpStatus(await platform.mcp.configure(false, status.port));
}
