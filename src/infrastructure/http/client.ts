import { setTimeout as sleep } from 'node:timers/promises';
import { rootCertificates } from 'node:tls';
import { Agent, fetch, type Response } from 'undici';
import type { z } from 'zod';
import { CliError, HttpError } from '../../errors/errors.js';
import type { SecretsApiClient } from '../../interfaces/ports.js';
import * as schemas from '../../schemas/api.js';
import { routes } from '../../schemas/openapi.generated.js';
import { apiUrl } from '../../core/security/urls.js';
import { uuid } from '../../schemas/config.js';
import { jsonParse, smallFile } from '../../utils/files.js';

export type Fetch = typeof fetch;
const responseLimit = 1024 * 1024;
const tlsErrors = /CERT|^ERR_TLS_|SELF_SIGNED|UNABLE_TO_VERIFY|UNABLE_TO_GET_ISSUER/;

export function networkError(error: unknown): CliError {
  let item = error;
  for (let depth = 0; item && depth < 5; depth++) {
    const details = item as { code?: string; cause?: unknown };
    if (details.code && tlsErrors.test(details.code)) {
      return new CliError('transport', 'A validação TLS falhou. Verifique o certificado e a CA do perfil.');
    }
    if (item instanceof Error && /^(?:AbortError|TimeoutError)$/.test(item.name)) {
      return new CliError('transport', 'A API Keyora excedeu o prazo do pedido.');
    }
    item = details.cause;
  }
  return new CliError('transport', 'Não foi possível comunicar com a API Keyora.');
}

export async function boundedJson(response: Response, max = responseLimit): Promise<unknown> {
  if (!response.body || !/^application\/json(?:[\s;]|$)/i.test(response.headers.get('content-type') ?? '')) {
    await response.body?.cancel().catch(() => undefined);
    throw new CliError('response', 'A API Keyora devolveu uma resposta inválida.');
  }
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value);
      size += value.byteLength;
      if (size > max) throw new CliError('response', 'A resposta da API ultrapassou o limite de tamanho.');
    }
    const buffer = Buffer.concat(chunks, size);
    try {
      return jsonParse(new TextDecoder('utf-8', { fatal: true }).decode(buffer), 'response');
    } catch {
      throw new CliError('response', 'A API Keyora devolveu uma resposta JSON inválida.');
    } finally {
      buffer.fill(0);
    }
  } finally {
    for (const chunk of chunks) chunk.fill(0);
    await reader.cancel().catch(() => undefined);
    reader.releaseLock();
  }
}

function backoff(response: Response, attempt: number) {
  const header = response.headers.get('retry-after');
  if (!header) return 250 * 2 ** attempt;
  const value = /^\d+$/.test(header) ? Number(header) * 1000 : Date.parse(header) - Date.now();
  if (!Number.isFinite(value)) return 250 * 2 ** attempt;
  return Math.max(0, value);
}

type RouteName = keyof typeof routes;
interface RequestOptions {
  token?: string;
  org?: string;
  id?: string;
  body?: object;
}

export class ApiClient implements SecretsApiClient {
  private readonly base: string;
  constructor(
    address: string,
    private readonly options: {
      fetch?: Fetch;
      agent?: Agent;
      timeout?: number;
      wait?: (delay: number) => Promise<void>;
    } = {},
  ) {
    this.base = apiUrl(address);
  }

  static async connect(address: string, caFile?: string) {
    let trusted: string | undefined;
    if (caFile) {
      try {
        trusted = await smallFile(caFile, 128 * 1024, { symlinks: true });
      } catch {
        throw new CliError('input', 'O ficheiro da CA configurada não está acessível.');
      }
      if (!trusted.includes('-----BEGIN CERTIFICATE-----') || /PRIVATE KEY/.test(trusted)) {
        throw new CliError('input', 'O ficheiro da CA deve conter certificados PEM.');
      }
    }
    const agent = new Agent({
      connect: {
        rejectUnauthorized: true,
        ...(trusted ? { ca: [...rootCertificates, trusted] } : {}),
        timeout: 5000,
      },
      connections: 2,
    });
    return new ApiClient(address, { agent });
  }

  async close() {
    await this.options.agent?.destroy();
  }

