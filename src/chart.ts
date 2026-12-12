export interface Note {
  time: number
  lane: number
  end?: number
}

export interface ScrollPoint {
  time: number
  beatLength: number
  velocity: number
  origin: number
  kiai: boolean
}

export interface Chart {
  format: 'osu'
  title: string
  artist: string
  creator: string
  version: string
  keys: number
  audioFile: string
  backgroundFile?: string
  videoFile?: string
  videoOffset?: number
  previewTime?: number
  od: number
  hp: number
  scroll: ScrollPoint[]
  notes: Note[]
  duration: number
  stars?: number
  hash?: string
}

export interface ChartSet {
  id: string
  source: string
  charts: Chart[]
  skipped: number
  stored?: number
  mark?: string
  bundled?: boolean
  files: Map<string, Uint8Array>
}
