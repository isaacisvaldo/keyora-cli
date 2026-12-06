import type { Command } from 'commander';
import { CliError } from '../../errors/errors.js';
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

export function statusCommand(program: Command) {
  targetOptions(program.command('status').description('Consultar sessão, destino e versão da configuração'), {
    project: true,
    env: true,
  }).action(async (_local: unknown, command: Command) => {
    const opts = choices(command);
    await using(opts, async (ctx) => {
      const scope = target(ctx);
      const result: Record<string, string | number | boolean | null> = {
        instance: ctx.name,
        connectivity: false,
        authenticated: false,
        identity: null,
        expiresAt: null,
        organization: scope.organization ?? null,
        project: scope.project ?? null,
        environment: scope.environment ?? null,
        configurationVersion: null,
      };
      try {
        await ctx.api.live();
        result.connectivity = true;
        const session = await ctx.auth.authenticate(opts);
        result.authenticated = true;
        result.identity = session.identity.id;
        result.expiresAt = session.expiresAt ? new Date(session.expiresAt).toISOString() : null;
        const org = await organization(ctx.api, session, scope.organization);
        result.organization = org.slug;
        if (scope.project) {
          const project = selectProjectId(await authorizedProjects(ctx.api, session, org.id), scope.project);
          if (scope.environment) {
            const envs = await authorizedEnvironments(ctx.api, session, org.id, project);
            const selected = envs.find((row) => row.name === scope.environment);
            if (!selected) throw new CliError('notFound', 'Ambiente indisponível para esta sessão.');
            result.configurationVersion = selected.configuration_version;
          }
        }
      } catch (error) {
        result.problem = error instanceof CliError ? error.kind : 'internal';
        process.exitCode = error instanceof CliError ? error.exitCode : 1;
      }
      if (opts.json) ctx.log.json(result);
      else ctx.log.table([result]);
    });
  });
}
