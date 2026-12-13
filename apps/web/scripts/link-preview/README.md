# Home page link preview film

`static/images/preview/home-loop.mp4` (and its first frame, `home-loop.jpg`) is what a link to the home page
shows in Messages and other apps (`og:video` / `og:image` in `src/index.html`).

It is the real arm view, flown along a path instead of by the keys (`armView.fly` in `src/arm/site-view.js`):

- `armpath.js` is the choreography: where the camera is and what it looks at, as sines of the lap. It always looks
  at the centre of the hero picture, and a lap ends exactly where it began.
- `armfilm.js` films one lap frame by frame on a virtual clock, so it is smooth whatever the machine does. It
  prints how far the picture's centre strayed from the centre of the screen (0.6 px at most, last time).
- The film is a lap of 360 frames plus 15 more. `loop-filter.txt` cross-fades those 15 into the start, which hides
  the little that does not repeat (the hero's colour drift), so the loop has no seam.

To make it again: serve a build of the site on :8099, then, where playwright-core, Edge and ffmpeg are installed:

    node armfilm.js frames
    cd frames
    ffmpeg -framerate 30 -start_number 15 -i f%04d.png -framerate 30 -start_number 360 -i f%04d.png \
      -framerate 30 -start_number 0 -i f%04d.png -/filter_complex ../loop-filter.txt -map "[v]" \
      -c:v libx264 -crf 22 -preset veryslow -movflags +faststart -an home-loop.mp4
    ffmpeg -i home-loop.mp4 -frames:v 1 -q:v 3 home-loop.jpg

Messages keeps a link's preview for a long time; rename the files when the film changes.
