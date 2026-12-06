module.exports = {
  apps: [{
    name: 'auth-service',
    script: 'keyora',
    interpreter: 'none',
    exec_mode: 'fork',
    instances: 1,
    args: ['run', '--non-interactive', '--organization', 'demo-org', '--project', 'auth-service', '--env', 'PRD', '--', 'node', 'dist/main.js'],
    kill_timeout: 10000,
    env: {
      KEYORA_ORGANIZATION_ID: '00000000-0000-4000-8000-000000000000',
      KEYORA_OIDC_TOKEN_FILE: '/run/secrets/keyora-oidc',
    },
  }],
};
