import { escapeHtml, renderTags } from "./public/seo.mjs";

export function renderArticle(page) {
  const paragraphs = page.body.trim().split(/\r?\n\s*\r?\n/);
  const tags = renderTags({
    ...page.snippet,
    title: page.seoTitle || page.heading,
    description: page.description || paragraphs[0],
  });
  const bodyHtml = paragraphs.map((text) => `<p>${escapeHtml(text)}</p>`).join("\n");

  return `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  ${tags}
  <link rel="icon" href="/assets/favicon.png">
  <link rel="stylesheet" href="/style.css">
</head>
<body>
  <main class="container">
    <article class="panel">
      <h1>${escapeHtml(page.heading)}</h1>
      ${bodyHtml}
    </article>
  </main>
</body>
</html>`;
}
