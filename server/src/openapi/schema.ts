import { z } from 'zod';

/**
 * JSON Schema for the OpenAPI document (R2.5d), generated from the zod rules
 * the routes really use (zod 4's built-in toJSONSchema, no extra library).
 *
 * What zod can describe by itself: field names, types, enums, integer and
 * sign checks. What it cannot: the lengths and other limits checked in our
 * refinements, and which fields are optional (the parsers fill defaults
 * before validating). Those are added here from the same constants the code
 * uses (INPUT_LIMITS, ...), and the examples test runs every documented
 * example against the real API to catch any drift.
 */
export type JsonSchema = Record<string, unknown>;

export interface BodyOptions {
  /** The fields a client must send; every other one is optional. */
  required?: readonly string[];
  /** Only these fields (in this order). */
  pick?: readonly string[];
  /** A sentence per field: limits, defaults, what "not sent" means. */
  describe?: Record<string, string>;
  /** Replaces a generated property (e.g. a value checked by hand in a transform). */
  override?: Record<string, JsonSchema>;
  /** Fields the route reads besides the zod object. */
  extra?: Record<string, JsonSchema>;
}

export function fromZod(schema: z.ZodType, options: BodyOptions = {}): JsonSchema {
  const generated = z.toJSONSchema(schema, { io: 'output', unrepresentable: 'any' }) as JsonSchema;
  const all = { ...(generated.properties as Record<string, JsonSchema> | undefined), ...options.extra };
  const names = options.pick ?? Object.keys(all);
  const properties: Record<string, JsonSchema> = {};
  for (const name of names) {
    const base = options.override?.[name] ?? all[name];
    if (!base) throw new Error(`OpenAPI: field "${name}" is not in the schema`);
    const description = options.describe?.[name];
    properties[name] = description ? { ...base, description } : { ...base };
  }
  // Unknown fields are ignored by the parsers, so they are not forbidden here.
  return object(properties, options.required ?? []);
}

/** A plain object schema (for bodies built in a parser function, not one zod object). */
export function object(properties: Record<string, JsonSchema>, required: readonly string[] = []): JsonSchema {
  return { type: 'object', properties, ...(required.length > 0 ? { required: [...required] } : {}) };
}

export const string = (description?: string, extra: JsonSchema = {}): JsonSchema => ({ type: 'string', ...extra, ...(description ? { description } : {}) });
export const number = (description?: string, extra: JsonSchema = {}): JsonSchema => ({ type: 'number', ...extra, ...(description ? { description } : {}) });
export const integer = (description?: string, extra: JsonSchema = {}): JsonSchema => ({ type: 'integer', ...extra, ...(description ? { description } : {}) });
export const boolean = (description?: string): JsonSchema => ({ type: 'boolean', ...(description ? { description } : {}) });
export const enumOf = (values: readonly (string | number | boolean)[], description?: string): JsonSchema => ({
  enum: [...values],
  ...(description ? { description } : {}),
});
export const arrayOf = (items: JsonSchema, description?: string): JsonSchema => ({ type: 'array', items, ...(description ? { description } : {}) });
