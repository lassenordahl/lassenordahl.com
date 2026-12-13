# Home page link preview film

`static/images/preview/home-bloom.mp4` (and its first frame, `home-bloom.jpg`) is what a link to the home page
shows in Messages and other apps (`og:video` / `og:image` in `src/index.html`).

It is the real arm view, flown along a path instead of by the keys (`armView.fly` in `src/arm/site-view.js`):

- `armpath.js` is the choreography: keys (where the camera is, what it aims at) with a smooth curve through
  them. A slow glide close across the hero picture (about half the film), a swing out to a wide shot, a swoop across to the other side,
  and a swing back in to where it began. Its comments say how far the arm can reach.
- `armfilm.js` eases the arm onto the path, flies one lap unfilmed, then films a lap frame by frame on a virtual
  clock, so it is smooth whatever the machine does. It prints how far the head strayed from the path (0.9 mm at
  most, last time; much more means the path left the arm's reach or outran its joints).
- The film is a lap of 360 frames plus 15 more. `loop-filter.txt` cross-fades those 15 into the start, which hides
  the little that does not repeat (the hero's colour drift), so the loop has no seam. Its frame numbers go with
  the lap length (`seconds` in `armpath.js`).

To make it again: serve a build of the site on :8099, then, where playwright-core, Edge and ffmpeg are installed:

    node armfilm.js frames
    cd frames
    ffmpeg -framerate 30 -start_number 15 -i f%04d.png -framerate 30 -start_number 360 -i f%04d.png \
      -framerate 30 -start_number 0 -i f%04d.png -/filter_complex ../loop-filter.txt -map "[v]" \
      -c:v libx264 -crf 22 -preset veryslow -movflags +faststart -an home-bloom.mp4
    ffmpeg -i home-bloom.mp4 -frames:v 1 -q:v 3 home-bloom.jpg

Messages keeps a link's preview for a long time; rename the files when the film changes.
