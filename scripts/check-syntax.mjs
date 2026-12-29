import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const srcDir = path.resolve(import.meta.dirname, '..', 'src');
const files = fs.readdirSync(srcDir).filter(f => f.endsWith('.cjs'));
for (const file of files) {
  execFileSync(process.execPath, ['--check', path.join(srcDir, file)], { stdio: 'inherit' });
}
console.log(`PASS syntax check: ${files.length} .cjs files`);
