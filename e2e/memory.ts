import { execFileSync } from "node:child_process";

/** Private memory of the app and its WebView2 processes in MB. */
export function memory(pid: number | undefined): number {
  const script = `$all = Get-CimInstance Win32_Process; $ids = @(${pid}); do { $n = $ids.Count; $ids += @($all | Where-Object { $_.ParentProcessId -in $ids -and $_.ProcessId -notin $ids } | ForEach-Object ProcessId) } while ($ids.Count -gt $n); ($all | Where-Object ProcessId -in $ids | Measure-Object PrivatePageCount -Sum).Sum`;
  return Math.round(Number(execFileSync("powershell", ["-NoProfile", "-Command", script], { encoding: "utf8" })) / 2 ** 20);
}
