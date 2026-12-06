import fs from 'node:fs';
import path from 'node:path';
const DIR = 'public/assets/words-gen';
let n = 0;
for (const f of fs.readdirSync(DIR)) {
  if (!f.startsWith('.dl-')) continue;
  try { fs.unlinkSync(path.join(DIR, f)); n++; } catch {}
}
console.log('removed_tmp_hdr=' + n);