  private async request<T>(
    name: RouteName,
    schema: z.ZodType<T> | undefined,
    input: RequestOptions = {},
  ): Promise<T> {
    const [method, template] = routes[name];
    if (
      (input.id && !uuid.safeParse(input.id).success) ||
      (input.org && !uuid.safeParse(input.org).success)
    ) {
      throw new CliError('input', 'Identificador inválido.');
    }
    if (input.token && !schemas.opaqueToken.safeParse(input.token).success) {
      throw new CliError('authentication', 'Formato de access token inválido.');
    }
    const url = this.base + (input.id ? template.replace('{id}', input.id) : template);
    const headers: Record<string, string> = { accept: 'application/json', 'cache-control': 'no-store' };
    if (input.token) headers.authorization = 'Bearer ' + input.token;
    if (input.org) headers['x-organization-id'] = input.org;
    if (input.body) headers['content-type'] = 'application/json';
    const retryable = method === 'GET' || name === 'runtime';
    for (let attempt = 0; ; attempt++) {
      let response: Response;
      try {
        response = await (this.options.fetch ?? fetch)(url, {
          method,
          headers,
          body: input.body ? JSON.stringify(input.body) : undefined,
          redirect: 'manual',
          signal: AbortSignal.timeout(this.options.timeout ?? (name === 'runtime' ? 22000 : 8000)),
          ...(this.options.agent ? { dispatcher: this.options.agent } : {}),
        });
      } catch (error) {
        const mapped = networkError(error);
        if (!retryable || attempt >= 1 || mapped.message.includes('TLS')) throw mapped;
        await (this.options.wait ?? sleep)(250);
        continue;
      }
      if (response.status >= 300 && response.status < 400) {
        await response.body?.cancel().catch(() => undefined);
        throw new CliError('policy', 'A API tentou redireccionar um pedido. Verifique o URL do perfil.');
      }
      if (!response.ok) {
        const delay = backoff(response, attempt);
        if (retryable && attempt < 2 && delay <= 2500 && [429, 502, 503, 504].includes(response.status)) {
          await response.body?.cancel().catch(() => undefined);
          await (this.options.wait ?? sleep)(delay);
          continue;
        }
        let code: string | undefined;
        if (name === 'pollDevice' && (response.status === 409 || response.status === 429)) {
          const error = await boundedJson(response, 4096).catch(() => undefined);
          const value = (error as { code?: string } | undefined)?.code;
          if (value === 'OIDC_DEVICE_PENDING' || value === 'OIDC_DEVICE_SLOW_DOWN') code = value;
        } else await response.body?.cancel().catch(() => undefined);
        throw new HttpError(response.status, code);
      }
      if (!schema) {
        await response.body?.cancel().catch(() => undefined);
        if (response.status !== 204)
          throw new CliError('response', 'A resposta da API não corresponde ao contrato.');
        return undefined as T;
      }
      let output;
      try {
        output = schema.safeParse(await boundedJson(response));
      } catch (error) {
        throw error instanceof CliError ? error : networkError(error);
      }
      if (!output.success) throw new CliError('response', 'A resposta da API não corresponde ao contrato.');
      return output.data;
    }
  }

  async live() {
    await this.request('live', schemas.health);
  }
  me(token: string) {
    return this.request('me', schemas.identity, { token });
  }
  refresh(token: string) {
    return this.request('refresh', schemas.sessionTokens, { body: { refreshToken: token } });
  }
  logout(token: string) {
    return this.request<void>('logout', undefined, { token });
  }
  startPkce(providerId: string, codeChallenge: string) {
    return this.request('startPkce', schemas.pkceStart, { body: { providerId, codeChallenge } });
  }
  completePkce(input: Parameters<SecretsApiClient['completePkce']>[0]) {
    return this.request('completePkce', schemas.sessionTokens, { body: input });
  }
  startDevice(providerId: string) {
    return this.request('startDevice', schemas.deviceStart, { body: { providerId } });
  }
  pollDevice(ticket: string, deviceCode: string) {
    return this.request('pollDevice', schemas.sessionTokens, { body: { ticket, deviceCode } });
  }
  workload(input: Parameters<SecretsApiClient['workload']>[0]) {
    return this.request('workload', schemas.sessionTokens, { body: input });
  }
  serviceAccount(organizationId: string, credential: string) {
    return this.request('serviceAccount', schemas.sessionTokens, { body: { organizationId, credential } });
  }
  organizations(token: string) {
    return this.request('organizations', schemas.organizations, { token });
  }
  projects(token: string, org: string) {
    return this.request('projects', schemas.projects, { token, org });
  }
  environments(token: string, org: string, id: string) {
    return this.request('environments', schemas.environments, { token, org, id });
  }

  async runtime(token: string, request: schemas.RuntimeRequest) {
    const inputs = schemas.runtimeRequest.safeParse(request);
    if (!inputs.success)
      throw new CliError('input', 'Identifique uma organização, um projecto e um ambiente válidos.');
    const reply = await this.request('runtime', schemas.runtimeResponse, { token, body: inputs.data });
    if (reply.project !== request.project || reply.environment !== request.environment) {
      throw new CliError('response', 'A configuração recebida pertence a outro projecto ou ambiente.');
    }
    return reply;
  }
}
