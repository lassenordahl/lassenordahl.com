import { getSortedPosts, getPostBySlug, loadPostContent } from "./posts.js";
import { formatDate, postDetailHtml } from "./post-template.js";
import { getScroll, setScroll } from "../scroll.js";
import { mountBlogApps, unmountBlogApps } from "./apps/index.js";
import { addTitleLinks, dropTitleLinks } from "./title-links.js";

// Store scroll position before navigating to a post
let savedScrollPosition = 0;

// The markdown parser and the live sketches are only needed by some pages, so
// each is fetched the first time something asks for it.
let markedLoad = null;
const loadMarked = () => (markedLoad ??= import(/* webpackChunkName: "marked" */ "marked"));
let canvases = null;
const loadCanvases = async () => (canvases ??= await import(/* webpackChunkName: "sketches" */ "./canvases.js"));
const unmountBlogCanvases = () => canvases?.unmountBlogCanvases();

// Start fetching what a post needs before it is asked for (on hover).
function warmPost(slug) {
  loadMarked();
  loadPostContent(slug);
}

// Posts are written with autoplaying clips. Left alone, every clip on the page
// downloads and plays at once; instead each one loads when it comes near the
// screen and plays only while it is on it.
export function deferVideos(html) {
  return html
    .replace(/<video\b[^>]*\sautoplay\b[^>]*>/g, (tag) =>
      tag
        .replace(/\sautoplay\b(="[^"]*")?/, " data-autoplay")
        .replace(/\spreload="[^"]*"/, "")
        .replace(/>$/, ' preload="none">')
    )
    // Pictures further down the post wait until they are scrolled near.
    .replace(/<img\b(?![^>]*\sloading=)/g, '<img loading="lazy" decoding="async" data-fade');
}

let videoWatch = null;
function watchVideos(container) {
  videoWatch?.disconnect();
  videoWatch = null;
  const videos = container.querySelectorAll("video[data-autoplay]");
  if (!videos.length) return;
  videoWatch = new IntersectionObserver(
    (entries) => {
      for (const { target, isIntersecting } of entries) {
        if (isIntersecting) target.play().catch(() => {});
        else target.pause();
      }
    },
    { rootMargin: "200px" }
  );
  videos.forEach((video) => videoWatch.observe(video));
}

// Everything a post's content needs once it is in the page.
async function activatePost(container, slug) {
  const content = container.querySelector(".post-content");
  if (!content) return;
  watchVideos(content);
  if (getPostBySlug(slug)?.titleLinks) addTitleLinks(content);
  // One post sets a wordmark in Poppins; the font is fetched only for it.
  if (content.querySelector(".palette-logo-word") && !document.getElementById("poppins-font")) {
    const link = document.createElement("link");
    link.id = "poppins-font";
    link.rel = "stylesheet";
    link.href = "https://fonts.googleapis.com/css2?family=Poppins:wght@500&display=swap";
    document.head.append(link);
  }
  // Interactive pieces (each fetches its own code); not awaited, the rest of the post does not wait on them.
  if (content.querySelector(".blog-app")) {
    mountBlogApps(content, () => currentSlug() === slug && content.isConnected);
  }
  if (content.querySelector(".blog-canvas")) {
    const { mountBlogCanvases } = await loadCanvases();
    // The reader may have moved on while the sketches were loading.
    if (currentSlug() !== slug || !content.isConnected) return;
    mountBlogCanvases(content);
    if (window.lucide) window.lucide.createIcons({ icons: window.lucide.icons });
  }
}

const currentSlug = () =>
  window.location.pathname.startsWith("/post/")
    ? window.location.pathname.replace("/post/", "").replace(/\/+$/, "")
    : null;


// Extract domain from URL
function getDomain(url) {
  try {
    const urlObj = new URL(url);
    return urlObj.hostname.replace('www.', '');
  } catch {
    return '';
  }
}


// Render the blog feed (list of posts)
// The feed's thumbnails sit below the first screen, but the browser starts
// lazy pictures well before they scroll near. On a slow line that takes
// bandwidth from the font and the hero photo, so the feed's pictures wait
// (src parked in data-src) until initBlog's `thumbnailsAfter` settles.
let thumbnailsReleased = false;
function releaseThumbnails() {
  thumbnailsReleased = true;
  document.querySelectorAll("#posts-container img[data-src]").forEach((img) => {
    img.src = img.dataset.src;
    img.removeAttribute("data-src");
  });
}

function renderFeed() {
  const posts = getSortedPosts();
  const container = document.getElementById("posts-container");

  if (!container) return;

  container.innerHTML = posts.map(post => {
    if (post.thumbnail) {
      return `
        <a href="/post/${post.slug}/" class="post-card post-card--thumbnail" data-slug="${post.slug}">
          <div class="post-thumbnail-container">
            <img ${thumbnailsReleased ? "src" : "data-src"}="${post.thumbnailSmall || post.thumbnail}" alt="${post.title}" class="post-thumbnail" data-fade loading="lazy" decoding="async" fetchpriority="low" />
          </div>
          <div class="post-info">
            <h3 class="post-title">${post.title}</h3>
            <span class="post-date">${formatDate(post.date)}</span>
            ${post.originalUrl ? `<span class="post-external-badge">External${post.isOwnProject ? '' : ` - ${getDomain(post.originalUrl)}`}</span>` : ""}
          </div>
        </a>
      `;
    } else {
      return `
        <a href="/post/${post.slug}/" class="post-card post-card--text" data-slug="${post.slug}">
          <div class="post-info">
            <h3 class="post-title">${post.title}</h3>
            <span class="post-date">${formatDate(post.date)}</span>
            ${post.originalUrl ? `<span class="post-external-badge">External${post.isOwnProject ? '' : ` - ${getDomain(post.originalUrl)}`}</span>` : ""}
          </div>
        </a>
      `;
    }
  }).join("");
}


// Draw connectors using SVG for pixel-perfect lines
function drawConnectors() {
  const container = document.getElementById("posts-container");
  if (!container) return;

  // Remove any existing connectors
  container.querySelectorAll('.connector').forEach(el => el.remove());

  const containerRect = container.getBoundingClientRect();

  // Handle text post connectors
  drawTextConnectors(container, containerRect);

  // Handle thumbnail group connectors
  drawThumbnailConnectors(container, containerRect);
}

// Draw connectors for text posts (L-shaped first, horizontal for solo, bracket for groups)
function drawTextConnectors(container, containerRect) {
  // First text post - L-shaped from divider
  const firstTextPost = container.querySelector('.post-card--text[data-first-text="true"]');
  if (firstTextPost) {
    const rect = firstTextPost.getBoundingClientRect();
    const postInfo = firstTextPost.querySelector('.post-info');
    const infoRect = postInfo.getBoundingClientRect();

    // Calculate vertical center of the post-info
    const centerY = infoRect.top + (infoRect.height / 2) - containerRect.top;
    const topY = rect.top - containerRect.top;

    // Vertical line from top to center
    createConnector(container, {
      left: -24,
      top: topY - 24, // Connect to divider above
      width: 1,
      height: centerY - topY + 24
    });

    // Horizontal line from timeline to post
    createConnector(container, {
      left: -24,
      top: centerY,
      width: 24,
      height: 1
    });
  }

  // Solo text posts (not first, not in group)
  container.querySelectorAll('.post-card--text[data-first-text="false"][data-is-grouped="false"]').forEach(post => {
    const postInfo = post.querySelector('.post-info');
    const infoRect = postInfo.getBoundingClientRect();
    const centerY = infoRect.top + (infoRect.height / 2) - containerRect.top;

    createConnector(container, {
      left: -24,
      top: centerY,
      width: 24,
      height: 1
    });
  });

  // Grouped text posts - bracket
  container.querySelectorAll('.text-group').forEach(group => {
    const posts = group.querySelectorAll('.post-card--text');
    if (posts.length < 2) return;

    const firstPost = posts[0];
    const lastPost = posts[posts.length - 1];
    const isFirstOverall = firstPost.dataset.firstText === 'true';

    const firstInfo = firstPost.querySelector('.post-info');
    const lastInfo = lastPost.querySelector('.post-info');

    const firstInfoRect = firstInfo.getBoundingClientRect();
    const lastInfoRect = lastInfo.getBoundingClientRect();

    const firstCenterY = firstInfoRect.top + (firstInfoRect.height / 2) - containerRect.top;
    const lastCenterY = lastInfoRect.top + (lastInfoRect.height / 2) - containerRect.top;

    // If first overall, extend up to divider
    const topY = isFirstOverall
      ? (firstPost.getBoundingClientRect().top - containerRect.top - 24)
      : firstCenterY;

    // Vertical bracket line
    createConnector(container, {
      left: -24,
      top: topY,
      width: 1,
      height: lastCenterY - topY
    });

    // Horizontal lines for each post in group
    posts.forEach(post => {
      const info = post.querySelector('.post-info');
      const infoRect = info.getBoundingClientRect();
      const centerY = infoRect.top + (infoRect.height / 2) - containerRect.top;

      createConnector(container, {
        left: -24,
        top: centerY,
        width: 24,
        height: 1
      });
    });
  });
}

// Draw vertical connectors for consecutive thumbnail posts
function drawThumbnailConnectors(container, containerRect) {
  container.querySelectorAll('.thumbnail-group').forEach(group => {
    const posts = group.querySelectorAll('.post-card--thumbnail');
    if (posts.length < 2) return;

    const firstPost = posts[0];
    const lastPost = posts[posts.length - 1];

    const firstThumb = firstPost.querySelector('.post-thumbnail-container');
    const lastThumb = lastPost.querySelector('.post-thumbnail-container');

    const firstRect = firstThumb.getBoundingClientRect();
    const lastRect = lastThumb.getBoundingClientRect();

    // Vertical line 24px from left edge of thumbnails, spanning from bottom of first to top of last
    const leftPos = firstRect.left - containerRect.left + 24;
    const topY = firstRect.bottom - containerRect.top;
    const bottomY = lastRect.top - containerRect.top;

    createConnector(container, {
      left: leftPos,
      top: topY,
      width: 1,
      height: bottomY - topY
    });
  });
}

// Create a connector element
function createConnector(container, { left, top, width, height }) {
  const connector = document.createElement('div');
  connector.className = 'connector';
  connector.style.cssText = `
    position: absolute;
    left: ${left}px;
    top: ${top}px;
    width: ${width}px;
    height: ${height}px;
    background: white;
    pointer-events: none;
  `;
  container.appendChild(connector);
}

// Render a single post
async function renderPost(slug) {
  const post = getPostBySlug(slug);
  const container = document.getElementById("post-detail");
  const blogSection = document.querySelector(".blog-section");
  const heroSection = document.querySelector(".container.hero");
  const boardSection = document.getElementById("board-section");

  if (!post || !container) return;

  // Tear down any canvases from a previously viewed post
  dropTitleLinks();
  unmountBlogCanvases();
  unmountBlogApps();

  // Hide hero, blog feed and image board; show post detail. (The board must be
  // hidden explicitly here: the is-post-page CSS only applies on direct loads,
  // not in-app navigation, so without this the board sits under every post.)
  if (heroSection) heroSection.style.display = "none";
  if (blogSection) blogSection.style.display = "none";
  if (boardSection) boardSection.style.display = "none";
  container.style.display = "block";

  // Scroll to top
  setScroll(0);

  // Update page title immediately
  document.title = `${post.title} - lasse's website`;

  // A direct visit arrives with the post already written into the page by the
  // build; it only needs its videos and sketches switched on.
  if (container.dataset.prerendered === slug) {
    delete container.dataset.prerendered;
    await activatePost(container, slug);
    return;
  }
  delete container.dataset.prerendered;
  videoWatch?.disconnect();

  // Immediately render post header (no flash of old content)
  container.innerHTML = postDetailHtml(post);

  // Load and render markdown content
  const [content, { marked }] = await Promise.all([loadPostContent(slug), loadMarked()]);
  // The reader may have moved on while it loaded.
  if (currentSlug() !== slug) return;
  const contentContainer = container.querySelector('.post-content');
  if (content && contentContainer) {
    contentContainer.innerHTML = deferVideos(marked.parse(content));
    await activatePost(container, slug);
  }
}

// Show the main view (hero + feed)
function showMainView() {
  const container = document.getElementById("post-detail");
  const blogSection = document.querySelector(".blog-section");
  const heroSection = document.querySelector(".container.hero");
  const boardSection = document.getElementById("board-section");

  // Tear down any post canvases when leaving a post
  dropTitleLinks();
  unmountBlogCanvases();
  unmountBlogApps();
  videoWatch?.disconnect();
  videoWatch = null;
  // Empty the post so its clips stop and release their memory.
  if (container) container.replaceChildren();

  // Remove post-page class when navigating back
  document.documentElement.classList.remove('is-post-page');

  if (container) container.style.display = "none";
  if (heroSection) heroSection.style.display = "flex";
  if (blogSection) blogSection.style.display = "flex";
  // Clear the inline hide so the board returns to its stylesheet display.
  if (boardSection) boardSection.style.display = "";

  // Reset page title
  document.title = "lasse's website";

  // Restore scroll position
  setScroll(savedScrollPosition);
}

// Handle routing
async function handleRoute() {
  const path = window.location.pathname;

  if (path.startsWith("/post/")) {
    // Strip the trailing slash before looking the post up. Feed links are
    // /post/<slug>, but a direct load gets 308'd to /post/<slug>/ by
    // Cloudflare, and the slash used to survive into the slug — so
    // getPostBySlug missed, renderPost bailed, and the post's canvases never
    // mounted on any direct visit or refresh.
    // Before rendering, so the arm view (homepage only) is already gone and
    // the post's scroll-to-top lands on the plain page.
    window.dispatchEvent(new Event("postopen"));
    await renderPost(currentSlug());
  } else {
    showMainView();
    window.dispatchEvent(new Event("homeshown"));
  }
}

// Initialize the blog. `thumbnailsAfter`: the feed's pictures load once this
// promise settles (see releaseThumbnails).
export function initBlog({ thumbnailsAfter = Promise.resolve() } = {}) {
  // Render the feed
  renderFeed();
  thumbnailsAfter.then(releaseThumbnails, releaseThumbnails);

  // Set latest post date
  const posts = getSortedPosts();
  if (posts.length > 0) {
    const latestDateEl = document.getElementById("latest-post-date");
    if (latestDateEl) {
      latestDateEl.textContent = `Latest: ${formatDate(posts[0].date)}`;
    }
  }

  // Handle initial route
  handleRoute();

  // Listen for popstate (back/forward button)
  window.addEventListener("popstate", handleRoute);

  // Pointing at a post starts loading it, so the click has little left to do.
  const warm = (e) => {
    const card = e.target.closest?.(".post-card");
    if (card) warmPost(card.dataset.slug);
  };
  document.addEventListener("pointerover", warm, { passive: true });
  document.addEventListener("touchstart", warm, { passive: true });

  // Handle link clicks
  document.addEventListener("click", (e) => {
    const postCard = e.target.closest(".post-card");
    const backLink = e.target.closest(".back-link");

    if (postCard) {
      e.preventDefault();
      savedScrollPosition = getScroll();
      const slug = postCard.dataset.slug;
      window.history.pushState({}, "", `/post/${slug}`);
      handleRoute();
    } else if (backLink) {
      e.preventDefault();
      window.history.pushState({}, "", "/");
      handleRoute();
    }
  });
}
