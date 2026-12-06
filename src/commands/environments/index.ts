import type { Command } from 'commander';
import { requireMetadataValue } from '../../core/runtime/runtime.js';
import {
  authorizedEnvironments,
  authorizedProjects,
  choices,
  organization,
  selectProjectId,
  target,
  targetOptions,
  using,
} from '../context.js';

export function environmentsCommand(program: Command) {
  targetOptions(program.command('environments').description('Listar ambientes autorizados'), {
    project: true,
  }).action(async (_local: unknown, command: Command) => {
    const opts = choices(command);
    await using(opts, async (ctx) => {
      const scope = target(ctx);
      const project = requireMetadataValue(scope.project, '--project');
      const session = await ctx.auth.authenticate(opts);
      const org = await organization(ctx.api, session, scope.organization);
      const id = selectProjectId(await authorizedProjects(ctx.api, session, org.id), project);
      const rows = await authorizedEnvironments(ctx.api, session, org.id, id);
      ctx.log.table(
        rows.map((row) => ({
          id: row.id,
          ambiente: row.name,
          projecto: project,
          versão: row.configuration_version,
        })),
      );
    });
  });
}
