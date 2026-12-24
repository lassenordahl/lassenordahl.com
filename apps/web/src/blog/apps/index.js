// Interactive pieces a post can embed with <div class="blog-app" data-app="name"></div>. Unlike the
// blog-canvas sketches these own their whole element (their own DOM, cameras and controls). Each one is
// fetched only when a post that uses it is opened.

const APPS = {
  "asteroid-pareidolia": () => import(/* webpackChunkName: "asteroid-pareidolia" */ "./asteroid-pareidolia/index.js"),
  "blood-earcut": () => import(/* webpackChunkName: "blood-earcut" */ "./blood-earcut/index.js"),
  "blood-meshoptimizer": () => import(/* webpackChunkName: "blood-meshoptimizer" */ "./blood-meshoptimizer/index.js"),
  bloodvh: () => import(/* webpackChunkName: "bloodvh" */ "./bloodvh/index.js"),
};

let mounted = [];

export async function mountBlogApps(container, stillWanted = () => true) {
  for (const el of container.querySelectorAll(".blog-app")) {
    const load = APPS[el.dataset.app];
    if (!load || el.dataset.mounted) continue;
    el.dataset.mounted = "1";
    try {
      const { mount } = await load();
      if (!stillWanted() || !el.isConnected) return;
      mounted.push(mount(el));
    } catch (err) {
      console.warn(`blog app ${el.dataset.app} failed to load:`, err);
      delete el.dataset.mounted;
    }
  }
}

export function unmountBlogApps() {
  for (const unmount of mounted) {
    try {
      unmount();
    } catch (err) {
      console.warn("blog app teardown failed:", err);
    }
  }
  mounted = [];
}
