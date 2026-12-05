// Create a self-contained, offline DEMO HTML file. Never use as production build.
import {readFile,writeFile,readdir} from 'node:fs/promises';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
const root=fileURLToPath(new URL('../',import.meta.url));
const read=name=>readFile(path.join(root,name),'utf8');
const assets={};
for(const name of await readdir(path.join(root,'src/assets'))){
  const type=name.endsWith('.svg')?'image/svg+xml':'image/webp';
  assets[name]=`data:${type};base64,${(await readFile(path.join(root,'src/assets',name))).toString('base64')}`;
}
const schema=JSON.parse(await read('../shared/client-input.schema.json'));
const demo=JSON.parse(await read('../shared/demo-client.json'));
const css=(await read('src/styles.css')).replace(/url\(assets\/([^)]*)\)/g,(_,name)=>`url(${assets[name]})`);
const js=(await Promise.all(['src/demo-results.js','src/api.js','src/validation.js','src/app.js'].map(read))).map(s=>s.replace(/^import .*;\s*$/gm,'').replace(/^export /gm,'')).join('\n');
let html=await read('src/index.html');
html=html.replace('<link rel="stylesheet" href="styles.css">',`<style>${css}</style>`)
 .replace('<script src="config.js"></script>','')
 .replace('<script type="module" src="app.js"></script>','')
 .replace(/(href|src)="assets\/([^"]+)"/g,(_,attr,name)=>`${attr}="${assets[name]}"`)
 .replace('</body>',`<script>window.KOTOPOLIS_CONFIG={mode:'demo',apiBaseUrl:'',timeoutMs:15000};window.KOTOPOLIS_OFFLINE=${JSON.stringify({schema,demo,assets})};\n${js}\n</script></body>`);
const output=process.argv[2]||path.join(root,'kotopolis-demo.html');
await writeFile(output,html);console.log(output);
