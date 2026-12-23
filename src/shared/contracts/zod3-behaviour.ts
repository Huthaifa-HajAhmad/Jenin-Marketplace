/**
 * Keeps the answers that zod 3 gave. The server sends zod's built-in messages to users
 * when a field has no message of its own, and zod 4 words them differently. A message
 * written on a schema (the Arabic ones) still takes priority over the ones below.
 */
import { z } from 'zod';

type Issue = z.core.$ZodRawIssue;
type SizeIssue = Extract<Issue, { code: 'too_small' | 'too_big' }>;

const quoted = (values: readonly unknown[], separator = ' | ') =>
  values.map((value) => (typeof value === 'string' ? `'${value}'` : String(value))).join(separator);

function typeName(value: unknown) {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  if (Number.isNaN(value)) return 'nan';
  return typeof value;
}

function typeMessage(expected: string, input: unknown) {
  if (input === undefined) return 'Required';
  if (expected === 'int') {
    return `Expected integer, received ${typeof input === 'number' ? 'float' : typeName(input)}`;
  }
  return `Expected ${expected}, received ${typeName(input)}`;
}

/** An enum or a literal got a value that is not in its list. */
function valueMessage({ values, input, inst }: Extract<Issue, { code: 'invalid_value' }>) {
  if ((inst as z.core.$ZodType | undefined)?._zod.def.type === 'literal') {
    return `Invalid literal value, expected ${JSON.stringify(values[0])}`;
  }
  if (input === undefined) return 'Required';
  if (typeof input !== 'string') return `Expected ${quoted(values)}, received ${typeName(input)}`;
  return `Invalid enum value. Expected ${quoted(values)}, received '${input}'`;
}

function sizeMessage(issue: SizeIssue) {
  const tooSmall = issue.code === 'too_small';
  const limit = tooSmall ? issue.minimum : issue.maximum;
  if (issue.origin === 'string' || issue.origin === 'array') {
    const [subject, unit] = issue.origin === 'string' ? ['String', 'character(s)'] : ['Array', 'element(s)'];
    return `${subject} must contain ${tooSmall ? 'at least' : 'at most'} ${limit} ${unit}`;
  }
  const comparison = tooSmall ? 'greater than' : 'less than';
  return `Number must be ${comparison}${issue.inclusive ? ' or equal to' : ''} ${limit}`;
}

function zod3Message(issue: Issue): string {
  switch (issue.code) {
    case 'invalid_type':
      return typeMessage(issue.expected, issue.input);
    case 'invalid_value':
      return valueMessage(issue);
    case 'too_small':
    case 'too_big':
      return sizeMessage(issue);
    case 'invalid_format':
      return issue.format === 'url' ? 'Invalid url' : 'Invalid';
    case 'unrecognized_keys':
      return `Unrecognized key(s) in object: ${quoted(issue.keys, ', ')}`;
    default:
      return 'Invalid input';
  }
}

z.config({ customError: zod3Message });

/**
 * Use instead of `z.number().int()`. Zod 4 stops at the first failure of `.int()` and also
 * rejects very large numbers there, which changes the messages a caller gets back.
 */
export function wholeNumber(message?: string) {
  return z.number().superRefine((value, ctx) => {
    if (Number.isInteger(value)) return;
    // `continue` lets the range checks after this one still report their own messages.
    ctx.addIssue({ code: 'invalid_type', expected: 'int', input: value, continue: true, message });
  });
}
