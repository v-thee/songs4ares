import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
const src = path.join(root, 'node_modules', '@supabase', 'supabase-js', 'dist', 'umd', 'supabase.js');
const destDir = path.join(root, 'public', 'vendor');
const dest = path.join(destDir, 'supabase.js');

if (!fs.existsSync(src)) {
  console.error('Supabase UMD bundle not found at:', src);
  process.exit(1);
}

fs.mkdirSync(destDir, { recursive: true });
fs.copyFileSync(src, dest);
console.log('Prepared vendor bundle:', dest);
