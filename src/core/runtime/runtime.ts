import { CliError } from '../../errors/errors.js';
import type { Authenticated, RuntimeExecutor, SecretsApiClient } from '../../interfaces/ports.js';
import type { RuntimeRequest } from '../../schemas/api.js';
import { childEnvironment, clearValues } from '../security/environment.js';

export async function runApplication(input: {
  api: SecretsApiClient;
  authenticate: () => Promise<Authenticated>;
  executor: RuntimeExecutor;
  request: RuntimeRequest;
  command: string;
  args: string[];
  local?: Record<string, string>;
  inherited?: NodeJS.ProcessEnv;
  nonInteractive?: boolean;
  loaded?: (metadata: { count: number; version: number }) => void;
}) {
  const session = await input.authenticate();
  const { secrets, configurationVersion } = await input.api.runtime(session.accessToken, input.request);
  session.accessToken = '';
  let env: NodeJS.ProcessEnv;
  try {
    env = childEnvironment(input.inherited ?? process.env, input.local ?? {}, secrets);
    input.loaded?.({ count: Object.keys(secrets).length, version: configurationVersion });
  } finally {
    clearValues(secrets);
  }
  try {
    return await input.executor.execute(input.command, input.args, env, {
      nonInteractive: input.nonInteractive,
    });
  } finally {
    clearValues(env);
  }
}

export function requireMetadataValue<T>(value: T | undefined, label: string): T {
  if (value === undefined)
    throw new CliError('input', 'Indique ' + label + ' nas opções ou em keyora.config.json.');
  return value;
}
