# Integrações

## Workloads

Registe uma machine identity com escopos de projecto e ambiente no backend. O CLI usa exactamente uma das fontes abaixo, sempre com `--non-interactive`.

| Fonte | Variáveis do ambiente |
| --- | --- |
| GitHub Actions OIDC | `KEYORA_GITHUB_OIDC=1` e `KEYORA_ORGANIZATION_ID`. O issuer e a audiência ficam no perfil. |
| OIDC externo | `KEYORA_OIDC_TOKEN_FILE` ou `KEYORA_OIDC_TOKEN`, mais `KEYORA_ORGANIZATION_ID`. O issuer e a audiência ficam no perfil. |
| Service account | `KEYORA_BOOTSTRAP_TOKEN_FILE` ou `KEYORA_BOOTSTRAP_TOKEN`, mais `KEYORA_ORGANIZATION_ID`. A credencial da API tem um único uso. |
| Access token temporário | `KEYORA_ACCESS_TOKEN_FILE` ou `KEYORA_ACCESS_TOKEN`. O CLI confirma a sessão na API. |

Sempre que disponível, use um ficheiro montado e protegido pelo sistema que emite a credencial. O CLI faz o intercâmbio em memória. Em GitHub Actions, a obtenção automática exige `id-token: write` e um registo de machine identity que corresponda ao subject exacto do job. [Referência OIDC do GitHub](https://docs.github.com/en/actions/reference/security/oidc).

O contrato actual da Keyora API aceita tokens OIDC e credenciais bootstrap. No AWS EC2, use um fornecedor federado que emita OIDC para a role IAM da instância e entregue o token através do ficheiro montado. A troca directa de uma assinatura IAM/STS depende de um contrato futuro do backend. No Kubernetes, a Keyora API pode confiar no issuer do cluster e validar o token projectado para a audiência Keyora, desde que consiga verificar o JWKS.

## NestJS e outras linguagens

```ts
ConfigModule.forRoot({
  isGlobal: true,
  ignoreEnvFile: true,
});
```

A aplicação continua a usar `ConfigService` ou `process.env`. Em Linux e macOS, pode usar `keyora run -- nest start --watch`. A invocação directa do entrypoint JavaScript também funciona em Windows.

```sh
keyora run -- node ./node_modules/@nestjs/cli/bin/nest.js start --watch
keyora run -- node server.js
keyora run -- python app.py
keyora run -- java -jar application.jar
keyora run -- ./application
keyora run -- dotnet Application.dll
keyora run -- php artisan serve
```

Em Windows, o CLI chama os scripts instalados do npm e do npx pelo Node.js. Para outros wrappers, use um executável nativo ou invoque o interpretador explicitamente. O CLI passa os argumentos directamente ao processo. Se a aplicação escolher um shell como executável, esse shell interpreta o código que lhe foi entregue. Os sinais POSIX são encaminhados ao processo ou ao grupo supervisionado. A API Node.js de processos Windows possui semântica diferente para encerramento. Valide como o serviço reage ao gestor de processos escolhido. [Node.js child_process](https://nodejs.org/api/child_process.html).

## Docker

Compile o exemplo a partir do directório do CLI com `docker build -f examples/docker/Dockerfile -t keyora-cli:demo .`. A imagem usa um utilizador não root. Monte o perfil confiável no directório de configuração desse utilizador, o ficheiro versionável de destino em `/app/keyora.config.json` e a identidade da workload num secret mount. O exemplo executa o comando `node server.js` através do entrypoint do CLI. Os segredos são pedidos quando o container arranca.

## PM2

Use fork mode. Para um login humano local:

```sh
pm2 start keyora --name auth-service --interpreter none -- \
  run --organization demo-org --project auth-service --env PRD -- node dist/main.js
```

Em produção, acrescente `--non-interactive` e configure o perfil confiável e o ficheiro de credencial através dos mounts do operador. Os caminhos para ficheiros protegidos podem constar da configuração. Mantenha os valores das credenciais fora de `ecosystem.config.cjs`. Uma credencial bootstrap de uso único precisa ser reemitida para um novo arranque. Para restart automático, prefira OIDC com um fornecedor que renove o ficheiro.

O cluster mode do PM2 gere workers Node.js; execute o wrapper Keyora em fork ou use múltiplas instâncias isoladas administradas externamente. `pm2 save` grava o ambiente recebido pelo PM2. `pm2 env`, dumps, logs e processos de outros utilizadores devem ser protegidos pelas permissões do sistema operativo. O subprocesso pode imprimir variáveis por conta própria, por isso reveja logs da aplicação.

## Distribuição

### Primeira publicação

O pacote `@keyora/cli` pertence ao escopo `@keyora`. Se o npm devolver `E404 Scope not found`, confirma que o escopo existe e que a conta tem permissão para publicar nele. Se ainda estiver disponível, entra em npmjs.com, escolhe **Add an Organization** e cria uma organização chamada `keyora`. O plano gratuito permite publicar pacotes públicos. Se a organização já existir, pede permissão a um administrador. [Criar uma organização no npm](https://docs.npmjs.com/creating-an-organization/)

Depois de confirmar o acesso, publica a versão indicada em `package.json` a partir da pasta `keyora-cli`.

```sh
npm whoami --registry=https://registry.npmjs.org/
npm publish --access public --registry=https://registry.npmjs.org/
npm view @keyora/cli version --registry=https://registry.npmjs.org/
```

Uma tentativa que termina com `Scope not found` pode ser repetida com a mesma versão quando o acesso ao escopo estiver resolvido.

### Publicar uma nova versão

Depois de concluir as alterações, actualiza o changelog e executa estes comandos na pasta `keyora-cli` com uma conta npm que tenha permissão no escopo `@keyora`.

```sh
npm version patch --no-git-tag-version
npm publish --access public --registry=https://registry.npmjs.org/
npm view @keyora/cli version --registry=https://registry.npmjs.org/
```

`patch` serve para correcções, por exemplo `1.0.0` → `1.0.1`. Usa `minor` para funcionalidades compatíveis e `major` para alterações incompatíveis. O script `prepack` compila o CLI antes da publicação. A opção `--no-git-tag-version` permite publicar manualmente sem criar uma tag. Cada versão só pode ser publicada uma vez.

### Verificar o README publicado

Antes de publicar, executa `npm pack --dry-run` na pasta `keyora-cli` e confirma a presença de `README.md` na listagem. Publica a partir dessa mesma pasta para usar o README actualizado. Depois, `npm view @keyora/cli readme --registry=https://registry.npmjs.org/` mostra o Markdown registado no npm. Se o comando devolver o texto e a página estiver vazia, o README está no registo e a diferença está na página. O npm actualiza o README da página quando publicas uma nova versão. [Documentação do README no npm](https://docs.npmjs.com/about-package-readme-files/)

### Publicação por CI ou num registry privado

Para publicar por GitHub Actions, configura a publicação confiável no npm para o workflow `ci.yml` e o ambiente `npm-production`. Depois, envia uma tag com a versão indicada no `package.json`, por exemplo `v1.0.1`. Num registry privado, configura o acesso às dependências e o registry de destino antes de executar `npm publish`.

### Binário autónomo

A distribuição actual usa o npm. Para uma distribuição futura em binário autónomo, o caminho previsto é compilar um bundle para Node.js Single Executable Applications, publicar por sistema operativo e arquitectura e distribuir o binding do gestor de credenciais como componente nativo assinado.

A sessão PKCE usa o `redirectUri` HTTPS configurado no fornecedor da API. O callback deve ser uma página confiável que permita copiar o URL no browser. Evite analytics e query strings em logs do servidor do callback. A aplicação do navegador e o CLI devem validar o respectivo estado. O fluxo Device usa o intervalo e o código apresentados pelo IdP.
