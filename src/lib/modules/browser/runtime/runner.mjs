import { createHash } from 'node:crypto';
import { mkdir, readFile } from 'node:fs/promises';
import { chromium } from 'playwright';

const MAX_ELEMENTS = 200;
const MAX_TEXT = 20_000;
const MAX_EVENTS = 100;
const MAX_EVENT_TEXT = 2_000;

let browser;
let context;
let page;
let policy;
let lastStatus = null;
let consoleEvents = [];
let pageErrors = [];
let networkEvents = [];
let responseEvents = new Map();
let shuttingDown = false;

function safeText(value) {
  if (typeof value !== 'string') return '';
  const text = value
    // eslint-disable-next-line no-control-regex -- strip control characters from browser diagnostics.
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, '')
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{8,}/gi, 'Bearer [redacted]')
    .replace(/\bBasic\s+[A-Za-z0-9+/=]{8,}/gi, 'Basic [redacted]')
    .replace(
      /\beyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}\b/g,
      '[redacted-jwt]',
    );
  return text.length > MAX_EVENT_TEXT ? `${text.slice(0, MAX_EVENT_TEXT)}…` : text;
}

function safeUrl(raw) {
  try {
    const url = new URL(raw);
    url.username = '';
    url.password = '';
    url.hash = '';
    for (const key of [...url.searchParams.keys()]) url.searchParams.set(key, '[redacted]');
    return url.toString();
  } catch {
    return '[invalid-url]';
  }
}

function pushBounded(list, value) {
  list.push(value);
  if (list.length > MAX_EVENTS) list.splice(0, list.length - MAX_EVENTS);
}

function resetEvents() {
  consoleEvents = [];
  pageErrors = [];
  networkEvents = [];
  responseEvents = new Map();
}

function takeEvents() {
  const value = {
    console: consoleEvents,
    pageErrors,
    network: networkEvents,
  };
  resetEvents();
  return value;
}

function pageSummary() {
  return {
    url: page ? page.url() : null,
    title: page ? page.title().catch(() => '') : null,
    status: lastStatus,
  };
}

function allowedUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === 'data:' || url.protocol === 'blob:' || url.protocol === 'about:')
    return true;
  if (!policy || url.origin !== policy.allowedOrigin) return false;
  return url.pathname.startsWith(policy.allowedPathPrefix);
}

function resolveLocator(locator) {
  if (!locator) throw new Error('A locator is required for this action.');
  let value;
  if (locator.strategy === 'role') {
    value = page.getByRole(locator.role, {
      name: locator.name,
      exact: locator.exact === true,
    });
  } else if (locator.strategy === 'label') {
    value = page.getByLabel(locator.value, { exact: locator.exact === true });
  } else if (locator.strategy === 'placeholder') {
    value = page.getByPlaceholder(locator.value, { exact: locator.exact === true });
  } else if (locator.strategy === 'testId') {
    value = page.getByTestId(locator.value);
  } else if (locator.strategy === 'css') {
    value = page.locator(locator.value);
  } else {
    throw new Error('Unsupported locator strategy.');
  }
  return typeof locator.index === 'number' ? value.nth(locator.index) : value;
}

async function requireSingle(locator) {
  const resolved = resolveLocator(locator);
  const count = await resolved.count();
  if (count === 0) throw new Error('The target element was not found.');
  if (count > 1 && typeof locator.index !== 'number') {
    throw new Error(
      `The target is ambiguous (${count} matches). Use a more specific locator or an index.`,
    );
  }
  return resolved;
}

