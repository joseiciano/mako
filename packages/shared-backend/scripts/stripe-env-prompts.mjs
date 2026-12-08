// Terminal prompts for setup-stripe-env.mjs. Secret input is never echoed.
// A prompt without a TTY throws: nothing is ever answered on the operator's behalf.

import process from 'node:process'
import { createInterface } from 'node:readline/promises'

function requireTty(question) {
  if (!process.stdin.isTTY || !process.stdout.isTTY) {
    throw new Error(`Cannot ask "${question}" without a terminal. Run the script in an interactive shell.`)
  }
}

export function createPrompts() {
  return {
    async confirm(question) {
      requireTty(question)
      const rl = createInterface({ input: process.stdin, output: process.stdout })
      try {
        const closed = new Promise(function onClose(_resolve, reject) {
          rl.once('close', function cancelled() { reject(new Error('Cancelled.')) })
        })
        const answer = await Promise.race([rl.question(`${question} [y/N] `), closed])
        return /^y(es)?$/i.test(answer.trim())
      } finally {
        rl.close()
      }
    },
    secret(question) {
      requireTty(question)
      return new Promise(function read(resolve, reject) {
        let value = ''
        process.stdout.write(`${question}: `)
        process.stdin.setRawMode(true)
        process.stdin.resume()
        process.stdin.setEncoding('utf8')
        function finish(error) {
          process.stdin.removeListener('data', onData)
          process.stdin.setRawMode(false)
          process.stdin.pause()
          process.stdout.write('\n')
          if (error) {
            reject(error)
          } else {
            resolve(value.trim())
          }
        }
        function onData(chunk) {
          for (const char of chunk.replace(/\u001b\[[0-9;]*[A-Za-z~]/g, '')) {
            if (char === '\r' || char === '\n' || char === '\u0004') {
              return finish()
            }
            if (char === '\u0003') {
              return finish(new Error('Cancelled.'))
            }
            if (char === '\u007f' || char === '\b') {
              value = value.slice(0, -1)
            } else {
              value += char
            }
          }
        }
        process.stdin.on('data', onData)
      })
    },
  }
}
