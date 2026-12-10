import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import path from 'node:path';

import type {
  PreviewBuildResult,
  PreviewHealthState,
  PreviewIssue,
  PreviewState,
  PreviewVerificationReport,
  PreviewVerificationState,
  PreviewViewportResult,
} from './types';

export interface PreviewViewport {
  name: PreviewViewportResult['name'];
  width: number;
  height: number;
}

export const PREVIEW_VIEWPORTS: PreviewViewport[] = [
  { name: 'iphone-xr', width: 414, height: 896 },
  { name: 'android-phone', width: 360, height: 800 },
  { name: 'ipad', width: 768, height: 1024 },
  { name: 'desktop', width: 1440, height: 900 },
  { name: 'landscape', width: 896, height: 414 },
];

export interface BrowserVerificationInput {
  previewId: string;
  projectName: string;
  previewUrl: string;
  grant: string;
  screenshotDir: string;
  screenshotRelativeDir: string;
  build: PreviewBuildResult;
  runtimeState: PreviewState;
  healthStatus: PreviewHealthState;
  timeoutMs: number;
  viewports?: PreviewViewport[];
}

function issue(
  kind: PreviewIssue['kind'],
  message: string,
  source: string | null,
  evidence: string | null,
  suggestedAction: string,
): PreviewIssue {
  return { kind, message, source, evidence, suggestedAction };
}

