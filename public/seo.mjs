export const seoKeys = ["url", "keyword", "siteName", "date", "rating", "price", "image"];
const snippetUrlLabels = { url: "public page URL", image: "share image URL" };

const htmlEntities = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};
const slugPattern = /^[\p{L}\p{M}\p{N}]+(?:-[\p{L}\p{M}\p{N}]+)*$/u;

export function isPageSlug(slug) {
  return slugPattern.test(slug) && /[\p{L}\p{N}]/u.test(slug) && slug === slug.toLowerCase();
}

export function splitParagraphs(body, limit) {
  return body.trim().split(/\r?\n\s*\r?\n/, limit);
}

export function getSearchText(page) {
  return {
    title: page.heading,
    description: splitParagraphs(page.body, 1)[0],
  };
}

export function pagePath(slug) {
  return `/p/${encodeURIComponent(slug)}`;
}

export function safeWebUrl(value) {
  try {
    const url = new URL(value);
    if (["http:", "https:"].includes(url.protocol) && !url.username && !url.password) {
      return url.href;
    }
  } catch {
    return "";
  }
  return "";
}

export function invalidSnippetUrl(snippet) {
  for (const [field, label] of Object.entries(snippetUrlLabels)) {
    if (snippet[field] && !safeWebUrl(snippet[field])) {
      return { field, message: `Enter a valid ${label} starting with http:// or https://.` };
    }
  }
  return null;
}

export function escapeHtml(text) {
  return text.replace(/[&<>"']/g, (char) => htmlEntities[char]);
}

export function renderTags({ title, description, url, siteName, image }) {
  const tags = [];
  const meta = (attribute, name, content) => {
    if (content) tags.push(`<meta ${attribute}="${name}" content="${escapeHtml(content)}">`);
  };
  const canonical = safeWebUrl(url);
  const shareImage = safeWebUrl(image);
  if (title) tags.push(`<title>${escapeHtml(title)}</title>`);
  meta("name", "description", description);
  if (canonical) tags.push(`<link rel="canonical" href="${escapeHtml(canonical)}">`);
  meta("property", "og:title", title);
  meta("property", "og:description", description);
  meta("property", "og:url", canonical);
  meta("property", "og:type", "website");
  meta("property", "og:site_name", siteName);
  meta("property", "og:image", shareImage);
  meta("name", "twitter:card", shareImage ? "summary_large_image" : "summary");
  meta("name", "twitter:title", title);
  meta("name", "twitter:description", description);
  meta("name", "twitter:image", shareImage);
  return tags.join("\n");
}
