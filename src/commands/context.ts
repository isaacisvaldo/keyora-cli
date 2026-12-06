import { z } from 'zod';
import { Command } from 'commander';
import { Sessions } from '../core/auth/session.js';
import { configDirectory, FileLock, ProjectFile, UserRegistry } from '../core/config/config.js';
import { CliError } from '../errors/errors.js';
import { ApiClient } from '../infrastructure/http/client.js';
import { SystemCredentials } from '../infrastructure/credentials/keyring.js';
import type { Authenticated, SecretsApiClient } from '../interfaces/ports.js';
import { environmentName, profileName, slug, uuid, type ProjectConfig } from '../schemas/config.js';
import { logger, loginUi } from '../utils/terminal.js';

export type Options = {
  profile?: string;
  quiet?: boolean;
  json?: boolean;
  nonInteractive?: boolean;
  organization?: string;
  project?: string;
  env?: string;
  [key: string]: unknown;
};
export function choices(command: Command) {
  return command.optsWithGlobals<Options>();
}

export function suite() {
  const directory = configDirectory();
  const lock = new FileLock(directory);
  return {
    registry: new UserRegistry(directory, lock),
    lock,
    file: new ProjectFile(),
    vault: new SystemCredentials(),
  };
}
export function validated<T>(schema: z.ZodType<T>, value: unknown, label: string): T {
  const result = schema.safeParse(value);
  if (!result.success) throw new CliError('input', label + ' inválido.');
  return result.data;
}
export function optional<L>(schema: z.ZodType<L>, value: unknown, label: string) {
  return value === undefined ? undefined : validated(schema, value, label);
}

export function targetOptions(command: Command, options: { project?: boolean; env?: boolean } = {}) {
  command.option('--organization <slug>', 'organização');
  if (options.project) command.option('--project <slug>', 'projecto');
  if (options.env) command.option('--env <name>', 'ambiente');
  return command;
}

export interface Context {
  name: string;
  apiUrl: string;
  api: ApiClient;
  auth: Sessions;
  projectConfig?: ProjectConfig;
  opts: Options;
  log: ReturnType<typeof logger>;
  stores: ReturnType<typeof suite>;
}

export async function using<T>(
  opts: Options,
  action: (context: Context) => Promise<T>,
  readProject = true,
): Promise<T> {
  const stores = suite();
  const projectConfig = readProject ? (await stores.file.read(process.cwd()))?.config : undefined;
  const instance = await stores.registry.resolve(
    optional(profileName, opts.profile, 'Perfil'),
    projectConfig,
  );
  const api = await ApiClient.connect(instance.profile.apiUrl, instance.profile.caFile);
  try {
    const auth = new Sessions(api, instance.profile, stores.vault, stores.lock, loginUi);
    return await action({
      name: instance.name,
      apiUrl: instance.profile.apiUrl,
      api,
      auth,
      projectConfig,
      opts,
      log: logger(opts),
      stores,
    });
  } finally {
    await api.close();
  }
}

export function target(ctx: Context) {
  return {
    organization: optional(slug, ctx.opts.organization ?? ctx.projectConfig?.organization, 'Organização'),
    project: optional(slug, ctx.opts.project ?? ctx.projectConfig?.project, 'Projecto'),
    environment: optional(environmentName, ctx.opts.env ?? ctx.projectConfig?.environment, 'Ambiente'),
  };
}

export async function organization(api: SecretsApiClient, session: Authenticated, hint?: string) {
  const rows = await api.organizations(session.accessToken);
  const valid = rows.filter(
    (value) =>
      value.status === 'ACTIVE' &&
      (!session.identity.organizationId ||
        value.id.toLowerCase() === session.identity.organizationId.toLowerCase()),
  );
  if (!hint && valid.length > 1)
    throw new CliError('input', 'Seleccione uma organização com --organization.');
  const selected = hint
    ? valid.find((value) => value.slug === hint || value.id.toLowerCase() === hint.toLowerCase())
    : valid[0];
  if (!selected) throw new CliError('notFound', 'Organização indisponível para esta sessão.');
  return selected;
}

export async function authorizedProjects(api: SecretsApiClient, session: Authenticated, org: string) {
  const rows = await api.projects(session.accessToken, org);
  if (rows.some((row) => row.organization_id.toLowerCase() !== org.toLowerCase())) {
    throw new CliError('response', 'A listagem devolvida pertence a outra organização.');
  }
  return rows.filter((row) => row.deleted_at === null);
}

export async function authorizedEnvironments(
  api: SecretsApiClient,
  session: Authenticated,
  org: string,
  projectId: string,
) {
  const rows = await api.environments(session.accessToken, org, projectId);
  if (
    rows.some(
      (row) =>
        row.organization_id.toLowerCase() !== org.toLowerCase() ||
        row.project_id.toLowerCase() !== projectId.toLowerCase(),
    )
  ) {
    throw new CliError('response', 'A listagem devolvida pertence a outro projecto.');
  }
  return rows.filter((row) => row.deleted_at === null);
}

export function selectProjectId(list: Awaited<ReturnType<typeof authorizedProjects>>, hint: string) {
  const item = list.find(
    (value) =>
      value.slug === hint || (uuid.safeParse(hint).success && value.id.toLowerCase() === hint.toLowerCase()),
  );
  if (!item) throw new CliError('notFound', 'Projecto indisponível para esta sessão.');
  return item.id;
}
