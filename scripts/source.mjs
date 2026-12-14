import { zipSync } from 'fflate';
import { readFile, readdir, writeFile } from 'node:fs/promises';
const paths = ['package.json', 'package-lock.json', 'tsconfig.json', 'LICENSE', 'README.md', 'STREAKS.md', 'PRIVACY.md', 'PRIVACY.en.md', 'security_best_practices_report.md', 'docs/popup.png'];
for (const folder of ['extension', 'scripts', 'src', 'tests']) {
  for (const name of await readdir(folder)) paths.push(folder + '/' + name);
}
const files = {};
for (const path of paths.sort()) files[path] = await readFile(path);
await writeFile('artifacts/burnthetiktok-source.zip', zipSync(files, { mtime: new Date(2026,0,1) }));
