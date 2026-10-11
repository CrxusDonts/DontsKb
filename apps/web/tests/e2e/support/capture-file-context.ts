import type { BrowserContext, Page, PlaywrightWorkerArgs } from '@playwright/test';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

/** WebKit's temporary private context cannot persist Blob/File in this runner.
 * Use a fresh ordinary profile only for the attachment durability scenario.
 * https://bugs.webkit.org/show_bug.cgi?id=188438
 */
export async function withCaptureFileContext(
  fixture: {
    browserName: string;
    playwright: PlaywrightWorkerArgs['playwright'];
    context: BrowserContext;
    page: Page;
    baseURL: string | undefined;
  },
  run: (context: BrowserContext, page: Page) => Promise<void>,
): Promise<void> {
  if (fixture.browserName !== 'webkit') {
    await run(fixture.context, fixture.page);
    return;
  }
  const profile = await mkdtemp(join(tmpdir(), 'dontskb-capture-files-'));
  let context: BrowserContext | undefined;
  try {
    const opened = await fixture.playwright.webkit.launchPersistentContext(profile, {
      ...(fixture.baseURL === undefined ? {} : { baseURL: fixture.baseURL }),
      reducedMotion: 'reduce',
      viewport: { width: 375, height: 667 },
    });
    context = opened;
    // No trace or HAR is recorded. The caller routes every API to synthetic fixtures.
    await run(opened, await opened.newPage());
  } finally {
    try {
      await context?.close();
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  }
}
