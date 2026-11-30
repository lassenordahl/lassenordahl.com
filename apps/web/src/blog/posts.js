// Blog posts registry
// Posts are sorted by date (newest first) when rendered
// Generated at build time from the frontmatter of content/blog/*.md
// (scripts/build-posts-index.mjs) -- edit the .md files, not posts.json.

import postsData from './posts.json';

// Default author information
const DEFAULT_AUTHOR = {
  name: "Lasse Nordahl",
  url: "https://x.com/lassenordahl"
};

// Add author to posts (unless hasAuthor is explicitly false)
export { DEFAULT_AUTHOR };

export const posts = postsData.map(post => ({
  ...post,
  author: post.hasAuthor === false ? undefined : DEFAULT_AUTHOR
}));

// Helper to get posts sorted by date (newest first)
export function getSortedPosts() {
  return [...posts].sort((a, b) => new Date(b.date) - new Date(a.date));
}

// Helper to get a single post by slug
export function getPostBySlug(slug) {
  return posts.find(p => p.slug === slug);
}

// Load markdown content for a post. Each post is fetched once; asking early
// (when a card is hovered) makes the click feel instant.
const contentLoads = new Map();

export function loadPostContent(slug) {
  if (!contentLoads.has(slug)) {
    const load = fetchPostContent(slug);
    contentLoads.set(slug, load);
    // A failed load is not kept, so the next ask tries again.
    load.then((content) => {
      if (content === null) contentLoads.delete(slug);
    });
  }
  return contentLoads.get(slug);
}

async function fetchPostContent(slug) {
  try {
    const response = await fetch(`/content/blog/${slug}.md`);
    if (!response.ok) return null;
    const text = await response.text();
    // Strip frontmatter if present
    const contentMatch = text.match(/^---[\s\S]*?---\s*([\s\S]*)$/);
    return contentMatch ? contentMatch[1].trim() : text.trim();
  } catch {
    return null;
  }
}