async function installObservers(targetPage) {
  targetPage.on('console', (message) => {
    const type = message.type();
    if (type !== 'error' && type !== 'warning') return;
    const location = message.location();
    pushBounded(consoleEvents, {
      type,
      text: safeText(message.text()),
      location:
        location && location.url
          ? `${safeUrl(location.url)}:${location.lineNumber ?? 0}:${location.columnNumber ?? 0}`
          : null,
      pageUrl: safeUrl(targetPage.url()),
      at: new Date().toISOString(),
    });
  });
  targetPage.on('pageerror', (error) => {
    pushBounded(pageErrors, safeText(error?.message ?? String(error)));
  });
  targetPage.on('request', (request) => {
    responseEvents.set(request, { startedAt: Date.now() });
  });
  targetPage.on('response', (response) => {
    const request = response.request();
    const started = responseEvents.get(request)?.startedAt ?? null;
    lastStatus = response.status();
    pushBounded(networkEvents, {
      method: request.method(),
      url: safeUrl(request.url()),
      status: response.status(),
      resourceType: request.resourceType(),
      failure: null,
      durationMs: started === null ? null : Date.now() - started,
      at: new Date().toISOString(),
    });
  });
  targetPage.on('requestfailed', (request) => {
    const started = responseEvents.get(request)?.startedAt ?? null;
    const failure = request.failure()?.errorText ?? 'request failed';
    pushBounded(networkEvents, {
      method: request.method(),
      url: safeUrl(request.url()),
      status: null,
      resourceType: request.resourceType(),
      failure: safeText(failure),
      durationMs: started === null ? null : Date.now() - started,
      at: new Date().toISOString(),
    });
  });
}

async function start(command) {
  if (browser) throw new Error('The browser session is already started.');
  policy = {
    allowedOrigin: command.allowedOrigin,
    allowedPathPrefix: command.allowedPathPrefix,
  };
  browser = await chromium.launch({
    headless: true,
    args: ['--no-sandbox', '--disable-dev-shm-usage', '--disable-gpu'],
  });
  context = await browser.newContext({
    viewport: { width: command.viewport.width, height: command.viewport.height },
    deviceScaleFactor: 1,
    locale: 'en-US',
    timezoneId: 'UTC',
    serviceWorkers: 'block',
    acceptDownloads: false,
    javaScriptEnabled: true,
  });
  await context.route('**/*', async (route) => {
    if (allowedUrl(route.request().url())) {
      await route.continue();
    } else {
      await route.abort('blockedbyclient');
    }
  });
  page = await context.newPage();
  page.setDefaultTimeout(command.actionTimeoutMs ?? 5_000);
  await installObservers(page);
  return {
    browserVersion: browser.version(),
    viewport: command.viewport,
  };
}

async function navigate(command) {
  if (!page) throw new Error('The browser page is not ready.');
  if (!allowedUrl(command.url))
    throw new Error('The navigation target is outside the allowed scope.');
  const response = await page.goto(command.url, {
    waitUntil: 'load',
    timeout: command.timeoutMs ?? 10_000,
  });
  lastStatus = response?.status() ?? null;
  await page.waitForTimeout(150);
  if (!allowedUrl(page.url())) throw new Error('The navigation ended outside the allowed scope.');
  return {
    status: lastStatus,
    ...(await pageSummary()),
    title: await page.title(),
  };
}

