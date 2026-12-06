import { Agent, fetch } from 'undici';
import { CliError } from '../../errors/errors.js';
import type { SecretsApiClient } from '../../interfaces/ports.js';
import { opaqueToken } from '../../schemas/api.js';
import { type Profile, uuid } from '../../schemas/config.js';
import { boundedJson } from '../../infrastructure/http/client.js';
import { secureUrl } from '../security/urls.js';
import { smallFile } from '../../utils/files.js';

const oidcJwt = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const names = ['KEYORA_ACCESS_TOKEN', 'KEYORA_BOOTSTRAP_TOKEN', 'KEYORA_OIDC_TOKEN'] as const;

async function readCredential(env: NodeJS.ProcessEnv, name: (typeof names)[number]) {
  const value = env[name];
  const file = env[name + '_FILE'];
  if (value !== undefined && file !== undefined)
    throw new CliError('input', 'Defina uma única fonte para a credencial.');
  if (file !== undefined) {
    try {
      return (await smallFile(file, 16384, { symlinks: true })).trim();
    } catch {
      throw new CliError('authentication', 'Não foi possível ler a credencial temporária montada.');
    }
  }
  return value;
}

async function github(env: NodeJS.ProcessEnv, audience: string) {
  if (
    env.GITHUB_ACTIONS !== 'true' ||
    !env.ACTIONS_ID_TOKEN_REQUEST_URL ||
    !env.ACTIONS_ID_TOKEN_REQUEST_TOKEN
  ) {
    throw new CliError('authentication', 'A autenticação GitHub requer id-token: write no job.');
  }
  const url = secureUrl(env.ACTIONS_ID_TOKEN_REQUEST_URL);
  if (url.port || !url.hostname.endsWith('.actions.githubusercontent.com')) {
    throw new CliError('policy', 'O endpoint OIDC do runner GitHub não pertence a um domínio permitido.');
  }
  url.searchParams.set('audience', audience);
  const agent = new Agent({ connect: { rejectUnauthorized: true } });
  try {
    const response = await fetch(url, {
      dispatcher: agent,
      redirect: 'error',
      signal: AbortSignal.timeout(8000),
      headers: { authorization: 'Bearer ' + env.ACTIONS_ID_TOKEN_REQUEST_TOKEN },
    });
    if (!response.ok) {
      await response.body?.cancel();
      throw new Error();
    }
    const token = ((await boundedJson(response, 32768)) as { value?: unknown }).value;
    if (typeof token !== 'string') throw new Error();
    return token;
  } catch {
    throw new CliError('authentication', 'Não foi possível obter o token OIDC do GitHub.');
  } finally {
    await agent.destroy();
  }
}

export async function exchangeWorkload(api: SecretsApiClient, profile: Profile, env: NodeJS.ProcessEnv) {
  const selected = names.filter((name) => env[name] !== undefined || env[name + '_FILE'] !== undefined);
  const useGithub = env.KEYORA_GITHUB_OIDC === '1';
  if (selected.length + Number(useGithub) !== 1) {
    throw new CliError('authentication', 'Escolha uma credencial explícita para o modo não interactivo.');
  }
  const [source] = selected;
  if (source === 'KEYORA_ACCESS_TOKEN') {
    const access = opaqueToken.safeParse(await readCredential(env, source));
    if (!access.success) throw new CliError('authentication', 'Access token temporário inválido.');
    return { accessToken: access.data, expiresAt: undefined };
  }
  const org = uuid.safeParse(env.KEYORA_ORGANIZATION_ID);
  if (!org.success)
    throw new CliError('input', 'Defina KEYORA_ORGANIZATION_ID com o UUID da organização da workload.');
  let result;
  if (source === 'KEYORA_BOOTSTRAP_TOKEN') {
    const credential = opaqueToken.safeParse(await readCredential(env, source));
    if (!credential.success) throw new CliError('authentication', 'Credencial bootstrap inválida.');
    result = await api.serviceAccount(org.data, credential.data);
  } else {
    if (
      !profile.workloadIssuer ||
      !profile.workloadAudience ||
      (useGithub && profile.workloadIssuer !== 'https://token.actions.githubusercontent.com')
    ) {
      throw new CliError('input', 'Configure o issuer e a audiência da workload no perfil confiável.');
    }
    const token = useGithub
      ? await github(env, profile.workloadAudience)
      : await readCredential(env, 'KEYORA_OIDC_TOKEN');
    if (!token || token.length > 16384 || !oidcJwt.test(token)) {
      throw new CliError('authentication', 'Token OIDC de workload inválido.');
    }
    result = await api.workload({
      organizationId: org.data,
      issuer: profile.workloadIssuer,
      audience: profile.workloadAudience,
      token,
    });
  }
  if (result.refreshToken || result.expiresIn < 1)
    throw new CliError('response', 'A sessão da workload não corresponde ao contrato.');
  return {
    accessToken: result.accessToken,
    expiresAt: Date.now() + result.expiresIn * 1000,
    organizationId: org.data.toLowerCase(),
  };
}
