# saw-synth-demos

Sound, films and pictures for one Clay and Kelsy Instruments product page on clayandkelsy.com, served by GitHub Pages
so the films can stream with byte ranges and the sound loads with CORS. Nothing here is a page of its own.

- `audio/`: recordings of the synth. `knob-<n>` is one chord progression recorded at twelve settings of its big knob,
  the named files are nine preset takes, `keys/<preset>/<note>.mp3` are single notes. Each take is in M4A and FLAC.
- `films/`: 12-second loops of the real plugin, 1760 and 1080 wide in AV1, HEVC and H.264, a poster and a phone still.
- `pics/`: a still of the plugin and the page's glass stills.

Made by the plugin's own chat (`tools/build_block.py --coming-soon` in its website folder, which writes this folder).