async function inspectPage() {
  if (!page) throw new Error('The browser page is not ready.');
  const data = await page.evaluate(
    ({ maxElements, maxText }) => {
      const clean = (value) => {
        if (typeof value !== 'string') return '';
        return value.replace(/\s+/g, ' ').trim();
      };
      const text = clean(document.body?.innerText ?? '');
      const labelledBy = (el) => {
        const ids = (el.getAttribute('aria-labelledby') ?? '').split(/\s+/).filter(Boolean);
        return clean(
          ids
            .map((id) => document.getElementById(id)?.textContent ?? '')
            .join(' ')
            .trim(),
        );
      };
      const labelFor = (el) => {
        if (el.labels && el.labels.length > 0) {
          return clean([...el.labels].map((label) => label.innerText).join(' '));
        }
        return clean(el.getAttribute('aria-label') ?? labelledBy(el));
      };
      const accessibleName = (el) =>
        clean(
          el.getAttribute('aria-label') ||
            labelledBy(el) ||
            labelFor(el) ||
            el.getAttribute('placeholder') ||
            el.getAttribute('alt') ||
            el.getAttribute('title') ||
            el.innerText ||
            el.textContent ||
            '',
        ).slice(0, 300);
      const sensitive = (el) => {
        const type = (el.getAttribute('type') ?? '').toLowerCase();
        if (type === 'password') return true;
        const autocomplete = (el.getAttribute('autocomplete') ?? '').toLowerCase();
        if (/cc-|current-password|new-password|one-time-code/.test(autocomplete)) return true;
        return /pass(word)?|secret|token|api[_-]?key|card|cc[-_]?|cvv|cvc|iban|routing|ssn|social[_-]?security|passport|pin\b|credential/i.test(
          [
            el.getAttribute('name'),
            el.getAttribute('id'),
            labelFor(el),
            el.getAttribute('placeholder'),
          ]
            .filter(Boolean)
            .join(' '),
        );
      };
      const locatorFor = (el, role, name) => {
        if (role && name) return { strategy: 'role', role, name };
        const testId = el.getAttribute('data-testid') || el.getAttribute('data-test-id');
        if (testId) return { strategy: 'testId', value: testId };
        if (el.id) return { strategy: 'css', value: `#${CSS.escape(el.id)}` };
        return { strategy: 'css', value: el.tagName.toLowerCase() };
      };
      const element = (el, role = null) => {
        const name = accessibleName(el);
        return {
          tag: el.tagName.toLowerCase(),
          role: role || el.getAttribute('role') || null,
          name,
          text: ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName)
            ? ''
            : clean(el.innerText || el.textContent || '').slice(0, 500),
          href:
            el instanceof HTMLAnchorElement
              ? (() => {
                  try {
                    const url = new URL(el.href);
                    url.username = '';
                    url.password = '';
                    url.hash = '';
                    for (const key of [...url.searchParams.keys()])
                      url.searchParams.set(key, '[redacted]');
                    return url.toString();
                  } catch {
                    return null;
                  }
                })()
              : null,
          type: el.getAttribute('type'),
          label: labelFor(el) || null,
          placeholder: el.getAttribute('placeholder') || null,
          ariaLabel: el.getAttribute('aria-label') || null,
          ariaLabelledBy: el.getAttribute('aria-labelledby') || null,
          disabled: el.disabled === true || el.getAttribute('aria-disabled') === 'true',
          sensitive: sensitive(el),
          locator: locatorFor(el, role, name),
        };
      };
      const all = (selector) => [...document.querySelectorAll(selector)];
      const headings = all('h1,h2,h3,h4,h5,h6')
        .slice(0, maxElements)
        .map((el) => ({
          level: Number(el.tagName.slice(1)),
          text: clean(el.innerText).slice(0, 300),
        }));
      const links = all('a[href]')
        .slice(0, maxElements)
        .map((el) => element(el, 'link'));
      const buttons = all('button,[role="button"],input[type="button"],input[type="submit"]')
        .slice(0, maxElements)
        .map((el) => element(el, 'button'));
      const inputs = all('input:not([type="hidden"]),textarea')
        .slice(0, maxElements)
        .map((el) => element(el, 'textbox'));
      const selects = all('select')
        .slice(0, maxElements)
        .map((el) => element(el, 'combobox'));
      const checkboxes = all('input[type="checkbox"]')
        .slice(0, maxElements)
        .map((el) => element(el, 'checkbox'));
      const radios = all('input[type="radio"]')
        .slice(0, maxElements)
        .map((el) => element(el, 'radio'));
      const landmarks = all(
        'main,nav,header,footer,aside,section[aria-label],section[aria-labelledby],[role="main"],[role="navigation"],[role="banner"],[role="contentinfo"],[role="complementary"]',
      )
        .slice(0, maxElements)
        .map((el) => element(el, el.getAttribute('role') || el.tagName.toLowerCase()));
      const dialogs = all('dialog,[role="dialog"],[role="alertdialog"]')
        .slice(0, maxElements)
        .map((el) => element(el, el.getAttribute('role') || 'dialog'));
      const tables = all('table')
        .slice(0, maxElements)
        .map((el) => ({
          caption: clean(el.querySelector('caption')?.innerText ?? '') || null,
          headers: [...el.querySelectorAll('thead th')]
            .slice(0, 30)
            .map((th) => clean(th.innerText).slice(0, 200)),
          rowCount: el.querySelectorAll('tbody tr').length,
        }));
      return {
        url: location.href,
        title: document.title,
        language: document.documentElement.lang || null,
        visibleText: text.length > maxText ? `${text.slice(0, maxText)}…` : text,
        headings,
        links,
        buttons,
        inputs,
        selects,
        checkboxes,
        radios,
        landmarks,
        dialogs,
        tables,
        counts: {
          links: links.length,
          buttons: buttons.length,
          inputs: inputs.length,
          selects: selects.length,
          checkboxes: checkboxes.length,
          radios: radios.length,
          dialogs: dialogs.length,
          tables: tables.length,
        },
        truncated:
          text.length > maxText ||
          links.length >= maxElements ||
          buttons.length >= maxElements ||
          inputs.length >= maxElements,
        collectedAt: new Date().toISOString(),
      };
    },
    {
      maxElements: policy?.maxPageElements ?? MAX_ELEMENTS,
      maxText: policy?.maxTextChars ?? MAX_TEXT,
    },
  );

  const accessibility = await page.evaluate(() => {
    const findings = [];
    const clean = (value) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');
    const labelFor = (el) => {
      if (el.labels && el.labels.length > 0) {
        return clean([...el.labels].map((label) => label.innerText).join(' '));
      }
      return clean(el.getAttribute('aria-label') ?? '');
    };
    const nameFor = (el) =>
      clean(
        el.getAttribute('aria-label') ||
          labelFor(el) ||
          el.getAttribute('placeholder') ||
          el.getAttribute('alt') ||
          el.getAttribute('title') ||
          el.innerText ||
          '',
      );
    const describe = (el) =>
      `${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}${
        el.getAttribute('name') ? `[name="${el.getAttribute('name')}"]` : ''
      }`;
    if (!document.documentElement.lang) {
      findings.push({
        rule: 'document-language',
        severity: 'warning',
        element: 'html',
        evidence: 'The document has no lang attribute.',
        suggestedCorrection: 'Set the document language, for example lang="en".',
        automated: true,
      });
    }
    const interactive = [
      ...document.querySelectorAll('a,button,input,select,textarea,[role="button"]'),
    ]
      .slice(0, 200)
      .filter((el) => !el.closest('[aria-hidden="true"]'));
    for (const el of interactive) {
      if (el.matches('input[type="hidden"]')) continue;
      if (!nameFor(el)) {
        findings.push({
          rule: 'missing-accessible-name',
          severity: 'serious',
          element: describe(el),
          evidence:
            'The interactive element has no accessible name from a label, aria-label, text, or title.',
          suggestedCorrection: 'Add a visible label or an aria-label that describes the control.',
          automated: true,
        });
      }
    }
    for (const el of document.querySelectorAll('input:not([type="hidden"]),select,textarea')) {
      if (!labelFor(el) && !el.getAttribute('aria-label') && !el.getAttribute('aria-labelledby')) {
        findings.push({
          rule: 'missing-form-label',
          severity: 'serious',
          element: describe(el),
          evidence: 'The form control has no associated label or aria-label.',
          suggestedCorrection: 'Associate a label with for/id, or add an aria-label.',
          automated: true,
        });
      }
    }
    let previous = 0;
    for (const el of document.querySelectorAll('h1,h2,h3,h4,h5,h6')) {
      const level = Number(el.tagName.slice(1));
      if (previous > 0 && level > previous + 1) {
        findings.push({
          rule: 'heading-order',
          severity: 'warning',
          element: describe(el),
          evidence: `Heading level jumped from h${previous} to h${level}.`,
          suggestedCorrection: 'Use heading levels in sequence without skipping levels.',
          automated: true,
        });
      }
      previous = level;
    }
    for (const img of document.querySelectorAll('img:not([alt])')) {
      findings.push({
        rule: 'image-alt',
        severity: 'warning',
        element: describe(img),
        evidence: 'The image has no alt attribute.',
        suggestedCorrection: 'Add alt text, or alt="" for a decorative image.',
        automated: true,
      });
    }
    for (const dialog of document.querySelectorAll('dialog,[role="dialog"],[role="alertdialog"]')) {
      if (!nameFor(dialog) && !dialog.getAttribute('aria-labelledby')) {
        findings.push({
          rule: 'dialog-name',
          severity: 'serious',
          element: describe(dialog),
          evidence: 'The dialog has no accessible name.',
          suggestedCorrection: 'Add aria-labelledby or aria-label to the dialog.',
          automated: true,
        });
      }
    }
    return findings.slice(0, 100);
  });

  return {
    page: data,
    accessibility,
    ...takeEvents(),
  };
}

