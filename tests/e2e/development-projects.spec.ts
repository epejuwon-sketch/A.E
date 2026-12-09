import { expect, test } from '@playwright/test';

import { uniqueLabel } from './helpers';

test('framework project APIs require authentication', async ({ request }) => {
  const response = await request.get('/api/development/frameworks');
  expect(response.status()).toBe(401);
});

test('owner can scaffold, inspect and plan a framework project honestly', async ({
  request,
  baseURL,
}) => {
  const login = await request.post('/api/auth/login', {
    data: { passphrase: 'ae-test-owner-passphrase' },
  });
  expect(login.status()).toBe(201);

  const created = await request.post('/api/development/workspaces', {
    data: { name: uniqueLabel('Framework'), projectType: 'web_application' },
  });
  expect(created.status()).toBe(201);
  const workspaceId = ((await created.json()) as { workspace: { id: string } }).workspace.id;

  const frameworks = await request.get('/api/development/frameworks');
  expect(frameworks.status()).toBe(200);
  const catalogue = (await frameworks.json()) as {
    templates: Array<{ id: string }>;
    installer: { state: string; detail: string };
  };
  expect(catalogue.templates.map((template) => template.id)).toContain('react-vite-ts');
  expect(['ready', 'blocked']).toContain(catalogue.installer.state);

  const scaffold = await request.post(
    `/api/development/workspaces/${workspaceId}/project/scaffold`,
    { data: { templateId: 'react-vite-ts' } },
  );
  expect(scaffold.status()).toBe(201);
  const scaffoldBody = (await scaffold.json()) as {
    inspection: { selected: { id: string } | null; root: string };
    files: string[];
  };
  expect(scaffoldBody.inspection.selected?.id).toBe('react-vite');
  expect(scaffoldBody.inspection.root).toBe('');
  expect(scaffoldBody.files).toContain('package.json');

  const dashboard = await request.get(`/api/development/workspaces/${workspaceId}/project`);
  expect(dashboard.status()).toBe(200);
  const project = (await dashboard.json()) as {
    project: {
      inspection: { selected: { id: string } | null };
      profile: { templateId: string };
      quality: { build: { status: string } };
    };
  };
  expect(project.project.inspection.selected?.id).toBe('react-vite');
  expect(project.project.profile.templateId).toBe('react-vite-ts');
  expect(project.project.quality.build.status).toBe('not_run');

  const plan = await request.post(
    `/api/development/workspaces/${workspaceId}/project/dependencies`,
    { data: {} },
  );
  expect(plan.status()).toBe(201);
  const planBody = (await plan.json()) as {
    plan: { status: string; plan: { approvalRequired: boolean; lifecycleScripts: string[] } };
  };
  expect(['planned', 'blocked']).toContain(planBody.plan.status);
  expect(planBody.plan.plan.approvalRequired).toBe(true);
  expect(planBody.plan.plan.lifecycleScripts).toEqual([]);

  const database = await request.post(
    `/api/development/workspaces/${workspaceId}/project/databases`,
    { data: { engine: 'sqlite' } },
  );
  expect(database.status()).toBe(201);
  expect(((await database.json()) as { database: { state: string } }).database.state).toBe('ready');

  const postgres = await request.post(
    `/api/development/workspaces/${workspaceId}/project/databases`,
    { data: { engine: 'postgres' } },
  );
  expect(postgres.status()).toBe(201);
  expect(((await postgres.json()) as { database: { state: string } }).database.state).toBe(
    'blocked',
  );

  const service = await request.post('/api/services', {
    data: {
      workspaceId,
      name: uniqueLabel('api'),
      serviceType: 'backend',
      frameworkId: 'express-ts',
      projectPath: '.',
    },
  });
  expect(service.status()).toBe(201);
  expect(((await service.json()) as { service: { state: string } }).service.state).toBe('created');

  const origin = baseURL ?? 'http://127.0.0.1:3000';
  const install = await request.post(
    `/api/development/workspaces/${workspaceId}/project/dependencies/install`,
    { data: { confirm: false }, headers: { origin } },
  );
  expect(install.status()).toBe(422);
});
