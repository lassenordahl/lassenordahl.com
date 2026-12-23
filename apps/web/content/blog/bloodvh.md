---
title: "bloodvh"
date: "2026-12-23"
icon: "droplet"
thumbnail: "/images/blog/bloodvh/link.png"
thumbnailInPost: false
previewVideo: "/images/blog/bloodvh/link.mp4"
---

Fast raycasts, closest points and collision tests for triangle meshes, written in
[Blood](https://blood-lang.org).

Use it for mouse picking, collision, line of sight and measuring distances. It sorts your mesh into
a tree of boxes, so a query can skip almost every triangle. That's a bounding volume hierarchy, or
BVH.

[Docs](https://lassenordahl.github.io/bloodvh/docs/) · [GitHub](https://github.com/lassenordahl/bloodvh)

## Install

```sh
blood pkg add github:lassenordahl/bloodvh@v0.1.0
blood pkg add math
```

## Examples

<div class="blog-app bloodvh wide" data-app="bloodvh">

<figure><canvas data-arteries="2" data-cells="3" data-show="7" data-boxes="0" role="img" aria-label="The triangle under the pointer, and which way it faces"></canvas></figure>

<pre><code><span class="c">// What is under the mouse? Returns a spot just in front of it.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">pick</span>(
    bvh: bloodvh.Bvh,
    inverse: math.Mat4,
    mouse: math.Vec2,
) -&gt; Option&lt;math.Vec3&gt; {
    <span class="k">let</span> ray = bloodvh.<span class="f">screen_ray</span>(inverse, mouse.x, mouse.y)
    <span class="k">let</span> .Some(hit) = bvh.<span class="f">raycast</span>(ray) <span class="k">else</span> { <span class="k">return</span> .None }

    <span class="c">// Step back a little, so a marker isn't half buried.</span>
    <span class="k">let</span> back = ray.dir.<span class="f">normalize_or_zero</span>().<span class="f">scale</span>(-<span class="v">0.1</span>)
    .Some(ray.<span class="f">at</span>(hit.t).<span class="f">add</span>(back))
}
</code></pre>

<figure><canvas data-arteries="0" data-cells="1" data-show="5" data-boxes="0" role="img" aria-label="A line between two points that a red blood cell sometimes blocks"></canvas></figure>

<pre><code><span class="c">// Can these two points see each other?</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">can_see</span>(
    bvh: bloodvh.Bvh,
    <span class="k">from</span>: math.Vec3,
    to: math.Vec3,
) -&gt; bool {
    <span class="k">let</span> ray = math.Ray.<span class="f">new</span>(<span class="k">from</span>, to.<span class="f">sub</span>(<span class="k">from</span>))

    <span class="c">// `t` is 1 at the far point. Stop just short of it.</span>
    <span class="k">let</span> limits = bloodvh.RayOptions { max_t: <span class="v">0.999</span> }
    !bvh.<span class="f">occluded</span>(ray, limits)
}
</code></pre>

<figure><canvas data-arteries="1" data-cells="3" data-show="2" data-boxes="0" role="img" aria-label="A ball growing around a point until it touches an artery or a blood cell"></canvas></figure>

<pre><code><span class="c">// Move a blood cell, but not through the artery's wall.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">drift</span>(bvh: bloodvh.Bvh, <span class="k">mut</span> cell: Cell, seconds: f32) {
    cell.at = cell.at.<span class="f">add</span>(cell.speed.<span class="f">scale</span>(seconds))

    <span class="c">// Is any of the wall within the cell's radius?</span>
    <span class="k">let</span> touching = bvh.<span class="f">closest_point</span>(cell.at, cell.radius)
    <span class="k">let</span> .Some(near) = touching <span class="k">else</span> { <span class="k">return</span> }

    <span class="c">// Push it back until it only just touches.</span>
    <span class="k">let</span> out = cell.at.<span class="f">sub</span>(near.point).<span class="f">normalize_or_zero</span>()
    cell.at = near.point.<span class="f">add</span>(out.<span class="f">scale</span>(cell.radius))
}
</code></pre>

<figure><canvas data-arteries="2" data-cells="0" data-show="3" data-boxes="4" role="img" aria-label="Boxes following an artery as it beats"></canvas></figure>

<pre><code><span class="c">// Send a pulse along the artery, then catch the tree up.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">beat</span>(
    <span class="k">mut</span> bvh: bloodvh.Bvh,
    rest: [math.Vec3],
    indices: [u32],
    time: f32,
) <span class="k">fails</span> { bloodvh.Error } {
    <span class="k">let</span> moved = rest.<span class="f">to_vec</span>()
    <span class="k">for</span> vertex <span class="k">in</span> <span class="v">0</span>..rest.<span class="f">len</span>() {
        <span class="k">let</span> pulse = std.f32.<span class="f">sin</span>(rest[vertex].x - time * <span class="v">3.0</span>)
        moved[vertex].y *= <span class="v">1.0</span> + <span class="v">0.2</span> * pulse.<span class="f">max</span>(<span class="v">0.0</span>)
    }
    bvh.<span class="f">refit</span>(moved, indices)?
}
</code></pre>

</div>
