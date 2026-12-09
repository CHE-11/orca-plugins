/// <reference types="node" />
// Reads the `scripts:` mapping of a workspace's orca.yaml.
import { open } from 'node:fs/promises'
import { join } from 'node:path'
import { parse } from '../vendor/yaml.mjs'
import type { Script } from './protocol'

export const CONFIG_FILE = 'orca.yaml'

/** Orca rejects a whole orca.yaml past 256 KiB. */
const MAX_FILE_BYTES = 256 * 1024

/**
 * Read string scripts and mappings containing a command and optional hex color, in file order.
 */
export function parseScripts(source: string): Script[] {
  const root = parse(source, { uniqueKeys: true, maxAliasCount: 100 })
  if (root === null || root === undefined) return []
  if (!isMapping(root)) throw new Error('orca.yaml must be a mapping at the top level')
  const scripts = root.scripts
  if (scripts === undefined || scripts === null) return []
  if (!isMapping(scripts)) throw new Error('`scripts` in orca.yaml must be a mapping')
  return Object.entries(scripts).flatMap(([name, value]) => {
    const raw = typeof value === 'string' ? value : isMapping(value) ? value.command : null
    const command = typeof raw === 'string' ? raw.trim() : ''
    if (!command) return []
    const color =
      isMapping(value) &&
      typeof value.color === 'string' &&
      /^#[0-9a-f]{6}$/i.test(value.color.trim())
        ? value.color.trim()
        : undefined
    return [{ name, command, ...(color ? { color } : {}) }]
  })
}

function isMapping(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** The scripts of the orca.yaml in `dir`, or null when the folder has no orca.yaml. */
export async function readScripts(
  dir: string
): Promise<{ path: string; scripts: Script[] } | null> {
  const path = join(dir, CONFIG_FILE)
  let file: Awaited<ReturnType<typeof open>>
  try {
    file = await open(path, 'r')
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return null
    throw error
  }
  try {
    const buffer = Buffer.alloc(MAX_FILE_BYTES + 1)
    let length = 0
    while (length < buffer.length) {
      const { bytesRead } = await file.read(buffer, length, buffer.length - length, null)
      if (bytesRead === 0) break
      length += bytesRead
    }
    if (length > MAX_FILE_BYTES) {
      throw new Error('orca.yaml is larger than the 256 KiB Orca accepts')
    }
    return { path, scripts: parseScripts(buffer.subarray(0, length).toString('utf8')) }
  } finally {
    await file.close()
  }
}
