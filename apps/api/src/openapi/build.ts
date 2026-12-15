import { zodToJsonSchema } from 'zod-to-json-schema';
import type { ZodTypeAny } from 'zod';
import { ERROR_STATUS, type ErrorCode } from '@spectrace/shared';
import { QUERY_SCHEMAS, REQUEST_SCHEMAS, RESPONSE_SCHEMAS, ROUTE_DOCS, type RouteDoc } from './route-docs';

type Json = Record<string, unknown>;
/**
 * OpenAPI 3.0 allows `nullable` only next to a `type`. The converter writes `anyOf` plus `nullable` for a nullable union
 * of objects, so the missing `type` is added here.
 */
function addMissingNullableTypes(node: unknown): void {
  if (Array.isArray(node)) return node.forEach(addMissingNullableTypes);
  if (!node || typeof node !== 'object') return;
  const schema = node as Json;
  const members = (schema.anyOf ?? schema.oneOf) as Json[] | undefined;
  if (schema.nullable === true && schema.type === undefined && members?.every((m) => m.type === 'object')) schema.type = 'object';
  Object.values(schema).forEach(addMissingNullableTypes);
}

const convert = (schema: ZodTypeAny): Json => {
  // The generic signature recurses too deeply on these schemas, so call it through a plain function type.
  const out = (zodToJsonSchema as (s: unknown, o: unknown) => Json)(schema, { target: 'openApi3', $refStrategy: 'none', effectStrategy: 'input' });
  delete out.$schema;
  addMissingNullableTypes(out);
  return out;
};

/** "/api/projects/:projectId/x" becomes "/api/projects/{projectId}/x". */
export const toOpenApiPath = (path: string) => path.replace(/:(\w+)/g, '{$1}');
const paramsOf = (path: string) => [...path.matchAll(/:(\w+)/g)].map((m) => m[1]);

/** The error codes a route can return, from what kind of route it is plus its own extras. */
export function errorCodesOf(doc: RouteDoc): ErrorCode[] {
  const method = doc.key.split(' ')[0];
  const codes: ErrorCode[] = [];
  if (doc.access !== 'public') codes.push('UNAUTHENTICATED');
  if (method !== 'GET') codes.push('CSRF_HEADER_MISSING');
  if (doc.access === 'member') codes.push('NOT_MEMBER', 'FORBIDDEN_ROLE', 'NOT_FOUND');
  if (doc.body) codes.push('VALIDATION_FAILED');
  if (doc.query) codes.push('INVALID_PAGE_SIZE', 'VALIDATION_FAILED');
  codes.push(...(doc.extra ?? []), 'INTERNAL_ERROR');
  return [...new Set(codes)];
}

const ERROR_BODY: Json = {
  type: 'object',
  required: ['statusCode', 'code', 'message'],
  properties: {
    statusCode: { type: 'integer' },
    code: { type: 'string', enum: Object.keys(ERROR_STATUS) },
    message: { type: 'string' },
    errors: { type: 'array', items: { type: 'object', required: ['path', 'message'], properties: { path: { type: 'string' }, message: { type: 'string' } } } },
  },
};

export function buildOpenApi(): Json {
  const schemas: Record<string, Json> = { ApiErrorBody: ERROR_BODY };
  for (const [name, s] of Object.entries(RESPONSE_SCHEMAS)) schemas[name] = convert(s);
  for (const [name, s] of Object.entries(REQUEST_SCHEMAS)) schemas[name] = convert(s);
  const ref = (name: string): Json => ({ $ref: `#/components/schemas/${name}` });

  const paths: Record<string, Record<string, Json>> = {};
  for (const doc of ROUTE_DOCS) {
    const [method, rawPath] = doc.key.split(' ');
    const path = toOpenApiPath(rawPath);
    const parameters: Json[] = paramsOf(rawPath).map((name) => ({ name, in: 'path', required: true, schema: { type: 'string', format: 'uuid' } }));
    if (doc.query) {
      const q = convert(QUERY_SCHEMAS[doc.query]) as { properties?: Record<string, Json>; required?: string[] };
      for (const [name, schema] of Object.entries(q.properties ?? {})) parameters.push({ name, in: 'query', required: q.required?.includes(name) ?? false, schema });
    }
    if (method !== 'GET') parameters.push({ name: 'X-Requested-With', in: 'header', required: true, schema: { type: 'string' }, description: 'Any non-empty value. Missing it is 403 CSRF_HEADER_MISSING.' });

    const responses: Record<string, Json> = {};
    if (doc.ok.schema) {
      const item = ref(doc.ok.schema);
      responses[String(doc.ok.status)] = {
        description: 'Success',
        content: { 'application/json': { schema: doc.ok.page ? { type: 'object', required: ['items', 'page', 'pageSize', 'total'], properties: { items: { type: 'array', items: item }, page: { type: 'integer' }, pageSize: { type: 'integer' }, total: { type: 'integer' } } } : item } },
      };
    } else responses[String(doc.ok.status)] = { description: 'Success, no body' };

    const byStatus = new Map<number, ErrorCode[]>();
    for (const code of errorCodesOf(doc)) byStatus.set(ERROR_STATUS[code], [...(byStatus.get(ERROR_STATUS[code]) ?? []), code]);
    for (const [status, codes] of [...byStatus].sort((a, b) => a[0] - b[0])) {
      responses[String(status)] = { description: codes.join(', '), 'x-error-codes': codes, content: { 'application/json': { schema: ref('ApiErrorBody') } } };
    }

    (paths[path] ??= {})[method.toLowerCase()] = {
      operationId: operationId(method, rawPath),
      summary: doc.summary,
      tags: [tagOf(rawPath)],
      ...(doc.access === 'public' ? { security: [] } : {}),
      parameters,
      ...(doc.body ? { requestBody: { required: true, content: { 'application/json': { schema: ref(doc.body) } } } } : {}),
      responses,
      ...(doc.row ? { 'x-perm-row': doc.row } : {}),
    };
  }

  return {
    openapi: '3.0.3',
    info: {
      title: 'SpecTrace AI API',
      version: '1.0.0',
      description: 'Generated by `npm run openapi -w @spectrace/api` from apps/api/src/openapi/route-docs.ts and the schemas in packages/shared. Do not edit by hand. GET /api/health is deliberately not documented.',
    },
    servers: [{ url: '/' }],
    security: [{ cookieAuth: [] }],
    components: { securitySchemes: { cookieAuth: { type: 'apiKey', in: 'cookie', name: 'st_session' } }, schemas },
    paths,
  };
}

const operationId = (method: string, path: string) =>
  method.toLowerCase() +
  path
    .replace(/^\/api\//, '/')
    .split('/')
    .filter(Boolean)
    .map((s) => (s.startsWith(':') ? 'By' + s[1].toUpperCase() + s.slice(2) : s.split('-').map((w) => w[0].toUpperCase() + w.slice(1)).join('')))
    .map((s, i) => (i === 0 ? s[0].toUpperCase() + s.slice(1) : s))
    .join('');
const tagOf = (path: string) => path.split('/')[2];
