import { execFile } from "node:child_process";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { invoke, launch } from "./desktop-app";
import { createPlanaFile } from "./plana-file";

let folder: string;
test.beforeAll(() => {
  folder = mkdtempSync(join(tmpdir(), "plana-e2e-"));
});
test.afterAll(() => rmSync(folder, { recursive: true, force: true }));

/** Fills in the native dialog of the app through UI Automation, without touching mouse, keyboard or other windows. */
function answerDialog(pid: number | undefined, path: string, field: string): Promise<string> {
  const script = `
Add-Type -AssemblyName UIAutomationClient, UIAutomationTypes
$A = [System.Windows.Automation.AutomationElement]; $T = [System.Windows.Automation.TreeScope]
function Find($root, $scope, $property, $value) { $root.FindFirst($scope, (New-Object System.Windows.Automation.PropertyCondition $property, $value)) }
$main = $null; $dialog = $null
for ($i = 0; $i -lt 50 -and -not $dialog; $i++) {
  Start-Sleep -Milliseconds 200
  $main = Find $A::RootElement $T::Children $A::ProcessIdProperty ${pid}
  if ($main) { $dialog = Find $main $T::Subtree $A::ClassNameProperty '#32770' }
  if (-not $dialog -and $main -and $main.Current.ClassName -eq '#32770') { $dialog = $main }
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

test("exports to the place chosen in the dialog, and nowhere else", async () => {
  const file = join(folder, "export.plana");
  writeFileSync(file, createPlanaFile({ slides: 3, nodesPerSlide: 6 }));
  const app = await launch(file, 9353);
  try {
    const { page } = app;
    // Without a dialog there is nothing to write to.
    expect(await invoke(page, "write_export", [1, 2, 3])).toContain("bad-request");
    await page.keyboard.press("Control+e");
    const pdf = join(folder, "結果.pdf");
    await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
    await answerDialog(app.process.pid, pdf, "1001");
    await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toBeVisible({ timeout: 20_000 });
    await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toContainText(pdf);
    const content = readFileSync(pdf).toString("latin1");
    expect(content).toContain("/Count 3/");
    expect(content.trimEnd().endsWith("%%EOF")).toBe(true);
    await page.getByRole("button", { name: "閉じる" }).click();

    await page.keyboard.press("Control+e");
    await page.getByRole("button", { name: "PNG", exact: true }).click();
    await page.getByRole("button", { name: "保存先を選ぶ…" }).click();
    await answerDialog(app.process.pid, folder, "1152");
    await expect(page.getByRole("status").filter({ hasText: "書き出しました" })).toBeVisible({ timeout: 20_000 });
    const pictures = join(folder, "外部ファイル");
    expect(existsSync(pictures)).toBe(true);
    expect(readdirSync(pictures)).toEqual(["外部ファイル 001.png", "外部ファイル 002.png", "外部ファイル 003.png"]);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});

test("opens the presenter window beside the presentation", async () => {
  const file = join(folder, "present.plana");
  writeFileSync(file, createPlanaFile({ slides: 3, nodesPerSlide: 6 }));
  const app = await launch(file, 9354);
  try {
    const { page } = app;
    const place = () => page.evaluate(() => ({ x: window.screenX, y: window.screenY, width: window.innerWidth }));
    const before = await place();
    await page.getByRole("button", { name: "発表の設定" }).click();
    await page.getByRole("menuitemcheckbox", { name: "発表者ツールを使う" }).click();
    await page.getByRole("menuitem", { name: "最初から発表" }).click();
    const context = page.context();
    await expect.poll(() => context.pages().length).toBe(2);
    const view = context.pages().find((p) => p !== page);
    if (!view) throw new Error("No presenter window");
    await expect(view.getByText("1 / 3")).toBeVisible();
    await expect(view.getByRole("img")).toHaveCount(2);
    // It belongs to no capability and may not call anything.
    expect(await invoke(view, "list_recent", {})).not.toBe("allowed");
    expect(await invoke(view, "write_export", {})).not.toBe("allowed");

    const fullscreen = () => page.evaluate(() => window.innerWidth === window.screen.width && window.innerHeight === window.screen.height);
    await expect.poll(fullscreen).toBe(true);
    const left = (p: typeof page) => p.evaluate(() => (window.screen as unknown as { availLeft: number }).availLeft);
    const several = (await view.getByRole("button", { name: "画面を入れ替える" }).count()) > 0;
    console.log(JSON.stringify({ several, audience: await left(page), presenter: await left(view) }));
    await view.screenshot({ path: "test-results/presenter-desktop.png" });
    if (several) {
      const [audience, presenter] = [await left(page), await left(view)];
      expect(audience).not.toBe(presenter);
      await view.getByRole("button", { name: "画面を入れ替える" }).click();
      await expect.poll(() => left(page)).toBe(presenter);
      await expect.poll(() => left(view)).toBe(audience);
      await expect.poll(fullscreen).toBe(true);
      // The window grows to its new display. A click before that would miss the button.
      await expect.poll(() => view.evaluate(() => window.outerWidth >= window.screen.availWidth)).toBe(true);
    }
    await view.getByRole("button", { name: "次のスライド" }).click();
    await expect(view.getByText("2 / 3")).toBeVisible();
    await view.getByRole("button", { name: "発表を終了" }).click();
    await expect.poll(() => context.pages().length).toBe(1);
    await expect(page.getByRole("dialog", { name: "発表中の画面" })).toHaveCount(0);
    // The editor is back where it was.
    await expect.poll(place).toEqual(before);
    expect(app.errors).toEqual([]);
  } finally {
    await app.close();
  }
});
