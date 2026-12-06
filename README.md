# Keyora CLI

`@keyora/cli` instala o comando `keyora`. O CLI autentica-se na Keyora API, pede os segredos de uma organização, projecto e ambiente e arranca a tua aplicação com os valores autorizados. A aplicação lê-os como variáveis de ambiente. Funciona com Node.js, Python, Java, Go, .NET e PHP, sem precisar de criar um ficheiro `.env` com credenciais.

## Início rápido

Precisas de Node.js 24 LTS, acesso a uma Keyora API por HTTPS e um fornecedor de identidade configurado nessa API.

### 1. Instalar o comando

```sh
npm install -g @keyora/cli
keyora help
```

Para usar o CLI como dependência de um projecto, executa `npm install --save-dev @keyora/cli` e chama-o com `npx keyora`. Também podes consultar a ajuda com `npx @keyora/cli --help`.

### 2. Configurar a instância e iniciar sessão

Substitui os endereços de exemplo pelos da tua instalação. Usa o ID do fornecedor de identidade configurado na Keyora API e o callback HTTPS registado para esse cliente.

```sh
keyora --profile dev config set-server https://secrets.example.invalid \
  --issuer https://id.example.invalid/realms/keyora \
  --provider company \
  --callback https://web.example.invalid/oidc/callback
keyora config use dev
keyora login
```

Para um certificado emitido por uma CA privada, passe `--ca /caminho/ca.pem` ao configurar o perfil. Para o Compose local, gere o certificado com `./scripts/init-dev-tls.sh` na pasta `keyora-api` e registe `https://127.0.0.1` conforme o guia de desenvolvimento dessa API. O browser também precisa de confiar na CA ao aceder a um IdP ou callback privado.

O login PKCE abre o navegador e pede o URL HTTPS do callback num campo oculto. `keyora login --device --no-browser` usa o fluxo Device quando o fornecedor e o backend o suportam. O armazenamento humano utiliza Keychain no macOS, Credential Manager no Windows e Secret Service no Linux. [Binding nativo de credenciais](https://github.com/Brooooooklyn/keyring-node). Em instalações sem gestor disponível, `keyora run --login --device --no-browser -- <comando>` autentica apenas para aquela execução.

### 3. Escolher o projecto e executar a aplicação

Na pasta da tua aplicação, escolhe a organização, o projecto e o ambiente através de `keyora init`. Depois, passa a `keyora run` o comando que costumas usar para arrancar a aplicação. O separador `--` marca o início desse comando.

```sh
keyora init
keyora run -- npm run dev
```

O `keyora init` grava a selecção em `keyora.config.json`. Podes incluir esse ficheiro no Git porque contém apenas a selecção do projecto, o URL esperado da instância e eventuais configurações públicas. Para Python, por exemplo, o comando de arranque seria `keyora run -- python app.py`.

## Actualizar o CLI

Se instalaste o CLI globalmente a partir do npm, instala a última versão publicada e confirma a versão activa.

```sh
npm install -g @keyora/cli@latest
keyora version
```

Se o CLI está nas dependências de desenvolvimento de uma aplicação, actualiza-o dentro da pasta dessa aplicação.

```sh
npm install --save-dev @keyora/cli@latest
npx keyora version
```

Para actualizar uma instalação feita a partir do código deste workspace, executa `npm run install:global` na pasta `keyora-cli`.

## Executar e verificar

```sh
keyora projects --json
keyora environments --project auth-service --json
keyora status
keyora doctor
keyora run --organization demo-org --project auth-service --env DEV -- npm run start:dev
keyora logout
```

O comando lê `keyora.config.json` do directório actual ou de um ascendente. A configuração versionável inclui organização, projecto, ambiente e o URL esperado do perfil. Use `variables` apenas para valores públicos. O ficheiro pode ser revisto e incluído no Git.

- [Comandos, códigos de saída e precedência](docs/COMMANDS.md)
- [Exemplos de integração](examples/README.md)
- [Fronteiras de confiança e resposta a incidentes](SECURITY.md)
- [Histórico de versões](CHANGELOG.md)

## Desenvolver

Para instalar o CLI a partir do código deste workspace, executa `npm install` e `npm run install:global` na pasta `keyora-cli`.

```sh
npm install
npm run typecheck
npm run lint
npm test
npm run contract:check
npm pack --dry-run
```

O contrato é obtido de `../keyora-api/docs/openapi.json`. Execute `npm run contract` quando esse contrato mudar. O snapshot em `contracts/` acompanha o CLI quando o repositório é distribuído separadamente. O pacote inclui o binário npm compilado em `dist/main.js`.

O workflow executa testes em Linux, macOS e Windows. Em Linux, a suite CI também exercita HTTPS real e executa smoke tests do Docker e do PM2. As credenciais dos testes são fictícias. A validação do IdP, do gestor de credenciais e da infraestrutura real depende dos serviços e das políticas da instalação.
