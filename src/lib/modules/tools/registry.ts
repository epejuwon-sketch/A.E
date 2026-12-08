import { NotFoundError, ValidationError } from '@/lib/platform/errors';
import { err, type Result } from '@/lib/platform/result';

import type { AnyToolDefinition, ToolContext, ToolMetadata } from './types';

const TOOL_NAME_PATTERN = /^[a-z][a-z0-9]*(\.[a-z][a-z0-9_]*)+$/;

export class ToolRegistry {
  private readonly tools = new Map<string, AnyToolDefinition>();

  register(tool: AnyToolDefinition): void {
    if (!TOOL_NAME_PATTERN.test(tool.name)) {
      throw new Error(`Tool name "${tool.name}" must be namespaced, e.g. "system.status".`);
    }
    if (this.tools.has(tool.name)) {
      throw new Error(`Tool "${tool.name}" is already registered.`);
    }
    this.tools.set(tool.name, tool);
  }

  list(): ToolMetadata[] {
    return [...this.tools.values()].map((tool) => ({
      name: tool.name,
      description: tool.description,
      risk: tool.risk,
      requiresConfirmation: tool.requiresConfirmation,
    }));
  }

  get(name: string): AnyToolDefinition | undefined {
    return this.tools.get(name);
  }

  async execute(name: string, rawInput: unknown, context: ToolContext): Promise<Result<unknown>> {
    const tool = this.tools.get(name);
    if (!tool) return err(new NotFoundError(`Unknown tool "${name}".`));

    const parsed = tool.input.safeParse(rawInput);
    if (!parsed.success) {
      return err(
        new ValidationError(`Input for tool "${name}" failed validation.`, {
          issues: parsed.error.issues.map((issue) => ({
            path: issue.path.join('.'),
            message: issue.message,
          })),
        }),
      );
    }

    return tool.execute(parsed.data, context);
  }
}

export const toolRegistry = new ToolRegistry();
