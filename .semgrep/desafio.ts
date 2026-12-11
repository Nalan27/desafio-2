// Fixture de teste das regras em desafio.yml. Rodar: uvx semgrep --test .semgrep/
// Este arquivo contém violações DE PROPÓSITO e é ignorado pelo scan (.semgrepignore).

// ruleid: no-hardcoded-private-key
const bad = { privateKey: 'chave-privada-fake-de-teste' };

// ruleid: no-hardcoded-private-key
const seed_phrase = 'seed-phrase-fake-de-teste-00000';

// ok: no-hardcoded-private-key
const good = { privateKey: process.env.KMS_KEY_ID };

// ok: no-hardcoded-private-key
const placeholder = { privateKey: '0xYOUR' };

// ruleid: no-process-env-in-logs
console.log('segredo?', process.env.SOME_SECRET);

// ok: no-process-env-in-logs
console.log('tarefa iniciada');
