#!/usr/bin/env node
/**
 * Generates MyStriide-Full-API-Reference (Postman v2.1) — all discovered HTTP routes.
 * Run: node scripts/generate-full-postman-collection.mjs
 * Or:  pnpm run postman:full
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { discoverAllRoutes, routeKey } from './postman/route-discovery.mjs';
import { getEndpointDoc, mergeDoc, buildReferenceDescription } from './postman/api-catalog.mjs';
import {
  BEARER_AUTH,
  buildCollectionVariables,
  buildLocalEnvironment,
  buildRequestItem,
  getEnvConfig,
} from './postman/postman-collection-core.mjs';
import {
  buildNestedFolders,
  folderPathForRoute,
  sortTopLevelFolders,
} from './postman/full-api-folder-map.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const NOT_DOCUMENTED = [
  'Dedicated staff-management / invitation HTTP module (not under src/modules)',
  'Dedicated push/email notifications REST module (no /notifications routes in codebase)',
  'Dedicated trial-invitation REST API (trial_invite is a conversation subject type only)',
  'Separate admin dashboard API surface (admin uses RBAC on shared routes)',
  'SRS / external requirements doc not in repository — inventory is code-derived only',
];

function buildFullCollection(routes, cfg) {
  const entries = [];
  for (const route of routes) {
    const doc = getEndpointDoc(route.method, route.expressPath);
    const merged = mergeDoc(route, doc);
    if (!doc && ['POST', 'PATCH', 'PUT'].includes(route.method)) {
      merged.body = merged.body ?? {};
    }
    const item = buildRequestItem(route, merged, {
      descriptionBuilder: buildReferenceDescription,
      useCollectionAuth: true,
      includeTests: true,
    });
    entries.push({
      segments: folderPathForRoute(route),
      item,
    });
  }

  const nested = buildNestedFolders(
    entries.map((e) => ({ segments: e.segments, item: e.item }))
  );
  const items = sortTopLevelFolders(nested);

  return {
    info: {
      name: 'MyStriide-Full-API-Reference',
      description: [
        'Complete MyStriide Backend HTTP API reference generated from route files and validators in this repository.',
        '',
        '**Base URL:** `{{baseUrl}}` (default `http://localhost:3000/api/v1`).',
        '**Health / webhooks:** `{{apiHost}}/health`, `{{apiHost}}/webhooks/stripe` (outside `/api/v1`).',
        '',
        '1. Import `MyStriide-Local.postman_environment.json` and select **MyStriide Local**.',
        '2. Run **Authentication → Login** (or Register) to populate `accessToken` and `refreshToken`.',
        '3. Other folders inherit collection Bearer auth; public auth routes disable inherited auth.',
        '',
        `Regenerate after API changes: \`pnpm run postman:full\``,
      ].join('\n'),
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    auth: BEARER_AUTH,
    variable: buildCollectionVariables(cfg),
    item: items,
  };
}

function moduleCounts(routes) {
  /** @type {Map<string, number>} */
  const counts = new Map();
  for (const route of routes) {
    const top = folderPathForRoute(route)[0];
    counts.set(top, (counts.get(top) || 0) + 1);
  }
  return [...counts.entries()].sort((a, b) => a[0].localeCompare(b[0]));
}

function validateCollection(collection, routes) {
  JSON.parse(JSON.stringify(collection));
  const keys = routes.map((r) => routeKey(r.method, r.expressPath));
  const seen = new Set();
  const dupes = [];
  for (const k of keys) {
    if (seen.has(k)) dupes.push(k);
    seen.add(k);
  }
  if (dupes.length) {
    console.warn('Warning: duplicate route keys in discovery:', dupes.join(', '));
  }
  if (keys.length !== seen.size) {
    console.warn('Warning: route count mismatch — check route-discovery.mjs');
  }
}

function printSummary(routes) {
  const counts = moduleCounts(routes);
  let documented = 0;
  const partial = [];
  for (const route of routes) {
    if (getEndpointDoc(route.method, route.expressPath)) documented += 1;
    else partial.push(routeKey(route.method, route.expressPath));
  }

  console.log('\n=== MyStriide Full API Reference ===');
  console.log('Total APIs:', routes.length);
  console.log('With full field catalog:', documented);
  console.log('Partial / default docs:', partial.length);
  console.log('\nModule-wise endpoint counts (top-level folder):');
  for (const [mod, count] of counts) {
    console.log(`  ${mod}: ${count}`);
  }
  if (partial.length) {
    console.log('\nRoutes with partial documentation (no catalog entry yet):');
    for (const k of partial) console.log(`  - ${k}`);
  }
  console.log('\nNot implemented as standalone APIs (documented gaps):');
  for (const line of NOT_DOCUMENTED) console.log(`  - ${line}`);
}

function main() {
  const cfg = getEnvConfig();
  const routes = discoverAllRoutes(SRC);
  const collection = buildFullCollection(routes, cfg);
  const env = buildLocalEnvironment(cfg);

  const collectionPath = path.join(ROOT, 'postman/MyStriide-Full-API-Reference.postman_collection.json');
  const envPath = path.join(ROOT, 'postman/MyStriide-Local.postman_environment.json');
  const exportDir = path.join(ROOT, 'postman/exports');

  fs.mkdirSync(exportDir, { recursive: true });
  fs.writeFileSync(collectionPath, JSON.stringify(collection, null, 2), 'utf8');
  fs.writeFileSync(envPath, JSON.stringify(env, null, 2), 'utf8');
  fs.copyFileSync(collectionPath, path.join(exportDir, 'MyStriide-Full-API-Reference.postman_collection.json'));
  fs.copyFileSync(envPath, path.join(exportDir, 'MyStriide-Local.postman_environment.json'));

  validateCollection(collection, routes);
  JSON.parse(fs.readFileSync(collectionPath, 'utf8'));

  console.log('Wrote', collectionPath);
  console.log('Wrote', envPath);
  printSummary(routes);
}

main();
