import type { Command } from 'commander';
import { resolve } from 'node:path';
import { CliError } from '../../errors/errors.js';
import { apiAddress, profile, profileName } from '../../schemas/config.js';
import { logger } from '../../utils/terminal.js';
import { choices, suite, validated } from '../context.js';

export function configCommand(program: Command) {
  const config = program.command('config').description('Gerir instâncias confiáveis');
  config
    .command('set-server')
    .description('Registar um servidor HTTPS no perfil do utilizador')
    .argument('<url>', 'endereço da instância')
    .option('--issuer <url>', 'issuer HTTPS esperado para login humano')
    .option('--provider <id>', 'ID do IdP na API')
    .option('--callback <url>', 'callback HTTPS do perfil PKCE')
    .option('--ca <file>', 'ficheiro PEM da CA da instância')
    .option('--workload-issuer <url>', 'issuer OIDC aprovado para workloads')
    .option('--workload-audience <audience>', 'audiência OIDC aprovada para workloads')
    .option('--device-origin <url...>', 'origens HTTPS adicionais para verificação Device')
    .action(async (url: string, _local: unknown, command: Command) => {
      const opts = choices(command);
      const { registry } = suite();
      const all = await registry.list();
      const name = validated(profileName, opts.profile ?? all.active ?? 'default', 'Perfil');
      const address = validated(apiAddress, url, 'Servidor');
      const previous = all.profiles[name];
      const sameServer = previous?.apiUrl === address;
      const baseline = sameServer ? previous : undefined;
      if (opts.ca && typeof opts.ca !== 'string') throw new CliError('input', 'Caminho da CA inválido.');
      const next = validated(
        profile,
        {
          apiUrl: address,
          providerId: opts.provider ?? baseline?.providerId,
          issuer: opts.issuer ?? baseline?.issuer,
          callbackUrl: opts.callback ?? baseline?.callbackUrl,
          caFile: typeof opts.ca === 'string' ? resolve(opts.ca) : baseline?.caFile,
          workloadIssuer: opts.workloadIssuer ?? baseline?.workloadIssuer,
          workloadAudience: opts.workloadAudience ?? baseline?.workloadAudience,
          deviceOrigins: opts.deviceOrigin ?? baseline?.deviceOrigins,
        },
        'Configuração do perfil',
      );
      await registry.update(name, next);
      const log = logger(opts);
      if (opts.json) log.json({ profile: name, apiUrl: address });
      else log.success('Perfil guardado.');
    });
  config
    .command('list')
    .description('Listar perfis confiáveis')
    .action(async (_local: unknown, command: Command) => {
      const all = await suite().registry.list();
      logger(choices(command)).table(
        Object.entries(all.profiles).map(([name, item]) => ({
          perfil: name,
          servidor: item.apiUrl,
          issuer: item.issuer ?? null,
          activo: all.active === name,
        })),
      );
    });
  config
    .command('use')
    .description('Seleccionar o perfil activo')
    .argument('<name>')
    .action(async (name: string, _local: unknown, command: Command) => {
      await suite().registry.use(validated(profileName, name, 'Perfil'));
      const opts = choices(command);
      if (opts.json) logger(opts).json({ profile: name });
      else logger(opts).success('Perfil activo actualizado.');
    });
}
