import type { RequestHandler } from 'express';
import type { ZodTypeAny } from 'zod';
import { ValidationError } from '../utils/errors';
import { formatZodIssues } from '../utils/zodIssues';

export interface RequestSchemas {
  params?: ZodTypeAny;
  body?: ZodTypeAny;
}

/** Validates (and replaces with the parsed value) `req.params` and/or `req.body`. */
export function validate(schemas: RequestSchemas): RequestHandler {
  return (req, _res, next) => {
    for (const part of ['params', 'body'] as const) {
      const schema = schemas[part];
      if (!schema) continue;
      const result = schema.safeParse(req[part]);
      if (!result.success) {
        next(new ValidationError(`Invalid request ${part}`, formatZodIssues(result.error)));
        return;
      }
      req[part] = result.data;
    }
    next();
  };
}
