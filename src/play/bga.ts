import type { Chart, ChartSet } from '../chart.ts'
import { locate } from './keysounds.ts'
import { openVideo, type Backdrop } from './video.ts'

const IMAGES = ['bmp', 'png', 'jpg', 'jpeg', 'gif']
const VIDEOS = ['mp4', 'webm', 'mpg', 'mpeg', 'avi', 'wmv', 'm4v', 'mkv', 'flv', 'ogv']
const POOR = 500

type Picture = ImageBitmap | HTMLCanvasElement

export interface Bga extends Backdrop {
  frame?: { x: number; y: number; w: number; h: number }
  miss(time: number): void
}

function keyed(image: ImageBitmap): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = image.width
  canvas.height = image.height
  const pen = canvas.getContext('2d')!
  pen.drawImage(image, 0, 0)
  const pixels = pen.getImageData(0, 0, canvas.width, canvas.height)
  const data = pixels.data
  for (let at = 0; at < data.length; at += 4) if (data[at] === 0 && data[at + 1] === 0 && data[at + 2] === 0) data[at + 3] = 0
  pen.putImageData(pixels, 0, 0)
  return canvas
}

export async function openBga(set: ChartSet, chart: Chart): Promise<{ backdrop?: Bga; notice: string }> {
  const events = chart.bga ?? []
  const pictures = new Map<string, Picture>()
  let film: { backdrop: Backdrop; file: string } | undefined
  let notice = ''
  for (const event of events) {
    const key = `${event.layer}/${event.file}`
    if (pictures.has(key) || film?.file === event.file) continue
    const movie = /\.(mpe?g|avi|wmv|mp4|webm|m4v|mkv|flv|ogv)$/i.test(event.file)
    const found = locate(set.files, event.file, movie ? VIDEOS : IMAGES) ?? locate(set.files, event.file, movie ? IMAGES : VIDEOS)
    if (!found) continue
    if (VIDEOS.some((extension) => found[0].endsWith(`.${extension}`))) {
      if (film || event.layer !== 0) continue
      const opened = await openVideo(found[0], found[1])
      if (typeof opened === 'string') notice = `VIDEO OFF: ${opened.toUpperCase()}`
      else film = { backdrop: opened, file: event.file }
      continue
    }
    try {
      const image = await createImageBitmap(new Blob([found[1] as BlobPart]))
      pictures.set(key, event.layer === 1 ? keyed(image) : image)
    } catch {
      continue
    }
  }
  if (pictures.size === 0 && !film) return { notice }
  const layers = [0, 1, 2].map((layer) => events.filter((event) => event.layer === layer))
  const at = [0, 0, 0]
  let missedAt = -Infinity

  function current(layer: number, time: number) {
    const list = layers[layer]
    if (at[layer] >= list.length || (list[at[layer]]?.time ?? 0) > time) at[layer] = 0
    while (at[layer] + 1 < list.length && list[at[layer] + 1].time <= time) at[layer]++
    const event = list[at[layer]]
    return event && event.time <= time ? event : undefined
  }

  const bga: Bga = {
    draw(ctx, width, height, time, still) {
      ctx.clearRect(0, 0, width, height)
      const box = bga.frame ?? { x: 0, y: 0, w: width, h: height }
      const fit = (picture: Picture) => {
        const scale = (bga.frame ? Math.min : Math.max)(box.w / picture.width, box.h / picture.height)
        const w = picture.width * scale
        const h = picture.height * scale
        ctx.drawImage(picture, box.x + (box.w - w) / 2, box.y + (box.h - h) / 2, w, h)
      }
      ctx.save()
      ctx.beginPath()
      ctx.rect(box.x, box.y, box.w, box.h)
      ctx.clip()
      if (bga.frame) {
        ctx.fillStyle = '#000'
        ctx.fillRect(box.x, box.y, box.w, box.h)
      }
      const since = time - missedAt
      if (layers[2].length > 0 && since >= 0 && since < POOR) {
        const poor = layers[2][Math.floor((layers[2].length * since) / POOR)]
        const picture = pictures.get(`2/${poor.file}`)
        if (picture) fit(picture)
        ctx.restore()
        return
      }
      const base = current(0, time)
      if (base && film?.file === base.file) {
        ctx.translate(box.x, box.y)
        film.backdrop.draw(ctx, box.w, box.h, time - base.time, still, bga.frame !== undefined)
        ctx.translate(-box.x, -box.y)
      } else {
        const picture = base && pictures.get(`0/${base.file}`)
        if (picture) fit(picture)
      }
      const over = current(1, time)
      const picture = over && pictures.get(`1/${over.file}`)
      if (picture) fit(picture)
      ctx.restore()
    },
    miss(time) {
      missedAt = time
    },
    close() {
      film?.backdrop.close()
      for (const picture of pictures.values()) if (picture instanceof ImageBitmap) picture.close()
    },
  }
  return { notice, backdrop: bga }
}
