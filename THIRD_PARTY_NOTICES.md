# Third-party notices

## osu! (ppy/osu)

The osu!mania judgement, scoring, scroll and star rating rules in `src/rules/osu.ts`, `src/rules/osu-stars.ts` and `src/play/scroll.ts` are reimplemented from the osu! source code, which is released under the MIT Licence.

The handling of legacy osu!mania skins (`skin.ini` defaults and lookups, element placement and animation timing) in `src/skin.ts` and `src/play/play.ts` is reimplemented from the same source. No skin images or sounds from osu! are included.

```
Copyright (c) 2025 ppy Pty Ltd <contact@ppy.sh>.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in
all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN
THE SOFTWARE.
```

## Bundled music

### Null Function

- Author: congusbongus
- Source: https://opengameart.org/content/null-function
- Licence: Creative Commons Attribution 4.0 International (https://creativecommons.org/licenses/by/4.0/)
- Changes: converted from Ogg Vorbis to MP3. Files: `public/songs/null-function/audio.mp3`.

The chart in `public/songs/null-function/chart.osu` and the jacket image `jacket.png` (drawn from the track's loudness over time) were made for Dropchart.

## Fonts

- Inter — Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter). SIL Open Font License 1.1.
- JetBrains Mono — Copyright 2020 The JetBrains Mono Project Authors (https://github.com/JetBrains/JetBrainsMono). SIL Open Font License 1.1.

Both are bundled unmodified through the `@fontsource-variable` npm packages. Licence text: https://openfontlicense.org
