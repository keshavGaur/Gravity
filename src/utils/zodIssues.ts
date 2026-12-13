import type { ZodError } from 'zod';
import type { FieldIssue } from './errors';

/** Flattens zod issues into `{ field, message }` pairs; root-level issues use field "(root)". */
export function formatZodIssues(error: ZodError): FieldIssue[] {
  return error.issues.map((issue) => ({
    field: issue.path.length > 0 ? issue.path.join('.') : '(root)',
    message: issue.message,
  }));
}