async function act(command) {
  if (!page) throw new Error('The browser page is not ready.');
  const action = command.action;
  const timeout = command.timeoutMs ?? 5_000;
  let actual = null;
  if (action === 'navigate') {
    if (!command.url || !allowedUrl(command.url))
      throw new Error('The navigation target is outside the allowed scope.');
    const response = await page.goto(command.url, { waitUntil: 'load', timeout });
    lastStatus = response?.status() ?? null;
    actual = `HTTP ${lastStatus ?? 'unknown'} at ${safeUrl(page.url())}`;
  } else if (action === 'back') {
    await page.goBack({ waitUntil: 'load', timeout });
    actual = `Back to ${safeUrl(page.url())}`;
  } else if (action === 'forward') {
    await page.goForward({ waitUntil: 'load', timeout });
    actual = `Forward to ${safeUrl(page.url())}`;
  } else if (action === 'reload') {
    const response = await page.reload({ waitUntil: 'load', timeout });
    lastStatus = response?.status() ?? null;
    actual = `Reloaded with HTTP ${lastStatus ?? 'unknown'}`;
  } else if (action === 'scroll') {
    if (command.locator) {
      const target = await requireSingle(command.locator);
      await target.scrollIntoViewIfNeeded({ timeout });
      actual = 'Scrolled the target into view.';
    } else {
      await page.mouse.wheel(0, Number(command.value) || 500);
      actual = `Scrolled by ${Number(command.value) || 500} pixels.`;
    }
  } else if (action === 'wait') {
    const wait = command.waitFor ?? { type: 'timeout', value: String(timeout) };
    if (wait.type === 'timeout') {
      await page.waitForTimeout(Math.min(Number(wait.value) || 250, timeout));
      actual = 'Wait completed.';
    } else if (wait.type === 'url') {
      await page.waitForURL((url) => url.toString().includes(wait.value ?? ''), { timeout });
      actual = `URL matched ${wait.value ?? ''}.`;
    } else if (wait.type === 'text') {
      await page
        .getByText(wait.value ?? '', { exact: false })
        .first()
        .waitFor({ state: 'visible', timeout });
      actual = `Text became visible: ${wait.value ?? ''}.`;
    } else if (wait.type === 'visible' || wait.type === 'hidden') {
      if (!wait.locator) throw new Error('A locator is required for this wait condition.');
      const target = await requireSingle(wait.locator);
      await target.waitFor({ state: wait.type, timeout });
      actual = `Element became ${wait.type}.`;
    }
  } else if (action === 'inspect') {
    actual = 'Page inspected.';
  } else if (action === 'screenshot') {
    actual = 'Screenshot captured.';
  } else if (action === 'read_text') {
    const target = command.locator ? await requireSingle(command.locator) : page.locator('body');
    actual = safeText((await target.innerText({ timeout })).slice(0, 4_000));
  } else if (action === 'inspect_state') {
    if (!command.locator) throw new Error('A locator is required to inspect element state.');
    const target = await requireSingle(command.locator);
    const visible = await target.isVisible().catch(() => false);
    const enabled = await target.isEnabled().catch(() => false);
    const checked = await target.isChecked().catch(() => null);
    const text = safeText((await target.innerText().catch(() => '')).slice(0, 1_000));
    actual = JSON.stringify({ visible, enabled, checked, text });
  } else {
    if (!command.locator) throw new Error('A locator is required for this action.');
    const target = await requireSingle(command.locator);
    if (action === 'click') {
      await target.click({ timeout });
      actual = 'Clicked the target.';
    } else if (action === 'double_click') {
      await target.dblclick({ timeout });
      actual = 'Double-clicked the target.';
    } else if (action === 'type') {
      await target.fill(command.value ?? '', { timeout });
      actual = 'Filled the target.';
    } else if (action === 'clear') {
      await target.fill('', { timeout });
      actual = 'Cleared the target.';
    } else if (action === 'select') {
      if (!command.option?.label && !command.option?.value)
        throw new Error('A select option is required.');
      await target.selectOption(command.option, { timeout });
      actual = 'Selected the option.';
    } else if (action === 'check') {
      await target.check({ timeout });
      actual = 'Checked the target.';
    } else if (action === 'uncheck') {
      await target.uncheck({ timeout });
      actual = 'Unchecked the target.';
    } else if (action === 'submit') {
      await target.evaluate((form) => form.requestSubmit());
      actual = 'Submitted the form.';
    } else {
      throw new Error(`Unsupported action: ${action}`);
    }
  }
  await page.waitForTimeout(150);
  if (!allowedUrl(page.url())) throw new Error('The action ended outside the allowed scope.');
  return {
    actual,
    status: lastStatus,
    ...(await pageSummary()),
    title: await page.title(),
  };
}

