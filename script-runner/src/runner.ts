/// <reference types="node" />
// Turns an orca.yaml script into a one-line terminal command.
import { randomUUID } from 'node:crypto'
import { writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, join } from 'node:path'

export type RunnerInput = {
  script: string
  worktreePath: string
  rootPath: string
  workingDirectory?: string
  statusFile?: string
}

/** Single-quotes a value for a POSIX shell. */
export const shellQuote = (value: string): string => `'${value.replaceAll("'", `'\\''`)}'`

/**
 * A Bash file that runs `script` the way Orca runs its setup script: `set -e`, from the worktree,
 * with the same ORCA_* variables. It deletes itself first; Bash keeps reading the open file.
 */
export function runnerScript({
  script,
  worktreePath,
  rootPath,
  workingDirectory = worktreePath
}: RunnerInput): string {
  return [
    '#!/usr/bin/env bash',
    'rm -f -- "$0"',
    'set -e',
    `export ORCA_ROOT_PATH=${shellQuote(rootPath)}`,
    `export ORCA_WORKTREE_PATH=${shellQuote(worktreePath)}`,
    `export ORCA_WORKSPACE_NAME=${shellQuote(basename(worktreePath))}`,
    'export CONDUCTOR_ROOT_PATH="$ORCA_ROOT_PATH" GHOSTX_ROOT_PATH="$ORCA_ROOT_PATH"',
    `cd -- ${shellQuote(workingDirectory)}`,
    script,
    ''
  ].join('\n')
}

/** Single-quotes a literal for PowerShell. */
export const powershellQuote = (value: string): string => `'${value.replaceAll("'", "''")}'`

export function powershellRunnerScript({
  script,
  worktreePath,
  rootPath,
  workingDirectory = worktreePath
}: RunnerInput): string {
  return [
    "$ErrorActionPreference = 'Stop'",
    'Remove-Item -LiteralPath $PSCommandPath -Force',
    `$env:ORCA_ROOT_PATH = ${powershellQuote(rootPath)}`,
    `$env:ORCA_WORKTREE_PATH = ${powershellQuote(worktreePath)}`,
    `$env:ORCA_WORKSPACE_NAME = ${powershellQuote(basename(worktreePath))}`,
    '$env:CONDUCTOR_ROOT_PATH = $env:ORCA_ROOT_PATH',
    '$env:GHOSTX_ROOT_PATH = $env:ORCA_ROOT_PATH',
    `Set-Location -LiteralPath ${powershellQuote(workingDirectory)}`,
    script,
    'if (-not $?) { if ($LASTEXITCODE) { exit $LASTEXITCODE }; exit 1 }',
    ''
  ].join('\n')
}

/** Writes the runner to a private temp file and answers the command that starts it. */
export async function prepareRun(input: RunnerInput): Promise<string> {
  if (process.platform === 'win32') {
    const file = join(tmpdir(), `orca-script-${randomUUID()}.ps1`)
    // Windows PowerShell 5.1 needs a BOM to read UTF-8 scripts correctly.
    await writeFile(file, `\ufeff${powershellRunnerScript(input)}`, { mode: 0o600 })
    const encoded = Buffer.from(`& ${powershellQuote(file)}`, 'utf16le').toString('base64')
    if (input.statusFile) {
      const wrapper = `& powershell.exe -NoProfile -ExecutionPolicy Bypass -File ${powershellQuote(file)}; $code = $LASTEXITCODE; [IO.File]::WriteAllText(${powershellQuote(input.statusFile)}, [string]$code); exit $code`
      return `powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${Buffer.from(wrapper, 'utf16le').toString('base64')}`
    }
    return `powershell.exe -NoProfile -ExecutionPolicy Bypass -EncodedCommand ${encoded}`
  }
  const file = join(tmpdir(), `orca-script-${randomUUID()}.sh`)
  await writeFile(file, runnerScript(input), { mode: 0o600 })
  const command = `bash ${shellQuote(file)}`
  return input.statusFile
    ? `${command}; orca_status=$?; printf '%s' "$orca_status" > ${shellQuote(input.statusFile)}`
    : command
}
