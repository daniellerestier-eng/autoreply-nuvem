// Build rapido no Render (plano gratis, 512 MB): instala sem os pacotes gigantes que nao cabem nessa memoria
// (onnxruntime ~300 MB: voz/recorte local -> usa a versao gratis online; wrtc: musica na ligacao).
// O lock original fica em .lock.orig para a atualizacao rapida (scripts/live.sh) comparar dependencias.
// FULL_DEPS=1 (plano pago) instala tudo.
const fs = require('fs'), path = require('path'), { execSync } = require('child_process')
const root = path.join(__dirname, '..'), P = f => path.join(root, f)
const SKIP = (process.env.SKIP_DEPS || 'onnxruntime-node,@roamhq/wrtc').split(',').map(s => s.trim()).filter(Boolean)
const run = c => { console.log('$ ' + c); execSync(c, { cwd: root, stdio: 'inherit' }) }
const t0 = Date.now()
if (!fs.existsSync(P('.lock.orig'))) fs.copyFileSync(P('package-lock.json'), P('.lock.orig'))
if (process.env.FULL_DEPS) {
  run('npm ci --omit=dev --no-audit --no-fund')
} else {
  const pkg = JSON.parse(fs.readFileSync(P('package.json'), 'utf8')), lock = JSON.parse(fs.readFileSync(P('package-lock.json'), 'utf8'))
  for (const d of SKIP) { delete pkg.dependencies?.[d]; delete lock.packages[''].dependencies?.[d] }
  // so fica no lock o que ainda e alcancavel a partir das dependencias que sobraram
  const pk = lock.packages, keep = new Set([''])
  const resolve = (from, name) => { // resolucao do node: sobe pelas pastas node_modules
    let dir = from
    for (;;) {
      const k = (dir ? dir + '/' : '') + 'node_modules/' + name
      if (pk[k]) return k
      if (!dir) return null
      const i = dir.lastIndexOf('/node_modules/'); dir = i < 0 ? '' : dir.slice(0, i)
    }
  }
  const walk = k => {
    const p = pk[k]
    for (const deps of [p.dependencies, p.optionalDependencies, p.peerDependencies]) for (const n of Object.keys(deps || {})) {
      if (k === '' && SKIP.includes(n)) continue
      const r = resolve(k, n); if (r && !keep.has(r)) { keep.add(r); walk(r) }
    }
  }
  walk('')
  let removed = 0
  for (const k of Object.keys(pk)) if (!keep.has(k) && !pk[k].link) { delete pk[k]; removed++ }
  fs.writeFileSync(P('package.json'), JSON.stringify(pkg, null, 2) + '\n'); fs.writeFileSync(P('package-lock.json'), JSON.stringify(lock, null, 2) + '\n')
  console.log(`render-build: sem ${SKIP.join(', ')} (${removed} pacotes a menos)`)
  run('npm ci --omit=dev --no-audit --no-fund --prefer-offline')
}
console.log(`render-build: pronto em ${Math.round((Date.now() - t0) / 1000)}s`)