async function assertOutcome(outcome) {
  if (!page) throw new Error('The browser page is not ready.');
  const text = async () =>
    (
      await page
        .locator('body')
        .innerText()
        .catch(() => '')
    ).slice(0, 20_000);
  if (outcome.type === 'url_contains') {
    const actual = page.url();
    return { passed: actual.includes(outcome.value ?? ''), actual };
  }
  if (outcome.type === 'url_matches') {
    const actual = page.url();
    let passed = false;
    try {
      passed = new RegExp(outcome.value ?? '').test(actual);
    } catch {
      throw new Error('The expected URL expression is not a valid regular expression.');
    }
    return { passed, actual };
  }
  if (outcome.type === 'title_contains') {
    const actual = await page.title();
    return { passed: actual.includes(outcome.value ?? ''), actual };
  }
  if (outcome.type === 'text_visible' || outcome.type === 'text_absent') {
    const actual = await text();
    const found = actual.includes(outcome.value ?? '');
    return {
      passed: outcome.type === 'text_visible' ? found : !found,
      actual: found ? 'Text was present.' : 'Text was absent.',
    };
  }
  if (outcome.type === 'element_visible' || outcome.type === 'element_hidden') {
    if (!outcome.locator) throw new Error('A locator is required for this expectation.');
    const target = await requireSingle(outcome.locator);
    const visible = await target.isVisible().catch(() => false);
    return {
      passed: outcome.type === 'element_visible' ? visible : !visible,
      actual: visible ? 'Element was visible.' : 'Element was hidden or absent.',
    };
  }
  if (outcome.type === 'element_count') {
    if (!outcome.locator) throw new Error('A locator is required for this expectation.');
    const target = resolveLocator(outcome.locator);
    const actual = await target.count();
    return { passed: actual === (outcome.count ?? 0), actual: String(actual) };
  }
  if (outcome.type === 'value_equals') {
    if (!outcome.locator) throw new Error('A locator is required for this expectation.');
    const target = await requireSingle(outcome.locator);
    const actual = await target.inputValue().catch(() => '');
    return { passed: actual === (outcome.value ?? ''), actual };
  }
  if (outcome.type === 'console_no_errors') {
    const errors = consoleEvents.filter((event) => event.type === 'error');
    return {
      passed: errors.length === 0,
      actual: errors.length === 0 ? 'No console errors.' : `${errors.length} console error(s).`,
    };
  }
  if (outcome.type === 'network_no_failures') {
    const failures = networkEvents.filter((event) => event.failure);
    return {
      passed: failures.length === 0,
      actual:
        failures.length === 0 ? 'No network failures.' : `${failures.length} network failure(s).`,
    };
  }
  if (outcome.type === 'http_status') {
    return { passed: String(lastStatus) === (outcome.value ?? ''), actual: String(lastStatus) };
  }
  throw new Error(`Unsupported expectation: ${outcome.type}`);
}

