export interface Backdrop {
  draw(ctx: CanvasRenderingContext2D, width: number, height: number, time: number, still?: boolean, whole?: boolean): void
  close(): void
}

interface Sample {
  data: Uint8Array
  key: boolean
  time?: number
}

interface Stream {
  codec: string
  description?: Uint8Array
  frameDuration: number
  samples: Sample[]
}

const NATIVE: Record<string, string> = {
  mp4: 'video/mp4',
  m4v: 'video/mp4',
  mov: 'video/quicktime',
  webm: 'video/webm',
  mkv: 'video/x-matroska',
  ogv: 'video/ogg',
}
const QUEUE = 10
const DRIFT = 0.15
const SCAN = 4096

function tag(bytes: Uint8Array, at: number): string {
  return String.fromCharCode(bytes[at], bytes[at + 1], bytes[at + 2], bytes[at + 3])
}

function hex(value: number): string {
  return value.toString(16).padStart(2, '0')
}

function cover(
  ctx: CanvasRenderingContext2D,
  image: CanvasImageSource,
  sourceWidth: number,
  sourceHeight: number,
  width: number,
  height: number,
  whole = false,
) {
  if (!sourceWidth || !sourceHeight) return
  const scale = (whole ? Math.min : Math.max)(width / sourceWidth, height / sourceHeight)
  const w = sourceWidth * scale
  const h = sourceHeight * scale
  ctx.drawImage(image, (width - w) / 2, (height - h) / 2, w, h)
}

function scanAnnexB(data: Uint8Array): { key: boolean; codec?: string; valid: boolean } {
  let key = false
  let codec: string | undefined
  let valid = false
  const limit = Math.min(data.length - 4, SCAN)
  for (let at = 0; at < limit; at++) {
    if (data[at] !== 0 || data[at + 1] !== 0) continue
    const long = data[at + 2] === 0 && data[at + 3] === 1
    if (!long && data[at + 2] !== 1) continue
    const header = at + (long ? 4 : 3)
    if (at === 0) valid = true
    const type = data[header] & 0x1f
    if (type === 5) key = true
    if (type === 7) codec = `avc1.${hex(data[header + 1])}${hex(data[header + 2])}${hex(data[header + 3])}`
    at = header
  }
  return { key, codec, valid }
}

function scanLengthPrefixed(data: Uint8Array): boolean {
  let at = 0
  while (at + 5 <= data.length) {
    const size = ((data[at] << 24) | (data[at + 1] << 16) | (data[at + 2] << 8) | data[at + 3]) >>> 0
    if ((data[at + 4] & 0x1f) === 5) return true
    at += 4 + size
  }
  return false
}

function demuxAvi(bytes: Uint8Array): Stream | string {
  if (tag(bytes, 0) !== 'RIFF' || tag(bytes, 8) !== 'AVI ') return 'not an AVI file'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const samples: Sample[] = []
  let streams = 0
  let video = -1
  let fourcc = ''
  let frameDuration = 1000 / 30
  let codec: string | undefined
  let description: Uint8Array | undefined
  let unsupported = false

  function walk(from: number, to: number) {
    let at = from
    while (at + 8 <= to) {
      const id = tag(bytes, at)
      const size = view.getUint32(at + 4, true)
      const body = at + 8
      const end = Math.min(body + size, to)
      if (id === 'LIST' || id === 'RIFF') {
        const kind = tag(bytes, body)
        if (kind === 'hdrl' || kind === 'strl' || kind === 'movi' || kind === 'rec ' || kind === 'AVIX') {
          walk(body + 4, end)
        }
      } else if (id === 'strh') {
        if (tag(bytes, body) === 'vids' && video < 0) {
          video = streams
          const scale = view.getUint32(body + 20, true)
          const rate = view.getUint32(body + 24, true)
          if (scale && rate) frameDuration = (1000 * scale) / rate
        }
        streams++
      } else if (id === 'strf' && streams - 1 === video && !fourcc) {
        fourcc = tag(bytes, body + 16).toUpperCase()
        if (size > 44 && bytes[body + 40] === 1) {
          description = bytes.subarray(body + 40, end)
          codec = `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`
        }
      } else if (video >= 0 && (id.endsWith('dc') || id.endsWith('db')) && Number(id.slice(0, 2)) === video) {
        if (size > 0 && !unsupported) {
          const data = bytes.subarray(body, end)
          if (description) {
            samples.push({ data, key: scanLengthPrefixed(data) })
          } else {
            const info = scanAnnexB(data)
            if (!info.valid) unsupported = true
            codec ??= info.codec
            samples.push({ data, key: info.key })
          }
        }
      }
      at = body + size + (size & 1)
    }
  }

  walk(12, bytes.length)
  if (video < 0) return 'no video stream'
  if (!['H264', 'X264', 'AVC1', 'DAVC'].includes(fourcc)) return `${fourcc.trim() || 'unknown'} codec`
  if (unsupported || !codec) return 'H.264 stream layout'
  return { codec, description, frameDuration, samples }
}

