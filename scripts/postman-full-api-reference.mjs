#!/usr/bin/env node
/**
 * Builds Postman v2.1 folder items for every HTTP route under src (all *.routes.ts files)
 * plus health and Stripe webhook. Used by generate-postman-collection.mjs.
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  isPaginatedListGet,
  paginatedListPayload,
  detailWithPermissions,
  permissionDocumentFromPath,
} from './postman/pagination-examples.mjs';
import { discoverAllRoutes } from './postman/route-discovery.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const SRC = path.join(ROOT, 'src');

const GROUP_LABEL = {
  '/users': 'Users & auth',
  '/roles': 'Roles & permissions',
  '/countries': 'Countries',
  '/organizations': 'Organizations',
  '/organization-sports': 'Organization sports',
  '/sports': 'Sports',
  '/opportunities': 'Opportunities',
  '/expert-profiles': 'Expert profiles',
  '/expert-services': 'Expert services',
  '/expert-specialisms': 'Expert specialisms',
  '/expert-sport-tags': 'Expert sport tags',
  '/athletes': 'Athletes (onboarding & guardian)',
  '/athlete-profiles': 'Athlete profiles',
  '/athlete-sport-profiles': 'Athlete sport profiles',
  '/development-scores': 'Development scores',
  '/evidence-items': 'Evidence items',
  '/kyc': 'KYC',
  '/sports-attribute-definations': 'Sports attribute definitions',
  '/athlete-sport-attribute-values': 'Athlete sport attribute values',
  '/events': 'Events',
  '/event-registrations': 'Event registrations',
  '/blocks': 'Blocks',
  '/reports': 'Reports',
  '/moderation-flags': 'Moderation flags',
  '/conversations': 'Conversations',
  '/messages': 'Messages',
  '/pricing-plans': 'Pricing plans',
  '/plan-quotes': 'Plan quotes',
  '/subscriptions': 'Subscriptions',
  '/shortlists': 'Shortlists',
  '/shortlist-items': 'Shortlist items',
  '/applications': 'Applications',
  '/uploads': 'Uploads',
  '/webhooks': 'Webhooks',
  '/health': 'Health',
};

/** @type {Record<string, object>} */
const REQUEST_BODY_BY_KEY = {
  'POST /users/register': {
    name: 'Alex Athlete',
    email: '{{athleteEmail}}',
    password: '{{athletePassword}}',
    user_type: 'athlete',
    phoneNumber: null,
    address: null,
  },
  'POST /users/login': { email: '{{athleteEmail}}', password: '{{athletePassword}}' },
  'POST /users/logout': { refreshToken: '{{refreshToken}}' },
  'POST /users/social-login': {
    provider: 'google',
    user_type: 'athlete',
    access_token: '<GOOGLE_ID_TOKEN>',
    platform: 'mobile',
  },
  'POST /users/register-coach': {
    name: 'Chris Coach',
    email: 'coach.demo@mystriide.local',
    password: '{{athletePassword}}',
  },
  'POST /users/refresh-token': { refreshToken: '{{refreshToken}}' },
  'PUT /users/me': { name: 'Alex Updated', phoneNumber: '+9779800000000' },
  'PATCH /users/change-password': {
    currentPassword: '{{athletePassword}}',
    newPassword: 'NewChangeMe123!',
  },
  'PATCH /users/:id/status': { isActive: true },
  'POST /athletes/guardian-consent': {
    guardianName: 'Jane Guardian',
    guardianEmail: 'guardian@example.com',
  },
  'PATCH /athletes/onboarding': {
    displayName: 'Alex P.',
    dob: '2005-06-15',
    gender: 'male',
    countryId: '{{countryId}}',
    city: 'Kathmandu',
    bio: null,
    sportProfiles: [
      {
        sportId: '{{sportId}}',
        primaryRole: 'Midfielder',
        availabilityStatus: 'available_now',
        currentStatus: 'developing',
      },
    ],
  },
  'POST /athletes/onboarding/complete': {},
  'POST /kyc': {
    verificationType: 'athlete_identity',
    documentType: 'passport',
    documentNumber: 'AB123456',
    documentFrontUrl: 'https://cdn.example.com/kyc/front.jpg',
    documentBackUrl: 'https://cdn.example.com/kyc/back.jpg',
    selfieUrl: 'https://cdn.example.com/kyc/selfie.jpg',
  },
  'PATCH /kyc/:id/status': { status: 'under_review' },
  'POST /kyc/:id/reject': { rejectionReason: 'Document image is unclear' },
  'POST /applications': { opportunityId: '{{opportunityId}}' },
  'PATCH /applications/:id/status': { status: 'approved' },
  'POST /uploads/presign': {
    fileName: 'evidence.pdf',
    contentType: 'application/pdf',
    folder: 'athletes/evidence',
  },
  'POST /uploads/image': {
    fileName: 'headshot.jpg',
    contentType: 'image/jpeg',
    folder: 'athletes/headshots',
  },
  'POST /conversations': {
    type: 'direct',
    participantUserIds: ['{{userId}}'],
  },
  'PATCH /conversations/:id': { title: 'Updated title' },
  'POST /conversations/:id/participants': { userId: '{{userId}}' },
  'POST /conversations/:id/messages': {
    content: 'Hello from Postman',
    messageType: 'text',
  },
  'PATCH /messages/:messageId': { content: 'Edited message' },
  'POST /messages/:messageId/report': { reason: 'spam', details: 'Optional details' },
  'POST /subscriptions/initiate-payment': { pricingPlanId: '{{pricingPlanId}}' },
  'POST /subscriptions/verify-payment': {
    paymentIntentId: 'pi_example',
    subscriptionId: '{{subscriptionId}}',
  },
  'POST /subscriptions': { pricingPlanId: '{{pricingPlanId}}' },
  'PATCH /subscriptions/:id/cancel': { reason: 'User requested cancel' },
  'PATCH /subscriptions/:id/auto-renew': { autoRenew: true },
  'PATCH /subscriptions/:id/status': { status: 'active' },
  'POST /reports': {
    reportedUserId: '{{userId}}',
    reason: 'harassment',
    description: 'Details for moderators',
  },
  'POST /blocks': { blockedUserId: '{{userId}}', reason: 'optional' },
  'POST /events': {
    title: 'Summer trial',
    description: 'Open trial session',
    startDate: '2026-07-01T09:00:00.000Z',
    endDate: '2026-07-01T17:00:00.000Z',
    location: 'Stadium A',
  },
  'PATCH /events/:id/status': { status: 'published' },
};

