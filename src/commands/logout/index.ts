import type { Command } from 'commander';
import { CliError } from '../../errors/errors.js';
import { choices, using } from '../context.js';

export function logoutCommand(program: Command) {
  program
    .command('logout')
    .description('Revogar a sessão guardada do perfil')
    .action(async (_local: unknown, command: Command) => {
      const opts = choices(command);
      if (opts.nonInteractive) throw new CliError('input', 'O logout destina-se à sessão humana guardada.');
      await using(
        opts,
        async (ctx) => {
          const remote = await ctx.auth.logout();
          if (!remote)
            throw new CliError('transport', 'Sessão local removida. A revogação remota ficou por confirmar.');
          if (opts.json) ctx.log.json({ loggedOut: true });
          else ctx.log.success('Sessão encerrada.');
        },
        false,
      );
    });
}
