import type { Command } from 'commander';
import { CliError, exitCodes } from '../../errors/errors.js';
import { cliVersion, logger } from '../../utils/terminal.js';
import {
  authorizedEnvironments,
  authorizedProjects,
  choices,
  organization,
  selectProjectId,
  suite,
  target,
  targetOptions,
  using,
} from '../context.js';

export function supportedNode(version: string = process.versions.node) {
  const [major, minor] = version.split('.').map(Number);
  return (major === 22 && (minor ?? 0) >= 12) || major === 24 || major === 26;
}

export function doctorCommand(program: Command) {
  targetOptions(
    program.command('doctor').description('Diagnosticar ambiente local, TLS, sessão e autorização'),
    { project: true, env: true },
  ).action(async (_local: unknown, command: Command) => {
    const opts = choices(command);
    const log = logger(opts);
    const checks: { check: string; status: string; detail: string }[] = [];
    function note(check: string, status: 'ok' | 'failed' | 'skipped', detail: string) {
      checks.push({ check, status, detail });
    }
    note('Node.js', supportedNode() ? 'ok' : 'failed', process.versions.node);
    note('CLI', 'ok', cliVersion());
    note(
      'Sistema operativo',
      ['linux', 'win32', 'darwin'].includes(process.platform) ? 'ok' : 'failed',
      process.platform,
    );
    const local = suite();
    try {
      const project = await local.file.read(process.cwd());
      note(
        'Configuração do projecto',
        project ? 'ok' : 'skipped',
        project ? 'Schema válido' : 'Ficheiro ausente',
      );
    } catch {
      note('Configuração do projecto', 'failed', 'Schema inválido ou ficheiro inacessível');
    }
    note(
      'Gestor seguro de credenciais',
      (await local.vault.available()) ? 'ok' : 'skipped',
      'Armazenamento de sessões humanas',
    );
    try {
      await using(opts, async (ctx) => {
        note('Instância', 'ok', ctx.name);
        try {
          await ctx.api.live();
          note('TLS e API', 'ok', 'HTTPS validado');
        } catch (error) {
          note('TLS e API', 'failed', error instanceof CliError ? error.message : 'Pedido indisponível');
          return;
        }
        const scope = target(ctx);
        let session;
        try {
          session = await ctx.auth.authenticate(opts);
        } catch (error) {
          note('Sessão', 'failed', error instanceof CliError ? error.message : 'Sessão indisponível');
          return;
        }
        note('Sessão', 'ok', session.identity.type);
        if (!scope.project) {
          note('Projecto e ambiente', 'skipped', 'Destino não configurado');
          return;
        }
        try {
          const org = await organization(ctx.api, session, scope.organization);
          const id = selectProjectId(await authorizedProjects(ctx.api, session, org.id), scope.project);
          note('Projecto', 'ok', scope.project);
          if (scope.environment) {
            const list = await authorizedEnvironments(ctx.api, session, org.id, id);
            note(
              'Ambiente',
              list.some((item) => item.name === scope.environment) ? 'ok' : 'failed',
              scope.environment,
            );
          } else note('Ambiente', 'skipped', 'Ambiente não configurado');
        } catch (error) {
          note('Recurso', 'failed', error instanceof CliError ? error.message : 'Destino indisponível');
        }
      });
    } catch (error) {
      note('Instância', 'failed', error instanceof CliError ? error.message : 'Perfil indisponível');
    }
    log.table(checks);
    if (checks.some((check) => check.status === 'failed')) process.exitCode = exitCodes.input;
  });
}
