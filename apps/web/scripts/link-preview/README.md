# Home page link preview film

`static/images/preview/home-above.mp4` (and its first frame, `home-above.jpg`) is what a link to the home page
shows in Messages and other apps (`og:video` / `og:image` in `src/index.html`).

It is the real arm view, flown along a path instead of by the keys (`armView.fly` in `src/arm/site-view.js`):

- `armpath.js` is the choreography: one drone shot with the page as the ground, two loops to a lap. The low one
  comes in from the left and tracks low and close across the hero picture (the picture filling the frame up to a
  horizon near the top). The top one climbs at the right and comes back round from above, looking down on the
  picture and the words under it. No keys: every part of the move is a sine of the lap, so it has no corners.
  (The top loop stays a little down the page on purpose: further up, the arm's wrist passes through straight and
  two of its joints spin against each other.)
- `armfilm.js` eases the arm onto the path, flies one lap unfilmed, then films a lap frame by frame on a virtual
  clock, so it is smooth whatever the machine does. It prints how far the head strayed from the path (under 0.1 mm at
  most, last time; much more means the path left the arm's reach or outran its joints).
- The film is a lap of 360 frames plus 15 more. `loop-filter.txt` cross-fades those 15 into the start, which hides
  the little that does not repeat (the hero's colour drift), so the loop has no seam. Its frame numbers go with
  the lap length (`seconds` in `armpath.js`).

To make it again: serve a build of the site on :8099, then, where playwright-core, Edge and ffmpeg are installed:

    node armfilm.js frames
    cd frames
    ffmpeg -framerate 30 -start_number 15 -i f%04d.png -framerate 30 -start_number 360 -i f%04d.png \
      -framerate 30 -start_number 0 -i f%04d.png -/filter_complex ../loop-filter.txt -map "[v]" \
      -c:v libx264 -crf 22 -preset veryslow -movflags +faststart -an home-above.mp4
    ffmpeg -i home-above.mp4 -frames:v 1 -q:v 3 home-above.jpg

Messages keeps a link's preview for a long time; rename the files when the film changes.
