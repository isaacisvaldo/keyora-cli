import { CliError } from '../../errors/errors.js';

export const variableName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/;
const exact = new Set([
  'PATH',
  'PATHEXT',
  'COMSPEC',
  'SYSTEMROOT',
  'WINDIR',
  'SHELL',
  'HOME',
  'USERPROFILE',
  'APPDATA',
  'LOCALAPPDATA',
  'XDG_CONFIG_HOME',
  'XDG_RUNTIME_DIR',
  'TMP',
  'TEMP',
  'TMPDIR',
  'BASH_ENV',
  'ENV',
  'IFS',
  'CDPATH',
  'PS4',
  'GCONV_PATH',
  'LOCPATH',
  'NLSPATH',
  'GETCONF_DIR',
  'GLIBC_TUNABLES',
  'GIT_SSH',
  'GIT_SSH_COMMAND',
  'RUBYLIB',
  'RUBYOPT',
  'PERL5OPT',
  'PERL5LIB',
  'CLASSPATH',
  'JAVA_TOOL_OPTIONS',
  '_JAVA_OPTIONS',
  'JDK_JAVA_OPTIONS',
  'PHPRC',
  'PHP_INI_SCAN_DIR',
  'DOTNET_STARTUP_HOOKS',
  'DOTNET_ADDITIONAL_DEPS',
  'DOTNET_SHARED_STORE',
  'SSL_CERT_FILE',
  'SSL_CERT_DIR',
  'OPENSSL_CONF',
  'OPENSSL_MODULES',
  'REQUESTS_CA_BUNDLE',
  'CURL_CA_BUNDLE',
  'PROMPT_COMMAND',
  'ZDOTDIR',
  'BUNDLE_GEMFILE',
  'NPM_TOKEN',
  'NODE_AUTH_TOKEN',
  'PSMODULEPATH',
  'ELECTRON_RUN_AS_NODE',
]);
const blockedPrefix =
  /^(?:KEYORA_|NODE_|LD_|DYLD_|NPM_CONFIG_|NPM_EXEC|PYTHON|BASH_FUNC_|GIT_CONFIG|BUNDLE_|CORECLR_|COR_|ACTIONS_ID_TOKEN_|CI_JOB_JWT|OIDC_TOKEN|LD[A-Z]+_)/;
const controlCredentials = new Set([
  'ACTIONS_RUNTIME_TOKEN',
  'ACTIONS_RUNTIME_URL',
  'CI_JOB_TOKEN',
  'CI_REGISTRY_PASSWORD',
  'GITHUB_TOKEN',
  'GH_TOKEN',
  'NPM_TOKEN',
  'NODE_AUTH_TOKEN',
  'AWS_ACCESS_KEY_ID',
  'AWS_SECRET_ACCESS_KEY',
  'AWS_SESSION_TOKEN',
  'AWS_WEB_IDENTITY_TOKEN_FILE',
]);

export function permittedVariable(name: string): boolean {
  const key = name.toUpperCase();
  return variableName.test(name) && !exact.has(key) && !blockedPrefix.test(key);
}

export function childEnvironment(
  inherited: NodeJS.ProcessEnv,
  local: Record<string, string>,
  secrets: Record<string, string>,
  platform = process.platform,
): NodeJS.ProcessEnv {
  const env: NodeJS.ProcessEnv = Object.create(null);
  const spelling = new Map<string, string>();
  const insensitive = platform === 'win32';
  function add(name: string, value: string) {
    const key = insensitive ? name.toUpperCase() : name;
    const previous = spelling.get(key);
    if (previous && previous !== name) delete env[previous];
    spelling.set(key, name);
    env[name] = value;
  }
  for (const [name, value] of Object.entries(inherited)) {
    const key = name.toUpperCase();
    if (
      value !== undefined &&
      !controlCredentials.has(key) &&
      !/^(?:KEYORA_|ACTIONS_ID_TOKEN_|CI_JOB_JWT|OIDC_TOKEN)/.test(key)
    )
      add(name, value);
  }
  for (const variables of [local, secrets]) {
    const layer = new Set<string>();
    for (const [name, value] of Object.entries(variables)) {
      const key = insensitive ? name.toUpperCase() : name;
      if (!permittedVariable(name) || value.includes('\0') || layer.has(key)) {
        throw new CliError(
          'policy',
          'A configuração contém um nome reservado, um valor inválido ou um conflito de nomes.',
        );
      }
      layer.add(key);
      add(name, value);
    }
  }
  return env;
}

export function clearValues(values: Record<string, string | undefined>) {
  for (const key of Object.keys(values)) delete values[key];
}
