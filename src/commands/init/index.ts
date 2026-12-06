import type { Command } from 'commander';
import { CliError } from '../../errors/errors.js';
import { confirmReplacement, select } from '../../utils/terminal.js';
import {
  authorizedEnvironments,
  authorizedProjects,
  choices,
  organization,
  suite,
  target,
  targetOptions,
  using,
} from '../context.js';

export function initCommand(program: Command) {
  targetOptions(
    program.command('init').description('Criar keyora.config.json a partir dos recursos autorizados'),
    { project: true, env: true },
  )
    .option('--yes', 'confirmar substituição de um ficheiro existente')
    .action(async (_local: unknown, command: Command) => {
      const opts = choices(command);
      if (!opts.profile && !opts.nonInteractive && process.stdin.isTTY) {
        const all = await suite().registry.list();
        const profiles = Object.keys(all.profiles);
        if (profiles.length > 1)
          opts.profile = await select(
            'Instância Keyora',
            profiles.map((name) => ({ name, value: name })),
          );
      }
      await using(
        opts,
        async (ctx) => {
          const scope = target(ctx);
          if (opts.nonInteractive && (!scope.organization || !scope.project || !scope.environment)) {
            throw new CliError('input', 'Indique --organization, --project e --env no modo não interactivo.');
          }
          const session = await ctx.auth.authenticate(opts);
          const org = scope.organization
            ? await organization(ctx.api, session, scope.organization)
            : await organization(
                ctx.api,
                session,
                await select(
                  'Organização',
                  (await ctx.api.organizations(session.accessToken))
                    .filter((row) => row.status === 'ACTIVE')
                    .map((row) => ({ name: row.name, value: row.slug })),
                ),
              );
          const projects = await authorizedProjects(ctx.api, session, org.id);
          const project =
            scope.project ??
            (await select(
              'Projecto',
              projects.map((row) => ({ name: row.name, value: row.slug })),
            ));
          const record = projects.find((row) => row.slug === project);
          if (!record) throw new CliError('notFound', 'Projecto indisponível para esta sessão.');
          const environments = await authorizedEnvironments(ctx.api, session, org.id, record.id);
          const environment =
            scope.environment ??
            (await select(
              'Ambiente',
              environments.map((row) => ({ name: row.name, value: row.name })),
            ));
          if (!environments.some((row) => row.name === environment))
            throw new CliError('notFound', 'Ambiente indisponível para esta sessão.');
          const path = await ctx.stores.file.write(
            process.cwd(),
            {
              version: 1,
              organization: org.slug,
              project,
              environment,
              apiUrl: ctx.apiUrl,
            },
            async () => opts.yes === true || (!opts.nonInteractive && (await confirmReplacement())),
          );
          if (opts.json) ctx.log.json({ file: path, organization: org.slug, project, environment });
          else ctx.log.success('keyora.config.json guardado.');
        },
        false,
      );
    });
}
