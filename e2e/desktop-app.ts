import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";

export const EXE = resolve("src-tauri/target/release/planaslyde.exe");

export interface App { page: Page; errors: string[]; startup: number; process: ChildProcess; close(): Promise<void> }

export async function launch(file: string, port: number): Promise<App> {
  const profile = mkdtempSync(join(tmpdir(), "plana-profile-"));
  const started = performance.now();
  const process = spawn(EXE, [file], {
    env: { ...globalThis.process.env, WEBVIEW2_ADDITIONAL_BROWSER_ARGUMENTS: `--remote-debugging-port=${port}`, WEBVIEW2_USER_DATA_FOLDER: profile },
  });
  const exited = new Promise((done) => process.once("exit", done));
  let browser;
  while (!browser) {
    if (performance.now() - started > 15_000) throw new Error("The app did not start");
    browser = await chromium.connectOverCDP(`http://127.0.0.1:${port}`).catch(() => new Promise<undefined>((r) => setTimeout(r, 50)));
  }
  const page = browser.contexts()[0]?.pages()[0] as Page;
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => m.type() === "error" && errors.push(m.text()));
  await page.getByRole("tab").first().waitFor({ timeout: 10_000 });
  const startup = performance.now() - started;
  return {
    page, errors, startup, process,
    async close() {
      await page.evaluate((path) => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> } }).__TAURI_INTERNALS__.invoke("remove_recent", { path }), file).catch(() => undefined);
      process.kill();
      await exited;
      await new Promise((r) => setTimeout(r, 500));
      rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
    },
  };
}

export const invoke = (page: Page, command: string, args: unknown) =>
  page.evaluate(
    ([c, a]) => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> } }).__TAURI_INTERNALS__.invoke(c as string, a).then(() => "allowed", (e: unknown) => JSON.stringify(e)),
    [command, args],
  );
