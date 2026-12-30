/* eslint-disable @typescript-eslint/no-require-imports -- a plain CommonJS preload, run by Node before tsx */
// For the tests (pnpm test): lets modules marked `import 'server-only'` load outside Next.js, as the jobs' scripts do.
const Module = require('node:module')
const path = require('node:path')
const empty = path.join(__dirname, 'empty.cjs')
const resolve = Module._resolveFilename
Module._resolveFilename = function (request, ...rest) {
  return request === 'server-only' ? empty : resolve.call(this, request, ...rest)
}
