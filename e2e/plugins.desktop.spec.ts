import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "@playwright/test";
import { launch } from "./desktop-app";
import { createPlanaFile } from "./plana-file";
import { checkPlugins } from "./plugin-steps";

// The application has a content security policy, which the browser version has not.
test("runs plugins under the security policy of the application", async () => {
  const folder = mkdtempSync(join(tmpdir(), "plana-plugins-"));
  const file = join(folder, "plugins.plana");
  writeFileSync(file, createPlanaFile({ slides: 1, nodesPerSlide: 1 }));
  const app = await launch(file, 9391);
  const saved = await app.page.evaluate(() => localStorage.getItem("planaslyde.plugins"));
  try {
    await checkPlugins(app.page);
  } finally {
    await app.page.evaluate((old) => (old === null ? localStorage.removeItem("planaslyde.plugins") : localStorage.setItem("planaslyde.plugins", old)), saved);
    await app.close();
    rmSync(folder, { recursive: true, force: true });
  }
});
