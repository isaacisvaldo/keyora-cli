import type { Command } from 'commander';
import { authorizedProjects, choices, organization, target, targetOptions, using } from '../context.js';

export function projectsCommand(program: Command) {
  targetOptions(program.command('projects').description('Listar projectos autorizados')).action(
    async (_local: unknown, command: Command) => {
      const opts = choices(command);
      await using(opts, async (ctx) => {
        const session = await ctx.auth.authenticate(opts);
        const org = await organization(ctx.api, session, target(ctx).organization);
        const projects = await authorizedProjects(ctx.api, session, org.id);
        ctx.log.table(
          projects.map((row) => ({ id: row.id, slug: row.slug, nome: row.name, organização: org.slug })),
        );
      });
    },
  );
}
