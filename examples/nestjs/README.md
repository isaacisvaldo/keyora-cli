# NestJS

Configure `ConfigModule.forRoot({ isGlobal: true, ignoreEnvFile: true })` e use `ConfigService` ou `process.env` como habitualmente.

```json
{
  "scripts": {
    "dev": "keyora run -- node ./node_modules/@nestjs/cli/bin/nest.js start --watch",
    "start:prod": "node dist/main.js"
  }
}
```

Execute `keyora init` no projecto e depois `npm run dev`. Em produção, invoque `keyora run --non-interactive -- npm run start:prod` com uma identidade de workload.
