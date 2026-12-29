// Builds blood/wasm -> public/pimkin.wasm using the Blood compiler + wasm-ld.
import {execFileSync} from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import zlib from 'node:zlib';

const root = path.resolve(import.meta.dirname, '..');
const bloodDir = path.join(root, 'blood');
const outFile = path.join(root, 'public', 'pimkin.wasm');

function findBin(envKey, names, extraDirs) {
  if (process.env[envKey] && fs.existsSync(process.env[envKey])) return process.env[envKey];
  const dirs = [...(process.env.PATH || '').split(path.delimiter), ...extraDirs];
  for (const dir of dirs) {
    if (!dir) continue;
    for (const name of names) {
      const p = path.join(dir, name);
      if (fs.existsSync(p)) return p;
    }
  }
  return null;
}

const llvmDirs = [
  '/usr/lib/llvm22/bin', '/usr/lib/llvm21/bin', '/usr/lib/llvm20/bin',
  '/usr/lib/llvm-22/bin', '/usr/lib/llvm-21/bin', '/usr/lib/llvm-20/bin',
  '/usr/lib/llvm-19/bin', '/usr/lib/llvm-18/bin',
  '/opt/homebrew/opt/llvm/bin', '/usr/local/opt/llvm/bin',
];

const blood = findBin('BLOOD_BIN', ['blood'], [path.join(os.homedir(), '.blood', 'bin')]);
if (!blood) {
  console.error('Could not find `blood` compiler. Install from https://blood-lang.org/');
  process.exit(1);
}
const wasmLd = findBin('BLOOD_WASM_LD', ['wasm-ld'], llvmDirs);
if (!wasmLd) {
  console.error('Could not find `wasm-ld`. Install LLVM/lld or set BLOOD_WASM_LD.');
  process.exit(1);
}
const siblingClang = path.join(path.dirname(wasmLd), 'clang');
const cc = process.env.BLOOD_CC || (fs.existsSync(siblingClang) ? siblingClang : findBin('BLOOD_CC', ['clang'], llvmDirs)) || 'clang';

const env = {...process.env, BLOOD_WASM_LD: wasmLd, BLOOD_CC: cc};
console.log(`Building Blood WASM with ${blood} (wasm-ld: ${wasmLd})...`);
execFileSync(blood, ['build', 'pimkin_wasm', '--target', 'wasm32-unknown-unknown', '--emit', 'cdylib', '-o', outFile], {
  cwd: bloodDir,
  env,
  stdio: 'inherit',
});

const raw = fs.readFileSync(outFile);
const gz = zlib.gzipSync(raw, {level: 9});
console.log(`Wrote ${path.relative(root, outFile)}: ${(raw.length / 1024).toFixed(1)} KB raw, ${(gz.length / 1024).toFixed(1)} KB gzipped`);
