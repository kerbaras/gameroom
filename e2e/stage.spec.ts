import { expect, test } from "@playwright/test";
import { build } from "esbuild";

/** The shared stage on its own in a page, with `window.drawRow` from `stage.page.ts`. */
let script: string;
test.beforeAll(async () => {
  const built = await build({
    entryPoints: ["e2e/stage.page.ts"],
    bundle: true,
    format: "iife",
    write: false,
    logLevel: "silent",
  });
  script = built.outputFiles[0]!.text;
});

for (const order of [
  ["webgl"],
  ["canvas"],
  ["canvas", "webgl"],
  ["webgl", "canvas", "webgl"],
] as const) {
  test(`Stage: every picture is drawn from its own texture on ${order.join(", then ")}`, async ({
    page,
  }) => {
    await page.setContent("<body></body>");
    await page.addScriptTag({ content: script });
    for (const renderer of order) {
      expect(
        await page.evaluate((asked) => window.drawRow(asked), renderer),
      ).toEqual({ renderer, wrong: [] });
    }
  });
}
