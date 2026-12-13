# Home page link preview film

`static/images/preview/home-arm.mp4` (and its first frame, `home-arm.jpg`) is what a link to the home page
shows in Messages and other apps (`og:video` / `og:image` in `src/index.html`).

It is a scripted run of the real arm-view controls, filmed frame by frame on a virtual clock so it is smooth:

    # serve a build of the site on :8099, then, where playwright-core and Edge are installed:
    W=1024 H=576 DPR=2 node armfilm.js frames armtimeline.js
    ffmpeg -framerate 30 -start_number 0 -i frames/f%04d.png -vf scale=1280:720:flags=lanczos \
      -c:v libx264 -pix_fmt yuv420p -crf 22 -preset veryslow -movflags +faststart -an home-arm.mp4
    ffmpeg -i frames/f0000.png -vf scale=1280:720:flags=lanczos -q:v 3 home-arm.jpg

`armtimeline.js` is the choreography (which keys are held and how fast the look-drag moves, by time).
Messages keeps a link's preview for a long time; rename the files when the film changes.
