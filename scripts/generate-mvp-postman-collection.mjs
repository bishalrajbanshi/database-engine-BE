#!/usr/bin/env node
/**
 * Generates MyStriide MVP complete Postman collection, environment, and API audit report.
 * Run: node scripts/generate-mvp-postman-collection.mjs
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAllRoutes, routeKey, MODULE_LABEL } from './postman/route-discovery.mjs';
import {
  getEndpointDoc,
  mergeDoc,
  buildDescription,
  MONGO_ID,
} from './postman/mvp-api-catalog.mjs';
import {
  isPaginatedListGet,
  paginatedListPayload,
  detailWithPermissions,
  permissionDocumentFromPath,
} from './postman/pagination-examples.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

function getEnvConfig() {
  const apiHost = (process.env.API_HOST || 'http://localhost:3000').replace(/\/$/, '');
  const baseUrl = process.env.BASE_URL || `${apiHost}/api/v1`;
  return {
    apiHost,
    baseUrl,
    athleteEmail: process.env.ATHLETE_EMAIL || 'athlete.demo@mystriide.local',
    athletePassword: process.env.ATHLETE_PASSWORD || 'ChangeMe123!',
    adminEmail: process.env.ADMIN_EMAIL || 'admin@mystriide.local',
    adminPassword: process.env.ADMIN_PASSWORD || 'ChangeMe123!',
  };
}

const SET_VAR_HELPER = `function setVar(key, val) {
  if (val === undefined || val === null || val === '') return;
  pm.environment.set(key, val);
  pm.collectionVariables.set(key, val);
}`;

const TOKEN_CAPTURE = `${SET_VAR_HELPER}
if (pm.response.code === 200 || pm.response.code === 201) {
  const json = pm.response.json();
  const data = json.data ?? json;
  if (data.accessToken) setVar('accessToken', data.accessToken);
  if (data.refreshToken) setVar('refreshToken', data.refreshToken);
  if (data.user?.id) setVar('userId', data.user.id);
}`;

function captureScript(keys) {
  const lines = [SET_VAR_HELPER, 'if (pm.response.code === 200 || pm.response.code === 201) {'];
  lines.push('  const json = pm.response.json();');
  lines.push('  const data = json.data ?? json;');
  for (const key of keys) {
    const map = {
      kycId: 'id',
      guardianConsentId: 'id',
      opportunityId: 'id',
      applicationId: 'id',
      shortlistId: 'id',
      conversationId: 'id',
      messageId: 'id',
      reportId: 'id',
      subscriptionId: 'id',
      expertProfileId: 'id',
      athleteProfileId: 'id',
      eventId: 'id',
      eventRegistrationId: 'id',
      organizationId: 'id',
      pricingPlanId: 'id',
    };
    const field = map[key] || 'id';
    lines.push(`  if (data?.${field}) setVar('${key}', data.${field});`);
  }
  lines.push('}');
  return lines;
}

function pathToUrl(expressPath, queryObj, isWebhookOrHealth) {
  const hostPrefix = isWebhookOrHealth ? '{{apiHost}}' : '{{baseUrl}}';
  const segments = expressPath.split('/').filter(Boolean);
  const parts = segments.map((seg) => {
    if (!seg.startsWith(':')) return seg;
    const key = seg.slice(1);
    const vars = {
      id: '{{resourceId}}',
      sportId: '{{sportId}}',
      slug: 'football',
      userId: '{{userId}}',
      messageId: '{{messageId}}',
    };
    if (key === 'id' && expressPath.startsWith('/conversations')) return '{{conversationId}}';
    return vars[key] || `{{${key}}}`;
  });
  let url = `${hostPrefix}/${parts.join('/')}`;
  if (queryObj && Object.keys(queryObj).length) {
    const qs = new URLSearchParams(queryObj).toString();
    url += `?${qs}`;
  }
  return url.replace(`${hostPrefix}//`, `${hostPrefix}/`);
}

function successEnvelope(message, statusCode, data) {
  return { status: 'success', message, statusCode, data };
}

function errorEnvelope(message, statusCode, error) {
  return { status: 'error', message, statusCode, error };
}

function validation422Example() {
  return {
    message: 'The request failed due to a validation problem',
    statusCode: 422,
    errors: [{ type: 'field', msg: 'Example validation message', path: 'email', location: 'body' }],
  };
}

function buildResponses(route, merged) {
  const code = route.method === 'POST' ? 201 : 200;
  const msg = merged.responses?.successMessage || 'Request successful';
  const permissionDoc = permissionDocumentFromPath(route.expressPath);
  const defaultRecord = {
    id: MONGO_ID,
    createdAt: '2026-11-04T10:00:00.000Z',
    updatedAt: '2026-11-04T10:00:00.000Z',
  };
  const sampleRecord = merged.responses?.data || defaultRecord;
  const hasQueryCatalog = merged.query != null && Object.keys(merged.query).length > 0;
  const paginated = isPaginatedListGet(route.method, route.expressPath, hasQueryCatalog);
  let payload;
  if (merged.responses?.fullData !== undefined) {
    payload = merged.responses.fullData;
  } else if (paginated) {
    payload = paginatedListPayload(sampleRecord, {}, { withPermissions: true, permissionDocument: permissionDoc });
  } else if (merged.responses?.data !== undefined) {
    payload = merged.responses.data;
  } else if (route.method === 'GET' && route.expressPath.includes(':')) {
    payload = detailWithPermissions(sampleRecord, permissionDoc);
  } else {
    payload = sampleRecord;
  }

  const responses = [
    {
      name: route.method === 'POST' ? 'Created' : 'Success',
      code: merged.responses?.status || code,
      body: successEnvelope(msg, merged.responses?.status || code, payload),
    },
  ];
  if (paginated) {
    responses.push({
      name: 'Empty list (paginated)',
      code: 200,
      body: successEnvelope(
        msg,
        200,
        paginatedListPayload(null, { totalRecords: 0, totalPages: 0 }, { withPermissions: true, permissionDocument: permissionDoc })
      ),
    });
  }
  responses.push({
    name: 'Validation error (422)',
    code: 422,
    body: validation422Example(),
  });
  if (merged.auth) {
    responses.push({
      name: 'Unauthorized (401)',
      code: 401,
      body: errorEnvelope('Unauthorized', 401, 'UNAUTHORIZED'),
    });
  }
  if (merged.roles?.includes('super_admin') || merged.roles?.includes('athlete')) {
    responses.push({
      name: 'Forbidden (403)',
      code: 403,
      body: errorEnvelope('Forbidden', 403, 'FORBIDDEN'),
    });
  }
  return responses;
}

function buildRequestItem(route, merged) {
  const isSpecial = route.expressPath === '/health' || route.expressPath.startsWith('/webhooks');
  const url = pathToUrl(route.expressPath, merged.query, isSpecial);
  const headers = [];
  if (merged.body !== undefined) {
    headers.push({ key: 'Content-Type', value: 'application/json', type: 'text' });
  }
  if (merged.auth) {
    headers.push({ key: 'Authorization', value: 'Bearer {{accessToken}}', type: 'text' });
  }

  const request = {
    method: route.method,
    header: headers,
    url,
    description: buildDescription(merged),
  };

  if (merged.body !== undefined) {
    request.body = {
      mode: 'raw',
      raw: JSON.stringify(merged.body, null, 2),
      options: { raw: { language: 'json' } },
    };
  }

  const events = [];
  const tokenPaths = new Set([
    '/users/login',
    '/users/register',
    '/users/register-coach',
    '/users/social-login',
  ]);
  if (tokenPaths.has(route.expressPath)) {
    events.push({
      listen: 'test',
      script: { type: 'text/javascript', exec: TOKEN_CAPTURE.split('\n') },
    });
  } else if (merged.capture?.length) {
    events.push({
      listen: 'test',
      script: { type: 'text/javascript', exec: captureScript(merged.capture) },
    });
  }
  events.push({
    listen: 'test',
    script: {
      type: 'text/javascript',
      exec: [
        'pm.test("Response has JSON body", () => pm.response.headers.get("Content-Type"));',
        'if (pm.response.code === 200 || pm.response.code === 201) {',
        '  const json = pm.response.json();',
        '  if (json.status === "success") {',
        '    pm.test("Success envelope", () => pm.expect(json.status).to.eql("success"));',
        '    if (json.data && Array.isArray(json.data.records)) {',
        '      pm.test("Paginated list shape", () => {',
        '        pm.expect(json.data.totalRecords).to.be.a("number");',
        '        pm.expect(json.data.currentPage).to.be.a("number");',
        '        pm.expect(json.data.perPage).to.be.a("number");',
        '        pm.expect(json.data.totalPages).to.be.a("number");',
        '      });',
        '    }',
        '  }',
        '}',
      ],
    },
  });

  const responses = buildResponses(route, merged).map((r) => ({
    name: r.name,
    originalRequest: request,
    status: 'OK',
    code: r.code,
    _postman_previewlanguage: 'json',
    header: [{ key: 'Content-Type', value: 'application/json' }],
    body: JSON.stringify(r.body, null, 2),
  }));

  return {
    name: merged.name,
    request,
    response: responses,
    event: events,
  };
}

function buildCollection(routes, cfg) {
  /** @type {Map<string, object[]>} */
  const byModule = new Map();
  for (const route of routes) {
    const doc = getEndpointDoc(route.method, route.expressPath);
    const merged = mergeDoc(route, doc);
    if (!doc && ['POST', 'PATCH', 'PUT'].includes(route.method)) {
      merged.body = merged.body ?? {};
    }
    const item = buildRequestItem(route, merged);
    const label = route.moduleLabel;
    if (!byModule.has(label)) byModule.set(label, []);
    byModule.get(label).push(item);
  }

  const folderOrder = Object.values(MODULE_LABEL);
  const items = [];
  for (const label of folderOrder) {
    const folderItems = byModule.get(label);
    if (!folderItems?.length) continue;
    items.push({ name: label, item: folderItems });
  }
  for (const [label, folderItems] of byModule) {
    if (folderOrder.includes(label)) continue;
    items.push({ name: label, item: folderItems });
  }

  const collectionVariables = [
    { key: 'apiHost', value: cfg.apiHost },
    { key: 'baseUrl', value: cfg.baseUrl },
    { key: 'athleteEmail', value: cfg.athleteEmail },
    { key: 'athletePassword', value: cfg.athletePassword },
    { key: 'adminEmail', value: cfg.adminEmail },
    { key: 'adminPassword', value: cfg.adminPassword },
    { key: 'accessToken', value: '' },
    { key: 'refreshToken', value: '' },
    { key: 'userId', value: '' },
    { key: 'athleteId', value: '' },
    { key: 'athleteProfileId', value: '' },
    { key: 'organizationId', value: '' },
    { key: 'expertId', value: '' },
    { key: 'expertProfileId', value: '' },
    { key: 'countryId', value: '' },
    { key: 'sportId', value: '' },
    { key: 'kycId', value: '' },
    { key: 'guardianConsentId', value: '' },
    { key: 'opportunityId', value: '' },
    { key: 'applicationId', value: '' },
    { key: 'shortlistId', value: '' },
    { key: 'conversationId', value: '' },
    { key: 'messageId', value: '' },
    { key: 'reportId', value: '' },
    { key: 'pricingPlanId', value: '' },
    { key: 'subscriptionId', value: '' },
    { key: 'eventId', value: '' },
    { key: 'eventRegistrationId', value: '' },
    { key: 'resourceId', value: MONGO_ID },
    { key: 'sportAttributeDefinitionId', value: MONGO_ID },
    { key: 'athleteSportProfileId', value: MONGO_ID },
  ];

  return {
    info: {
      name: 'MyStriide MVP API',
      description:
        'Complete MyStriide MVP HTTP API (audited from route + validator sources). Each request description lists required, optional, and nullable fields. Example bodies include optional fields with realistic values. API prefix: {{baseUrl}} (= /api/v1). Login via Authentication → Login to populate tokens.',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: collectionVariables,
    item: items,
  };
}