export async function verifyPreviewInBrowser(
  input: BrowserVerificationInput,
): Promise<PreviewVerificationReport> {
  const timestamp = new Date().toISOString();
  const limitations = [
    'A screenshot proves the page rendered at verification time; it is not proof that every feature works.',
    'This is not accessibility, usability or cross-browser certification.',
    'Only the preview origin is reachable; external navigation and network calls are blocked.',
  ];
  const viewports = input.viewports ?? PREVIEW_VIEWPORTS;
  let browser;
  try {
    const { chromium } = await import('playwright');
    browser = await chromium.launch({ headless: true });
  } catch (error) {
    return {
      previewId: input.previewId,
      projectName: input.projectName,
      buildStatus: input.build.state,
      runtimeStatus: input.runtimeState,
      healthStatus: input.healthStatus,
      browserStatus: 'unavailable',
      pageTitle: null,
      httpStatus: null,
      javascriptErrors: [],
      failedAssets: [],
      screenshots: [],
      testedViewports: [],
      timestamp,
      limitations: [...limitations, 'A browser runtime is not installed or could not start.'],
      issues: [
        issue(
          'browser',
          'Browser verification is unavailable.',
          null,
          error instanceof Error ? error.message : null,
          'Install the Playwright Chromium runtime and rerun verification.',
        ),
      ],
    };
  }

  const appOrigin = new URL(input.previewUrl).origin;
  const prefix = new URL(input.previewUrl).pathname;
  const results: PreviewViewportResult[] = [];
  const allJavascriptErrors: string[] = [];
  const allFailedAssets: string[] = [];
  const issues: PreviewIssue[] = [];

  try {
    await mkdir(input.screenshotDir, { recursive: true, mode: 0o700 });
    for (const viewport of viewports) {
      const context = await browser.newContext({
        viewport: { width: viewport.width, height: viewport.height },
        deviceScaleFactor: 1,
        extraHTTPHeaders: { 'x-ae-preview-grant': input.grant },
      });
      await context.route('**/*', async (route) => {
        const requestUrl = new URL(route.request().url());
        if (requestUrl.protocol === 'data:' || requestUrl.protocol === 'blob:') {
          await route.continue();
          return;
        }
        if (requestUrl.origin !== appOrigin || !requestUrl.pathname.startsWith(prefix)) {
          await route.abort('blockedbyclient');
          return;
        }
        await route.continue();
      });
      const page = await context.newPage();
      const consoleErrors: string[] = [];
      const pageErrors: string[] = [];
      const failedRequests: string[] = [];
      page.on('console', (message) => {
        if (message.type() === 'error') consoleErrors.push(message.text().slice(0, 2_000));
      });
      page.on('pageerror', (error) => pageErrors.push(error.message.slice(0, 2_000)));
      page.on('requestfailed', (request) => {
        const failure = request.failure()?.errorText ?? 'request failed';
        if (!failure.includes('ERR_ABORTED')) {
          failedRequests.push(`${request.url().slice(0, 500)} (${failure})`);
        }
      });

      let httpStatus: number | null = null;
      let title: string | null = null;
      let blank = true;
      let screenshotPath: string | null = null;
      let screenshotHash: string | null = null;
      try {
        const response = await page.goto(input.previewUrl, {
          waitUntil: 'load',
          timeout: input.timeoutMs,
        });
        httpStatus = response?.status() ?? null;
        await page.waitForTimeout(400);
        title = (await page.title()) || null;
        const text = (
          await page
            .locator('body')
            .innerText()
            .catch(() => '')
        ).trim();
        const hasVisual = await page
          .locator('img, canvas, svg, video')
          .first()
          .isVisible()
          .catch(() => false);
        blank = text.length < 10 && !hasVisual;
        const fileName = `${viewport.name}.png`;
        screenshotPath = path.join(input.screenshotRelativeDir, fileName);
        const absolute = path.join(input.screenshotDir, fileName);
        await page.screenshot({ path: absolute, fullPage: true });
        screenshotHash = createHash('sha256')
          .update(await readFile(absolute))
          .digest('hex');
      } catch (error) {
        pageErrors.push(
          error instanceof Error ? error.message.slice(0, 2_000) : 'Navigation failed.',
        );
      }

      const viewportResult: PreviewViewportResult = {
        name: viewport.name,
        width: viewport.width,
        height: viewport.height,
        httpStatus,
        title,
        blank,
        consoleErrors,
        pageErrors,
        failedRequests,
        screenshotPath,
        screenshotHash,
      };
      results.push(viewportResult);
      allJavascriptErrors.push(...pageErrors);
      allFailedAssets.push(...failedRequests);
      if (httpStatus === null || httpStatus < 200 || httpStatus >= 400) {
        issues.push(
          issue(
            'browser',
            `The preview did not load successfully at ${viewport.width}×${viewport.height}.`,
            input.previewUrl,
            `HTTP ${httpStatus ?? 'none'}`,
            'Inspect the preview logs and the project index.html.',
          ),
        );
      }
      if (blank) {
        issues.push(
          issue(
            'browser',
            `The preview rendered a blank page at ${viewport.width}×${viewport.height}.`,
            input.previewUrl,
            null,
            'Check the entry HTML and whether the application mounts correctly.',
          ),
        );
      }
      if (pageErrors.length > 0) {
        issues.push(
          issue(
            'browser',
            'JavaScript page errors were detected.',
            input.previewUrl,
            pageErrors[0] ?? null,
            'Open the browser console evidence and fix the first runtime error.',
          ),
        );
      }
      if (consoleErrors.length > 0) {
        issues.push(
          issue(
            'console',
            'Console errors were detected.',
            input.previewUrl,
            consoleErrors[0] ?? null,
            'Review the console messages; some may come from optional assets.',
          ),
        );
      }
      if (failedRequests.length > 0) {
        issues.push(
          issue(
            'asset',
            'Local asset requests failed.',
            input.previewUrl,
            failedRequests[0] ?? null,
            'Verify asset paths and the output directory contents.',
          ),
        );
      }
      await context.close();
    }
  } finally {
    await browser.close();
  }

  const primary = results[0];
  const browserStatus: PreviewVerificationState =
    issues.length > 0 || results.length === 0 ? 'failed' : 'passed';
  return {
    previewId: input.previewId,
    projectName: input.projectName,
    buildStatus: input.build.state,
    runtimeStatus: input.runtimeState,
    healthStatus: input.healthStatus,
    browserStatus,
    pageTitle: primary?.title ?? null,
    httpStatus: primary?.httpStatus ?? null,
    javascriptErrors: allJavascriptErrors,
    failedAssets: allFailedAssets,
    screenshots: results
      .filter((result) => result.screenshotPath && result.screenshotHash)
      .map((result) => ({
        viewport: result.name,
        path: result.screenshotPath as string,
        hash: result.screenshotHash as string,
      })),
    testedViewports: results,
    timestamp,
    limitations,
    issues,
  };
}
