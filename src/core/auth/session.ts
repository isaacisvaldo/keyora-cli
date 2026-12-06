import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { CliError, HttpError } from '../../errors/errors.js';
import type {
  AuthProvider,
  Authenticated,
  CredentialStore,
  SecretsApiClient,
} from '../../interfaces/ports.js';
import type { Tokens, StoredSession } from '../../schemas/api.js';
import type { Profile } from '../../schemas/config.js';
import type { Lock } from '../config/config.js';
import { secureUrl } from '../security/urls.js';
import { exchangeWorkload } from './workload.js';

export interface LoginUi {
  showUrl(url: string): void;
  showCode(code: string): void;
  redirect(): Promise<string>;
  open(url: string): Promise<void>;
}

export function credentialKey(profile: Profile) {
  return createHash('sha256')
    .update(JSON.stringify([profile.apiUrl, profile.issuer ?? '', profile.providerId]))
    .digest('hex');
}

function equal(left: string, right: string) {
  const a = Buffer.from(left);
  const b = Buffer.from(right);
  return a.length === b.length && timingSafeEqual(a, b);
}

export class Sessions implements AuthProvider {
  private readonly key: string;
  constructor(
    private readonly api: SecretsApiClient,
    private readonly profile: Profile,
    private readonly store: CredentialStore,
    private readonly lock: Lock,
    private readonly ui: LoginUi,
    private readonly clock = { now: Date.now, wait: (delay: number) => sleep(delay) },
    private readonly env: NodeJS.ProcessEnv = process.env,
  ) {
    this.key = credentialKey(profile);
  }

  private async browser(url: URL, open: boolean) {
    this.ui.showUrl(url.href);
    if (open) await this.ui.open(url.href).catch(() => undefined);
  }

  private async pkce(open: boolean, issuer: URL) {
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const flow = await this.api.startPkce(this.profile.providerId, challenge);
    const authorized = secureUrl(flow.authorizationUrl);
    if (
      authorized.origin !== issuer.origin ||
      authorized.searchParams.get('response_type') !== 'code' ||
      !equal(authorized.searchParams.get('state') ?? '', flow.state) ||
      authorized.searchParams.get('code_challenge_method') !== 'S256' ||
      !equal(authorized.searchParams.get('code_challenge') ?? '', challenge)
    ) {
      throw new CliError('policy', 'O pedido PKCE não corresponde ao issuer e desafio confiáveis.');
    }
    const registered = secureUrl(authorized.searchParams.get('redirect_uri') ?? '');
    const expected = this.profile.callbackUrl ? secureUrl(this.profile.callbackUrl) : registered;
    if (registered.href !== expected.href || expected.search)
      throw new CliError('policy', 'O callback do IdP não coincide com o perfil confiável.');
    await this.browser(authorized, open);
    const redirected = secureUrl((await this.ui.redirect()).trim());
    const code = redirected.searchParams.getAll('code');
    const states = redirected.searchParams.getAll('state');
    const responseIssuer = redirected.searchParams.getAll('iss');
    if (
      redirected.origin !== expected.origin ||
      redirected.pathname !== expected.pathname ||
      code.length !== 1 ||
      !code[0] ||
      code[0].length > 8192 ||
      states.length !== 1 ||
      !equal(states[0] ?? '', flow.state) ||
      responseIssuer.length > 1 ||
      (responseIssuer.length && responseIssuer[0] !== this.profile.issuer)
    ) {
      throw new CliError('authentication', 'O retorno de autenticação não corresponde à sessão iniciada.');
    }
    return this.api.completePkce({ ticket: flow.ticket, verifier, state: flow.state, code: code[0] });
  }

  private async device(open: boolean, issuer: URL) {
    const flow = await this.api.startDevice(this.profile.providerId);
    const url = secureUrl(flow.verificationUri);
    const full = secureUrl(flow.verificationUriComplete ?? flow.verificationUri);
    const trusted = new Set([
      issuer.origin,
      ...this.profile.deviceOrigins.map((value) => secureUrl(value).origin),
    ]);
    if (!trusted.has(url.origin) || !trusted.has(full.origin))
      throw new CliError('policy', 'A verificação Device usa uma origem não aprovada pelo perfil.');
    this.ui.showCode(flow.userCode);
    await this.browser(full, open);
    const end = this.clock.now() + flow.expiresIn * 1000;
    let interval = Math.max(5, flow.interval) * 1000;
    while (this.clock.now() + interval < end) {
      await this.clock.wait(interval);
      try {
        return await this.api.pollDevice(flow.ticket, flow.deviceCode);
      } catch (error) {
        if (error instanceof HttpError && error.apiCode === 'OIDC_DEVICE_PENDING') continue;
        if (error instanceof HttpError && error.apiCode === 'OIDC_DEVICE_SLOW_DOWN') {
          interval += 5000;
          continue;
        }
        if (error instanceof CliError && error.kind === 'transport') {
          interval *= 2;
          continue;
        }
        throw error;
      }
    }
    throw new CliError('authentication', 'O pedido de autenticação Device expirou.');
  }

