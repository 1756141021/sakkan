import { chromium, type LaunchOptions } from 'playwright-core';

export async function launchLocalChrome() {
  const choices: LaunchOptions[] = [{ channel: 'chrome' }, { channel: 'msedge' }];
  const executablePath = process.env.PARALLEL_CHROME;
  if (executablePath) choices.push({ executablePath });
  for (const choice of choices) {
    try {
      return await chromium.launch({ ...choice, chromiumSandbox: true, timeout: 10_000 });
    } catch {
      // A channel can be absent, or installed but not usable in this environment.
    }
  }
}
