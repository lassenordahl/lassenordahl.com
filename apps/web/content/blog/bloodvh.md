---
title: "bloodvh"
date: "2026-12-23"
icon: "droplet"
thumbnail: "/images/blog/bloodvh/link.png"
thumbnailInPost: false
previewVideo: "/images/blog/bloodvh/link.mp4"
---

I made [bloodvh](https://lassenordahl.github.io/bloodvh/), a mesh BVH library written in [Blood](https://blood-lang.org). **[Play with it in your browser](https://lassenordahl.github.io/bloodvh/)**, or get the code [on GitHub](https://github.com/lassenordahl/bloodvh).

<div class="photo-stack">
  <figure><a href="https://lassenordahl.github.io/bloodvh/"><video autoplay loop muted playsinline poster="/images/blog/bloodvh/scene-poster.webp" aria-label="A red artery that splits and beats, with blood cells around it. A ray sweeps through the scene and lights up the boxes it searches."><source src="/images/blog/bloodvh/scene.mp4" type="video/mp4" /></video></a></figure>
</div>

A bounding volume hierarchy (BVH) sorts a mesh into boxes inside boxes. If a ray misses a box, it can skip every triangle in it, so a query never looks at most of the mesh. That makes it quick to find what's under the mouse, whether two things touch, or the closest point on a surface.

The scene above is drawn by casting rays through bloodvh. The artery beats, so the boxes are refit to it on every frame. The brighter boxes are the ones the white ray has to search.

On a mesh of 500,000 triangles, it's 1.2 to 1.4 times as fast as [parry3d](https://parry.rs) and 2.5 to 5.4 times as fast as [three-mesh-bvh](https://github.com/gkjohnson/three-mesh-bvh) at building, refitting, raycasts and closest points. That's one mesh on one machine, and [the benchmark](https://github.com/lassenordahl/bloodvh#speed) is in the repo.
