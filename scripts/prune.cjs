// Depois do npm install: apaga binarios do onnxruntime que nao servem neste servidor (economiza ~450 MB).
const fs = require('fs'), path = require('path')
const base = path.join(__dirname, '..', 'node_modules', 'onnxruntime-node', 'bin', 'napi-v6')
if (!fs.existsSync(base)) process.exit(0)
const keepOs = process.platform, keepArch = process.arch
for (const os of fs.readdirSync(base)) {
  const d = path.join(base, os)
  if (os !== keepOs) { fs.rmSync(d, { recursive: true, force: true }); continue }
  for (const arch of fs.readdirSync(d)) {
    const a = path.join(d, arch)
    if (arch !== keepArch) { fs.rmSync(a, { recursive: true, force: true }); continue }
    for (const f of fs.readdirSync(a)) if (/providers_(cuda|tensorrt)/.test(f)) fs.rmSync(path.join(a, f), { force: true })
  }
}
console.log('onnxruntime: binarios extras removidos')
