export interface Note {
  time: number
  lane: number
  index?: number
  end?: number
  sounds?: number
  sampleSet?: number
  additionSet?: number
  volume?: number
  sampleFile?: string
  kind?: 'mine' | 'roll' | 'lift' | 'fake'
  row?: number
  endRow?: number
}

export interface TimingPiece {
  row: number
  arrive: number
  time: number
  after: number
  bps: number
  warping: boolean
}

export interface SamplePoint {
  time: number
  set: number
  index: number
  volume: number
}

export interface ScrollPoint {
  time: number
  beatLength: number
  velocity: number
  origin: number
  kiai: boolean
  meter?: number
  omit?: boolean
}

export interface Chart {
  format: 'osu' | 'sm'
  title: string
  artist: string
  creator: string
  version: string
  keys: number
  audioFile: string
  backgroundFile?: string
  videoFile?: string
  videoOffset?: number
  breaks?: { start: number; end: number }[]
  previewTime?: number
  od: number
  hp: number
  scroll: ScrollPoint[]
  notes: Note[]
  duration: number
  stars?: number
  samples?: SamplePoint[]
  sampleSet?: number
  hash?: string
  level?: number
  timing?: TimingPiece[]
}

export interface ChartSet {
  id: string
  source: string
  charts: Chart[]
  skipped: number
  stored?: number
  mark?: string
  bundled?: boolean
  folder?: string
  origin?: string
  files: Map<string, Uint8Array>
}
