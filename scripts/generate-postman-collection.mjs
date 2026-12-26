#!/usr/bin/env node
/**
 * Generates Postman v3 collection (step folders + request/response examples)
 * and a v2.1 export for classic Postman import.
 *
 * Run: node scripts/generate-postman-collection.mjs
 * Or:  npm run postman:generate
 */

import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildFullApiReferenceFolders } from './postman-full-api-reference.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const COLLECTION_DIR = path.join(ROOT, 'postman/collections/MyStriide API');
const EXPORT_DIR = path.join(ROOT, 'postman/exports');

/** Populated by scripts/setup-postman-env.sh from .env */
function getPostmanEnvConfig() {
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

const SUCCESS_ENVELOPE = (message, statusCode, data) => ({
  status: 'success',
  message,
  statusCode,
  data,
});

const ERROR_ENVELOPE = (message, statusCode, error) => ({
  status: 'error',
  message,
  statusCode,
  error,
});

const SET_VAR_HELPER = `function setVar(key, val) {
  if (val === undefined || val === null || val === '') return;
  pm.collectionVariables.set(key, val);
  if (pm.environment.name) pm.environment.set(key, val);
}`;

const TOKEN_CAPTURE_SCRIPT = `${SET_VAR_HELPER}
if (pm.response.code === 200 || pm.response.code === 201) {
  const json = pm.response.json();
  const data = json.data ?? json;
  if (data.accessToken) setVar('accessToken', data.accessToken);
  if (data.refreshToken) setVar('refreshToken', data.refreshToken);
  if (data.user?.id) setVar('userId', data.user.id);
}`;

const ID_CAPTURE = (envKey, pathInData = 'id') => `${SET_VAR_HELPER}
if (pm.response.code === 200 || pm.response.code === 201) {
  const json = pm.response.json();
  const data = json.data ?? json;
  const id = data?.${pathInData.split('.').join('?.')} ?? data?.id ?? data?._id;
  if (id) setVar('${envKey}', id);
}`;

function yamlQuote(s) {
  if (s == null) return "''";
  const str = String(s);
  if (str.includes('\n') || str.includes(':') || str.includes('#') || str.includes("'")) {
    return `'${str.replace(/'/g, "''")}'`;
  }
  return `'${str}'`;
}

function writeFile(relPath, content) {
  const full = path.join(COLLECTION_DIR, relPath);
  fs.mkdirSync(path.dirname(full), { recursive: true });
  fs.writeFileSync(full, content, 'utf8');
}

function writeRequest(folder, fileStem, spec) {
  const {
    name,
    method,
    url,
    body,
    auth = true,
    order,
    scripts = [],
    queryParams = [],
    pathVariables = [],
    examples = [],
  } = spec;

  const headers = [{ key: 'Content-Type', value: 'application/json' }];
  let yaml = `$kind: http-request\n`;
  if (name) yaml += `name: ${yamlQuote(name)}\n`;
  yaml += `order: ${order}\n`;
  yaml += `method: ${method}\n`;
  yaml += `url: ${yamlQuote(url)}\n`;

  // v3 lint: query string must live on url (not separate queryParams)

  if (pathVariables.length) {
    yaml += `pathVariables:\n`;
    for (const p of pathVariables) {
      yaml += `  - key: ${yamlQuote(p.key)}\n    value: ${yamlQuote(p.value)}\n`;
    }
  }

  yaml += `headers:\n`;
  for (const h of headers) {
    yaml += `  - key: ${yamlQuote(h.key)}\n    value: ${yamlQuote(h.value)}\n`;
  }

  if (auth) {
    yaml += `auth:\n  type: bearer\n  credentials:\n    - key: token\n      value: '{{accessToken}}'\n`;
  }

  if (body != null) {
    yaml += `body:\n  type: json\n  content: |-\n`;
    const lines = JSON.stringify(body, null, 2).split('\n');
    for (const line of lines) yaml += `    ${line}\n`;
  }

  if (scripts.length) {
    yaml += `scripts:\n`;
    for (const s of scripts) {
      yaml += `  - type: ${s.type}\n    language: text/javascript\n    code: |-\n`;
      for (const line of s.code.split('\n')) yaml += `      ${line}\n`;
    }
  }

  if (examples.length) {
    yaml += `examples: './.resources/${fileStem}.resources/examples'\n`;
  }

  const reqPath = folder ? `${folder}/${fileStem}.request.yaml` : `${fileStem}.request.yaml`;
  writeFile(reqPath, yaml);

  for (const ex of examples) {
    const exBody =
      typeof ex.body === 'string' ? ex.body : JSON.stringify(ex.body, null, 2);
    const exYaml = `$kind: http-example
name: ${yamlQuote(ex.name)}
order: ${ex.order ?? 1000}
request:
  url: ${yamlQuote(url)}
  method: ${method}
response:
  statusCode: ${ex.statusCode}
  statusText: ${yamlQuote(ex.statusText ?? 'OK')}
  headers:
    - key: Content-Type
      value: application/json
  body:
    type: json
    content: |-
${exBody
  .split('\n')
  .map((l) => `      ${l}`)
  .join('\n')}
`;
    writeFile(
      `${folder ? folder + '/' : ''}.resources/${fileStem}.resources/examples/${ex.file}.example.yaml`,
      exYaml
    );
  }
}

function writeFolderDefinition(folder, name, order, description) {
  const dir = folder ? `${folder}/.resources/definition.yaml` : `.resources/definition.yaml`;
  let yaml = `$kind: collection\nname: ${yamlQuote(name)}\norder: ${order}\n`;
  if (description) yaml += `description: ${yamlQuote(description)}\n`;
  writeFile(dir, yaml);
}

function cleanCollectionDir() {
  if (fs.existsSync(COLLECTION_DIR)) {
    fs.rmSync(COLLECTION_DIR, { recursive: true, force: true });
  }
  fs.mkdirSync(COLLECTION_DIR, { recursive: true });
}

function buildCollection() {
  cleanCollectionDir();
  const cfg = getPostmanEnvConfig();

  writeFile(
    '.resources/definition.yaml',
    `$kind: collection
name: 'MyStriide API'
description: 'Step-by-step Mystriide-BE flows. Run pnpm run postman:setup then execute folders Step 00 → Step 09 in order.'
variables:
  - key: apiHost
    value: '${cfg.apiHost}'
  - key: baseUrl
    value: '${cfg.baseUrl}'
  - key: accessToken
    value: ''
  - key: refreshToken
    value: ''
  - key: userId
    value: ''
  - key: kycId
    value: ''
  - key: guardianConsentId
    value: ''
  - key: countryId
    value: ''
  - key: sportId
    value: ''
  - key: opportunityId
    value: ''
`
  );

  const steps = [
    {
      folder: 'Step 00 - Setup',
      order: 0,
      desc: 'Health check and environment sanity.',
    },
    {
      folder: 'Step 01 - Auth',
      order: 1000,
      desc: 'Register, login, tokens, profile. Run Login or Register first.',
    },
    {
      folder: 'Step 02 - Reference data',
      order: 2000,
      desc: 'Countries, sports, positions, levels — run before onboarding PATCH (sets countryId / sportId).',
    },
    {
      folder: 'Step 03 - Athlete onboarding',
      order: 3000,
      desc: 'Player onboarding wizard APIs.',
    },
    {
      folder: 'Step 04 - Athlete profile',
      order: 4000,
      desc: 'Profile me, publish gates.',
    },
    {
      folder: 'Step 05 - Guardian and KYC',
      order: 5000,
      desc: 'Guardian consent and identity verification.',
    },
    {
      folder: 'Step 06 - Uploads',
      order: 6000,
      desc: 'S3 presigned uploads.',
    },
    {
      folder: 'Step 07 - Discovery',
      order: 7000,
      desc: 'Opportunities and applications.',
    },
    {
      folder: 'Step 08 - Admin',
      order: 8000,
      desc: 'super_admin — login as admin first (separate env vars).',
    },
    {
      folder: 'Step 09 - Subscriptions',
      order: 9000,
      desc: 'Pricing plans (see docs/subscription-frontend-integration.md).',
    },
  ];

  for (const s of steps) {
    writeFolderDefinition(s.folder, s.folder, s.order, s.desc);
  }

  // Step 00
  writeRequest('Step 00 - Setup', 'health-check', {
    method: 'GET',
    url: '{{apiHost}}/health',
    auth: false,
    order: 1000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: { status: 'ok' },
      },
    ],
  });

  // Step 01 Auth
  const loginExampleUser = {
    id: '507f1f77bcf86cd799439011',
    email: '{{athleteEmail}}',
    name: 'Alex Athlete',
    phoneNumber: null,
    address: null,
    role: { id: '507f1f77bcf86cd799439012', name: 'Athlete', slug: 'athlete' },
  };

  const authTokenExampleData = {
    accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example',
    refreshToken: 'refresh_token_example',
    expiresIn: 3600,
    user: loginExampleUser,
  };

  writeRequest('Step 01 - Auth', 'register-athlete', {
    name: 'Register athlete',
    method: 'POST',
    url: '{{baseUrl}}/users/register',
    auth: false,
    order: 1000,
    body: {
      name: 'Alex Athlete',
      email: '{{athleteEmail}}',
      password: '{{athletePassword}}',
      user_type: 'athlete',
      phoneNumber: null,
      address: null,
    },
    scripts: [{ type: 'afterResponse', code: TOKEN_CAPTURE_SCRIPT }],
    examples: [
      {
        name: 'Created',
        file: 'created',
        statusCode: 201,
        body: SUCCESS_ENVELOPE('User registered successfully', 201, authTokenExampleData),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'login-athlete', {
    name: 'Login athlete',
    method: 'POST',
    url: '{{baseUrl}}/users/login',
    auth: false,
    order: 2000,
    body: {
      email: '{{athleteEmail}}',
      password: '{{athletePassword}}',
    },
    scripts: [{ type: 'afterResponse', code: TOKEN_CAPTURE_SCRIPT }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Login successful', 200, authTokenExampleData),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'login-admin', {
    name: 'Login admin (super_admin)',
    method: 'POST',
    url: '{{baseUrl}}/users/login',
    auth: false,
    order: 2100,
    body: {
      email: '{{adminEmail}}',
      password: '{{adminPassword}}',
    },
    scripts: [{ type: 'afterResponse', code: TOKEN_CAPTURE_SCRIPT }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Login successful', 200, {
          accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.admin',
          refreshToken: 'refresh_admin',
          expiresIn: 3600,
          user: { ...loginExampleUser, role: 'super_admin', email: '{{adminEmail}}' },
        }),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'refresh-token', {
    name: 'Refresh token',
    method: 'POST',
    url: '{{baseUrl}}/users/refresh-token',
    auth: false,
    order: 3000,
    body: { refreshToken: '{{refreshToken}}' },
    scripts: [{ type: 'afterResponse', code: TOKEN_CAPTURE_SCRIPT }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Token refreshed successfully', 200, {
          accessToken: 'eyJnew...',
          refreshToken: 'refresh_new',
          expiresIn: 3600,
        }),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'auth-me', {
    name: 'Get current user',
    method: 'GET',
    url: '{{baseUrl}}/users/me',
    order: 4000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('User retrieved successfully', 200, loginExampleUser),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'auth-update-me', {
    name: 'Update current user',
    method: 'PUT',
    url: '{{baseUrl}}/users/me',
    order: 5000,
    body: { name: 'Alex Updated' },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('User updated successfully', 200, {
          ...loginExampleUser,
          name: 'Alex Updated',
        }),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'auth-logout', {
    name: 'Logout',
    method: 'POST',
    url: '{{baseUrl}}/users/logout',
    order: 6000,
    body: { refreshToken: '{{refreshToken}}' },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Logged out successfully', 200, null),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'auth-change-password', {
    name: 'Change password',
    method: 'PATCH',
    url: '{{baseUrl}}/users/change-password',
    order: 6500,
    body: {
      currentPassword: '{{athletePassword}}',
      newPassword: 'NewChangeMe123!',
    },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Password changed successfully', 200, null),
      },
      {
        name: 'Invalid current password',
        file: 'invalid-password',
        statusCode: 400,
        body: ERROR_ENVELOPE('Current password is incorrect', 400, 'INVALID_CURRENT_PASSWORD'),
      },
    ],
  });

  writeRequest('Step 01 - Auth', 'social-login', {
    name: 'Social login (Google athlete)',
    method: 'POST',
    url: '{{baseUrl}}/users/social-login',
    auth: false,
    order: 7000,
    body: {
      provider: 'google',
      user_type: 'athlete',
      access_token: '<GOOGLE_ID_TOKEN>',
      platform: 'mobile',
      nonce: '<optional-nonce>',
    },
    scripts: [{ type: 'afterResponse', code: TOKEN_CAPTURE_SCRIPT }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Social login successful', 200, {
          accessToken: 'eyJ...',
          refreshToken: 'refresh...',
          expiresIn: 3600,
          isNewUser: true,
          user: { ...loginExampleUser, authProvider: 'google' },
        }),
      },
    ],
  });

  // Step 02 onboarding
  writeRequest('Step 03 - Athlete onboarding', 'onboarding-options', {
    name: 'Get onboarding options',
    method: 'GET',
    url: '{{baseUrl}}/athletes/onboarding/options',
    order: 1000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Onboarding options retrieved', 200, {
          playingLevels: ['BEGINNER', 'AMATEUR'],
          sports: [{ id: '{{sportId}}', name: 'Football' }],
          countriesEndpoint: '/api/v1/countries',
          headshotUploadEndpoint: '/api/v1/uploads/image',
        }),
      },
    ],
  });

  writeRequest('Step 03 - Athlete onboarding', 'onboarding-progress', {
    name: 'Get onboarding progress',
    method: 'GET',
    url: '{{baseUrl}}/athletes/onboarding',
    order: 2000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Onboarding progress retrieved', 200, {
          currentStep: 'profile',
          isOnboardingComplete: false,
          isMinor: false,
          guardianConsentRequired: false,
          guardianConsentCaptured: false,
          sportProfileCount: 0,
          steps: [
            { key: 'account', label: 'Account', completed: true, required: true },
            { key: 'profile', label: 'Athlete profile', completed: false, required: true },
          ],
          profile: null,
        }),
      },
    ],
  });

  writeRequest('Step 03 - Athlete onboarding', 'onboarding-update', {
    name: 'Update onboarding (profile bundle)',
    method: 'PATCH',
    url: '{{baseUrl}}/athletes/onboarding',
    order: 3000,
    body: {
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
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Onboarding updated', 200, {
          currentStep: 'kyc',
          isOnboardingComplete: false,
        }),
      },
    ],
  });

  writeRequest('Step 03 - Athlete onboarding', 'onboarding-complete', {
    name: 'Complete onboarding',
    method: 'POST',
    url: '{{baseUrl}}/athletes/onboarding/complete',
    order: 4000,
    body: {},
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Onboarding completed', 200, {
          isOnboardingComplete: true,
          profileStatus: 'pending_verification',
          nextStep: 'kyc',
          message: 'Onboarding complete. Complete KYC verification to unlock full access.',
        }),
      },
    ],
  });

  // Step 02 reference
  writeRequest('Step 02 - Reference data', 'list-countries', {
    name: 'List countries',
    method: 'GET',
    url: '{{baseUrl}}/countries?page=1&limit=20',
    auth: false,
    order: 1000,
    scripts: [
      {
        type: 'afterResponse',
        code: `if (pm.response.code === 200) {
  const data = pm.response.json().data;
  const first = data?.data?.[0] ?? data?.[0];
  if (first?.id) pm.environment.set('countryId', first.id);
}`,
      },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Countries retrieved', 200, {
          data: [{ id: '507f1f77bcf86cd799439012', name: 'Nepal', code: 'NP' }],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });

  writeRequest('Step 02 - Reference data', 'list-sports', {
    name: 'List sports',
    method: 'GET',
    url: '{{baseUrl}}/sports?page=1&limit=20',
    auth: false,
    order: 2000,
    scripts: [
      {
        type: 'afterResponse',
        code: `if (pm.response.code === 200) {
  const data = pm.response.json().data;
  const first = data?.data?.[0] ?? data?.[0];
  if (first?.id) pm.environment.set('sportId', first.id);
}`,
      },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Sports retrieved', 200, {
          data: [{ id: '507f1f77bcf86cd799439013', name: 'Football', slug: 'football' }],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });

  writeRequest('Step 02 - Reference data', 'sport-positions', {
    name: 'Sport positions',
    method: 'GET',
    url: '{{baseUrl}}/sports/{{sportId}}/positions',
    auth: false,
    order: 3000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Sport positions retrieved successfully', 200, {
          positions: ['Goalkeeper', 'Midfielder'],
        }),
      },
    ],
  });

  writeRequest('Step 02 - Reference data', 'sport-levels', {
    name: 'Sport levels',
    method: 'GET',
    url: '{{baseUrl}}/sports/{{sportId}}/levels',
    auth: false,
    order: 4000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Sport levels retrieved successfully', 200, {
          levels: ['Amateur', 'Semi-Pro'],
        }),
      },
    ],
  });

  // Step 04 profile
  writeRequest('Step 04 - Athlete profile', 'profile-me-get', {
    name: 'Get my athlete profile',
    method: 'GET',
    url: '{{baseUrl}}/athlete-profiles/me',
    order: 1000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Athlete profile retrieved', 200, {
          id: '507f1f77bcf86cd799439014',
          userId: '{{userId}}',
          displayName: 'Alex P.',
          status: 'draft',
        }),
      },
    ],
  });

  writeRequest('Step 04 - Athlete profile', 'profile-me-patch', {
    name: 'Update my athlete profile',
    method: 'PATCH',
    url: '{{baseUrl}}/athlete-profiles/me',
    order: 2000,
    body: { city: 'Lalitpur', bio: 'Midfielder looking for trials.' },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Athlete profile updated', 200, {
          displayName: 'Alex P.',
          city: 'Lalitpur',
        }),
      },
    ],
  });

  writeRequest('Step 04 - Athlete profile', 'profile-me-publish', {
    name: 'Publish my profile',
    method: 'POST',
    url: '{{baseUrl}}/athlete-profiles/me/publish',
    order: 3000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Profile published', 200, { status: 'active' }),
      },
      {
        name: 'KYC required',
        file: 'kyc-required',
        statusCode: 400,
        body: ERROR_ENVELOPE('Verified athlete identity (KYC) is required before publishing', 400, 'KYC_REQUIRED'),
      },
    ],
  });

  writeRequest('Step 04 - Athlete profile', 'profile-me-unpublish', {
    name: 'Unpublish my profile',
    method: 'POST',
    url: '{{baseUrl}}/athlete-profiles/me/unpublish',
    order: 4000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Profile unpublished', 200, { status: 'private' }),
      },
    ],
  });

  // Step 05 guardian & kyc
  writeRequest('Step 05 - Guardian and KYC', 'guardian-consent-submit', {
    name: 'Submit guardian consent',
    method: 'POST',
    url: '{{baseUrl}}/athletes/guardian-consent',
    order: 1000,
    body: {
      guardianName: 'Parent Name',
      guardianEmail: 'parent@example.com',
    },
    scripts: [{ type: 'afterResponse', code: ID_CAPTURE('guardianConsentId', '_id') }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Guardian consent submitted for review', 200, {
          _id: '507f1f77bcf86cd799439015',
          status: 'pending',
        }),
      },
    ],
  });

  writeRequest('Step 05 - Guardian and KYC', 'kyc-create-athlete', {
    name: 'Create athlete KYC',
    method: 'POST',
    url: '{{baseUrl}}/kyc',
    order: 2000,
    body: { verificationType: 'athlete_identity' },
    scripts: [{ type: 'afterResponse', code: ID_CAPTURE('kycId', 'id') }],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 201,
        body: SUCCESS_ENVELOPE('KYC record created successfully', 201, {
          id: '507f1f77bcf86cd799439016',
          verificationType: 'athlete_identity',
          status: 'not_started',
        }),
      },
    ],
  });

  writeRequest('Step 05 - Guardian and KYC', 'kyc-get-by-id', {
    name: 'Get KYC by id',
    method: 'GET',
    url: '{{baseUrl}}/kyc/{{kycId}}',
    auth: false,
    order: 3000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('KYC record retrieved successfully', 200, {
          id: '{{kycId}}',
          status: 'under_review',
        }),
      },
    ],
  });

  writeRequest('Step 05 - Guardian and KYC', 'kyc-approve-admin', {
    name: 'Admin approve KYC',
    method: 'POST',
    url: '{{baseUrl}}/kyc/{{kycId}}/approve',
    order: 4000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('KYC approved successfully', 200, {
          id: '{{kycId}}',
          status: 'verified',
        }),
      },
    ],
  });

  writeRequest('Step 05 - Guardian and KYC', 'kyc-reject-admin', {
    name: 'Admin reject KYC',
    method: 'POST',
    url: '{{baseUrl}}/kyc/{{kycId}}/reject',
    order: 5000,
    body: { rejectionReason: 'Document unreadable' },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('KYC rejected successfully', 200, {
          id: '{{kycId}}',
          status: 'rejected',
          rejectionCount: 1,
        }),
      },
    ],
  });

  writeRequest('Step 05 - Guardian and KYC', 'guardian-consent-verify-admin', {
    name: 'Admin verify guardian consent',
    method: 'POST',
    url: '{{baseUrl}}/athletes/guardian-consent/{{guardianConsentId}}/verify',
    order: 6000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Guardian consent verified', 200, {
          _id: '{{guardianConsentId}}',
          status: 'verified',
        }),
      },
    ],
  });

  // Step 06 uploads
  writeRequest('Step 06 - Uploads', 'upload-presign', {
    name: 'Presign file upload',
    method: 'POST',
    url: '{{baseUrl}}/uploads/presign',
    order: 1000,
    body: {
      fileName: 'evidence.pdf',
      contentType: 'application/pdf',
      folder: 'athletes/evidence',
    },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Presigned URL generated', 200, {
          uploadUrl: 'https://s3.amazonaws.com/bucket/key?X-Amz-Signature=...',
          key: 'athletes/evidence/evidence.pdf',
        }),
      },
    ],
  });

  writeRequest('Step 06 - Uploads', 'upload-image-presign', {
    name: 'Presign image upload',
    method: 'POST',
    url: '{{baseUrl}}/uploads/image',
    order: 2000,
    body: {
      fileName: 'headshot.jpg',
      contentType: 'image/jpeg',
      folder: 'athletes/headshots',
    },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Presigned URL generated', 200, {
          uploadUrl: 'https://s3.amazonaws.com/bucket/headshot.jpg?...',
        }),
      },
    ],
  });

  // Step 07 discovery
  writeRequest('Step 07 - Discovery', 'list-opportunities', {
    name: 'List opportunities',
    method: 'GET',
    url: '{{baseUrl}}/opportunities?page=1&limit=20',
    auth: false,
    order: 1000,
    scripts: [
      {
        type: 'afterResponse',
        code: `if (pm.response.code === 200) {
  const data = pm.response.json().data;
  const first = data?.data?.[0] ?? data?.[0];
  if (first?.id) pm.environment.set('opportunityId', first.id);
}`,
      },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Opportunities retrieved', 200, {
          data: [{ id: '507f1f77bcf86cd799439017', title: 'Summer trial' }],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });

  writeRequest('Step 07 - Discovery', 'create-application', {
    name: 'Create application (athlete)',
    method: 'POST',
    url: '{{baseUrl}}/applications',
    order: 2000,
    body: {
      opportunityId: '{{opportunityId}}',
    },
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 201,
        body: SUCCESS_ENVELOPE('Application created', 201, {
          id: '507f1f77bcf86cd799439018',
          opportunityId: '{{opportunityId}}',
          status: 'pending',
        }),
      },
    ],
  });

  // Step 08 admin
  writeRequest('Step 08 - Admin', 'admin-list-kyc-queue', {
    name: 'List KYC (under review)',
    method: 'GET',
    url: '{{baseUrl}}/kyc?page=1&limit=20&status=under_review&verificationType=athlete_identity',
    order: 1000,
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('KYC records retrieved successfully', 200, {
          data: [{ id: '{{kycId}}', status: 'under_review' }],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });

  writeRequest('Step 08 - Admin', 'admin-list-users', {
    name: 'List users',
    method: 'GET',
    url: '{{baseUrl}}/users?page=1&limit=20',
    order: 2000,
    queryParams: [
      { key: 'page', value: '1' },
      { key: 'limit', value: '20' },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Users retrieved successfully', 200, {
          data: [loginExampleUser],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });

  writeRequest('Step 08 - Admin', 'admin-list-reports', {
    name: 'List reports',
    method: 'GET',
    url: '{{baseUrl}}/reports?page=1&limit=20',
    order: 3000,
    queryParams: [
      { key: 'page', value: '1' },
      { key: 'limit', value: '20' },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Reports retrieved successfully', 200, {
          data: [],
          meta: { totalItems: 0, currentPage: 1, itemsPerPage: 20, totalPages: 0 },
        }),
      },
    ],
  });

  // Step 09 subscriptions
  writeRequest('Step 09 - Subscriptions', 'list-pricing-plans', {
    name: 'List pricing plans',
    method: 'GET',
    url: '{{baseUrl}}/pricing-plans',
    auth: false,
    order: 1000,
    queryParams: [
      { key: 'page', value: '1' },
      { key: 'limit', value: '20' },
    ],
    examples: [
      {
        name: 'Success',
        file: 'success',
        statusCode: 200,
        body: SUCCESS_ENVELOPE('Pricing plans retrieved', 200, {
          data: [{ id: 'plan_1', name: 'Athlete Pro', price: 999 }],
          meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
        }),
      },
    ],
  });
}

