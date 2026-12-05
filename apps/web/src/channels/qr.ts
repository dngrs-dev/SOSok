const chunkSize = 480
const maxFrames = 256
const maxJsonBytes = 512 * 1024
const encoder = new TextEncoder()

async function checksum(body: string) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', encoder.encode(body)))
  return Array.from(digest.subarray(0, 12), byte => byte.toString(16).padStart(2, '0')).join('')
}

export async function makeQrFrames(ops: readonly unknown[]) {
  const bytes = encoder.encode(JSON.stringify(ops))
  if (bytes.length > maxJsonBytes) throw new RangeError('QR transfer is too large')
  const stream = new Blob([bytes]).stream().pipeThrough(new CompressionStream('deflate'))
  const compressed = new Uint8Array(await new Response(stream).arrayBuffer())
  let binary = ''
  for (const byte of compressed) binary += String.fromCharCode(byte)
  const body = btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
  const count = Math.ceil(body.length / chunkSize)
  if (count > maxFrames) throw new RangeError('QR transfer is too large')
  const id = await checksum(body)
  return Array.from({ length: count }, (_, i) =>
    `SOSQ1:${id}:${i}:${count}:${body.slice(i * chunkSize, (i + 1) * chunkSize)}`,
  )
}

async function unpack(body: string) {
  const decoder = new TextDecoder('utf-8', { fatal: true })
  const binary = atob(body.replace(/-/g, '+').replace(/_/g, '/'))
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0))
  const reader = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('deflate')).getReader()
  let size = 0
  let json = ''
  try {
    for (;;) {
      const { done, value } = await reader.read()
      if (done) break
      size += value.byteLength
      if (size > maxJsonBytes) throw new RangeError('QR data is too large')
      json += decoder.decode(value, { stream: true })
    }
    const result: unknown = JSON.parse(json + decoder.decode())
    if (!Array.isArray(result)) throw new TypeError('Expected an array of operations')
    return result as unknown[]
  } finally {
    await reader.cancel()
    reader.releaseLock()
  }
}

export function createQrReceiver<T>(parseOp: (value: unknown) => T) {
  const parts = new Map<number, string>()
  let transferId: string | undefined
  let total = 0
  let completed = false

  return async (frame: string) => {
    if (completed) return
    const match = /^SOSQ1:([a-f0-9]{24}):(\d{1,3}):(\d{1,3}):([A-Za-z0-9_-]{1,480})$/.exec(frame)
    if (!match) return
    const [, id, indexText, totalText, chunk] = match
    const index = Number(indexText)
    const count = Number(totalText)
    if (count < 1 || count > maxFrames || index >= count ||
        (index < count - 1 && chunk.length !== chunkSize)) return
    if (transferId !== undefined && (transferId !== id || total !== count)) return
    transferId = id
    total = count
    parts.set(index, chunk)
    if (parts.size !== total) return { received: parts.size, total }

    completed = true
    try {
      const body = Array.from({ length: total }, (_, i) => parts.get(i)).join('')
      if (await checksum(body) !== id) throw new Error('QR checksum mismatch')
      return { received: total, total, ops: (await unpack(body)).map(parseOp) }
    } catch (error) {
      parts.clear()
      transferId = undefined
      completed = false
      throw error
    }
  }
}
