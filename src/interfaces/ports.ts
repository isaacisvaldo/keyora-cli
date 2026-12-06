import type { z } from 'zod';
import type { RuntimeRequest, RuntimeResponse, StoredSession, Identity, Tokens } from '../schemas/api.js';
import type { Profile, ProjectConfig, RegistryData } from '../schemas/config.js';
import type * as ApiSchemas from '../schemas/api.js';

export interface InstanceRegistry {
  list(): Promise<RegistryData>;
  resolve(name?: string, project?: ProjectConfig): Promise<{ name: string; profile: Profile }>;
  update(name: string, profile: Profile): Promise<void>;
  use(name: string): Promise<void>;
}
export interface ConfigLoader {
  read(directory: string): Promise<{ path: string; config: ProjectConfig } | undefined>;
  write(directory: string, config: ProjectConfig, confirm: () => Promise<boolean>): Promise<string>;
}
export interface CredentialStore {
  get(key: string): Promise<StoredSession | undefined>;
  put(key: string, session: StoredSession): Promise<void>;
  remove(key: string): Promise<void>;
  available(): Promise<boolean>;
}
export interface AuthProvider {
  login(options: { device?: boolean; browser?: boolean; temporary?: boolean }): Promise<Authenticated>;
  authenticate(options: { nonInteractive?: boolean; organization?: string }): Promise<Authenticated>;
  logout(): Promise<boolean>;
}
export interface Authenticated {
  accessToken: string;
  identity: Identity;
  expiresAt?: number;
}
export interface SecretsApiClient {
  live(): Promise<void>;
  me(token: string): Promise<Identity>;
  refresh(token: string): Promise<Tokens>;
  logout(token: string): Promise<void>;
  startPkce(providerId: string, codeChallenge: string): Promise<z.infer<typeof ApiSchemas.pkceStart>>;
  completePkce(input: { ticket: string; state: string; verifier: string; code: string }): Promise<Tokens>;
  startDevice(providerId: string): Promise<z.infer<typeof ApiSchemas.deviceStart>>;
  pollDevice(ticket: string, deviceCode: string): Promise<Tokens>;
  workload(input: {
    organizationId: string;
    issuer: string;
    audience: string;
    token: string;
  }): Promise<Tokens>;
  serviceAccount(organizationId: string, credential: string): Promise<Tokens>;
  organizations(token: string): Promise<z.infer<typeof ApiSchemas.organizations>>;
  projects(token: string, organizationId: string): Promise<z.infer<typeof ApiSchemas.projects>>;
  environments(
    token: string,
    organizationId: string,
    projectId: string,
  ): Promise<z.infer<typeof ApiSchemas.environments>>;
  runtime(token: string, request: RuntimeRequest): Promise<RuntimeResponse>;
}
export interface RuntimeExecutor {
  execute(
    command: string,
    args: string[],
    env: NodeJS.ProcessEnv,
    options?: { nonInteractive?: boolean },
  ): Promise<number>;
}
export interface Logger {
  info(message: string): void;
  success(message: string): void;
  error(message: string): void;
  json(value: unknown): void;
  table(rows: Record<string, string | number | boolean | null>[]): void;
  activity<T>(label: string, work: () => Promise<T>): Promise<T>;
}
