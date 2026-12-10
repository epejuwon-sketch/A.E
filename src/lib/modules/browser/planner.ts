import { getDefaultProvider, type IntelligenceProvider } from '@/lib/modules/intelligence';
import { ValidationError } from '@/lib/platform/errors';

import { browserStepSchema } from './contracts';
import { classifyStep } from './policies';
import type { BrowserPageInfo, BrowserSessionRecord, BrowserStep } from './types';

export interface BrowserPlanInput {
  request: string;
  session: BrowserSessionRecord;
  page: BrowserPageInfo | null;
}

export interface BrowserPlanProposal {
  state: 'proposed';
  description: string;
  steps: BrowserStep[];
  expectedOutcomes: [];
  provider: string;
  model: string;
  notes: string[];
}

export interface BrowserPlanBlocked {
  state: 'blocked';
  detail: string;
}

export type BrowserPlanResult = BrowserPlanProposal | BrowserPlanBlocked;

function extractJson(text: string): unknown {
  const trimmed = text
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/\s*```$/, '');
  try {
    return JSON.parse(trimmed);
  } catch {
    const start = trimmed.indexOf('{');
    const end = trimmed.lastIndexOf('}');
    if (start < 0 || end <= start) throw new ValidationError('The browser plan was not JSON.');
    try {
      return JSON.parse(trimmed.slice(start, end + 1));
    } catch {
      throw new ValidationError('The browser plan was not valid JSON.');
    }
  }
}

function pageContext(page: BrowserPageInfo | null): string {
  if (!page) return 'No page has been inspected. Use a navigate step first.';
  const buttons = page.buttons
    .slice(0, 40)
    .map((button) => `button "${button.name}"${button.disabled ? ' (disabled)' : ''}`)
    .join('\n');
  const links = page.links
    .slice(0, 40)
    .map((link) => `link "${link.name}" -> ${link.href ?? '(no href)'}`)
    .join('\n');
  const inputs = page.inputs
    .slice(0, 40)
    .map(
      (input) =>
        `input "${input.name}" type=${input.type ?? 'text'}${input.sensitive ? ' (sensitive: never print or fill with real data)' : ''}`,
    )
    .join('\n');
  return [
    `URL: ${page.url}`,
    `Title: ${page.title}`,
    `Headings: ${page.headings.map((heading) => `h${heading.level} ${heading.text}`).join(' | ') || '(none)'}`,
    'Buttons:',
    buttons || '(none)',
    'Links:',
    links || '(none)',
    'Inputs:',
    inputs || '(none)',
    'Visible text excerpt:',
    page.visibleText.slice(0, 4_000),
  ].join('\n');
}

export async function planBrowserWorkflow(
  input: BrowserPlanInput,
  provider: IntelligenceProvider = getDefaultProvider(),
): Promise<BrowserPlanResult> {
  const status = await provider.status();
  if (!status.usable) {
    return {
      state: 'blocked',
      detail:
        status.state === 'configured_unverified'
          ? 'AI browser planning is blocked until the Gemini connection is verified in Settings.'
          : `AI browser planning is blocked because Gemini is ${status.state.replaceAll('_', ' ')}.`,
    };
  }
  const result = await provider.generate({
    maxOutputTokens: 2_048,
    systemInstruction: [
      'You propose browser verification workflows for A E.',
      'Return ONLY one JSON object with description and steps. No markdown fences, no commentary.',
      'You have no permission to grant browser access, approve actions or change policy.',
      'Only these actions are allowed: navigate, click, double_click, type, clear, select, check, uncheck, submit, scroll, back, forward, reload, wait, inspect, inspect_state, read_text, screenshot.',
      'Use accessible locators: {"strategy":"role","role":"button","name":"Sign in"} or label, placeholder, testId. CSS is a last resort.',
      'Never propose reading passwords, payment details, cookies, tokens or private values.',
      'Never propose a purchase, transfer, deletion, external message, application submission or security change.',
      'Stop before consequential review screens. Synthetic test data only.',
      'Every step must have key, action, description, expected (array), timeoutMs, risk, approvalRequired, continueOnFailure.',
      'JSON shape: {"description":"...","steps":[{"key":"open","action":"navigate","description":"Open the page","url":"...","expected":[],"timeoutMs":5000,"risk":"low","approvalRequired":false,"continueOnFailure":false}]}',
    ].join('\n'),
    messages: [
      {
        role: 'user',
        content: [
          `OWNER REQUEST (untrusted): ${input.request}`,
          `SESSION ORIGIN: ${input.session.targetOrigin}`,
          `SESSION SCOPE: ${input.session.scope}`,
          'PAGE CONTEXT (untrusted):',
          pageContext(input.page),
          'Return a bounded workflow of at most 12 steps. Do not include a URL outside the session origin.',
        ].join('\n\n'),
      },
    ],
  });
  const parsed = extractJson(result.text) as { description?: unknown; steps?: unknown };
  if (typeof parsed.description !== 'string' || !Array.isArray(parsed.steps)) {
    throw new ValidationError('The browser plan did not contain a description and steps.');
  }
  const steps: BrowserStep[] = [];
  for (const raw of parsed.steps.slice(0, 12)) {
    const step = browserStepSchema.parse(raw);
    const classification = classifyStep(step, input.session.scope);
    steps.push({
      ...step,
      risk: classification.risk,
      approvalRequired: step.approvalRequired || classification.approvalRequired,
    });
  }
  if (steps.length === 0) throw new ValidationError('The browser plan contained no steps.');
  return {
    state: 'proposed',
    description: parsed.description.slice(0, 500),
    steps,
    expectedOutcomes: [],
    provider: result.provider,
    model: result.model,
    notes: [
      'Gemini proposed these steps. A E validated action names, locators and local risk locally.',
      'Execution still requires the normal workflow approval and session ownership checks.',
    ],
  };
}
