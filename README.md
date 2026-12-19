# Orbiculus

Play rhythm game charts in your browser. Drop a chart file you already have onto the page and play it. Nothing to install, no account, and the file never leaves your device.

**[orbiculus.com](https://orbiculus.com)**

![Title screen, song select and the start of a play](docs/media/flow.avif)

## What it plays

| Charts from | Files | Supported |
| --- | --- | --- |
| osu!mania | `.osz`, `.osu` | 1K to 10K |
| StepMania | `.sm`, `.ssc` (song folder, pack folder or zip) | dance-single (4K), double (8K), solo (6K), threepanel (3K) |
| BMS | `.bms`, `.bme`, `.bml` (song folder or zip) | 5 and 7 keys with scratch, single play |

osu!mania skins (`.osk`) can be dropped in the same way.

Each chart is played by the rules of the game it was made for, not by one shared ruleset:

- **osu!mania** follows osu!lazer: judgement windows, long notes, score, accuracy, rank, health and failing, pause rules, bar lines, star rating, and the field width of the default skin.
- **StepMania** follows StepMania 5.1 with its default settings and theme: timing windows, jumps, holds, rolls, mines, lifts, percent score, grades and life. BPM changes, stops, delays, warps and per-chart timing in `.ssc` are read.
- **BMS** follows the default settings of beatoraja: judge windows scaled by `#RANK`, long notes, mines, EX score, the groove gauge, keysounds and BGA.

![Playing the bundled song](docs/media/play.avif)

## Your files stay on your device

There is no server behind the page. Files are unpacked and parsed in the browser and kept, byte for byte, in the browser's own storage (IndexedDB), so the library is still there on the next visit. Nothing is uploaded, and there are no accounts and no sharing.

Orbiculus does not host charts or songs from other games, and it has no download links, mirrors or online search. It plays what you bring. One song is bundled so the page is not empty on a first visit.

## Features

- **Library.** Drop several files or folders at once. Search by title, artist, charter or file name, and filter by game. Songs are listed from a small cache, and a file is only read when its song is picked.
- **Song select.** Jacket, note and hold counts, length, BPM, star rating, and a preview that starts at the chart's preview point. The arc on the left pulses with the beat of the preview.
- **Records.** Every finished play is saved: score, accuracy, max combo, rank and judgement counts. Records are tied to a hash of the chart, so they survive removing a file and adding it again.
- **Hit timing.** The result screen shows the timing distribution, average hit error and unstable rate, and can calibrate a per-song offset from the last play. Settings suggests a global offset from the plays of the session.
- **Skins.** osu!mania legacy skins: notes, long notes, keys, stage images, lighting, judgement images, combo digits, hit sounds and the cursor. Skins are stored on your device like charts.
- **Background video and BGA.** Chart videos play beside the field, and BMS BGA (base, layer and miss images) in its own frame.
- **Settings.** Volume, scroll speed, judgement line height, audio offset, hit sounds, background video, and key bindings per key count.
- **Backup.** Export the library, records, skins and settings to a single file, and restore it on another browser.
- **Installable.** Works as a PWA and opens offline after the first visit.

| Song select | Results |
| --- | --- |
| ![Song select](docs/media/select.avif) | ![Result screen with the timing distribution](docs/media/result.avif) |

## Controls

| Where | Keys |
| --- | --- |
| Title | Click, `Enter` or `Space` to start |
| Song select | `Up` / `Down` or the wheel for songs, `Left` / `Right` for difficulties, `Enter` to play, type to search, `Esc` to clear the search or go back |
| Play | `Esc` to pause (Continue, Retry, Quit) |
| Results | `Enter` to go back, `+` / `-` to adjust the song's offset |

Default bindings for the common key counts. All of them can be changed in Settings:

| Keys | Layout |
| --- | --- |
| 4K | `D` `F` `J` `K` |
| 5K | `D` `F` `Space` `J` `K` |
| 6K | `S` `D` `F` `J` `K` `L` |
| 7K | `S` `D` `F` `Space` `J` `K` `L` |
| 8K | `A` `S` `D` `F` `J` `K` `L` `;` |
| BMS 7K | `S` `D` `F` `Space` `J` `K` `L`, scratch on left `Shift` or `A` |
| BMS 5K | `D` `F` `Space` `J` `K`, scratch on left `Shift` or `A` |

## Limits

- Desktop only. Touch devices get a notice instead of the game.
- Videos play only in codecs the browser can decode, such as H.264. Xvid, DivX, VP6, WMV and MPEG-1 do not play.
- Archives must be zip (`.osz` is one). rar and 7z are not unpacked.
- StepMania: pump, kb7, couple and routine charts are skipped. Notes are drawn as bars falling down, not arrows scrolling up.
- BMS: no double play, `.pms` or bmson. The gauge is fixed to beatoraja's default.
- osu!mania star ratings have been checked against official values. StepMania and BMS have so far been checked only with hand-made test charts.

## Development

```
npm install
npm run dev      # dev server
npm run build    # type check and build into dist/
```

Vite and TypeScript with no framework. The play field is drawn on a 2D canvas and timed by the Web Audio clock. Archives are unpacked with fflate, and the library lives in IndexedDB.

On the dev server, `?demo` adds placeholder songs with a click track, and `?auto` plays charts automatically.

```
index.html
src/main.ts        drop and file picker, title screen
src/select.ts      song select
src/play/          play screen, scrolling, keysounds, BGA, video
src/rules/         one ruleset per game, behind a shared interface
src/formats/       chart parsers (.osu, .sm/.ssc, .bms)
src/import.ts      files to chart sets
src/library.ts     stored files (IndexedDB)
src/skin.ts        osu!mania skin parsing
src/result.ts      result screen
src/timing.ts      hit error statistics and offset calibration
```

Pushing to `main` builds the site and deploys it to GitHub Pages.

## Credits

- The osu!mania rules are reimplemented from [osu!](https://github.com/ppy/osu) (MIT), and the StepMania rules from [StepMania](https://github.com/stepmania/stepmania) 5.1. The BMS rules match the numbers and behaviour of beatoraja without taking its code.
- Bundled song: [Null Function](https://opengameart.org/content/null-function) by congusbongus, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Its chart and jacket were made for this project.
- Fonts: Inter and JetBrains Mono (OFL 1.1).
- No skins, sounds, fonts or other assets from any of these games are included.

Full notices are in [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md). A licence for this repository has not been chosen yet.

Orbiculus is not affiliated with or endorsed by any of the games whose chart formats it reads.
