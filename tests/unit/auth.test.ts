import { expect, it, vi } from 'vitest';
import type { CredentialStore, SecretsApiClient } from '../../src/interfaces/ports.js';
import type { StoredSession } from '../../src/schemas/api.js';
import type { Lock } from '../../src/core/config/config.js';
import { Sessions, type LoginUi } from '../../src/core/auth/session.js';
import { HttpError } from '../../src/errors/errors.js';
import { profile } from '../../src/schemas/config.js';

const tokens = {
  accessToken: 'a'.repeat(43),
  refreshToken: 'b'.repeat(43),
  tokenType: 'Bearer' as const,
  expiresIn: 200,
};
const renewed = { ...tokens, accessToken: 'c'.repeat(43), refreshToken: 'd'.repeat(43) };
const org = '11111111-0000-4000-8000-000000000000';
const identity = { id: org, sessionId: org, type: 'USER' as const, platformAdmin: false };
const keyora = profile.parse({
  apiUrl: 'https://keyora.example.invalid',
  issuer: 'https://id.example.invalid',
  providerId: 'company',
  callbackUrl: 'https://web.example.invalid/oidc/callback',
  workloadIssuer: 'https://ci.example.invalid',
  workloadAudience: 'keyora-ci',
});

const lock: Lock = { with: async <T>(_key: string, fn: () => Promise<T>) => fn() };
function vault(initial?: StoredSession) {
  let entry = initial;
  const store = {
    get: vi.fn(async () => entry),
    put: vi.fn(async (_key: string, value: StoredSession) => {
      entry = value;
    }),
    remove: vi.fn(async () => {
      entry = undefined;
    }),
    available: vi.fn(async () => true),
  } satisfies CredentialStore;
  return store;
}

function browser() {
  let last = '';
  return {
    showUrl: vi.fn((url: string) => {
      last = url;
    }),
    showCode: vi.fn(),
    open: vi.fn(async () => undefined),
    redirect: vi.fn(
      async () =>
        'https://web.example.invalid/oidc/callback?code=fixture-code&state=' +
        new URL(last).searchParams.get('state'),
    ),
  } satisfies LoginUi;
}

it('executa PKCE com desafio S256, callback e estado, e guarda a sessão no gestor seguro', async () => {
  const store = vault();
  const ui = browser();
  const state = 'z'.repeat(43);
  const challenge = vi.fn(async (_provider: string, digest: string) => {
    const url = new URL('https://id.example.invalid/authorize');
    url.search = new URLSearchParams({
      state,
      response_type: 'code',
      code_challenge: digest,
      code_challenge_method: 'S256',
      redirect_uri: 'https://web.example.invalid/oidc/callback',
    }).toString();
    return { authorizationUrl: url.href, state, ticket: 'y'.repeat(43) };
  });
  const complete = vi.fn(async () => tokens);
  const services = { startPkce: challenge, completePkce: complete, me: vi.fn(async () => identity) };
  const session = new Sessions(services as unknown as SecretsApiClient, keyora, store, lock, ui);
  expect((await session.login({ browser: false })).identity).toEqual(identity);
  expect(complete).toHaveBeenCalledWith(
    expect.objectContaining({ code: 'fixture-code', verifier: expect.stringMatching(/^[\w-]{43}$/) }),
  );
  expect(store.put).toHaveBeenCalledTimes(1);
  ui.redirect.mockResolvedValueOnce(
    'https://unexpected.example.invalid/callback?code=fixture&state=' + state,
  );
  await expect(session.login({ browser: false })).rejects.toMatchObject({ kind: 'authentication' });
  expect(complete).toHaveBeenCalledTimes(1);
});

