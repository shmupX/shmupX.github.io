// The alien story: one entry per frame, drawn at the 2019 game's screen size
// (256x480, easierbycode/2019-es7 src/constants.js). scene.js plays each one.
//
// A frame is two pictures in static/alien-story/art/:
//   bg    the picture itself, with no words on it
//   text  a see-through layer of the same size holding the frame's words
// and, in that layer's pixels, where the words sit:
//   pop    [x, y, w, h] boxes that drop in whole (a title plate)
//   box    [x, y, w, h] the caption box; it appears, then its lines type on
//   lines  [x, y, characters] each caption line's first letter and length.
//          Letters are `cell` pixels apart (6 in the scene's pixel font), and
//          a line runs down to the next line, or to the bottom of the box.
//   ms     how long the frame holds once its lines have typed; 0 waits for a tap
//
// To add a frame: put frameNN_bg.png and frameNN_text.png in the art folder
// and copy the entry below with that frame's numbers.

export const W = 256;
export const H = 480;

export const FRAMES = [
  {
    // The Area 51 scientist, from Daniel's screenshot. The bottom third is
    // left empty as DJ Digi's stage.
    bg: "frame01_bg.png",
    text: "frame01_text.png",
    pop: [[14, 12, 228, 35]],
    box: [8, 234, 240, 47],
    lines: [
      [16, 240, 36], // I'M GOING TO TELL YOU WHAT THE ALIEN
      [16, 252, 34], // AGENDA IS, AND IT'S GOING TO SOUND
      [16, 265, 7], // VERY...
    ],
    cell: 6,
    ms: 0,
  },
];
