import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** Sobe do módulo até achar a raiz do monorepo (onde está seller/). */
export function raizDoMonorepo(): string {
  let dir = dirname(fileURLToPath(import.meta.url));
  while (!existsSync(join(dir, 'seller', 'package.json'))) {
    const pai = dirname(dir);
    if (pai === dir) throw new Error('raiz do monorepo não encontrada');
    dir = pai;
  }
  return dir;
}