it('respeita polling, slow_down e disponibilidade do vault no Device Flow', async () => {
  const state = vault();
  state.available.mockResolvedValue(false);
  const ui = browser();
  let now = 0;
  const wait = vi.fn(async (delay: number) => {
    now += delay;
  });
  const startDevice = vi.fn(async () => ({
    ticket: 'a'.repeat(43),
    deviceCode: 'fixture',
    userCode: 'ABCD-EFGH',
    verificationUri: 'https://id.example.invalid/device',
    expiresIn: 100,
    interval: 5,
  }));
  const pollDevice = vi
    .fn()
    .mockRejectedValueOnce(new HttpError(409, 'OIDC_DEVICE_PENDING'))
    .mockRejectedValueOnce(new HttpError(429, 'OIDC_DEVICE_SLOW_DOWN'))
    .mockResolvedValueOnce(tokens);
  const session = new Sessions(
    { startDevice, pollDevice, me: async () => identity } as unknown as SecretsApiClient,
    keyora,
    state,
    lock,
    ui,
    { now: () => now, wait },
  );
  await expect(session.login({ device: true })).rejects.toMatchObject({ kind: 'vault' });
  expect(startDevice).not.toHaveBeenCalled();
  await session.login({ device: true, temporary: true, browser: false });
  expect(wait.mock.calls.flat()).toEqual([5000, 5000, 10000]);
  expect(state.put).not.toHaveBeenCalled();
});

it('renova antes da expiração, revoga no logout e descarta refresh revogado', async () => {
  const expired = { accessToken: tokens.accessToken, refreshToken: tokens.refreshToken, expiresAt: 1 };
  const store = vault(expired);
  const refresh = vi.fn(async () => renewed);
  const logout = vi.fn(async () => undefined);
  const api = { refresh, me: vi.fn(async () => identity), logout } as unknown as SecretsApiClient;
  const session = new Sessions(api, keyora, store, lock, browser());
  expect((await session.authenticate()).accessToken).toBe(renewed.accessToken);
  expect(refresh).toHaveBeenCalledWith(tokens.refreshToken);
  expect(await session.logout()).toBe(true);
  expect(logout).toHaveBeenCalledWith(renewed.accessToken);
  expect(store.remove).toHaveBeenCalled();

  const revoked = vault(expired);
  refresh.mockRejectedValueOnce(new HttpError(401));
  const invalid = new Sessions(api, keyora, revoked, lock, browser());
  await expect(invalid.authenticate()).rejects.toMatchObject({ status: 401 });
  expect(revoked.remove).toHaveBeenCalledTimes(1);
  await expect(invalid.authenticate()).rejects.toMatchObject({ kind: 'authentication' });
});

it('usa sessão de workload por OIDC sem persistir credenciais', async () => {
  const store = vault();
  const workload = vi.fn(async () => ({ ...tokens, refreshToken: undefined }));
  const me = vi.fn(async () => ({ ...identity, type: 'MACHINE', organizationId: org }));
  const session = new Sessions(
    { workload, me } as unknown as SecretsApiClient,
    keyora,
    store,
    lock,
    browser(),
    undefined,
    { KEYORA_ORGANIZATION_ID: org, KEYORA_OIDC_TOKEN: 'fictional.jwt.only' },
  );
  expect((await session.authenticate({ nonInteractive: true })).identity.type).toBe('MACHINE');
  expect(workload).toHaveBeenCalledWith({
    organizationId: org,
    issuer: keyora.workloadIssuer,
    audience: keyora.workloadAudience,
    token: 'fictional.jwt.only',
  });
  expect(store.get).not.toHaveBeenCalled();
  expect(store.put).not.toHaveBeenCalled();
});

it('troca uma credencial bootstrap fictícia por uma sessão da organização', async () => {
  const serviceAccount = vi.fn(async () => ({ ...tokens, refreshToken: undefined }));
  const store = vault();
  const session = new Sessions(
    {
      serviceAccount,
      me: async () => ({ ...identity, type: 'MACHINE', organizationId: org }),
    } as unknown as SecretsApiClient,
    keyora,
    store,
    lock,
    browser(),
    undefined,
    { KEYORA_ORGANIZATION_ID: org, KEYORA_BOOTSTRAP_TOKEN: 'e'.repeat(43) },
  );
  expect((await session.authenticate({ nonInteractive: true })).identity.organizationId).toBe(org);
  expect(serviceAccount).toHaveBeenCalledWith(org, 'e'.repeat(43));
  expect(store.put).not.toHaveBeenCalled();
});
