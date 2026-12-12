import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { DatabaseSync } from "node:sqlite";
import {
  escapeHtml,
  getSearchText,
  invalidSnippetUrl,
  isPageSlug,
  renderTags,
  seoKeys,
  splitParagraphs,
} from "./public/seo.mjs";

const dbFile = fileURLToPath(new URL("./pages.sqlite", import.meta.url));
const db = new DatabaseSync(process.env.SEO_DB_PATH || dbFile);
db.exec(`
  CREATE TABLE IF NOT EXISTS pages (
    id INTEGER PRIMARY KEY,
    heading TEXT NOT NULL,
    body TEXT NOT NULL,
    slug TEXT NOT NULL UNIQUE,
    seoTitle TEXT NOT NULL,
    description TEXT NOT NULL,
    version INTEGER NOT NULL DEFAULT 1,
    snippet TEXT NOT NULL DEFAULT '{}'
  )
`);
const columns = db.prepare("PRAGMA table_info(pages)").all();
if (!columns.some((column) => column.name === "snippet")) {
  db.exec("ALTER TABLE pages ADD COLUMN snippet TEXT NOT NULL DEFAULT '{}'");
}

const insertPage = db.prepare(`
  INSERT INTO pages (heading, body, slug, seoTitle, description, snippet)
  VALUES (?, ?, ?, '', '', ?) RETURNING id, version
`);
const updatePage = db.prepare(`
  UPDATE pages
  SET heading = ?, body = ?, slug = ?,
      snippet = COALESCE(?, snippet), version = version + 1
  WHERE id = ? AND version = ?
  RETURNING id, version
`);
const listPages = db.prepare("SELECT * FROM pages ORDER BY id DESC");
const pageBySlug = db.prepare("SELECT * FROM pages WHERE slug = ?");
const pageFields = ["heading", "body", "slug"];

const assetTypes = new Map([
  ["/index.html", "text/html"],
  ["/style.css", "text/css"],
  ["/editor.js", "text/javascript"],
  ["/save.js", "text/javascript"],
  ["/seo.mjs", "text/javascript"],
  ["/assets/favicon.png", "image/png"],
]);

function json(res, status, data) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(data));
}

async function readJson(req, res) {
  const contentType = req.headers["content-type"]?.split(";", 1)[0].trim().toLowerCase();
  if (contentType !== "application/json") {
    json(res, 415, { error: "Send the request as JSON." });
    return;
  }

  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > 256_000) {
      json(res, 413, { error: "Request is too large." });
      return;
    }
    chunks.push(chunk);
  }

  try {
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    json(res, 400, { error: "The request data is invalid." });
  }
}

function decodePage(page) {
  return { ...page, snippet: JSON.parse(page.snippet) };
}

function renderArticle(page) {
  const tags = renderTags({ ...page.snippet, ...getSearchText(page) });
  const body = splitParagraphs(page.body)
    .map((text) => `<p>${escapeHtml(text)}</p>`)
    .join("\n");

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
      ${body}
    </article>
  </main>
</body>
</html>`;
}

async function handleSave(req, res) {
  const page = await readJson(req, res);
  if (res.writableEnded) return;

  if (!page || pageFields.some((field) => typeof page[field] !== "string")) {
    return json(res, 400, { error: "Some page fields are missing." });
  }

  const cleanedFields = pageFields.map((field) => page[field].trim());
  const [heading, body, slug] = cleanedFields;
  if (!heading || !body || !isPageSlug(slug)) {
    return json(res, 400, { error: "Check the heading, body, and URL slug." });
  }

  const submittedSnippet = page.snippet;
  if (
    submittedSnippet != null &&
    (typeof submittedSnippet !== "object" || Array.isArray(submittedSnippet))
  ) {
    return json(res, 400, { error: "Send snippet settings as an object." });
  }

  const snippet = {};
  for (const key of seoKeys) {
    const value = submittedSnippet?.[key];
    if (value == null) continue;
    if (typeof value !== "string" || value.length > 4096) {
      return json(res, 400, {
        error: "Check the snippet fields for invalid or overly long values.",
      });
    }
    snippet[key] = value.trim();
  }
  const invalidUrl = invalidSnippetUrl(snippet);
  if (invalidUrl) return json(res, 400, { error: invalidUrl.message });

  // Older clients may update a page without including its existing snippet.
  const keepSavedSnippet = page.id != null && submittedSnippet == null;
  const snippetJson = keepSavedSnippet ? null : JSON.stringify(snippet);
  const values = [...cleanedFields, snippetJson];

  try {
    if (page.id == null) return json(res, 201, insertPage.get(...values));

    if (
      !Number.isSafeInteger(page.id) ||
      page.id < 1 ||
      !Number.isSafeInteger(page.version) ||
      page.version < 1
    ) {
      return json(res, 400, { error: "Invalid page ID or version." });
    }
    const saved = updatePage.get(...values, page.id, page.version);
    if (!saved) return json(res, 409, { error: "The saved version has changed." });
    return json(res, 200, saved);
  } catch (error) {
    if (error.message.includes("UNIQUE constraint failed: pages.slug")) {
      return json(res, 409, { error: "Another page already uses that slug." });
    }
    throw error;
  }
}

const server = createServer(async (req, res) => {
  try {
    const path = new URL(req.url, "http://localhost").pathname;
    if (path === "/api/pages" && req.method === "POST") {
      return await handleSave(req, res);
    }
    if (path === "/api/pages" && req.method === "GET") {
      return json(res, 200, listPages.all().map(decodePage));
    }
    if (req.method === "GET" && path.startsWith("/p/")) {
      let slug;
      try {
        slug = decodeURIComponent(path.slice(3));
      } catch {
        return json(res, 400, { error: "Invalid page address." });
      }
      const page = pageBySlug.get(slug);
      if (!page) {
        res.writeHead(404, { "Content-Type": "text/plain; charset=utf-8" });
        return res.end("Page not found. Check the address in the editor.");
      }
      res.writeHead(200, {
        "Content-Type": "text/html; charset=utf-8",
        "Cache-Control": "no-store",
      });
      return res.end(renderArticle(decodePage(page)));
    }
    const assetPath = path === "/" ? "/index.html" : path;
    const type = assetTypes.get(assetPath);
    if (req.method === "GET" && type) {
      const file = new URL(`./public${assetPath}`, import.meta.url);
      const bytes = await readFile(file);
      res.writeHead(200, {
        "Content-Type": type.startsWith("text/") ? type + "; charset=utf-8" : type,
        "Cache-Control": "no-store",
      });
      return res.end(bytes);
    }
    json(res, 404, { error: "Address not found." });
  } catch (error) {
    console.error(error.message);
    json(res, 500, { error: "Server error. Check the terminal." });
  }
});

const port = Number(process.env.PORT || 3000);
server.listen(port, process.env.HOST || "127.0.0.1", () => {
  console.log(`Open http://127.0.0.1:${server.address().port} in your browser.`);
});
