import { execFileSync, spawn } from 'node:child_process'
import { closeSync, existsSync, openSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { resolve } from 'node:path'

const rootDir = resolve(import.meta.dirname, '..')
const pidFile = resolve(rootDir, '.vite-dev-server.pid')
const logFile = resolve(rootDir, '.vite-dev-server.log')
const viteBin = resolve(rootDir, 'node_modules', 'vite', 'bin', 'vite.js')

function stripAnsi(text) {
  return text.replace(/\x1B\[[0-9;]*[A-Za-z]/g, '')
}

function readState() {
  if (!existsSync(pidFile)) return null
  try {
    const parsed = JSON.parse(readFileSync(pidFile, 'utf8'))
    if (typeof parsed?.pid === 'number') return parsed
  } catch {
    // 破損した PID ファイルは無視して再作成する
  }
  return null
}

function isProcessAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms))
}

async function startServer() {
  const existing = readState()
  if (existing && isProcessAlive(existing.pid)) {
    const baseUrl = existing.url ?? 'http://localhost:5173/'
    console.log(`開発サーバーはすでに起動中です (PID: ${existing.pid})`)
    console.log(`  URL : ${baseUrl}`)
    return
  }
  if (existsSync(pidFile)) rmSync(pidFile, { force: true })

  const outFd = openSync(logFile, 'w')
  const child = spawn(process.execPath, [viteBin, '--host', 'localhost'], {
    cwd: rootDir,
    detached: true,
    stdio: ['ignore', outFd, outFd],
    windowsHide: true,
  })
  closeSync(outFd)
  child.unref()

  const pid = child.pid
  if (!pid) {
    console.error('開発サーバーのプロセスを起動できませんでした。')
    process.exit(1)
  }

  let detectedUrl = null
  const deadline = Date.now() + 10_000
  while (Date.now() < deadline) {
    if (!isProcessAlive(pid)) {
      const log = existsSync(logFile) ? stripAnsi(readFileSync(logFile, 'utf8')).trim() : ''
      console.error('開発サーバーの起動に失敗しました。')
      if (log) console.error(log)
      process.exit(1)
    }
    if (existsSync(logFile)) {
      const log = stripAnsi(readFileSync(logFile, 'utf8'))
      const match = log.match(/Local:\s+(https?:\/\/[^\s]+)/)
      if (match) {
        detectedUrl = match[1].endsWith('/') ? match[1] : `${match[1]}/`
        break
      }
    }
    await sleep(150)
  }

  const baseUrl = detectedUrl ?? 'http://localhost:5173/'
  writeFileSync(pidFile, JSON.stringify({ pid, url: baseUrl, startedAt: new Date().toISOString() }, null, 2))

  console.log(`開発サーバーを起動しました (PID: ${pid})`)
  console.log(`  URL : ${baseUrl}`)
  console.log(`  ログ: ${logFile}`)
}

function stopServer() {
  const state = readState()
  if (!state) {
    console.log('開発サーバーは起動していません。')
    return
  }

  const { pid } = state
  if (isProcessAlive(pid)) {
    try {
      if (process.platform === 'win32') {
        try {
          execFileSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore' })
        } catch {
          process.kill(pid)
        }
      } else {
        try {
          process.kill(-pid, 'SIGTERM')
        } catch {
          process.kill(pid, 'SIGTERM')
        }
      }
      console.log(`開発サーバーを停止しました (PID: ${pid})`)
    } catch (error) {
      console.error(`開発サーバー (PID: ${pid}) の停止に失敗しました:`, error instanceof Error ? error.message : error)
      process.exit(1)
    }
  } else {
    console.log(`開発サーバー (PID: ${pid}) はすでに停止していました。状態ファイルを掃除しました。`)
  }

  rmSync(pidFile, { force: true })
}

function showStatus() {
  const state = readState()
  if (state && isProcessAlive(state.pid)) {
    const baseUrl = state.url ?? 'http://localhost:5173/'
    console.log(`起動中 (PID: ${state.pid})`)
    console.log(`  URL : ${baseUrl}`)
    return
  }
  if (existsSync(pidFile)) rmSync(pidFile, { force: true })
  console.log('停止中')
}

const command = process.argv[2]
if (command === 'start') {
  await startServer()
} else if (command === 'stop') {
  stopServer()
} else if (command === 'status') {
  showStatus()
} else {
  console.error('使い方: node scripts/dev-server.mjs <start|stop|status>')
  process.exit(1)
}
