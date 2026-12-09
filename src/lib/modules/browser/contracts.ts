import { z } from 'zod';

import { BROWSER_ACTIONS, BROWSER_RISKS } from './types';

export const browserViewportSchema = z.object({
  name: z.string().trim().min(1).max(40).default('desktop'),
  width: z.number().int().min(240).max(2_000),
  height: z.number().int().min(240).max(2_000),
});

export const browserLocatorSchema = z
  .object({
    strategy: z.enum(['role', 'label', 'placeholder', 'testId', 'css']),
    role: z.string().trim().min(1).max(60).optional(),
    name: z.string().trim().min(1).max(200).optional(),
    value: z.string().trim().min(1).max(300).optional(),
    exact: z.boolean().optional(),
    index: z.number().int().min(0).max(50).optional(),
  })
  .superRefine((locator, context) => {
    if (locator.strategy === 'role' && (!locator.role || !locator.name)) {
      context.addIssue({
        code: 'custom',
        message: 'Role locators require both role and name.',
      });
    }
    if (locator.strategy !== 'role' && !locator.value) {
      context.addIssue({ code: 'custom', message: 'This locator requires a value.' });
    }
    if (locator.strategy === 'css' && locator.value) {
      if (
        locator.value.length > 300 ||
        /javascript:|data:text\/html|xpath=|<script/i.test(locator.value)
      ) {
        context.addIssue({ code: 'custom', message: 'The CSS selector is not allowed.' });
      }
    }
  });

export const browserOutcomeSchema = z.object({
  type: z.enum([
    'url_contains',
    'url_matches',
    'title_contains',
    'text_visible',
    'text_absent',
    'element_visible',
    'element_hidden',
    'element_count',
    'value_equals',
    'console_no_errors',
    'network_no_failures',
    'http_status',
  ]),
  value: z.string().max(2_000).optional(),
  count: z.number().int().min(0).max(500).optional(),
  locator: browserLocatorSchema.optional(),
});

export const browserWaitSchema = z.object({
  type: z.enum(['url', 'text', 'visible', 'hidden', 'timeout']),
  value: z.string().max(2_000).optional(),
  locator: browserLocatorSchema.optional(),
});

export const browserStepSchema = z.object({
  key: z
    .string()
    .trim()
    .min(1)
    .max(60)
    .regex(/^[a-z][a-z0-9_-]*$/, 'Step keys must be lower-case identifiers.'),
  action: z.enum(BROWSER_ACTIONS),
  description: z.string().trim().min(1).max(500),
  locator: browserLocatorSchema.optional(),
  value: z.string().max(2_000).optional(),
  option: z
    .object({ label: z.string().max(200).optional(), value: z.string().max(200).optional() })
    .optional(),
  url: z.string().max(2_000).optional(),
  waitFor: browserWaitSchema.optional(),
  expected: z.array(browserOutcomeSchema).max(8).default([]),
  timeoutMs: z.number().int().min(500).max(30_000).default(5_000),
  risk: z.enum(BROWSER_RISKS).default('low'),
  approvalRequired: z.boolean().default(false),
  continueOnFailure: z.boolean().default(false),
});

export const createSessionSchema = z
  .object({
    previewId: z.uuid().optional(),
    url: z.url().max(2_000).optional(),
    viewport: browserViewportSchema.default({ name: 'desktop', width: 1440, height: 900 }),
    ttlMinutes: z.number().int().min(1).max(240).optional(),
    allowExternal: z.boolean().default(false),
  })
  .superRefine((value, context) => {
    if (!value.previewId && !value.url) {
      context.addIssue({
        code: 'custom',
        message: 'A previewId or an explicit URL is required.',
      });
    }
    if (value.previewId && value.url) {
      context.addIssue({
        code: 'custom',
        message: 'Provide either a previewId or a URL, not both.',
      });
    }
  });

export const createWorkflowSchema = z.object({
  sessionId: z.uuid(),
  description: z.string().trim().min(3).max(500),
  steps: z.array(browserStepSchema).min(1).max(30),
  expectedOutcomes: z.array(browserOutcomeSchema).max(10).default([]),
  timeoutMs: z.number().int().min(1_000).max(120_000).default(30_000),
});

export const actionSchema = z.object({
  action: z.enum(BROWSER_ACTIONS),
  locator: browserLocatorSchema.optional(),
  value: z.string().max(2_000).optional(),
  option: z
    .object({ label: z.string().max(200).optional(), value: z.string().max(200).optional() })
    .optional(),
  url: z.string().max(2_000).optional(),
  path: z.string().max(500).optional(),
  waitFor: browserWaitSchema.optional(),
  timeoutMs: z.number().int().min(500).max(30_000).default(5_000),
  captureScreenshot: z.boolean().default(false),
});

export const navigateSchema = z.object({
  url: z.string().max(2_000).optional(),
  path: z.string().max(500).optional(),
  timeoutMs: z.number().int().min(500).max(30_000).default(10_000),
});

export const approvalDecisionSchema = z.object({
  decision: z.enum(['approve', 'reject']),
  reason: z.string().trim().max(500).optional(),
});

export const listSchema = z.object({
  limit: z.number().int().min(1).max(50).default(20),
});

export type CreateSessionInput = z.infer<typeof createSessionSchema>;
export type CreateWorkflowInput = z.infer<typeof createWorkflowSchema>;
export type BrowserActionInput = z.infer<typeof actionSchema>;
