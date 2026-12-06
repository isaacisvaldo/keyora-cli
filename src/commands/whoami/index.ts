import type { Command } from 'commander';
import { choices, using } from '../context.js';

export function whoamiCommand(program: Command) {
  program
    .command('whoami')
    .description('Mostrar metadados da identidade autenticada')
    .action(async (_local: unknown, command: Command) => {
      const opts = choices(command);
      await using(
        opts,
        async (ctx) => {
          const session = await ctx.auth.authenticate(opts);
          ctx.log.table([
            {
              id: session.identity.id,
              tipo: session.identity.type,
              organização: session.identity.organizationId ?? null,
              sessão: session.identity.sessionId,
              expiração: session.expiresAt ? new Date(session.expiresAt).toISOString() : null,
            },
          ]);
        },
        false,
      );
    });
}
