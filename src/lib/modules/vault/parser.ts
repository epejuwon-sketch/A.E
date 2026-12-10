import { CREDENTIAL_VARIABLE_BY_NAME } from './catalog';

const MAX_LINES = 1_000;
const MAX_LINE_LENGTH = 4_096;
const MAX_ENTRIES = 200;
const KEY_PATTERN = /^[A-Z][A-Z0-9_]{1,127}$/;
const DANGEROUS_VALUE = /\$\{|\$\(|`/;

export interface ParsedCredentialEntry {
  name: string;
  value: string;
  line: number;
  issues: string[];
  warnings: string[];
  duplicateInFile: boolean;
}

export interface CredentialParseResult {
  entries: ParsedCredentialEntry[];
  errors: string[];
  warnings: string[];
  lineCount: number;
}

function hasControlCharacter(value: string): boolean {
  for (let index = 0; index < value.length; index += 1) {
    const code = value.charCodeAt(index);
    if (code === 0x7f || (code < 0x20 && code !== 0x09 && code !== 0x0a)) return true;
  }
  return false;
}

function parseDoubleQuoted(
  value: string,
  lineNumber: number,
): { value: string; issue: string | null } {
  let output = '';
  let escaped = false;
  let closingIndex = -1;
  for (let index = 1; index < value.length; index += 1) {
    const character = value[index]!;
    if (escaped) {
      escaped = false;
      if (character === 'n') output += '\n';
      else if (character === 'r') output += '\r';
      else if (character === 't') output += '\t';
      else if (character === '"' || character === '\\') output += character;
      else output += `\\${character}`;
      continue;
    }
    if (character === '\\') {
      escaped = true;
      continue;
    }
    if (character === '"') {
      closingIndex = index;
      break;
    }
    output += character;
  }
  if (closingIndex === -1) {
    return { value: '', issue: `Line ${lineNumber}: the double-quoted value is not closed.` };
  }
  const remainder = value.slice(closingIndex + 1).trim();
  if (remainder && !remainder.startsWith('#') && !remainder.startsWith('//')) {
    return {
      value: '',
      issue: `Line ${lineNumber}: unexpected text after the closing quote.`,
    };
  }
  return { value: output, issue: null };
}

function parseSingleQuoted(
  value: string,
  lineNumber: number,
): { value: string; issue: string | null } {
  const closingIndex = value.indexOf("'", 1);
  if (closingIndex === -1) {
    return { value: '', issue: `Line ${lineNumber}: the single-quoted value is not closed.` };
  }
  const remainder = value.slice(closingIndex + 1).trim();
  if (remainder && !remainder.startsWith('#') && !remainder.startsWith('//')) {
    return {
      value: '',
      issue: `Line ${lineNumber}: unexpected text after the closing quote.`,
    };
  }
  return { value: value.slice(1, closingIndex), issue: null };
}

function stripInlineComment(value: string): string {
  let quote: '"' | "'" | null = null;
  for (let index = 0; index < value.length; index += 1) {
    const character = value[index]!;
    if (quote) {
      if (character === '\\' && quote === '"') {
        index += 1;
        continue;
      }
      if (character === quote) quote = null;
      continue;
    }
    if (character === '"' || character === "'") {
      quote = character;
      continue;
    }
    if (
      (character === '#' || character === ';') &&
      (index === 0 || /\s/.test(value[index - 1] ?? ''))
    ) {
      return value.slice(0, index).trim();
    }
    if (character === '/' && value[index + 1] === '/' && /\s/.test(value[index - 1] ?? '')) {
      return value.slice(0, index).trim();
    }
  }
  return value.trim();
}

function parseValue(raw: string, lineNumber: number): { value: string; issue: string | null } {
  const trimmed = raw.trim();
  if (trimmed.startsWith('"')) return parseDoubleQuoted(trimmed, lineNumber);
  if (trimmed.startsWith("'")) return parseSingleQuoted(trimmed, lineNumber);
  return { value: stripInlineComment(trimmed), issue: null };
}

function validateEntry(entry: ParsedCredentialEntry): { issues: string[]; warnings: string[] } {
  const definition = CREDENTIAL_VARIABLE_BY_NAME.get(entry.name);
  if (!definition) {
    return {
      issues: [],
      warnings: [`${entry.name} is not a supported credential variable and will not be imported.`],
    };
  }
  const issues: string[] = [];
  if (entry.value.length < definition.minLength) {
    issues.push(`${entry.name} is shorter than the required ${definition.minLength} characters.`);
  }
  if (entry.value.length > definition.maxLength) {
    issues.push(`${entry.name} is longer than the allowed ${definition.maxLength} characters.`);
  }
  if (definition.pattern && !definition.pattern.test(entry.value)) {
    issues.push(definition.patternMessage ?? `${entry.name} has an unexpected format.`);
  }
  if (definition.kind === 'url') {
    try {
      const parsed = new URL(entry.value);
      if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
        issues.push(`${entry.name} must use HTTP or HTTPS.`);
      }
      if (parsed.username || parsed.password) {
        issues.push(`${entry.name} must not contain embedded credentials.`);
      }
    } catch {
      issues.push(`${entry.name} is not a complete URL.`);
    }
  }
  if (definition.kind === 'json') {
    try {
      JSON.parse(entry.value);
    } catch {
      issues.push(`${entry.name} is not valid JSON.`);
    }
  }
  return { issues, warnings: [] };
}

export function parseCredentialText(
  input: string,
  options: { maxBytes?: number } = {},
): CredentialParseResult {
  const maxBytes = options.maxBytes ?? 262_144;
  if (new TextEncoder().encode(input).byteLength > maxBytes) {
    return {
      entries: [],
      errors: [`The configuration file exceeds the ${maxBytes}-byte import limit.`],
      warnings: [],
      lineCount: 0,
    };
  }

  const normalised = input
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  if (hasControlCharacter(normalised)) {
    return {
      entries: [],
      errors: ['The file contains binary or unsupported control characters.'],
      warnings: [],
      lineCount: 0,
    };
  }

  const lines = normalised.split('\n');
  if (lines.length > MAX_LINES) {
    return {
      entries: [],
      errors: [`The file exceeds the ${MAX_LINES}-line import limit.`],
      warnings: [],
      lineCount: lines.length,
    };
  }

  const entries: ParsedCredentialEntry[] = [];
  const errors: string[] = [];
  const warnings: string[] = [];
  let entryLimitReported = false;

  lines.forEach((rawLine, index) => {
    const lineNumber = index + 1;
    if (entries.length >= MAX_ENTRIES) {
      if (!entryLimitReported) {
        errors.push(`The file contains more than ${MAX_ENTRIES} credential assignments.`);
        entryLimitReported = true;
      }
      return;
    }
    const line = rawLine.trim();
    if (!line || line.startsWith('#') || line.startsWith('//') || line.startsWith(';')) return;
    if (rawLine.length > MAX_LINE_LENGTH) {
      errors.push(`Line ${lineNumber} exceeds the ${MAX_LINE_LENGTH}-character line limit.`);
      return;
    }
    const withoutExport = line.startsWith('export ') ? line.slice(7).trim() : line;
    const equals = withoutExport.indexOf('=');
    if (equals <= 0) {
      errors.push(`Line ${lineNumber} is not a KEY=value assignment.`);
      return;
    }
    const name = withoutExport.slice(0, equals).trim();
    if (!KEY_PATTERN.test(name)) {
      errors.push(`Line ${lineNumber} has an invalid variable name.`);
      return;
    }
    const parsed = parseValue(withoutExport.slice(equals + 1), lineNumber);
    if (parsed.issue) {
      errors.push(parsed.issue);
      return;
    }
    const value = parsed.value;
    if (!value) {
      errors.push(`Line ${lineNumber}: ${name} has no value.`);
      return;
    }
    if (DANGEROUS_VALUE.test(value)) {
      errors.push(
        `Line ${lineNumber}: ${name} contains a shell or template construct; it was rejected.`,
      );
      return;
    }
    const entry: ParsedCredentialEntry = {
      name,
      value,
      line: lineNumber,
      issues: [],
      warnings: [],
      duplicateInFile: false,
    };
    const validation = validateEntry(entry);
    entry.issues = validation.issues;
    entry.warnings = validation.warnings;
    entries.push(entry);
  });

  if (entries.length > MAX_ENTRIES) {
    return { entries: [], errors, warnings, lineCount: lines.length };
  }

  const byName = new Map<string, ParsedCredentialEntry[]>();
  for (const entry of entries) {
    const bucket = byName.get(entry.name) ?? [];
    bucket.push(entry);
    byName.set(entry.name, bucket);
  }
  for (const [name, duplicates] of byName) {
    if (duplicates.length <= 1) continue;
    for (const entry of duplicates) entry.duplicateInFile = true;
    errors.push(
      `${name} appears ${duplicates.length} times. Remove duplicate assignments before importing.`,
    );
  }

  for (const entry of entries) {
    for (const issue of entry.issues) errors.push(`${entry.name}: ${issue}`);
    for (const warning of entry.warnings) warnings.push(warning);
  }

  return {
    entries,
    errors: [...new Set(errors)],
    warnings: [...new Set(warnings)],
    lineCount: lines.length,
  };
}
