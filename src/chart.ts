export interface Note {
  time: number
  lane: number
  end?: number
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
  previewTime?: number
  notes: Note[]
  duration: number
}

export interface ChartSet {
  id: string
  source: string
  charts: Chart[]
  skipped: number
  files: Map<string, Uint8Array>
}
