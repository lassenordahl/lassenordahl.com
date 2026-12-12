---
title: "Asteroid Pareidolia"
date: "2026-12-11"
icon: "orbit"
thumbnail: "/images/blog/asteroid-pareidolia/thumbnail.avif"
thumbnailInPost: false
---

Draw a shape. This finds the asteroid, comet or small moon that looks most like it, and the angle to look at it from.

<div class="blog-app" data-app="asteroid-pareidolia"></div>

Pareidolia is seeing faces in clouds. Comet 67P is famous for looking like a rubber duck, Kleopatra like a dog bone, Arrokoth like a snowman. I wanted to run that backwards: start from the shape, and ask which rock it is.

## How it works

There are 124 bodies in here, each a real 3D shape model measured by a spacecraft, by radar, or from telescopes. Your drawing is compared with their outlines.

**Index.** Ahead of time, every body is rendered from 512 directions and each outline is stored as a tiny 24 by 24 bitmap, moved and scaled so its centre and size are always the same. When you finish a stroke, your drawing gets the same treatment and is compared against all 63,000 stored outlines at 72 rotations each. That is one pass on the GPU, and it gives every body a few rough starting poses.

**Refine.** A stored view is never exactly the right one, so each starting pose is nudged: small random changes to the rotation, size and position, keeping whichever gives the best overlap, over and over with smaller nudges. Every candidate is the body's true outline, rasterised from its triangles. The GPU draws a few thousand of them at a time into one big texture and counts the overlapping pixels. All 124 bodies get this, not just the favourites.

**Certainty.** The score is intersection over union: the area the drawing and the outline share, divided by the area either covers. The best score wins, but a high score alone means little, because a round blob matches every potato-shaped rock well. So the number shown is a different one: if the winner were just the luckiest of 124 similar rocks, how often would it be this far ahead of the rest? It is an outlier test on the scores, corrected for having picked the best of 124. When several bodies fit about as well, or a plain ellipse fits your drawing just as well, it says so.

The match is orthographic: no perspective, as if seen from very far away. Switch to perspective to see the outline stop lining up, and watch it converge as the camera pulls back.

## Things it finds

Try the buttons under the picture.

- **Mickey** lands on 30 Urania, a 125 km main-belt asteroid, at about 85% overlap and 99.98% certainty. The next best body is five points behind. Its shape comes from telescope images, not a spacecraft.
- **The bone** is Kleopatra, the "dog bone asteroid", and nothing else is close.
- **The snowman** is a close call between Itokawa, Arrokoth and Hartley 2. They are all two lumps joined by a neck, and the certainty drops to say so.
- **The duck** is a near miss. Comet 67P, the famous rubber duck, comes fourth, behind Itokawa, Eros and Ida. Click it in the list to see the duck anyway.

Random blobs come out certain about as often as they should: 3 of 60 scored above 95%.

## Limits

Some shapes are better known than others. The spacecraft models are good to a few metres. The radar and telescope models are smooth and miss small features, and a few bodies were only ever seen from one side. Each result says which kind it is.

A search takes about half a second on a desktop GPU. Without WebGPU it runs on the CPU with a smaller budget, which takes a few seconds and is a little less exact.

## Data

All shapes are public shape models. Each result links to its source.

- **NASA Planetary Data System, Small Bodies Node**: the [shape model collection](https://sbn.psi.edu/pds/shape-models/), including radar models by Hudson, Ostro and others (Neese, ed.) and the JPL radar set compiled by Lawrence et al.; limb models by Thomas et al. and by Stooke; Gaskell's models of Eros, Itokawa, Phobos and Phoebe; and the Saturn small moon models from Cassini (NASA/JPL-Caltech/SSI).
- **ESA Rosetta**: comet 67P/Churyumov–Gerasimenko, and asteroids Lutetia and Šteins. ESA/Rosetta/MPS for OSIRIS Team MPS/UPD/LAM/IAA/SSO/INTA/UPM/DASP/IDA; 67P is the SHAP2 model by Preusker et al. (2015).
- **JAXA**: Ryugu from Hayabusa2 (JAXA, University of Tokyo, Kochi University, Rikkyo University, Nagoya University, Chiba Institute of Technology, Meiji University, University of Aizu, AIST) and Itokawa from Hayabusa.
- **NASA missions**: Bennu (OSIRIS-REx, NASA/Goddard/University of Arizona), Didymos and Dimorphos (DART, NASA/JHUAPL), Arrokoth (New Horizons, NASA/JHUAPL/SwRI), Eros and Mathilde (NEAR Shoemaker), Wild 2 (Stardust), Tempel 1 and Hartley 2 (Deep Impact, EPOXI and Stardust-NExT, NASA/JPL-Caltech/UMD), Ida and Gaspra (Galileo), and moons seen by Voyager, Viking and Galileo.
- **DAMIT**: 66 asteroid models built from adaptive optics, occultations and lightcurves. [Database of Asteroid Models from Inversion Techniques](https://damit.cuni.cz/), Ďurech et al. (2010), CC BY 4.0.

The meshes here are simplified copies of those models.
