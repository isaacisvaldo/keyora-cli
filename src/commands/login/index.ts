import type { Command } from 'commander';
import { CliError } from '../../errors/errors.js';
import { choices, using } from '../context.js';

export function loginCommand(program: Command) {
  program
    .command('login')
    .description('Iniciar sessão com o fornecedor de identidade do perfil')
    .option('--device', 'usar Device Authorization para terminais sem browser')
    .option('--no-browser', 'apresentar o URL para abertura manual')
    .action(async (_local: unknown, command: Command) => {
      const opts = choices(command);
      if (opts.nonInteractive)
        throw new CliError('input', 'Use as credenciais de workload com keyora run --non-interactive.');
      if (!opts.device && (!process.stdin.isTTY || !process.stderr.isTTY)) {
        throw new CliError(
          'input',
          'O fluxo PKCE requer um terminal interactivo. Seleccione --device em ambiente headless.',
        );
      }
      await using(
        opts,
        async (ctx) => {
          const session = await ctx.auth.login({
            device: opts.device === true,
            browser: opts.browser !== false,
          });
          if (opts.json) ctx.log.json({ identity: session.identity, expiresAt: session.expiresAt });
          else ctx.log.success('Sessão iniciada.');
        },
        false,
      );
    });
}
