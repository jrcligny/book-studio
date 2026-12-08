import Ajv2020 from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import type { ErrorObject } from 'ajv';

export interface SchemaError {
  message: string;
  path: string;
}

export interface EventValidator {
  validate(event: unknown): { ok: true } | { ok: false; errors: SchemaError[] };
}

/** Validates one annotation event, stored payload or export line, against the JSON Schema. */
export function createEventValidator(schema: object): EventValidator {
  const ajv = new Ajv2020({ allErrors: true, strict: false, unevaluated: true });
  addFormats(ajv);
  const validate = ajv.compile(schema);
  return {
    validate(event: unknown) {
      if (validate(event)) return { ok: true };
      const errors = (validate.errors ?? []).map((e: ErrorObject) => ({
        path: e.instancePath || '/',
        message: e.message ?? 'invalid',
      }));
      return { ok: false, errors };
    },
  };
}
