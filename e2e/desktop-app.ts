import { execFile, spawn, type ChildProcess } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { chromium, type Page } from "@playwright/test";

export const EXE = resolve("src-tauri/target/release/planaslyde.exe");

export interface App { page: Page; errors: string[]; startup: number; process: ChildProcess; /** Leaves no recovery copy behind. */ close(): Promise<void>; /** Ends like after a power failure. */ crash(): Promise<void> }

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
  const crash = async () => {
    await page.evaluate((path) => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> } }).__TAURI_INTERNALS__.invoke("remove_recent", { path }), file).catch(() => undefined);
    process.kill();
    await exited;
    await new Promise((r) => setTimeout(r, 500));
    rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 });
  };
  return {
    page, errors, startup, process, crash,
    async close() {
      await invoke(page, "clear_recovery", {}).catch(() => undefined);
      await crash();
      // The versions of the test file, in a folder that is named like in versions.rs.
      const versions = createHash("sha256").update(file.toLowerCase()).digest("hex").slice(0, 32);
      rmSync(join(globalThis.process.env.APPDATA ?? "", "org.planaslyde.app", "versions", versions), { recursive: true, force: true });
      // It may have been writing one just then. The names end with the id of the process.
      const folder = join(globalThis.process.env.APPDATA ?? "", "org.planaslyde.app", "recovery");
      for (const name of existsSync(folder) ? readdirSync(folder) : []) if (name.includes(`-${process.pid}.`)) rmSync(join(folder, name), { recursive: true, force: true });
    },
  };
}

export const invoke = (page: Page, command: string, args: unknown) =>
  page.evaluate(
    ([c, a]) => (window as unknown as { __TAURI_INTERNALS__: { invoke(c: string, a: unknown): Promise<unknown> } }).__TAURI_INTERNALS__.invoke(c as string, a).then(() => "allowed", (e: unknown) => JSON.stringify(e)),
    [command, args],
  );

/** Fills in the native dialog of the app through UI Automation, without touching mouse, keyboard or other windows. */
export function answerDialog(pid: number | undefined, path: string, field: string): Promise<string> {
  const script = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
function Find($root, $scope, $property, $value) { $root.FindFirst($scope, (New-Object System.Windows.Automation.PropertyCondition $property, $value)) }
$dialog = $null
for ($i = 0; $i -lt 50 -and -not $dialog; $i++) {
  Start-Sleep -Milliseconds 200
  # The app also has windows without a face. Their order is not fixed.
  foreach ($main in $A::RootElement.FindAll($T::Children, (New-Object System.Windows.Automation.PropertyCondition $A::ProcessIdProperty, ${pid}))) {
    if (-not $dialog) { $dialog = Find $main $T::Subtree $A::ClassNameProperty '#32770' }
  }
}
if (-not $dialog) { throw 'no dialog' }
Start-Sleep -Milliseconds 500
$edit = $null
foreach ($e in $dialog.FindAll($T::Descendants, (New-Object System.Windows.Automation.PropertyCondition $A::AutomationIdProperty, '${field}'))) { if ($e.Current.ClassName -eq 'Edit') { $edit = $e } }
if (-not $edit) { throw 'no field' }
$send = Add-Type -PassThru -Name Send -Namespace Plana -MemberDefinition '[DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageW(IntPtr w, uint m, IntPtr a, string t); [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern IntPtr SendMessageW(IntPtr w, uint m, IntPtr n, System.Text.StringBuilder t); [DllImport("user32.dll")] public static extern bool PostMessageW(IntPtr w, uint m, IntPtr a, IntPtr b);'
$field = [IntPtr]$edit.Current.NativeWindowHandle
[void]$send::SendMessageW($field, 0x000C, [IntPtr]::Zero, $env:PLANA_PATH)
Start-Sleep -Milliseconds 200
# Saving anywhere else would leave files in the folders of whoever runs the test.
$text = New-Object System.Text.StringBuilder 1024
[void]$send::SendMessageW($field, 0x000D, [IntPtr]1024, $text)
$value = $text.ToString()
if ($value -ne $env:PLANA_PATH) { throw "the field contains $value" }
$ok = $null
foreach ($e in $dialog.FindAll($T::Children, (New-Object System.Windows.Automation.PropertyCondition $A::AutomationIdProperty, '1'))) { if ($e.Current.ClassName -eq 'Button') { $ok = $e } }
[void]$send::PostMessageW([IntPtr]$ok.Current.NativeWindowHandle, 0x00F5, [IntPtr]::Zero, [IntPtr]::Zero)
'done'`;
  return new Promise((resolve, reject) =>
    execFile("powershell", ["-NoProfile", "-Command", script], { env: { ...process.env, PLANA_PATH: path }, timeout: 30_000 }, (e, out, err) => (e ? reject(new Error(err || e.message)) : resolve(out.trim()))));
}
