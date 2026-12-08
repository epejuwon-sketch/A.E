import type { z } from 'zod';

import type { Logger } from '@/lib/platform/logger';
import type { Result } from '@/lib/platform/result';
import type { Session } from '@/lib/identity/session';

export type ToolRisk = 'read' | 'write' | 'external';

export interface ToolMetadata {
  name: string;
  description: string;
  risk: ToolRisk;
  requiresConfirmation: boolean;
}

export interface ToolContext {
  session: Session | null;
  logger: Logger;
}

export interface ToolAvailability {
  available: boolean;
  reason?: string;
}

export interface AnyToolDefinition extends ToolMetadata {
  input: z.ZodType;
  availability(context: ToolContext): ToolAvailability;
  execute(input: unknown, context: ToolContext): Promise<Result<unknown>>;
}

export interface ToolDefinitionInput<I, O> {
  name: string;
  description: string;
  risk: ToolRisk;
  requiresConfirmation?: boolean;
  input: z.ZodType<I>;
  availability?(context: ToolContext): ToolAvailability;
  execute(input: I, context: ToolContext): Promise<Result<O>>;
}

/** Preserves precise input/output typing at the definition site while erasing it for the registry. */
export function defineTool<I, O>(definition: ToolDefinitionInput<I, O>): AnyToolDefinition {
  return {
    name: definition.name,
    description: definition.description,
    risk: definition.risk,
    requiresConfirmation: definition.requiresConfirmation ?? false,
    input: definition.input,
    availability: (context) => definition.availability?.(context) ?? { available: true },
    execute: async (input, context) => definition.execute(input as I, context),
  };
}
