import fs from 'fs';
import path from 'path';

export function pageVersion(dist) {
  try {
    return fs.readFileSync(path.join(dist, 'index.html'), 'utf8').match(/<script type="module"[^>]* src="(\/assets\/[^"]+)"/)?.[1] ?? null;
  } catch {
    return null;
  }
}