function normalizeApiPath(fullPath) {
  return fullPath.replace(/\{\{[^}]+\}\}/g, '').replace(/\/+/g, '/');
}

function pathToPostmanUrl(apiPath, query) {
  const segments = apiPath.split('/').filter(Boolean);
  const pathParts = segments.map((seg) => {
    if (seg.startsWith(':')) {
      const key = seg.slice(1);
      const varMap = {
        id: '{{resourceId}}',
        sportId: '{{sportId}}',
        slug: 'football',
        userId: '{{userId}}',
        messageId: '{{messageId}}',
      };
      if (key === 'id' && apiPath.startsWith('/conversations')) {
        return '{{conversationId}}';
      }
      return varMap[key] || `{{${key}}}`;
    }
    return seg;
  });
  const raw = `{{baseUrl}}/${pathParts.join('/')}${query || ''}`;
  return raw.replace('{{baseUrl}}//', '{{baseUrl}}/');
}

function defaultQuery(method, apiPath) {
  if (method !== 'GET') return '';
  if (apiPath.endsWith('/') || !apiPath.includes(':') && apiPath.split('/').length <= 2) {
    if (
      apiPath.includes('/kyc') &&
      apiPath === '/kyc'
    ) {
      return '?page=1&limit=20&status=under_review&verificationType=athlete_identity';
    }
    if (apiPath.match(/^\/(countries|sports|users|opportunities|organizations|events|reports|applications|pricing-plans|subscriptions|shortlists|shortlist-items|expert-profiles|expert-services|expert-specialisms|expert-sport-tags|athlete-profiles|athlete-sport-profiles|development-scores|evidence-items|blocks|moderation-flags|conversations|plan-quotes|organization-sports|sports-attribute-definations|athlete-sport-attribute-values|event-registrations)$/)) {
      return '?page=1&limit=20';
    }
  }
  if (apiPath.includes('/login-history')) return '?page=1&limit=20';
  if (apiPath.includes('/messages') && apiPath.includes('/conversations/')) return '?page=1&limit=20';
  return '';
}

