import { writeFile } from 'node:fs/promises'

import { base, fmt, react } from '../src/index.ts'

/*
 * `bunfig.toml` can name a lint or format config only by file path, and Bun reads a `.js` lint config as an ESLint config.
 * `effect` is not written: it depends on `@effect/tsgo`'s preset, which a JSON file cannot import.
 */
const configs = {
  base,
  fmt,
  react: { extends: ['./base.json'], ...react },
}

await Promise.all(
  Object.entries(configs).map(async ([name, config]) => {
    await writeFile(new URL(`../dist/${name}.json`, import.meta.url), `${JSON.stringify(config, null, 2)}\n`)
  })
)
