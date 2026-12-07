import { cp, mkdir, rm, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
const root = fileURLToPath(new URL('../', import.meta.url));
export async function build({ demo = false } = {}) {
    const dist = path.join(root, 'dist');
    await rm(dist, { recursive: true, force: true });
    await mkdir(dist, { recursive: true });
    await cp(path.join(root, 'src'), dist, { recursive: true });
    await mkdir(path.join(dist, 'shared'), { recursive: true });
    for (const name of ['client-input.schema.json', 'demo-client.json'])
        await cp(path.join(root, '..', 'shared', name), path.join(dist, 'shared', name));
    if (demo)
        await writeFile(path.join(dist, 'config.js'), "window.KOTOPOLIS_CONFIG = { mode: 'demo', apiBaseUrl: '', timeoutMs: 15000 };\n");
    console.log(`Build: ${dist} (${demo ? 'demo' : 'api'})`);
    return dist;
}
if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url))
    await build({ demo: process.argv.includes('--demo') });