function demuxFlv(bytes: Uint8Array): Stream | string {
  if (tag(bytes, 0).slice(0, 3) !== 'FLV') return 'not an FLV file'
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)
  const samples: Sample[] = []
  let description: Uint8Array | undefined
  let at = view.getUint32(5) + 4
  while (at + 11 <= bytes.length) {
    const type = bytes[at] & 0x1f
    const size = (bytes[at + 1] << 16) | (bytes[at + 2] << 8) | bytes[at + 3]
    const time = ((bytes[at + 7] << 24) | (bytes[at + 4] << 16) | (bytes[at + 5] << 8) | bytes[at + 6]) >>> 0
    const body = at + 11
    if (body + size > bytes.length) break
    if (type === 9 && size > 5) {
      const codecId = bytes[body] & 0x0f
      if (codecId !== 7) return ['', '', 'H.263', 'screen video', 'VP6', 'VP6'][codecId] + ' codec'
      const shift = ((bytes[body + 2] << 16) | (bytes[body + 3] << 8) | bytes[body + 4]) << 8 >> 8
      const data = bytes.subarray(body + 5, body + size)
      if (bytes[body + 1] === 0) description ??= data
      else if (bytes[body + 1] === 1) samples.push({ data, key: bytes[body] >> 4 === 1, time: time + shift })
    }
    at = body + size + 4
  }
  if (!description || description.length < 4) return 'no video stream'
  const codec = `avc1.${hex(description[1])}${hex(description[2])}${hex(description[3])}`
  return { codec, description, frameDuration: 1000 / 30, samples }
}

async function decoded(stream: Stream): Promise<Backdrop | string> {
  if (!('VideoDecoder' in window)) return 'no decoder in this browser'
  const config: VideoDecoderConfig = { codec: stream.codec, description: stream.description }
  const support = await VideoDecoder.isConfigSupported(config).catch(() => null)
  if (!support?.supported) return `${stream.codec} codec`
  const samples = stream.samples
  const frames: { frame: VideoFrame; time: number }[] = []
  let fed = samples.findIndex((sample) => sample.key)
  if (fed < 0) return 'no key frame'
  let shown = 0
  let current: VideoFrame | undefined
  let closed = false
  const decoder = new VideoDecoder({
    output(frame) {
      if (closed) {
        frame.close()
        return
      }
      const stamped = samples[0].time !== undefined
      frames.push({ frame, time: stamped ? frame.timestamp / 1000 : shown * stream.frameDuration })
      shown++
    },
    error() {
      closed = true
    },
  })
  decoder.configure(config)

  return {
    draw(ctx, width, height, time, _still, whole) {
      if (closed) return
      while (fed < samples.length && decoder.decodeQueueSize + frames.length < QUEUE) {
        const sample = samples[fed]
        decoder.decode(
          new EncodedVideoChunk({
            type: sample.key ? 'key' : 'delta',
            timestamp: Math.round((sample.time ?? fed * stream.frameDuration) * 1000),
            data: sample.data,
          }),
        )
        fed++
      }
      while (frames.length > 0 && frames[0].time <= time) {
        current?.close()
        current = frames.shift()!.frame
      }
      if (current) cover(ctx, current, current.displayWidth, current.displayHeight, width, height, whole)
    },
    close() {
      closed = true
      current?.close()
      for (const { frame } of frames) frame.close()
      frames.length = 0
      if (decoder.state !== 'closed') decoder.close()
    },
  }
}

function native(bytes: Uint8Array, type: string): Promise<Backdrop | string> {
  const element = document.createElement('video')
  const url = URL.createObjectURL(new Blob([bytes as BlobPart], { type }))
  element.muted = true
  element.playsInline = true
  element.preload = 'auto'
  return new Promise((resolve) => {
    element.addEventListener('error', () => {
      URL.revokeObjectURL(url)
      resolve('codec this browser cannot play')
    })
    element.addEventListener(
      'loadeddata',
      () =>
        resolve({
          draw(ctx, width, height, time, still, whole) {
            const wanted = time / 1000
            if (wanted < 0 || wanted > element.duration) return
            if (still) {
              if (!element.paused) element.pause()
              cover(ctx, element, element.videoWidth, element.videoHeight, width, height, whole)
              return
            }
            if (element.paused) void element.play().catch(() => undefined)
            if (Math.abs(element.currentTime - wanted) > DRIFT) element.currentTime = wanted
            cover(ctx, element, element.videoWidth, element.videoHeight, width, height, whole)
          },
          close() {
            element.pause()
            element.removeAttribute('src')
            element.load()
            URL.revokeObjectURL(url)
          },
        }),
      { once: true },
    )
    element.src = url
  })
}

export async function openVideo(name: string, bytes: Uint8Array): Promise<Backdrop | string> {
  const extension = name.slice(name.lastIndexOf('.') + 1).toLowerCase()
  const head = tag(bytes, 0)
  if (tag(bytes, 4) === 'ftyp') return native(bytes, NATIVE.mp4)
  if (head === '\x1aE\xdf\xa3') return native(bytes, NATIVE.webm)
  const avi = head === 'RIFF'
  const flv = head.startsWith('FLV')
  if (!avi && !flv && NATIVE[extension]) return native(bytes, NATIVE[extension])
  const stream = avi ? demuxAvi(bytes) : flv ? demuxFlv(bytes) : `.${extension} file`
  return typeof stream === 'string' ? stream : decoded(stream)
}