async function assert(command) {
  const results = [];
  for (const outcome of command.outcomes ?? []) {
    try {
      const result = await assertOutcome(outcome);
      results.push({
        expected: outcome,
        passed: result.passed,
        actual: result.actual,
        detail: null,
      });
    } catch (error) {
      results.push({
        expected: outcome,
        passed: false,
        actual: 'Assertion could not be evaluated.',
        detail: safeText(error?.message ?? String(error)),
      });
    }
  }
  return { results, ...(await pageSummary()), title: await page.title(), ...takeEvents() };
}

async function screenshot(command) {
  if (!page) throw new Error('The browser page is not ready.');
  const name = command.name;
  if (!/^[a-z0-9_-]{1,80}\.png$/.test(name)) throw new Error('The screenshot name is not safe.');
  const target = `/evidence/${name}`;
  await mkdir('/evidence', { recursive: true, mode: 0o700 });
  await page.screenshot({ path: target, fullPage: command.fullPage === true });
  const buffer = await readFile(target);
  return {
    path: name,
    hash: createHash('sha256').update(buffer).digest('hex'),
    bytes: buffer.length,
  };
}

async function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  try {
    await context?.close();
  } catch {
    // The browser may already be closed.
  }
  try {
    await browser?.close();
  } catch {
    // The browser may already be closed.
  }
}