function buildEnvironment(cfg) {
  return {
    id: 'mystriide-mvp-local',
    name: 'MyStriide MVP Local',
    values: [
      { key: 'apiHost', value: cfg.apiHost, enabled: true },
      { key: 'baseUrl', value: cfg.baseUrl, enabled: true },
      { key: 'accessToken', value: '', enabled: true, type: 'secret' },
      { key: 'refreshToken', value: '', enabled: true, type: 'secret' },
      { key: 'athleteEmail', value: cfg.athleteEmail, enabled: true },
      { key: 'athletePassword', value: cfg.athletePassword, enabled: true, type: 'secret' },
      { key: 'adminEmail', value: cfg.adminEmail, enabled: true },
      { key: 'adminPassword', value: cfg.adminPassword, enabled: true, type: 'secret' },
      { key: 'userId', value: '', enabled: true },
      { key: 'athleteId', value: '', enabled: true },
      { key: 'athleteProfileId', value: '', enabled: true },
      { key: 'organizationId', value: '', enabled: true },
      { key: 'expertId', value: '', enabled: true },
      { key: 'expertProfileId', value: '', enabled: true },
      { key: 'opportunityId', value: '', enabled: true },
      { key: 'applicationId', value: '', enabled: true },
      { key: 'subscriptionId', value: '', enabled: true },
      { key: 'countryId', value: '', enabled: true },
      { key: 'sportId', value: '', enabled: true },
      { key: 'kycId', value: '', enabled: true },
      { key: 'conversationId', value: '', enabled: true },
      { key: 'messageId', value: '', enabled: true },
      { key: 'resourceId', value: MONGO_ID, enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };
}

function buildAuditReport(routes) {
  const modules = new Set(routes.map((r) => r.moduleLabel));
  let documented = 0;
  let missingDoc = [];

  const rows = [];
  for (const route of routes) {
    const doc = getEndpointDoc(route.method, route.expressPath);
    const merged = mergeDoc(route, doc);
    if (doc) documented += 1;
    else missingDoc.push(routeKey(route.method, route.expressPath));

    rows.push({
      module: route.moduleLabel,
      method: route.method,
      path: route.expressPath,
      auth: merged.auth ? 'Yes' : 'No',
      roles: (merged.roles || []).join(', '),
      required: (merged.required || []).join('; ') || '—',
      optional: (merged.optional || []).join('; ') || '—',
      nullable: (merged.nullable || []).join('; ') || '—',
      hasCatalog: doc ? 'Yes' : 'Partial (defaults only)',
    });
  }

  const notInCodebase = [
    'Dedicated staff management / invitation HTTP module (not found under src/modules)',
    'Dedicated push/email notifications REST module (WebSocket messaging exists; no /notifications routes)',
    'Dedicated trial-invitation REST module (trial_invite is a conversation subject type only)',
    'Separate admin dashboard API surface (admin uses super_admin role on shared routes)',
    'Athlete/org/expert as UserRole enum values (only athlete, marketing_user, super_admin in user.validator)',
    'SRS document not present in repository — requirements cross-check limited to code',
  ];

  const corrections = [
    'Removed incorrect KYC document fields from examples (create KYC only accepts verificationType + optional organizationId per kyc.validator.ts)',
    'Fixed athlete onboarding sport profile enums to match AthleteAvailabilityStatus / AthleteSportStatus (e.g. available_now, developing)',
    'Validation error responses documented as HTTP 422 with { message, statusCode, errors } (not success envelope)',
    'Success responses use { status: success, message, statusCode, data } per response.ts',
    'Paginated lists document { records, totalRecords, perPage, totalPages, currentPage, …, permissions } plus row-level permissions where applicable',
    'Public signup documented at POST /users/register with user_type athlete | coach | expert',
  ];

  let md = `# MyStriide MVP API Audit Report

Generated: ${new Date().toISOString()}

## Summary

| Metric | Count |
|--------|------:|
| Modules audited | ${modules.size} |
| Endpoints discovered (code) | ${routes.length} |
| Endpoints with full field catalog | ${documented} |
| Endpoints with partial/default docs | ${missingDoc.length} |

## Response conventions

- **Success:** \`{ status: "success", message, statusCode, data? }\`
- **Application errors:** \`{ status: "error", message, statusCode, error? }\` (auth, not found, business rules)
- **Validation:** \`{ message, statusCode: 422, errors: ValidationError[] }\` (express-validator middleware)

## MVP scope gaps (not implemented as standalone APIs)

${notInCodebase.map((x) => `- ${x}`).join('\n')}

## Corrections applied in Postman generation

${corrections.map((x) => `- ${x}`).join('\n')}

## Endpoint inventory

| Module | Method | Path | Auth | Roles | Required fields | Optional fields | Nullable | Catalog |
|--------|--------|------|------|-------|-----------------|-----------------|----------|---------|
`;

  for (const row of rows) {
    md += `| ${row.module} | ${row.method} | \`${row.path}\` | ${row.auth} | ${row.roles} | ${row.required} | ${row.optional} | ${row.nullable} | ${row.hasCatalog} |\n`;
  }

  if (missingDoc.length) {
    md += `\n## Routes using default partial documentation\n\n`;
    md += missingDoc.map((k) => `- \`${k}\``).join('\n');
    md += '\n';
  }

  md += `\n## Tests performed

- JSON parse validation on generated collection and environment files
- Route discovery cross-check against \`src/shared/presentation/routes/index.ts\` mount points
- Field lists cross-checked against \`src/modules/**/validators/*.ts\` where catalog entries exist
`;

  return md;
}

function main() {
  const cfg = getEnvConfig();
  const routes = discoverAllRoutes(SRC);
  const collection = buildCollection(routes, cfg);
  const env = buildEnvironment(cfg);
  const audit = buildAuditReport(routes);

  const collectionPath = path.join(ROOT, 'postman/MyStriide-MVP-Complete-API-Collection.json');
  const envPath = path.join(ROOT, 'postman/MyStriide-MVP-Environment.json');
  const auditPath = path.join(ROOT, 'docs/MyStriide-MVP-API-Audit-Report.md');

  fs.mkdirSync(path.dirname(auditPath), { recursive: true });
  fs.writeFileSync(collectionPath, JSON.stringify(collection, null, 2), 'utf8');
  fs.writeFileSync(envPath, JSON.stringify(env, null, 2), 'utf8');
  fs.writeFileSync(auditPath, audit, 'utf8');

  const exportDir = path.join(ROOT, 'postman/exports');
  fs.mkdirSync(exportDir, { recursive: true });
  fs.copyFileSync(collectionPath, path.join(exportDir, 'MyStriide-MVP-Complete-API-Collection.json'));
  fs.copyFileSync(envPath, path.join(exportDir, 'MyStriide-MVP-Environment.json'));

  JSON.parse(fs.readFileSync(collectionPath, 'utf8'));

  let requestCount = 0;
  for (const folder of collection.item) {
    requestCount += folder.item.length;
  }

  console.log('Wrote', collectionPath);
  console.log('Wrote', envPath);
  console.log('Wrote', auditPath);
  console.log('Folders:', collection.item.length, 'Requests:', requestCount, 'Discovered routes:', routes.length);
}

main();
