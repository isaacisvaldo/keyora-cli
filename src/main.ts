#!/usr/bin/env node
import { Command, CommanderError } from 'commander';
import { configCommand } from './commands/config/index.js';
import { doctorCommand } from './commands/doctor/index.js';
import { environmentsCommand } from './commands/environments/index.js';
import { initCommand } from './commands/init/index.js';
import { loginCommand } from './commands/login/index.js';
import { logoutCommand } from './commands/logout/index.js';
import { projectsCommand } from './commands/projects/index.js';
import { runCommand } from './commands/run/index.js';
import { statusCommand } from './commands/status/index.js';
import { whoamiCommand } from './commands/whoami/index.js';
import { CliError, exitCodes } from './errors/errors.js';
import { cliVersion, logger } from './utils/terminal.js';

const version = cliVersion();
const argv = process.argv.slice(2);
const program = new Command()
  .name('keyora')
  .description('Executar aplicações com configuração autorizada pela Keyora')
  .version(version)
  .option('--profile <name>', 'escolher um perfil de instância confiável do utilizador')
  .option('--quiet', 'suprimir mensagens de progresso')
  .option('--json', 'imprimir metadados em JSON')
  .option('--non-interactive', 'autenticar com uma credencial temporária explícita')
  .configureOutput({ outputError: () => undefined })
  .exitOverride();

for (const register of [
  loginCommand,
  logoutCommand,
  whoamiCommand,
  initCommand,
  projectsCommand,
  environmentsCommand,
  statusCommand,
  doctorCommand,
  configCommand,
])
  register(program);
runCommand(program, argv);
program
  .command('version')
  .description('Mostrar a versão do CLI')
  .action(() => {
    if (program.opts().json) logger({ json: true }).json({ version });
    else process.stdout.write(version + '\n');
  });
program.addHelpCommand('help [command]', 'mostrar ajuda geral ou contextual');

try {
  if (argv.length) await program.parseAsync(argv, { from: 'user' });
  else program.outputHelp();
} catch (error) {
  const log = logger({ quiet: true });
  if (error instanceof CommanderError) {
    if (error.exitCode === 0) process.exitCode = 0;
    else {
      log.error('Comando ou argumentos inválidos. Use keyora help para ver as opções.');
      process.exitCode = exitCodes.input;
    }
  } else if (error instanceof CliError) {
    log.error(error.message);
    process.exitCode = error.exitCode;
  } else {
    log.error('A operação Keyora falhou. Use keyora doctor para diagnosticar a configuração.');
    process.exitCode = 1;
  }
}
