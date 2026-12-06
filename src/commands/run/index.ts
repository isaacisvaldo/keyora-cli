import type { Command } from 'commander';
import { requireMetadataValue, runApplication } from '../../core/runtime/runtime.js';
import { CliError } from '../../errors/errors.js';
import { SpawnExecutor } from '../../infrastructure/process/executor.js';
import { choices, organization, target, targetOptions, using } from '../context.js';

export function runCommand(program: Command, argv: string[]) {
  targetOptions(program.command('run').description('Executar um processo com variáveis autorizadas'), {
    project: true,
    env: true,
  })
    .option('--login', 'iniciar uma sessão temporária em memória para esta execução')
    .option('--device', 'usar Device Authorization com --login')
    .option('--no-browser', 'apresentar o URL manualmente com --login')
    .argument('[command...]', 'executável e argumentos após --')
    .addHelpText('after', '\nExemplo\n  keyora run --project auth-service --env DEV -- npm run start:dev')
    .action(async (invocation: string[], _local: unknown, command: Command) => {
      const opts = choices(command);
      const [binary, ...args] = invocation;
      if (
        !binary ||
        binary.startsWith('-') ||
        !argv.includes('--') ||
        argv.some((value) => value.includes('\0'))
      ) {
        throw new CliError('input', 'Use keyora run [opções] -- <executável> [argumentos].');
      }
      if (opts.login && opts.nonInteractive)
        throw new CliError('input', 'Escolha --login ou --non-interactive.');
      if (!opts.login && (opts.device || opts.browser === false))
        throw new CliError('input', '--device e --no-browser requerem --login.');
      if (opts.login && !opts.device && (!process.stdin.isTTY || !process.stderr.isTTY)) {
        throw new CliError('input', 'Use --login --device num ambiente headless.');
      }
      process.exitCode = await using(opts, async (ctx) => {
        const scope = target(ctx);
        const project = requireMetadataValue(scope.project, '--project');
        const environment = requireMetadataValue(scope.environment, '--env');
        const session = opts.login
          ? await ctx.auth.login({
              temporary: true,
              device: opts.device === true,
              browser: opts.browser !== false,
            })
          : await ctx.log.activity('A validar a sessão', () => ctx.auth.authenticate(opts));
        const org = scope.organization ?? (await organization(ctx.api, session)).slug;
        return runApplication({
          api: ctx.api,
          executor: new SpawnExecutor(),
          command: binary,
          args,
          nonInteractive: opts.nonInteractive,
          request: { organization: org, project, environment },
          authenticate: async () => session,
          local: ctx.projectConfig?.variables,
          loaded: (metadata) =>
            ctx.log.success(
              `Autorizado · ${org}/${project}/${environment} · ${metadata.count} variáveis · versão ${metadata.version}`,
            ),
        });
      });
    });
}
