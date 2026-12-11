export const seoKeys = ["url", "keyword", "siteName", "date", "rating", "price", "image"];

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

export function escapeHtml(text) {
  return text.replace(
    /[&<>"']/g,
    (char) =>
      ({
        "&": "&amp;",
        "<": "&lt;",
        ">": "&gt;",
        '"': "&quot;",
        "'": "&#39;",
      })[char],
  );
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
