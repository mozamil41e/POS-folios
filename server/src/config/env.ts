import { z } from 'zod';

/**
 * Environment variables, validated once at boot (R2.1). A missing or invalid
 * value stops the server with a message that names it, instead of failing
 * later in the middle of a request. Production values live in hPanel; there
 * is no .env file (see .env.example).
 */

const LOG_LEVELS = ['fatal', 'error', 'warn', 'info', 'debug', 'trace', 'silent'] as const;

const schema = z.object({
  NODE_ENV: z.enum(['development', 'production', 'test']).default('development'),
  PORT: z.coerce.number().int().min(1).max(65535).default(3000),
  SETUP_TOKEN: z.string().trim().optional(),
  TRUST_PROXY: z.string().trim().optional(),
  LOG_LEVEL: z.enum(LOG_LEVELS).optional(),
  // MySQL / MariaDB (R3.1). The password is never trimmed: spaces may belong to it.
  DB_HOST: z.string().trim().optional(),
  DB_PORT: z.coerce.number().int().min(1).max(65535).optional(),
  DB_NAME: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9_]{1,64}$/, 'letters, digits and _ only, at most 64')
    .optional(),
  DB_USER: z.string().trim().optional(),
  DB_PASSWORD: z.string().optional(),
});

export type LogLevel = (typeof LOG_LEVELS)[number];

/** A MySQL / MariaDB server and database (R3.1). */
export interface DatabaseConfig {
  host: string;
  port: number;
  name: string;
  user: string;
  /** Empty when the account has none (local development only). */
  password: string;
}

export interface AppConfig {
  /** True for NODE_ENV=production and for the compiled bundle (npm start). */
  isProduction: boolean;
  nodeEnv: 'development' | 'production' | 'test';
  port: number;
  /** Undefined only outside production (local first-run setup stays open). */
  setupToken: string | undefined;
  trustProxy: string | undefined;
  logLevel: LogLevel;
  /**
   * The MySQL / MariaDB connection (R3.1), or undefined when no DB_* variable
   * is set. Required in production since the switch from SQLite (R3.3): the
   * server refuses to start without it. Elsewhere the database module asks
   * for it when the app actually opens the database (server/src/db/kysely.ts).
   */
  database: DatabaseConfig | undefined;
}

export class ConfigError extends Error {
  readonly problems: string[];
  constructor(problems: string[]) {
    super(`Invalid configuration:\n${problems.map((p) => `  - ${p}`).join('\n')}`);
    this.problems = problems;
  }
}

/** The setup token guards first-run setup, which reopens on every deploy until MariaDB (R3). */
export const MIN_SETUP_TOKEN_LENGTH = 16;

const DB_REQUIRED = ['DB_HOST', 'DB_NAME', 'DB_USER'] as const;

/** All or nothing: one DB_* variable set means the connection must be complete. */
function databaseFrom(values: z.infer<typeof schema>, problems: string[]): DatabaseConfig | undefined {
  const anySet = [values.DB_HOST, values.DB_PORT, values.DB_NAME, values.DB_USER, values.DB_PASSWORD].some(
    (value) => value !== undefined
  );
  if (!anySet) return undefined;
  const { DB_HOST: host, DB_NAME: name, DB_USER: user } = values;
  if (!host || !name || !user) {
    for (const key of DB_REQUIRED) {
      if (!values[key]) problems.push(`${key}: required when any DB_* variable is set.`);
    }
    return undefined;
  }
  return { host, port: values.DB_PORT ?? 3306, name, user, password: values.DB_PASSWORD ?? '' };
}

// Empty strings count as "not set" (hPanel and .env.example leave them blank).
function withoutBlanks(env: NodeJS.ProcessEnv): Record<string, string> {
  const result: Record<string, string> = {};
  for (const [key, value] of Object.entries(env)) {
    if (typeof value === 'string' && value.trim() !== '') result[key] = value;
  }
  return result;
}

export function loadConfig(
  env: NodeJS.ProcessEnv = process.env,
  options: { compiledEntry?: boolean } = {}
): AppConfig {
  const parsed = schema.safeParse(withoutBlanks(env));
  if (!parsed.success) {
    throw new ConfigError(parsed.error.issues.map((issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`));
  }
  const values = parsed.data;
  const isProduction = values.NODE_ENV === 'production' || Boolean(options.compiledEntry);

  const problems: string[] = [];
  if (isProduction) {
    if (!values.SETUP_TOKEN) {
      problems.push('SETUP_TOKEN: required in production (set it in Hostinger hPanel).');
    } else if (values.SETUP_TOKEN.length < MIN_SETUP_TOKEN_LENGTH) {
      problems.push(`SETUP_TOKEN: must be at least ${MIN_SETUP_TOKEN_LENGTH} characters.`);
    }
  }
  const database = databaseFrom(values, problems);
  if (isProduction && !database && !problems.some((p) => p.startsWith('DB_'))) {
    for (const key of DB_REQUIRED) problems.push(`${key}: required in production (the database created in Hostinger hPanel).`);
  }
  if (problems.length > 0) throw new ConfigError(problems);

  return {
    isProduction,
    nodeEnv: values.NODE_ENV,
    port: values.PORT,
    setupToken: values.SETUP_TOKEN,
    trustProxy: values.TRUST_PROXY,
    logLevel: values.LOG_LEVEL ?? (values.NODE_ENV === 'test' ? 'silent' : 'info'),
    database,
  };
}
