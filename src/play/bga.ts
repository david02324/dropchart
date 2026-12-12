import type { Chart, ChartSet } from '../chart.ts'
import { locate } from './keysounds.ts'
import { openVideo, type Backdrop } from './video.ts'

const IMAGES = ['bmp', 'png', 'jpg', 'jpeg', 'gif']
const VIDEOS = ['mp4', 'webm', 'mpg', 'mpeg', 'avi', 'wmv', 'm4v', 'mkv', 'flv', 'ogv']
const POOR = 500

type Picture = ImageBitmap | HTMLCanvasElement

export interface Bga extends Backdrop {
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

  function cover(ctx: CanvasRenderingContext2D, picture: Picture, width: number, height: number) {
    const scale = Math.max(width / picture.width, height / picture.height)
    const w = picture.width * scale
    const h = picture.height * scale
    ctx.drawImage(picture, (width - w) / 2, (height - h) / 2, w, h)
  }

  return {
    notice,
    backdrop: {
      draw(ctx, width, height, time, still) {
        ctx.clearRect(0, 0, width, height)
        const poor = time - missedAt < POOR && time >= missedAt ? current(2, time) ?? layers[2][0] : undefined
        const poorPicture = poor && pictures.get(`2/${poor.file}`)
        if (poorPicture) {
          cover(ctx, poorPicture, width, height)
          return
        }
        const base = current(0, time)
        if (base && film?.file === base.file) film.backdrop.draw(ctx, width, height, time - base.time, still)
        else {
          const picture = base && pictures.get(`0/${base.file}`)
          if (picture) cover(ctx, picture, width, height)
        }
        const over = current(1, time)
        const picture = over && pictures.get(`1/${over.file}`)
        if (picture) cover(ctx, picture, width, height)
      },
      miss(time) {
        missedAt = time
      },
      close() {
        film?.backdrop.close()
        for (const picture of pictures.values()) if (picture instanceof ImageBitmap) picture.close()
      },
    },
  }
}