async function handle(command) {
  if (command.type === 'start') return start(command);
  if (command.type === 'navigate') return navigate(command);
  if (command.type === 'inspect') return inspectPage();
  if (command.type === 'act') return act(command);
  if (command.type === 'assert') return assert(command);
  if (command.type === 'screenshot') return screenshot(command);
  if (command.type === 'close') {
    await shutdown();
    return { closed: true };
  }
  throw new Error(`Unknown browser command: ${command.type}`);
}

function respond(value) {
  process.stdout.write(`${JSON.stringify(value)}\n`);
}

let queue = Promise.resolve();
process.stdin.setEncoding('utf8');
let buffer = '';
process.stdin.on('data', (chunk) => {
  buffer += chunk;
  let newline;
  while ((newline = buffer.indexOf('\n')) >= 0) {
    const line = buffer.slice(0, newline).trim();
    buffer = buffer.slice(newline + 1);
    if (!line) continue;
    let command;
    try {
      command = JSON.parse(line);
    } catch {
      respond({
        id: null,
        ok: false,
        error: { code: 'invalid_command', message: 'Malformed command.' },
      });
      continue;
    }
    queue = queue.then(async () => {
      try {
        const result = await handle(command);
        respond({ id: command.id, ok: true, result });
      } catch (error) {
        respond({
          id: command.id,
          ok: false,
          error: {
            code: 'browser_command_failed',
            message: safeText(error?.message ?? String(error)),
          },
        });
      }
    });
  }
});

process.on('SIGTERM', async () => {
  await shutdown();
  process.exit(0);
});
process.on('SIGINT', async () => {
  await shutdown();
  process.exit(0);
});
process.stdout.write(`${JSON.stringify({ ready: true, protocol: 1 })}\n`);
