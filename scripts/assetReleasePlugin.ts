import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, mkdir, readdir, rename, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import type { Plugin } from 'vite'

async function replaceFile(destination: string, release: string, write: (temporary: string) => Promise<void>) {
  const temporary = `${destination}.${release}.tmp`
  try {
    await write(temporary)
    await rename(temporary, destination)
  } finally {
    await rm(temporary, { force: true })
  }
}

async function publishPublicFiles(source: string, destination: string, release: string): Promise<void> {
  const entries = await readdir(source, { withFileTypes: true })
  await mkdir(destination, { recursive: true })
  for (const entry of entries) {
    const from = join(source, entry.name)
    const to = join(destination, entry.name)
    if (entry.isDirectory()) {
      await publishPublicFiles(from, to, release)
    } else {
      await replaceFile(to, release, (temporary) => copyFile(from, temporary))
    }
  }
}

export function assetReleasePlugin(): Plugin {
  let publication: { release: string; html: string | Uint8Array } | undefined
  let publicDir = ''

  return {
    name: 'asset-release',
    apply: 'build',
    enforce: 'post',
    config() {
      // Already-open pages still request chunks from their own release.
      return { build: { emptyOutDir: false, copyPublicDir: false } }
    },
    configResolved(config) {
      publicDir = config.publicDir
    },
    generateBundle: {
      order: 'post',
      handler(_options, bundle, isWrite) {
        const index = bundle['index.html']
        if (index?.type !== 'asset') this.error('Cannot publish the asset release without index.html.')

        // Late modules are emitted after Rollup hashes the entry. Keep relative imports within this build.
        const release = randomBytes(8).toString('hex')
        const paths = new Map(
          Object.keys(bundle)
            .filter((file) => file.startsWith('assets/'))
            .map((file) => [file, `assets/${release}/${file.slice('assets/'.length)}`]),
        )
        const rewriteUrls = (source: string) =>
          source.replace(/\bassets\/[\w./%-]+/g, (path) => paths.get(path) ?? path)

        for (const [file, item] of Object.entries(bundle)) {
          if (item.type === 'chunk') item.code = rewriteUrls(item.code)
          else if (typeof item.source === 'string' && /\.(?:html|css|js)$/.test(file)) {
            item.source = rewriteUrls(item.source)
          }

          const path = paths.get(file)
          if (path) {
            delete bundle[file]
            item.fileName = path
            bundle[path] = item
          }
        }

        if (isWrite) {
          publication = { release, html: index.source }
          delete bundle['index.html']
        }
      },
    },
    async writeBundle({ dir }) {
      if (!dir || !publication) this.error('Cannot publish the asset release without an output directory.')
      const { release, html } = publication

      // Downloads already in progress must keep reading the original file.
      if (publicDir && existsSync(publicDir)) await publishPublicFiles(publicDir, dir, release)
      // Rollup writes assets in parallel. Switch the entry only once the entire release is on disk.
      await replaceFile(join(dir, 'index.html'), release, (temporary) => writeFile(temporary, html))
    },
  }
}
