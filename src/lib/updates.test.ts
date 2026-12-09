import { expect, test } from "nsh/test";
import type { AppUpdate } from "nsh/updater";
import { createBackgroundCheck } from "./updates";

function update(version: string): AppUpdate {
  return { version, url: `https://example.com/${version}.zip`, canInstall: true, shell: false };
}

test("a background check offers each new version once", async () => {
  let latest: AppUpdate | null = null;
  let prompts = 0;
  const run = createBackgroundCheck({
    enabled: () => true,
    check: async () => latest,
    prompt: async () => void prompts++,
  });
  await run();
  expect(prompts).toBe(0);
  latest = update("1.1.0");
  await run();
  await run();
  expect(prompts).toBe(1);
  latest = update("1.2.0");
  await run();
  expect(prompts).toBe(2);
});

test("a failed background check stays quiet and tries again later", async () => {
  let online = false;
  let prompts = 0;
  const run = createBackgroundCheck({
    enabled: () => true,
    check: async () => {
      if (!online) throw new Error("offline");
      return update("1.1.0");
    },
    prompt: async () => void prompts++,
  });
  await run();
  expect(prompts).toBe(0);
  online = true;
  await run();
  expect(prompts).toBe(1);
});

test("no background check when automatic updates are off", async () => {
  let checks = 0;
  const run = createBackgroundCheck({
    enabled: () => false,
    check: async () => {
      checks++;
      return update("1.1.0");
    },
    prompt: async () => {},
  });
  await run();
  expect(checks).toBe(0);
});
