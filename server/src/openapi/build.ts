import { PAGING, ROUTES, type Access, type RouteDoc } from './registry.ts';
import type { JsonSchema } from './schema.ts';

/**
 * Builds the API v1 OpenAPI 3.1 document and the Arabic route table (R2.5d)
 * from the registry. Deterministic: the same code gives the same files, so a
 * test can tell when docs/api is out of date. Written by `npm run api:docs`.
 */
const ENVELOPES: Record<string, JsonSchema> = {
  Error: {
    type: 'object',
    required: ['error'],
    properties: {
      error: {
        type: 'object',
        required: ['code', 'message', 'details'],
        properties: {
          code: { type: 'string', description: 'Stable code the client translates (e.g. VALIDATION_FAILED).' },
          message: { type: 'string', description: 'English, for logs and developers.' },
          details: { type: 'object', description: 'field and reason for invalid input; more for some codes (available, line, ...).' },
        },
      },
    },
  },
  PageMeta: {
    type: 'object',
    required: ['page', 'pageSize', 'total'],
    properties: { page: { type: 'integer' }, pageSize: { type: 'integer' }, total: { type: 'integer' } },
  },
};

/** Methods that change something: CSRF rules apply (R2.6). */
const UNSAFE = new Set(['post', 'put', 'patch', 'delete']);

/** /api/v1/products/:id → /api/v1/products/{id} */
const openApiPath = (path: string) => path.replace(/:([A-Za-z_]+)/g, '{$1}');
const pathParams = (path: string) => [...path.matchAll(/:([A-Za-z_]+)/g)].map((m) => m[1]);

function accessText(access: Access): string {
  switch (access.kind) {
    case 'public':
      return 'Public (no session).';
    case 'session':
      return 'Any signed-in user.';
    case 'permission':
      return `Permission ${access.permission}.`;
    case 'canView':
      return `Read rule "${access.list}" (DATA_VISIBILITY in shared/permissions.ts).`;
  }
}

function dataSchema(route: RouteDoc): JsonSchema | undefined {
  if (!route.success || !('data' in route.success)) return undefined;
  const item = { type: 'object', description: `${route.success.data} (see shared/types.ts)` };
  if (route.success.list) {
    return {
      type: 'object',
      required: ['data', 'meta'],
      properties: { data: { type: 'array', items: item }, meta: { $ref: '#/components/schemas/PageMeta' } },
    };
  }
  return { type: 'object', required: ['data'], properties: { data: item } };
}

function operation(route: RouteDoc): JsonSchema {
  const unsafe = UNSAFE.has(route.method);
  const parameters: JsonSchema[] = pathParams(route.path).map((name) => ({ name, in: 'path', required: true, schema: { type: 'integer' } }));
  if (route.paged) {
    parameters.push(
      { name: 'page', in: 'query', required: false, schema: { type: 'integer', minimum: 1, default: 1 } },
      { name: 'pageSize', in: 'query', required: false, schema: { type: 'integer', minimum: 1, maximum: PAGING.maxSize, default: PAGING.defaultSize } }
    );
  }
  for (const header of route.headers ?? []) {
    parameters.push({ name: header.name, in: 'header', required: header.required, description: header.description, schema: { type: 'string' } });
  }
  if (unsafe && route.access.kind !== 'public') {
    parameters.push({
      name: 'X-CSRF-Token',
      in: 'header',
      required: false,
      description: 'Cookie sessions only: the value of the __Host-mizan_csrf cookie (mizan_csrf outside production). Not needed with a Bearer token.',
      schema: { type: 'string' },
    });
  }

  const responses: Record<string, JsonSchema> = {};
  if (route.success && 'file' in route.success) {
    responses[String(route.success.status)] = { description: 'Success: the file', content: { [route.success.file]: { schema: { type: 'string', format: 'binary' } } } };
  } else if (route.success) {
    const schema = dataSchema(route);
    responses[String(route.success.status)] = schema
      ? { description: 'Success', content: { 'application/json': { schema } } }
      : { description: 'Success, no body' };
  }
  const errorBody = { content: { 'application/json': { schema: { $ref: '#/components/schemas/Error' } } } };
  if (route.access.kind !== 'public') responses['401'] = { description: 'UNAUTHENTICATED: no valid session.', ...errorBody };
  const forbidden: string[] = [];
  if (route.access.kind === 'permission' || route.access.kind === 'canView') forbidden.push('FORBIDDEN: the user lacks the permission.');
  if (unsafe) {
    forbidden.push(
      route.access.kind === 'public'
        ? 'CSRF_FAILED: sent from another site.'
        : 'CSRF_FAILED: sent from another site, or a cookie session without a valid X-CSRF-Token.'
    );
  }
  if (forbidden.length > 0) responses['403'] = { description: forbidden.join(' '), ...errorBody };
  if (route.errors && route.errors.length > 0) responses['4XX'] = { description: `Error codes: ${route.errors.join(', ')}.`, ...errorBody };

  const op: JsonSchema = {
    tags: [route.tag],
    summary: route.summary,
    description: accessText(route.access),
    operationId: `${route.method}${openApiPath(route.path).replace(/[^A-Za-z0-9]+(.)?/g, (_m, c: string | undefined) => (c ? c.toUpperCase() : ''))}`,
    ...(route.access.kind === 'public' ? { security: [] } : {}),
    ...('permission' in route.access ? { 'x-permission': route.access.permission } : {}),
    ...(parameters.length > 0 ? { parameters } : {}),
    responses,
  };
  if (route.body) {
    op.requestBody = {
      required: true,
      content: { 'application/json': { schema: route.body, ...(route.example.body !== undefined ? { example: route.example.body } : {}) } },
    };
  }
  return op;
}

