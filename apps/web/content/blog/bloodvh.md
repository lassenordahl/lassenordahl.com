---
title: "Geometry libraries for Blood"
date: "2026-12-23"
description: "Three open source geometry libraries for Blood: bloodvh for raycasts and collision tests, blood-earcut for polygon triangulation, and blood-meshoptimizer for mesh simplification."
icon: "droplet"
thumbnail: "/images/blog/bloodvh/link.png"
thumbnailInPost: false
previewVideo: "/images/blog/bloodvh/link.mp4"
---

Before Christmas I made a few libraries to play with [Blood](https://blood-lang.org/), mostly ones that I use at work for ThreeJS stuff. It was pretty helpful to take a closer look at some of the simpler "import { }" libraries I generally don't spend much time thinking about. Interested to see how the actual benchmark comparisons play out, and I need to take a closer look at some of the WASM capabilities.

- [bloodvh](https://lassenordahl.github.io/bloodvh/): raycasts, closest points and collision tests on triangle meshes
- [blood-earcut](https://lassenordahl.github.io/blood-earcut/): polygon triangulation, with holes
- [blood-meshoptimizer](https://lassenordahl.github.io/blood-meshoptimizer/): mesh simplification, levels of detail and vertex cache optimization

## bloodvh

Fast raycasts, closest points and collision tests for triangle meshes.

Use it for mouse picking, collision, line of sight and measuring distances. It sorts your mesh into
a tree of boxes, so a query can skip almost every triangle. That's a bounding volume hierarchy, or
BVH.

[Docs](https://lassenordahl.github.io/bloodvh/docs/) · [GitHub](https://github.com/lassenordahl/bloodvh)

```sh
blood pkg add github:lassenordahl/bloodvh@v0.1.0
blood pkg add math
```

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

## blood-earcut

Cuts polygons into triangles, holes included.

Use it for maps, floor plans, walls and buildings. It's a port of
[earcut](https://github.com/mapbox/earcut), the polygon triangulation library by Mapbox.

[Docs](https://lassenordahl.github.io/blood-earcut/docs/) · [GitHub](https://github.com/lassenordahl/blood-earcut)

```sh
blood pkg add github:lassenordahl/blood-earcut@v0.2.0 --name=blood_earcut
blood pkg add math
```

<div class="blog-app bloodvh blood-earcut wide" data-app="blood-earcut">

<figure><canvas data-kind="city" data-views="Diagonal,Top down" tabindex="0" role="img" aria-label="The buildings of Lower Manhattan in 3D, with the one under the pointer outlined. Drag or use the arrow keys to turn it."></canvas></figure>

<div>

Lower Manhattan. Every footprint is pulled up to its real height, courtyards included. bloodvh finds the building under the pointer.

<p class="stats" data-of="city"></p>

</div>

<pre><code><span class="c">// Footprints pulled up into buildings, ready for bloodvh's rays.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">city</span>(
    footprints: [Vec&lt;math.Vec3&gt;],
    heights: [f32],
) -&gt; bloodvh.Bvh <span class="k">fails</span> { blood_earcut.Error, bloodvh.Error } {
    <span class="k">let</span> positions: Vec&lt;math.Vec3&gt; = []
    <span class="k">let</span> indices: Vec&lt;u32&gt; = []
    <span class="k">for</span> i <span class="k">in</span> <span class="v">0</span>..footprints.<span class="f">len</span>() {
        <span class="k">let</span> up = math.Vec3.<span class="f">new</span>(<span class="v">0.0</span>, <span class="v">0.0</span>, heights[i])
        <span class="k">let</span> building = blood_earcut.<span class="f">extrude</span>(footprints[i], [], up)?
        <span class="k">let</span> start = positions.<span class="f">len</span>().<span class="f">to_u32</span>()
        <span class="k">for</span> corner <span class="k">in</span> building.indices { indices.<span class="f">push</span>(start + corner) }
        <span class="k">for</span> p <span class="k">in</span> building.positions { positions.<span class="f">push</span>(p) }
    }
    bloodvh.Bvh.<span class="f">build</span>(positions, indices)?
}
</code></pre>

<figure><canvas data-kind="world" data-views="World,Scandinavia,Greece,Indonesia" tabindex="0" role="img" aria-label="A map of every country, cut into triangles. Drag or use the arrow keys to move it."></canvas></figure>

<div>

Every country. Borders and islands go in as GeoJSON has them.

<p class="stats" data-of="world"></p>

</div>

<pre><code><span class="c">// Many polygons as one mesh. Each is an outline, then its holes.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">map</span>(
    polygons: [Vec&lt;Vec&lt;math.Vec2&gt;&gt;],
) -&gt; (Vec&lt;math.Vec2&gt;, Vec&lt;u32&gt;) <span class="k">fails</span> { blood_earcut.Error } {
    <span class="k">let</span> points: Vec&lt;math.Vec2&gt; = []
    <span class="k">let</span> triangles: Vec&lt;u32&gt; = []
    <span class="k">for</span> rings <span class="k">in</span> polygons {
        <span class="k">let</span> flat = blood_earcut.<span class="f">flatten</span>(rings)
        <span class="k">let</span> cut = blood_earcut.<span class="f">triangulate</span>(flat.points, flat.holes)?

        <span class="c">// Each number in `cut` is the number of a point.</span>
        <span class="k">let</span> start = points.<span class="f">len</span>().<span class="f">to_u32</span>()
        <span class="k">for</span> corner <span class="k">in</span> cut { triangles.<span class="f">push</span>(start + corner) }
        <span class="k">for</span> p <span class="k">in</span> flat.points { points.<span class="f">push</span>(p) }
    }
    (points, triangles)
}
</code></pre>

<figure><canvas data-kind="network" role="img" aria-label="Red arteries that branch and pulse. Their triangles show as each pulse goes by, and around the pointer."></canvas></figure>

<div>

Arteries. They pulse, so the whole network is cut again for every frame.

<p class="stats" data-of="network"></p>

</div>

<pre><code><span class="c">// Arteries and the gaps between them, cut again for every frame.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">frame</span>(
    <span class="k">mut</span> cutter: blood_earcut.Cutter,
    wall: [math.Vec2],
    gaps: [Vec&lt;math.Vec2&gt;],
) -&gt; Vec&lt;u32&gt; <span class="k">fails</span> { blood_earcut.Error } {
    <span class="k">let</span> points = wall.<span class="f">to_vec</span>()
    <span class="k">let</span> holes: Vec&lt;u32&gt; = []
    <span class="k">for</span> gap <span class="k">in</span> gaps {
        holes.<span class="f">push</span>(points.<span class="f">len</span>().<span class="f">to_u32</span>())
        <span class="k">for</span> p <span class="k">in</span> gap { points.<span class="f">push</span>(p) }
    }

    <span class="c">// `refine` avoids thin triangles.</span>
    <span class="k">let</span> options = blood_earcut.Options { refine: <span class="v">true</span> }
    cutter.<span class="f">triangulate</span>(points, holes, options)?.<span class="f">to_vec</span>()
}
</code></pre>

</div>

Buildings from [NYC Open Data](https://data.cityofnewyork.us/d/5zhs-2jue), borders from
[Natural Earth](https://www.naturalearthdata.com).

## blood-meshoptimizer

Makes triangle meshes smaller, and faster to draw.

Use it for levels of detail, 3D scans and collision meshes. It removes the triangles that change the
shape the least, and can put the rest in a better order for the GPU. It's a port of the simplifier
and the vertex cache, overdraw and vertex fetch optimizers from
[meshoptimizer](https://github.com/zeux/meshoptimizer) by Arseny Kapoulkine.

[Docs](https://lassenordahl.github.io/blood-meshoptimizer/docs/) · [GitHub](https://github.com/lassenordahl/blood-meshoptimizer)

```sh
blood pkg add github:lassenordahl/blood-meshoptimizer@v0.1.0 --name=blood_meshoptimizer
blood pkg add math
```

<div class="blog-app bloodvh blood-meshoptimizer wide" data-app="blood-meshoptimizer">

<figure><canvas data-kind="heart" tabindex="0" role="img" aria-label="A human heart with its arteries and veins, made of triangles. Drag or use the arrow keys to turn it."></canvas><div class="heart-slider"><label for="heart-triangles"><b>18,000</b> of 199,994 triangles</label><input id="heart-triangles" type="range" min="0" max="1000" value="400"></div></figure>

<div>

A human heart, with its coronary arteries and veins. It's simplified again each time the slider moves.

<p class="stats" data-of="heart"></p>

</div>

<pre><code><span class="c">// At most `triangles` triangles, between the same points.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">slide</span>(
    <span class="k">mut</span> simplifier: blood_meshoptimizer.Simplifier,
    points: [math.Vec3],
    indices: [u32],
    triangles: u64,
) -&gt; Vec&lt;u32&gt; <span class="k">fails</span> { blood_meshoptimizer.Error } {
    <span class="c">// A simplifier reuses its memory between calls.</span>
    simplifier.<span class="f">simplify</span>(points, indices, triangles)?.<span class="f">to_vec</span>()
}
</code></pre>

<figure><canvas data-kind="levels" tabindex="0" role="img" aria-label="The heart five times, from 24,000 triangles to 1,500. Drag or use the arrow keys to turn them."></canvas></figure>

<div>

Levels of detail, from one call to `lods`. Each has half the triangles of the one before.

<p class="stats" data-of="levels"></p>

</div>

<pre><code><span class="c">// The level from `lods` to draw: the last one that is less than one pixel off.</span>
<span class="c">// `pixels` is the longest side of the mesh on the screen.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">pick</span>(levels: [blood_meshoptimizer.Simplified], pixels: f32) -&gt; u64 {
    <span class="k">let</span> best: u64 = <span class="v">0</span>
    <span class="k">for</span> i <span class="k">in</span> <span class="v">0</span>..levels.<span class="f">len</span>() {
        <span class="k">if</span> levels[i].error * pixels &lt; <span class="v">1.0</span> { best = i }
    }
    best
}
</code></pre>

</div>

## All three together

blood-earcut turns an outline into a solid column, blood-meshoptimizer simplifies it, and bloodvh gets
it ready for raycasts.

<div class="blog-app bloodvh blood-together wide">

<pre><code><span class="c">// A column around `outline`, simplified for raycasts.</span>
<span class="k">pub</span> <span class="k">fn</span> <span class="f">column</span>(
    outline: [math.Vec2],
    height: f32,
) -&gt; bloodvh.Bvh <span class="k">fails</span> { blood_earcut.Error, blood_meshoptimizer.Error, bloodvh.Error } {
    <span class="k">let</span> base = [math.Vec3.<span class="f">new</span>(p.x, p.y, <span class="v">0.0</span>) <span class="k">for</span> p <span class="k">in</span> outline]
    <span class="k">let</span> up = math.Vec3.<span class="f">new</span>(<span class="v">0.0</span>, <span class="v">0.0</span>, height)
    <span class="k">let</span> solid = blood_earcut.<span class="f">extrude</span>(base, [], up)?

    <span class="c">// It stops at an estimated error of 1% of the column's size.</span>
    <span class="k">let</span> options = blood_meshoptimizer.Options { max_error: <span class="v">0.01</span> }
    <span class="k">let</span> small = blood_meshoptimizer.<span class="f">simplify</span>(solid.positions, solid.indices, <span class="v">0</span>, options)?
    bloodvh.Bvh.<span class="f">build</span>(solid.positions, small.indices)?
}
</code></pre>

</div>

Heart from [BodyParts3D](https://dbarchive.biosciencedbc.jp/en/bodyparts3d/lic.html), © The Database
Center for Life Science licensed under
[CC Attribution 4.0 International](https://creativecommons.org/licenses/by/4.0/). Its parts are joined
into one mesh and simplified.