function requestBodyKey(method, apiPath) {
  const normalized = apiPath.replace(/\{\{[^}]+\}\}/g, ':id');
  const withParams = normalized.replace(/\/[a-f0-9]{24}/gi, '/:id');
  return `${method} ${withParams}`;
}

function resolveRequestBody(method, apiPath) {
  if (!['POST', 'PATCH', 'PUT'].includes(method)) return null;
  const key = requestBodyKey(method, apiPath);
  if (REQUEST_BODY_BY_KEY[key]) return REQUEST_BODY_BY_KEY[key];
  if (key.includes('/status')) return { status: 'active' };
  if (method === 'POST' && apiPath.match(/\/(countries|sports|organizations|opportunities|pricing-plans|plan-quotes|expert-profiles|shortlists)$/)) {
    return { name: 'Example name', description: 'Example description' };
  }
  if (method === 'PATCH' && apiPath.includes(':')) return { name: 'Updated name' };
  if (method === 'POST') return {};
  return null;
}

function exampleResponse(method, apiPath) {
  const code = method === 'POST' ? 201 : 200;
  const message =
    method === 'POST'
      ? 'Resource created successfully'
      : method === 'DELETE'
        ? 'Resource deleted successfully'
        : 'Request successful';
  const sampleId = '507f1f77bcf86cd799439011';
  let data = { id: sampleId };
  const tokenPaths = /\/users\/(login|register|register-coach|social-login)$/.test(apiPath);
  if (tokenPaths) {
    data = {
      accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example',
      refreshToken: 'refresh_token_example',
      expiresIn: 3600,
      user: {
        id: sampleId,
        email: '{{athleteEmail}}',
        name: 'Alex Athlete',
        phoneNumber: null,
        address: null,
        role: { id: sampleId, name: 'Athlete', slug: 'athlete' },
      },
    };
  } else if (isPaginatedListGet(method, apiPath, Boolean(defaultQuery(method, apiPath)))) {
    const doc = permissionDocumentFromPath(apiPath);
    data = paginatedListPayload({ id: sampleId }, {}, { withPermissions: true, permissionDocument: doc });
  } else if (method === 'GET' && apiPath.includes(':')) {
    data = detailWithPermissions({ id: sampleId }, permissionDocumentFromPath(apiPath));
  } else if (apiPath === '/health') {
    return {
      status: 'success',
      message: 'Server is healthy',
      statusCode: 200,
      data: null,
    };
  } else if (apiPath.includes('/uploads/')) {
    data = {
      uploadUrl: 'https://s3.amazonaws.com/bucket/key?X-Amz-Signature=example',
      key: 'athletes/evidence/example.pdf',
    };
  }
  return {
    status: 'success',
    message,
    statusCode: code,
    data,
  };
}

