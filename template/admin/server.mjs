import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { listInstalls, sendNotification } from '../scripts/notify.mjs'

const dir = path.dirname(fileURLToPath(import.meta.url))
const page = readFileSync(path.join(dir, 'index.html'))
const port = Number(process.env.ADMIN_PORT || 4010)

const server = createServer(async (request, response) => {
  try {
    if (request.method === 'GET' && request.url === '/') {
      response.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      response.end(page)
      return
    }
    if (request.method === 'GET' && request.url === '/api/installs') {
      const installs = await listInstalls()
      sendJson(response, 200, installs.map(publicInstall))
      return
    }
    if (request.method === 'POST' && request.url === '/api/connect') {
      const output = await runConnect()
      sendJson(response, output.code === 0 ? 200 : 500, { output })
      return
    }
    if (request.method === 'POST' && request.url === '/api/send') {
      const body = JSON.parse(await readBody(request))
      if (!body.title || !body.body) {
        sendJson(response, 400, { error: 'Title and body are required.' })
        return
      }
      const result = await sendNotification({
        title: body.title,
        body: body.body,
        platform: body.platform || undefined,
        token: body.token || undefined,
        user: body.user || undefined,
      })
      sendJson(response, 200, result)
      return
    }
    response.writeHead(404)
    response.end()
  } catch (error) {
    sendJson(response, 500, { error: error.message })
  }
})

server.listen(port, () => {
  console.log(`Admin at http://localhost:${port}`)
})

function publicInstall(install) {
  const updatedAt = install.updatedAt?.toDate?.()?.toISOString?.() ?? null
  return {
    platform: install.platform,
    enabled: install.enabled === true,
    userId: install.userId || '',
    updatedAt,
    token: install.token,
  }
}

function sendJson(response, status, body) {
  response.writeHead(status, { 'content-type': 'application/json' })
  response.end(JSON.stringify(body))
}

function runConnect() {
  const script = path.join(dir, '..', 'scripts', 'connect-firebase.mjs')
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [script], { cwd: path.join(dir, '..') })
    let output = ''
    child.stdout.on('data', (chunk) => { output += chunk })
    child.stderr.on('data', (chunk) => { output += chunk })
    child.on('close', (code) => resolve({ code, output }))
  })
}

function readBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    request.on('data', (chunk) => chunks.push(chunk))
    request.on('end', () => resolve(Buffer.concat(chunks).toString('utf8') || '{}'))
    request.on('error', reject)
  })
}