function buildV21Export() {
  fs.mkdirSync(EXPORT_DIR, { recursive: true });
  const cfg = getPostmanEnvConfig();

  const item = (name, request, responses = []) => ({
    name,
    request,
    response: responses.map((r) => ({
      name: r.name,
      originalRequest: request,
      status: r.status || 'OK',
      code: r.code,
      _postman_previewlanguage: 'json',
      header: [{ key: 'Content-Type', value: 'application/json' }],
      body: JSON.stringify(r.body, null, 2),
    })),
    event: request.event || [],
  });

  const bearerHeader = () => [
    { key: 'Authorization', value: 'Bearer {{accessToken}}', type: 'text' },
    { key: 'Content-Type', value: 'application/json', type: 'text' },
  ];

  const jsonBody = (obj) => ({
    mode: 'raw',
    raw: JSON.stringify(obj, null, 2),
    options: { raw: { language: 'json' } },
  });

  const tokenEvents = [
    {
      listen: 'test',
      script: {
        exec: TOKEN_CAPTURE_SCRIPT.split('\n'),
        type: 'text/javascript',
      },
    },
  ];

  const captureFirstId = (envKey) => [
    {
      listen: 'test',
      script: {
        exec: `${SET_VAR_HELPER}
if (pm.response.code === 200) {
  const data = pm.response.json().data;
  const first = data?.data?.[0] ?? data?.[0];
  if (first?.id) setVar('${envKey}', first.id);
}`.split('\n'),
        type: 'text/javascript',
      },
    },
  ];

  const captureIdFromData = (envKey, field = 'id') => [
    {
      listen: 'test',
      script: {
        exec: `${SET_VAR_HELPER}
if (pm.response.code === 200 || pm.response.code === 201) {
  const json = pm.response.json();
  const data = json.data ?? json;
  const id = data?.${field} ?? data?.id ?? data?._id;
  if (id) setVar('${envKey}', id);
}`.split('\n'),
        type: 'text/javascript',
      },
    },
  ];

  const folders = [
    {
      name: 'Step 00 - Setup',
      item: [
        item(
          'Health check',
          {
            method: 'GET',
            header: [],
            url: '{{apiHost}}/health',
          },
          [{ name: 'Success', code: 200, body: { status: 'ok' } }]
        ),
      ],
    },
    {
      name: 'Step 01 - Auth',
      item: [
        item(
          'Register athlete',
          {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: jsonBody({
              name: 'Alex Athlete',
              email: '{{athleteEmail}}',
              password: '{{athletePassword}}',
              user_type: 'athlete',
              phoneNumber: null,
              address: null,
            }),
            url: '{{baseUrl}}/users/register',
            event: tokenEvents,
          },
          [
            {
              name: 'Created',
              code: 201,
              body: SUCCESS_ENVELOPE('User registered successfully', 201, {
                accessToken: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.example',
                refreshToken: 'refresh_token_example',
                expiresIn: 3600,
                user: {
                  id: '507f1f77bcf86cd799439011',
                  name: 'Alex Athlete',
                  email: '{{athleteEmail}}',
                  phoneNumber: null,
                  address: null,
                  role: { id: '507f1f77bcf86cd799439012', name: 'Athlete', slug: 'athlete' },
                },
              }),
            },
          ]
        ),
        item(
          'Login athlete',
          {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: jsonBody({ email: '{{athleteEmail}}', password: '{{athletePassword}}' }),
            url: '{{baseUrl}}/users/login',
            event: tokenEvents,
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Login successful', 200, {
                accessToken: 'eyJ...',
                refreshToken: 'refresh...',
                expiresIn: 3600,
                user: {
                  role: { id: '507f1f77bcf86cd799439012', name: 'Athlete', slug: 'athlete' },
                },
              }),
            },
          ]
        ),
        item(
          'Login admin',
          {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: jsonBody({ email: '{{adminEmail}}', password: '{{adminPassword}}' }),
            url: '{{baseUrl}}/users/login',
            event: tokenEvents,
          },
          [{ name: 'Success', code: 200, body: SUCCESS_ENVELOPE('Login successful', 200, {}) }]
        ),
        item(
          'Refresh token',
          {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: jsonBody({ refreshToken: '{{refreshToken}}' }),
            url: '{{baseUrl}}/users/refresh-token',
            event: tokenEvents,
          },
          [{ name: 'Success', code: 200, body: SUCCESS_ENVELOPE('Token refreshed', 200, {}) }]
        ),
        item(
          'Get current user',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/users/me',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('User retrieved successfully', 200, {
                id: '{{userId}}',
                email: '{{athleteEmail}}',
                name: 'Alex Athlete',
                role: 'athlete',
                isActive: true,
              }),
            },
          ]
        ),
        item(
          'Update current user',
          {
            method: 'PUT',
            header: bearerHeader(),
            body: jsonBody({ name: 'Alex Updated' }),
            url: '{{baseUrl}}/users/me',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('User updated successfully', 200, {
                name: 'Alex Updated',
                email: '{{athleteEmail}}',
                role: 'athlete',
              }),
            },
          ]
        ),
        item(
          'Logout',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({ refreshToken: '{{refreshToken}}' }),
            url: '{{baseUrl}}/users/logout',
          },
          [{ name: 'Success', code: 200, body: SUCCESS_ENVELOPE('Logged out', 200, null) }]
        ),
        item(
          'Change password',
          {
            method: 'PATCH',
            header: bearerHeader(),
            body: jsonBody({
              currentPassword: '{{athletePassword}}',
              newPassword: 'NewChangeMe123!',
            }),
            url: '{{baseUrl}}/users/change-password',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Password changed successfully', 200, null),
            },
          ]
        ),
        item(
          'Social login (Google athlete)',
          {
            method: 'POST',
            header: [{ key: 'Content-Type', value: 'application/json' }],
            body: jsonBody({
              provider: 'google',
              user_type: 'athlete',
              access_token: '<GOOGLE_ID_TOKEN>',
              platform: 'mobile',
            }),
            url: '{{baseUrl}}/users/social-login',
            event: tokenEvents,
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Social login successful', 200, {
                accessToken: 'eyJ...',
                isNewUser: true,
                user: { role: 'athlete' },
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 02 - Reference data',
      description: 'Run before onboarding PATCH — saves countryId and sportId to the environment.',
      item: [
        item(
          'List countries',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/countries?page=1&limit=20',
            event: captureFirstId('countryId'),
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Countries retrieved', 200, {
                data: [{ id: '507f1f77bcf86cd799439012', name: 'Nepal' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
        item(
          'List sports',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/sports?page=1&limit=20',
            event: captureFirstId('sportId'),
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Sports retrieved', 200, {
                data: [{ id: '507f1f77bcf86cd799439013', name: 'Football' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
        item(
          'Sport positions',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/sports/{{sportId}}/positions',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Sport positions retrieved successfully', 200, {
                positions: ['Goalkeeper', 'Midfielder', 'Forward'],
              }),
            },
          ]
        ),
        item(
          'Sport levels',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/sports/{{sportId}}/levels',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Sport levels retrieved successfully', 200, {
                levels: ['Amateur', 'Semi-Pro', 'Professional'],
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 03 - Athlete onboarding',
      item: [
        item(
          'Get onboarding options',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/athletes/onboarding/options',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Onboarding options retrieved', 200, {
                playingLevels: ['BEGINNER', 'AMATEUR'],
                sports: [{ id: '{{sportId}}', name: 'Football' }],
                countriesEndpoint: '/api/v1/countries',
                headshotUploadEndpoint: '/api/v1/uploads/image',
              }),
            },
          ]
        ),
        item(
          'Get onboarding progress',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/athletes/onboarding',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Onboarding progress retrieved', 200, {
                currentStep: 'profile',
                isOnboardingComplete: false,
                guardianConsentCaptured: false,
                steps: [{ key: 'account', completed: true, required: true }],
              }),
            },
          ]
        ),
        item(
          'Update onboarding',
          {
            method: 'PATCH',
            header: bearerHeader(),
            body: jsonBody({
              displayName: 'Alex P.',
              dob: '2005-06-15',
              gender: 'male',
              countryId: '{{countryId}}',
              city: 'Kathmandu',
              sportProfiles: [
                {
                  sportId: '{{sportId}}',
                  primaryRole: 'Midfielder',
                  availabilityStatus: 'available_now',
                  currentStatus: 'developing',
                },
              ],
            }),
            url: '{{baseUrl}}/athletes/onboarding',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Onboarding updated', 200, {
                currentStep: 'kyc',
                sportProfileCount: 1,
              }),
            },
          ]
        ),
        item(
          'Complete onboarding',
          {
            method: 'POST',
            header: bearerHeader(),
            url: '{{baseUrl}}/athletes/onboarding/complete',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Onboarding completed', 200, {
                isOnboardingComplete: true,
                nextStep: 'kyc',
                profileStatus: 'pending_verification',
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 04 - Athlete profile',
      item: [
        item(
          'Get my profile',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/athlete-profiles/me',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Athlete profile retrieved', 200, {
                userId: '{{userId}}',
                displayName: 'Alex P.',
                status: 'pending_verification',
              }),
            },
          ]
        ),
        item(
          'Update my profile',
          {
            method: 'PATCH',
            header: bearerHeader(),
            body: jsonBody({ city: 'Lalitpur', bio: 'Midfielder' }),
            url: '{{baseUrl}}/athlete-profiles/me',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Athlete profile updated', 200, { city: 'Lalitpur' }),
            },
          ]
        ),
        item(
          'Publish profile',
          {
            method: 'POST',
            header: bearerHeader(),
            url: '{{baseUrl}}/athlete-profiles/me/publish',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Profile published', 200, { status: 'active' }),
            },
            {
              name: 'KYC required',
              code: 400,
              body: ERROR_ENVELOPE(
                'Verified athlete identity (KYC) is required before publishing',
                400,
                'KYC_REQUIRED'
              ),
            },
          ]
        ),
        item(
          'Unpublish profile',
          {
            method: 'POST',
            header: bearerHeader(),
            url: '{{baseUrl}}/athlete-profiles/me/unpublish',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Profile unpublished', 200, { status: 'private' }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 05 - Guardian and KYC',
      description: 'Run Create KYC → Login admin → Approve KYC → Verify guardian (minors).',
      item: [
        item(
          'Submit guardian consent',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({ guardianName: 'Parent Name', guardianEmail: 'parent@example.com' }),
            url: '{{baseUrl}}/athletes/guardian-consent',
            event: captureIdFromData('guardianConsentId', '_id'),
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Guardian consent submitted for review', 200, {
                _id: '507f1f77bcf86cd799439015',
                status: 'pending',
              }),
            },
          ]
        ),
        item(
          'Create KYC',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({ verificationType: 'athlete_identity' }),
            url: '{{baseUrl}}/kyc',
            event: captureIdFromData('kycId'),
          },
          [
            {
              name: 'Created',
              code: 201,
              body: SUCCESS_ENVELOPE('KYC record created successfully', 201, {
                id: '507f1f77bcf86cd799439016',
                verificationType: 'athlete_identity',
                status: 'not_started',
              }),
            },
          ]
        ),
        item(
          'Get KYC by id',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/kyc/{{kycId}}',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('KYC record retrieved successfully', 200, {
                id: '{{kycId}}',
                status: 'under_review',
              }),
            },
          ]
        ),
        item(
          'Admin approve KYC',
          {
            method: 'POST',
            header: bearerHeader(),
            url: '{{baseUrl}}/kyc/{{kycId}}/approve',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('KYC approved successfully', 200, {
                id: '{{kycId}}',
                status: 'verified',
              }),
            },
          ]
        ),
        item(
          'Admin reject KYC',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({ rejectionReason: 'Document unreadable' }),
            url: '{{baseUrl}}/kyc/{{kycId}}/reject',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('KYC rejected successfully', 200, {
                status: 'rejected',
                rejectionCount: 1,
              }),
            },
          ]
        ),
        item(
          'Admin verify guardian',
          {
            method: 'POST',
            header: bearerHeader(),
            url: '{{baseUrl}}/athletes/guardian-consent/{{guardianConsentId}}/verify',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Guardian consent verified', 200, { status: 'verified' }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 06 - Uploads',
      item: [
        item(
          'Presign file upload',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({
              fileName: 'evidence.pdf',
              contentType: 'application/pdf',
              folder: 'athletes/evidence',
            }),
            url: '{{baseUrl}}/uploads/presign',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Presigned URL generated', 200, {
                uploadUrl: 'https://s3.amazonaws.com/bucket/key?X-Amz-Signature=example',
                key: 'athletes/evidence/evidence.pdf',
              }),
            },
          ]
        ),
        item(
          'Presign image upload',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({
              fileName: 'headshot.jpg',
              contentType: 'image/jpeg',
              folder: 'athletes/headshots',
            }),
            url: '{{baseUrl}}/uploads/image',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Presigned URL generated', 200, {
                uploadUrl: 'https://s3.amazonaws.com/bucket/headshot.jpg?example',
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 07 - Discovery',
      item: [
        item(
          'List opportunities',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/opportunities?page=1&limit=20',
            event: captureFirstId('opportunityId'),
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Opportunities retrieved', 200, {
                data: [{ id: '507f1f77bcf86cd799439017', title: 'Summer trial' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
        item(
          'Create application',
          {
            method: 'POST',
            header: bearerHeader(),
            body: jsonBody({ opportunityId: '{{opportunityId}}' }),
            url: '{{baseUrl}}/applications',
          },
          [
            {
              name: 'Created',
              code: 201,
              body: SUCCESS_ENVELOPE('Application created', 201, {
                id: '507f1f77bcf86cd799439018',
                opportunityId: '{{opportunityId}}',
                status: 'pending',
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 08 - Admin',
      description: 'Use Step 01 → Login admin first so accessToken is super_admin.',
      item: [
        item(
          'List KYC queue',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/kyc?page=1&limit=20&status=under_review&verificationType=athlete_identity',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('KYC records retrieved successfully', 200, {
                data: [{ id: '{{kycId}}', status: 'under_review' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
        item(
          'List users',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/users?page=1&limit=20',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Users retrieved successfully', 200, {
                data: [{ id: '{{userId}}', role: 'athlete' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
        item(
          'List reports',
          {
            method: 'GET',
            header: bearerHeader(),
            url: '{{baseUrl}}/reports?page=1&limit=20',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Reports retrieved successfully', 200, {
                data: [],
                meta: { totalItems: 0, currentPage: 1, itemsPerPage: 20, totalPages: 0 },
              }),
            },
          ]
        ),
      ],
    },
    {
      name: 'Step 09 - Subscriptions',
      item: [
        item(
          'List pricing plans',
          {
            method: 'GET',
            header: [],
            url: '{{baseUrl}}/pricing-plans?page=1&limit=20',
          },
          [
            {
              name: 'Success',
              code: 200,
              body: SUCCESS_ENVELOPE('Pricing plans retrieved', 200, {
                data: [{ id: 'plan_1', name: 'Athlete Pro' }],
                meta: { totalItems: 1, currentPage: 1, itemsPerPage: 20, totalPages: 1 },
              }),
            },
          ]
        ),
      ],
    },
    ...buildFullApiReferenceFolders(),
  ];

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
    { key: 'countryId', value: '' },
    { key: 'sportId', value: '' },
    { key: 'kycId', value: '' },
    { key: 'guardianConsentId', value: '' },
    { key: 'opportunityId', value: '' },
    { key: 'resourceId', value: '507f1f77bcf86cd799439011' },
    { key: 'conversationId', value: '' },
    { key: 'messageId', value: '' },
    { key: 'pricingPlanId', value: '' },
    { key: 'subscriptionId', value: '' },
  ];

  const collection = {
    info: {
      name: 'MyStriide API',
      description:
        'Import this JSON into Postman (File → Import). Includes Step 00–09 integration flows plus API Reference (all endpoints) with example request bodies and saved responses. Collection variables: baseUrl, tokens, countryId, sportId, resourceId. Run Step 01 Login athlete to populate accessToken, or set Bearer manually.',
      schema: 'https://schema.getpostman.com/json/collection/v2.1.0/collection.json',
    },
    variable: collectionVariables,
    event: [
      {
        listen: 'prerequest',
        script: {
          type: 'text/javascript',
          exec: [
            "if (!pm.environment.get('baseUrl') && !pm.collectionVariables.get('baseUrl')) {",
            "  console.warn('Select MyStriide Local environment or run pnpm run postman:setup');",
            '}',
          ],
        },
      },
    ],
    item: folders,
  };

  const collectionJson = JSON.stringify(collection, null, 2);
  const collectionPaths = [
    path.join(EXPORT_DIR, 'MyStriide-API.postman_collection.json'),
    path.join(ROOT, 'postman/MyStriide-API.postman_collection.json'),
  ];
  for (const p of collectionPaths) {
    fs.writeFileSync(p, collectionJson, 'utf8');
  }

  const env = {
    id: 'mystriide-local-env',
    name: 'MyStriide Local',
    values: [
      { key: 'apiHost', value: cfg.apiHost, enabled: true },
      { key: 'baseUrl', value: cfg.baseUrl, enabled: true },
      { key: 'athleteEmail', value: cfg.athleteEmail, enabled: true },
      { key: 'athletePassword', value: cfg.athletePassword, enabled: true, type: 'secret' },
      { key: 'adminEmail', value: cfg.adminEmail, enabled: true },
      { key: 'adminPassword', value: cfg.adminPassword, enabled: true, type: 'secret' },
      { key: 'accessToken', value: '', enabled: true },
      { key: 'refreshToken', value: '', enabled: true, type: 'secret' },
      { key: 'userId', value: '', enabled: true },
      { key: 'countryId', value: '', enabled: true },
      { key: 'sportId', value: '', enabled: true },
      { key: 'kycId', value: '', enabled: true },
      { key: 'guardianConsentId', value: '', enabled: true },
      { key: 'opportunityId', value: '', enabled: true },
      { key: 'resourceId', value: '507f1f77bcf86cd799439011', enabled: true },
      { key: 'conversationId', value: '', enabled: true },
      { key: 'messageId', value: '', enabled: true },
      { key: 'pricingPlanId', value: '', enabled: true },
      { key: 'subscriptionId', value: '', enabled: true },
    ],
    _postman_variable_scope: 'environment',
  };

  const envJson = JSON.stringify(env, null, 2);
  const envPaths = [
    path.join(EXPORT_DIR, 'MyStriide-Local.postman_environment.json'),
    path.join(ROOT, 'postman/MyStriide-Local.postman_environment.json'),
  ];
  for (const p of envPaths) {
    fs.writeFileSync(p, envJson, 'utf8');
  }
}

const jsonOnly =
  process.argv.includes('--json-only') || process.env.POSTMAN_JSON_ONLY === '1';

if (!jsonOnly) {
  buildCollection();
}
buildV21Export();

if (!jsonOnly) {
  console.log('Postman v3 collection at:', COLLECTION_DIR);
}
console.log('Postman v2.1 JSON (import into Postman):');
console.log(' ', path.join(ROOT, 'postman/MyStriide-API.postman_collection.json'));
console.log('Optional environment JSON:');
console.log(' ', path.join(ROOT, 'postman/MyStriide-Local.postman_environment.json'));