export function buildOpenApi(routes: readonly RouteDoc[] = ROUTES): JsonSchema {
  const paths: Record<string, Record<string, JsonSchema>> = {};
  for (const route of routes) {
    const key = openApiPath(route.path);
    paths[key] ??= {};
    paths[key][route.method] = operation(route);
  }
  return {
    openapi: '3.1.0',
    info: {
      title: 'RahmaPoint API',
      version: '1.0.0',
      description:
        'API v1 of RahmaPoint (R2.5). Success: { data }; lists: { data, meta }; errors: { error: { code, message, details } }. ' +
        'Sessions (R2.6): a Bearer token, or the session cookie set at sign-in; with the cookie every write also needs X-CSRF-Token, ' +
        'and a write sent from another site is refused. ' +
        'Generated from server/src/openapi by `npm run api:docs`; do not edit by hand.',
    },
    servers: [{ url: '/' }],
    security: [{ bearerAuth: [] }, { cookieAuth: [] }],
    tags: [...new Set(routes.map((r) => r.tag))].map((name) => ({ name })),
    paths,
    components: {
      securitySchemes: {
        bearerAuth: { type: 'http', scheme: 'bearer', description: 'The token from /api/v1/auth/login (the current UI and scripts).' },
        cookieAuth: {
          type: 'apiKey',
          in: 'cookie',
          name: '__Host-mizan_session',
          description:
            'Set by /api/v1/auth/login and /auth/setup (mizan_session outside production); httpOnly, SameSite=Lax. ' +
            'Ends 12 hours after the last use, 7 days after sign-in at the latest. ' +
            'Writes also need the X-CSRF-Token header with the value of the __Host-mizan_csrf cookie.',
        },
      },
      schemas: ENVELOPES,
    },
  };
}

function accessAr(access: Access): string {
  switch (access.kind) {
    case 'public':
      return 'عام';
    case 'session':
      return 'أي مستخدم مسجّل';
    case 'permission':
      return `\`${access.permission}\``;
    case 'canView':
      return `قراءة \`${access.list}\``;
  }
}

export function buildReadme(routes: readonly RouteDoc[] = ROUTES): string {
  const lines = [
    '# مسارات API v1',
    '',
    '> مولَّد من `server/src/openapi` بالأمر `npm run api:docs` — لا تعدّله يدوياً. المواصفة الكاملة: [openapi.json](openapi.json).',
    '',
    '- النجاح: `{ data }`، والقوائم: `{ data, meta: { page, pageSize, total } }`، والأخطاء: `{ error: { code, message, details } }`.',
    `- الصفحات: \`?page=1&pageSize=${PAGING.defaultSize}\` (حتى ${PAGING.maxSize}).`,
    '- الدخول: ترويسة `Authorization: Bearer <token>` من `/api/v1/auth/login`، أو cookie الجلسة التي يضبطها الدخول (`__Host-mizan_session` في الإنتاج). الجلسة تنتهي بعد 12 ساعة دون استعمال، وبعد 7 أيام من الدخول على الأكثر.',
    '- مع cookie الجلسة: كل طلب حفظ يحمل ترويسة `X-CSRF-Token` بقيمة cookie `__Host-mizan_csrf`. وأي طلب حفظ من موقع آخر يُرفض (403 `CSRF_FAILED`).',
    '- البيع يتطلب ترويسة `Idempotency-Key`.',
    '',
  ];
  for (const tag of new Set(routes.map((r) => r.tag))) {
    lines.push(`## ${tag}`, '', '| الطريقة | المسار | الصلاحية | الوصف |', '|---|---|---|---|');
    for (const r of routes.filter((x) => x.tag === tag)) {
      lines.push(`| \`${r.method.toUpperCase()}\` | \`${r.path}\` | ${accessAr(r.access)} | ${r.summaryAr} |`);
    }
    lines.push('');
  }
  return `${lines.join('\n')}`;
}

export const openApiJson = () => `${JSON.stringify(buildOpenApi(), null, 2)}\n`;
