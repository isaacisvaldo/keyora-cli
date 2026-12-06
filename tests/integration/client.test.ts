import { expect, it, vi } from 'vitest';
import { Response } from 'undici';
import { ApiClient, type Fetch } from '../../src/infrastructure/http/client.js';
import { authorizedEnvironments, authorizedProjects } from '../../src/commands/context.js';
import { runApplication } from '../../src/core/runtime/runtime.js';

const org = '11111111-0000-4000-8000-000000000000';
const project = '22222222-0000-4000-8000-000000000000';
const env = '33333333-0000-4000-8000-000000000000';
const token = 'a'.repeat(43);
const session = {
  accessToken: token,
  identity: { id: org, sessionId: org, type: 'USER' as const, platformAdmin: false },
};
const scope = { organization: 'org-a', project: 'app-a', environment: 'DEV' };

it('envia rota e cabeçalho exactos e respeita a autorização das listagens', async () => {
  const time = new Date().toISOString();
  const row = {
    id: project,
    name: 'app',
    slug: 'app-a',
    organization_id: org,
    revision: 1,
    created_at: time,
    updated_at: time,
    deleted_at: null,
  };
  const transport = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(Response.json([row]))
    .mockResolvedValueOnce(
      Response.json([
        {
          ...row,
          id: env,
          name: 'DEV',
          project_id: project,
          configuration_version: 12,
          secret_version_count: 2,
        },
      ]),
    )
    .mockResolvedValueOnce(Response.json([{ ...row, organization_id: env }]));
  const api = new ApiClient('https://keyora.example.invalid', { fetch: transport });
  expect(await authorizedProjects(api, session, org)).toHaveLength(1);
  expect(await authorizedEnvironments(api, session, org, project)).toMatchObject([
    { name: 'DEV', configuration_version: 12 },
  ]);
  expect(transport.mock.calls[1]?.[0]).toBe(
    `https://keyora.example.invalid/api/v1/runtime/projects/${project}/environments`,
  );
  expect(transport.mock.calls[1]?.[1]?.headers).toMatchObject({
    'x-organization-id': org,
    authorization: 'Bearer ' + token,
  });
  await expect(authorizedProjects(api, session, org)).rejects.toMatchObject({ kind: 'response' });
});

it('recusa redireccionamentos e certificados inválidos sem enviar tokens ao destino', async () => {
  const fn = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(
      new Response(null, { status: 307, headers: { location: 'https://fake.example.invalid' } }),
    );
  const api = new ApiClient('https://keyora.example.invalid', { fetch: fn });
  await expect(api.me(token)).rejects.toMatchObject({ kind: 'policy' });
  expect(fn).toHaveBeenCalledTimes(1);
  expect(fn.mock.calls[0]?.[1]?.redirect).toBe('manual');
  fn.mockRejectedValueOnce(
    new Error('detail never printed', { cause: { code: 'DEPTH_ZERO_SELF_SIGNED_CERT' } }),
  );
  await expect(api.live()).rejects.toThrow('validação TLS falhou');
  expect(fn).toHaveBeenCalledTimes(2);
});

it('retry é limitado e refresh rotativo nunca é repetido', async () => {
  const fn = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(new Response(null, { status: 429, headers: { 'retry-after': '0' } }))
    .mockResolvedValueOnce(Response.json({ status: 'live' }))
    .mockRejectedValueOnce(new Error('fixture unavailable'));
  const wait = vi.fn(async () => undefined);
  const api = new ApiClient('https://keyora.example.invalid', { fetch: fn, wait });
  await api.live();
  expect(wait).toHaveBeenCalledOnce();
  await expect(api.refresh(token)).rejects.toMatchObject({ kind: 'transport' });
  expect(fn).toHaveBeenCalledTimes(3);
});

it('bloqueia execução em 403, resposta adulterada, configuração errada e limite de corpo', async () => {
  const config = { requestId: org, project: 'app-a', environment: 'DEV', configurationVersion: 1 };
  const fn = vi
    .fn<Fetch>()
    .mockResolvedValueOnce(Response.json({ detail: 'fixture-do-not-print' }, { status: 403 }))
    .mockResolvedValueOnce(Response.json({ ...config, secrets: { A: { value: 'fixture-do-not-print' } } }))
    .mockResolvedValueOnce(Response.json({ ...config, environment: 'PRD', secrets: {} }))
    .mockResolvedValueOnce(Response.json({ padding: 'x'.repeat(1024 * 1024) }));
  const api = new ApiClient('https://keyora.example.invalid', { fetch: fn });
  const execute = vi.fn();
  const run = () =>
    runApplication({
      api,
      authenticate: async () => ({ ...session }),
      executor: { execute },
      request: scope,
      command: 'example',
      args: [],
    });
  await expect(run()).rejects.toMatchObject({ kind: 'forbidden' });
  await expect(run()).rejects.toMatchObject({ kind: 'response' });
  await expect(run()).rejects.toMatchObject({ kind: 'response' });
  await expect(run()).rejects.toMatchObject({ kind: 'response' });
  expect(execute).not.toHaveBeenCalled();
});