function buildPostmanItem(name, method, url, auth, body) {
  const header = auth
    ? [
        { key: 'Authorization', value: 'Bearer {{accessToken}}', type: 'text' },
        { key: 'Content-Type', value: 'application/json', type: 'text' },
      ]
    : body
      ? [{ key: 'Content-Type', value: 'application/json', type: 'text' }]
      : [];

  const request = {
    method,
    header,
    url,
  };

  if (body != null) {
    request.body = {
      mode: 'raw',
      raw: JSON.stringify(body, null, 2),
      options: { raw: { language: 'json' } },
    };
  }

  const apiPathForResp = url.replace('{{baseUrl}}', '').split('?')[0];
  const respBody = exampleResponse(method, apiPathForResp);

  return {
    name,
    request,
    response: [
      {
        name: method === 'POST' ? 'Created' : 'Success',
        originalRequest: request,
        status: 'OK',
        code: respBody.statusCode,
        _postman_previewlanguage: 'json',
        header: [{ key: 'Content-Type', value: 'application/json' }],
        body: JSON.stringify(respBody, null, 2),
      },
    ],
  };
}

function humanName(method, apiPath) {
  const tail = apiPath.split('/').filter(Boolean).slice(-2).join(' ') || 'root';
  return `${method} ${tail.replace(/:/g, '')}`.replace(/\s+/g, ' ').trim();
}

/**
 * @param {{ successEnvelope?: boolean }} _opts
 * @returns {object[]} Postman folder items
 */
export function buildFullApiReferenceFolders() {
  /** @type {Map<string, object[]>} */
  const byGroup = new Map();

  const addRoute = (groupKey, item) => {
    if (!byGroup.has(groupKey)) byGroup.set(groupKey, []);
    byGroup.get(groupKey).push(item);
  };

  addRoute(
    '/health',
    buildPostmanItem('GET health', 'GET', '{{apiHost}}/health', false, null)
  );

  addRoute(
    '/webhooks',
    buildPostmanItem(
      'POST Stripe webhook',
      'POST',
      '{{apiHost}}/webhooks/stripe',
      false,
      { note: 'Raw Stripe event JSON — use Stripe CLI for real signatures' }
    )
  );

  for (const route of discoverAllRoutes(SRC)) {
    const apiPath = route.expressPath;
    const query = defaultQuery(route.method, apiPath);
    const url = pathToPostmanUrl(apiPath, query);
    const body = resolveRequestBody(route.method, apiPath);
    const name = humanName(route.method, apiPath);
    addRoute(route.modulePrefix, buildPostmanItem(name, route.method, url, route.auth, body));
  }

  const folderOrder = [
    '/health',
    '/users',
    '/roles',
    '/countries',
    '/sports',
    '/athletes',
    '/athlete-profiles',
    '/athlete-sport-profiles',
    '/kyc',
    '/uploads',
    '/opportunities',
    '/applications',
    '/organizations',
    '/organization-sports',
    '/events',
    '/event-registrations',
    '/expert-profiles',
    '/expert-services',
    '/expert-specialisms',
    '/expert-sport-tags',
    '/conversations',
    '/messages',
    '/pricing-plans',
    '/plan-quotes',
    '/subscriptions',
    '/shortlists',
    '/shortlist-items',
    '/development-scores',
    '/evidence-items',
    '/sports-attribute-definations',
    '/athlete-sport-attribute-values',
    '/blocks',
    '/reports',
    '/moderation-flags',
    '/webhooks',
  ];

  const folders = [];
  for (const key of folderOrder) {
    const items = byGroup.get(key);
    if (!items?.length) continue;
    folders.push({
      name: GROUP_LABEL[key] || key,
      description: `All ${GROUP_LABEL[key] || key} endpoints under {{baseUrl}}`,
      item: items,
    });
  }

  for (const [key, items] of byGroup) {
    if (folderOrder.includes(key)) continue;
    folders.push({
      name: GROUP_LABEL[key] || key,
      item: items,
    });
  }

  return [
    {
      name: 'API Reference (all endpoints)',
      description:
        'Complete route map for frontend integration. Use collection variables (baseUrl, accessToken, countryId, sportId, …). Run Step 01 - Auth → Login athlete to populate tokens, or set Bearer manually.',
      item: folders,
    },
  ];
}
