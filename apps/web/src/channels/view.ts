import QRCode from 'qrcode'
import QrScanner from 'qr-scanner'
import { createQrReceiver, makeQrFrames } from './qr.ts'
import { prepareSms } from './sms.ts'
import type { CompactReportInput } from '../../../../packages/shared/src/codec.ts'

type ChannelKey = 'sendQr' | 'receiveQr' | 'stop' | 'sendBack' | 'received' |
  'progress' | 'qrError' | 'cameraError' | 'sendSms' | 'smsSize' | 'smsError'
type Translate = (key: `channels.${ChannelKey}`, values?: Record<string, number>) => string

interface ChannelOptions<Op> {
  t: Translate
  exportOpsSince: (peerVector: Record<string, string>) => Promise<readonly Op[]>
  importOps: (ops: Op[]) => Promise<number>
  parseOp: (value: unknown) => Op
  sms?: { report: CompactReportInput; number: string; platform: 'ios' | 'default'; resources?: readonly string[] }
}

export function mountChannels<Op>(root: HTMLElement, options: ChannelOptions<Op>) {
  const { t } = options
  const send = document.createElement('button')
  const receive = document.createElement('button')
  const stop = document.createElement('button')
  const status = document.createElement('p')
  const canvas = document.createElement('canvas')
  const video = document.createElement('video')
  for (const button of [send, receive, stop]) button.type = 'button'
  send.textContent = t('channels.sendQr')
  receive.textContent = t('channels.receiveQr')
  stop.textContent = t('channels.stop')
  status.setAttribute('role', 'status')
  canvas.setAttribute('aria-label', t('channels.sendQr'))
  canvas.style.maxWidth = video.style.maxWidth = '100%'
  canvas.style.height = 'auto'
  video.playsInline = true
  root.replaceChildren(send, receive, stop, status, canvas, video)
  let scanner: QrScanner | undefined
  let timer: ReturnType<typeof setTimeout> | undefined
  let run = 0

  function reset() {
    run++
    clearTimeout(timer)
    scanner?.destroy()
    scanner = undefined
    canvas.hidden = video.hidden = stop.hidden = true
    status.textContent = ''
  }
  reset()
  stop.onclick = reset

  send.onclick = async () => {
    reset()
    const active = run
    try {
      const frames = await makeQrFrames(await options.exportOpsSince({}))
      if (active !== run) return
      canvas.hidden = stop.hidden = false
      let index = 0
      const next = async () => {
        if (active !== run) return
        try {
          const frame = frames[index]
          const rendered = await QRCode.toCanvas(frame, { width: 420, errorCorrectionLevel: 'M' })
          if (active !== run) return
          canvas.width = rendered.width
          canvas.height = rendered.height
          canvas.getContext('2d')?.drawImage(rendered, 0, 0)
          status.textContent = t('channels.progress', { count: index + 1, total: frames.length })
          index = (index + 1) % frames.length
          if (frames.length > 1) timer = setTimeout(next, 450)
        } catch {
          if (active === run) status.textContent = t('channels.qrError')
        }
      }
      await next()
    } catch {
      if (active === run) status.textContent = t('channels.qrError')
    }
  }

  receive.onclick = async () => {
    reset()
    send.textContent = t('channels.sendQr')
    const active = run
    video.hidden = stop.hidden = false
    const accept = createQrReceiver(options.parseOp)
    const current = new QrScanner(video, async ({ data }) => {
      if (active !== run) return
      try {
        const result = await accept(data)
        if (!result || active !== run) return
        if (!result.ops) {
          status.textContent = t('channels.progress', { count: result.received, total: result.total })
          return
        }
        current.destroy()
        scanner = undefined
        video.hidden = true
        const count = await options.importOps(result.ops)
        if (active !== run) return
        stop.hidden = true
        send.textContent = t('channels.sendBack')
        status.textContent = t('channels.received', { count })
      } catch {
        if (active === run) status.textContent = t('channels.qrError')
      }
    }, { returnDetailedScanResult: true })
    scanner = current
    try {
      await current.start()
    } catch {
      if (active === run) {
        reset()
        status.textContent = t('channels.cameraError')
      }
    }
  }

  if (options.sms) {
    try {
      const { report, number, platform, resources } = options.sms
      const { href, bytes } = prepareSms(report, number, platform, resources)
      const link = document.createElement('a')
      const size = document.createElement('p')
      link.href = href
      link.textContent = t('channels.sendSms')
      size.textContent = t('channels.smsSize', { count: bytes })
      root.append(link, size)
    } catch {
      const error = document.createElement('p')
      error.textContent = t('channels.smsError')
      root.append(error)
    }
  }

  return () => {
    reset()
    send.onclick = receive.onclick = stop.onclick = null
    root.replaceChildren()
  }
}