  private human(tokens: Tokens): StoredSession {
    if (!tokens.refreshToken || tokens.expiresIn < 1)
      throw new CliError('response', 'A sessão humana não corresponde ao contrato.');
    return {
      accessToken: tokens.accessToken,
      refreshToken: tokens.refreshToken,
      expiresAt: this.clock.now() + tokens.expiresIn * 1000,
    };
  }

  async login(options: { device?: boolean; browser?: boolean; temporary?: boolean }): Promise<Authenticated> {
    if (!this.profile.issuer)
      throw new CliError('input', 'Configure o issuer do IdP com keyora config set-server --issuer.');
    if (!options.temporary && !(await this.store.available())) {
      throw new CliError(
        'vault',
        'Gestor de credenciais indisponível. Use keyora run --login para uma sessão temporária.',
      );
    }
    const issuer = secureUrl(this.profile.issuer);
    const tokens = options.device
      ? await this.device(options.browser !== false, issuer)
      : await this.pkce(options.browser !== false, issuer);
    const session = this.human(tokens);
    const identity = await this.api.me(session.accessToken);
    if (identity.type !== 'USER') throw new CliError('response', 'Identidade humana esperada.');
    if (!options.temporary) {
      try {
        await this.lock.with(this.key, () => this.store.put(this.key, session));
      } catch (error) {
        await this.api.logout(session.accessToken).catch(() => undefined);
        throw error;
      }
    }
    return { accessToken: session.accessToken, identity, expiresAt: session.expiresAt };
  }

  private async renew(session: StoredSession) {
    try {
      const renewed = this.human(await this.api.refresh(session.refreshToken));
      await this.store.put(this.key, renewed);
      return renewed;
    } catch (error) {
      // The API may have consumed a rotating refresh token even when the reply was lost.
      await this.store.remove(this.key);
      throw error;
    }
  }

  async authenticate(options: { nonInteractive?: boolean } = {}): Promise<Authenticated> {
    if (options.nonInteractive) {
      const token = await exchangeWorkload(this.api, this.profile, this.env);
      const identity = await this.api.me(token.accessToken);
      if (
        token.organizationId &&
        (identity.type !== 'MACHINE' || identity.organizationId?.toLowerCase() !== token.organizationId)
      ) {
        throw new CliError('response', 'A sessão não corresponde à organização da workload.');
      }
      return { accessToken: token.accessToken, expiresAt: token.expiresAt, identity };
    }
    return this.lock.with(this.key, async () => {
      let session = await this.store.get(this.key);
      if (!session) throw new CliError('authentication', 'Inicie sessão com keyora login.');
      let renewed = false;
      if (session.expiresAt <= this.clock.now() + 15000) {
        session = await this.renew(session);
        renewed = true;
      }
      let identity;
      try {
        identity = await this.api.me(session.accessToken);
      } catch (error) {
        if (!(error instanceof HttpError) || error.status !== 401) throw error;
        if (renewed) {
          await this.store.remove(this.key);
          throw error;
        }
        session = await this.renew(session);
        try {
          identity = await this.api.me(session.accessToken);
        } catch (failure) {
          if (failure instanceof HttpError && failure.status === 401) await this.store.remove(this.key);
          throw failure;
        }
      }
      if (identity.type !== 'USER') throw new CliError('response', 'Identidade humana esperada.');
      return { accessToken: session.accessToken, identity, expiresAt: session.expiresAt };
    });
  }

  async logout() {
    return this.lock.with(this.key, async () => {
      const session = await this.store.get(this.key);
      if (!session) return true;
      try {
        let access = session.accessToken;
        if (session.expiresAt <= this.clock.now() + 1000)
          access = this.human(await this.api.refresh(session.refreshToken)).accessToken;
        try {
          await this.api.logout(access);
        } catch (error) {
          if (!(error instanceof HttpError) || error.status !== 401) throw error;
          if (access !== session.accessToken) return true;
          const refreshed = this.human(await this.api.refresh(session.refreshToken));
          await this.api.logout(refreshed.accessToken);
        }
        return true;
      } catch (error) {
        return error instanceof HttpError && error.status === 401;
      } finally {
        await this.store.remove(this.key);
      }
    });
  }
}
