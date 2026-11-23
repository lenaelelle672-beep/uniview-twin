import { mkdir, mkdtemp, open, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, dirname, join } from 'node:path'
import { build, type Plugin } from 'vite'
import { expect, it } from 'vitest'
import { assetReleasePlugin } from '../../scripts/assetReleasePlugin'

it('already-open pages keep their own late chunks when only a post-hash module changes', async () => {
  const root = await realpath(await mkdtemp(join(tmpdir(), 'twin-asset-release-')))
  const dist = join(root, 'dist')
  const index = join(dist, 'index.html')
  const releasePlugin = assetReleasePlugin()
  const readEntryPath = async () => {
    const html = await readFile(index, 'utf8')
    const path = html.match(/src="\/([^"]+\.js)"/)?.[1]
    if (!path) throw new Error('The built page has no module entry.')
    return path
  }
  const generate = (version: string) => {
    const lateModule: Plugin = {
      name: 'test-post-hash-module',
      generateBundle(_options, bundle) {
        const entry = Object.values(bundle).find((item) => item.type === 'chunk' && item.isEntry)
        if (!entry || entry.type !== 'chunk') throw new Error('The build has no module entry.')
        this.emitFile({ type: 'asset', fileName: 'assets/Late.js', source: `export default "${version}"\n` })
        entry.code += '\nwindow.readLate = () => import("./Late.js")\n'
      },
    }
    return build({
      root,
      configFile: false,
      logLevel: 'silent',
      plugins: [lateModule, releasePlugin],
      build: { modulePreload: false },
    })
  }
  try {
    await writeFile(join(root, 'index.html'), '<!doctype html><script type="module" src="/main.js"></script>')
    await writeFile(join(root, 'main.js'), 'import "./main.css"\nwindow.entryLoaded = true\n')
    await writeFile(join(root, 'main.css'), 'body { color: #204040 }\n')
    const publicFloors = join(root, 'public', 'floors')
    await mkdir(publicFloors, { recursive: true })
    await writeFile(join(publicFloors, 'F1.json'), '{"version":1}')
    await generate('first')
    const firstEntry = await readEntryPath()

    const servedFloor = join(dist, 'floors', 'F1.json')
    const download = await open(servedFloor)
    try {
      await writeFile(join(publicFloors, 'F1.json'), '{"version":2}')
      await generate('second')
      expect(await download.readFile('utf8')).toBe('{"version":1}')
      expect(await readFile(servedFloor, 'utf8')).toBe('{"version":2}')
    } finally {
      await download.close()
    }
    const secondEntry = await readEntryPath()
    expect(secondEntry).not.toBe(firstEntry)
    expect(basename(secondEntry)).toBe(basename(firstEntry))
    const stylesheet = (await readFile(index, 'utf8')).match(/href="\/([^"]+\.css)"/)?.[1]
    expect(dirname(stylesheet ?? '')).toBe(dirname(secondEntry))
    expect(await readFile(join(dist, stylesheet ?? ''), 'utf8')).toContain('#204040')
    for (const [entryPath, version] of [[firstEntry, 'first'], [secondEntry, 'second']]) {
      const entry = await readFile(join(dist, entryPath), 'utf8')
      const expectedLazyPath = join(dirname(entryPath), 'Late.js')
      expect(entry).toContain('import("./Late.js")')
      expect(await readFile(join(dist, expectedLazyPath), 'utf8')).toContain(`"${version}"`)
    }
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})
