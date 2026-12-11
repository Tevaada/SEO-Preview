import { getSearchText, isPageSlug, pagePath, renderTags, safeWebUrl } from "./seo.mjs";

const byId = (id) => document.getElementById(id);
export const editor = byId("page-editor");
export const pageInputs = {
  heading: byId("page-heading"),
  body: byId("page-body"),
  seoTitle: byId("seo-title"),
  slug: byId("page-slug"),
  description: byId("meta-description"),
};
const snippetInputs = {
  url: byId("page-url"),
  keyword: byId("keyword"),
  siteName: byId("site-name"),
  date: byId("result-date"),
  rating: byId("rating"),
  price: byId("price"),
  image: byId("share-image"),
};
const textMeasurement = document.createElement("canvas").getContext("2d");
const deviceLimits = {
  desktop: { title: 600, titleFontSize: 20, description: 920 },
  mobile: { title: 550, titleFontSize: 18, description: 680 },
};
const deviceButtons = document.querySelectorAll("[data-device]");
let device = "desktop";
let generatedTags = "";

function makeSlug(text) {
  const slug = text
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return isPageSlug(slug) ? slug : "";
}

function readInputs(inputs) {
  return Object.fromEntries(
    Object.entries(inputs).map(([key, input]) => [key, input.value.trim()]),
  );
}

function fillInputs(inputs, data = {}) {
  for (const [key, input] of Object.entries(inputs)) input.value = data[key] ?? "";
}

export function readPageDraft() {
  const fields = readInputs(pageInputs);
  const heading = fields.heading || fields.seoTitle;
  return {
    ...fields,
    heading,
    slug: makeSlug(fields.slug) || makeSlug(heading),
    snippet: readInputs(snippetInputs),
  };
}

export function loadPageDraft(page = {}) {
  fillInputs(pageInputs, page);
  fillInputs(snippetInputs, page.snippet);
  byId("preview-settings").open = Boolean(page.seoTitle || page.description);
  updatePreview();
}

function writePreview(id, value, keyword) {
  const element = byId(id);
  element.replaceChildren();
  const pattern = keyword && new RegExp(keyword.replace(/[.*+?^${}()|[\]\\]/g, "\\$&"), "giu");
  if (!pattern) {
    element.textContent = value;
    return;
  }
  let start = 0;
  for (const match of value.matchAll(pattern)) {
    element.append(value.slice(start, match.index));
    const bold = document.createElement("strong");
    bold.textContent = match[0];
    element.append(bold);
    start = match.index + match[0].length;
  }
  element.append(value.slice(start));
}

function updateMeter(id, value, limit, size, label) {
  textMeasurement.font = `${size}px Arial`;
  const width = Math.round(textMeasurement.measureText(value).width);

  let state = "good";
  if (!value) {
    state = "empty";
  } else if (width > limit) {
    state = "long";
  } else if (width < limit * 0.4) {
    state = "short";
  }

  const meter = byId(`${id}-meter`);
  const good = state === "good";
  meter.max = limit;
  meter.value = Math.min(width, limit);
  meter.className = good ? "good" : "warn";
  byId(`${id}-device`).textContent = `${label} width (${device})`;
  const advice = {
    empty: `Add a ${label.toLowerCase()}.`,
    long: `Shorten the ${label.toLowerCase()} for ${device}.`,
    short: `${label} could be more specific.`,
    good: `${label} fits.`,
  }[state];
  return { good, advice };
}

function updateChecks(checks) {
  const list = byId("checks");
  list.replaceChildren();
  for (const { good, advice } of checks) {
    const item = document.createElement("li");
    item.className = good ? "good" : "warn";
    item.textContent = `${good ? "✓" : "!"}  ${advice}`;
    list.append(item);
  }
}

function updateResultSource(address, siteName) {
  const breadcrumbs = address.pathname.split("/").filter(Boolean);
  const readableBreadcrumbs = breadcrumbs.map((part) => {
    try {
      return decodeURIComponent(part);
    } catch {
      return part;
    }
  });

  const isLocalPage = address.origin === location.origin;
  byId("site-favicon").hidden = !isLocalPage;
  const initial = byId("site-initial");
  initial.hidden = isLocalPage;
  initial.textContent = Array.from(siteName)[0]?.toUpperCase() || "W";
  byId("preview-site").textContent = siteName;
  byId("preview-domain").textContent = address.host;
  const breadcrumb = byId("preview-breadcrumb");
  breadcrumb.textContent = readableBreadcrumbs.length
    ? ` › ${readableBreadcrumbs.join(" › ")}`
    : "";
  breadcrumb.parentElement.title = address.href;
}

const socialImages = ["facebook-image", "x-image"];

function updateSocialPreview(title, description, host, imageUrl) {
  byId("facebook-site").textContent = host;
  byId("facebook-title").textContent = title;
  byId("facebook-description").textContent = description;
  byId("x-title").textContent = title;

  for (const id of socialImages) {
    const image = byId(id);
    if ((image.getAttribute("src") ?? "") === imageUrl) continue;

    image.hidden = true;
    byId(`${id}-status`).textContent = imageUrl ? "Loading share image…" : "No share image yet";
    if (imageUrl) {
      image.src = imageUrl;
    } else {
      image.removeAttribute("src");
    }
  }
}

function updateTags({ title, description, url, siteName, image }) {
  const tags =
    title || description || url || siteName || image
      ? renderTags({ title, description, url, siteName, image })
      : "";
  if (tags !== generatedTags) byId("copy-status").textContent = "";
  generatedTags = tags;
  byId("html-tags").textContent = tags || "Your HTML tags will appear here.";
  byId("copy-tags").disabled = !tags;
}

function updateSearchResult(previewTitle, previewDescription, snippet) {
  writePreview("preview-title", previewTitle, snippet.keyword);
  const date =
    snippet.date &&
    new Date(`${snippet.date}T00:00:00`).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  writePreview(
    "preview-description",
    date ? `${date} — ${previewDescription}` : previewDescription,
    snippet.keyword,
  );
  const ratingValue = Number(snippet.rating);
  const hasRating = snippet.rating !== "" && ratingValue >= 0 && ratingValue <= 5;
  const rating = hasRating ? `★ ${ratingValue.toFixed(1)} / 5` : "";
  const extras = byId("preview-extras");
  extras.textContent = [rating, snippet.price].filter(Boolean).join(" · ");
  extras.hidden = !extras.textContent;
}

function updateSnippetChecks(title, description, keyword, hasUsableAddress) {
  const limits = deviceLimits[device];
  const checks = [
    updateMeter("title", title, limits.title, limits.titleFontSize, "Search title"),
    updateMeter("description", description, limits.description, 14, "Meta description"),
    {
      good: hasUsableAddress,
      advice: hasUsableAddress
        ? "The preview has a page address."
        : "Add a page heading or enter a valid public URL.",
    },
  ];
  if (keyword) {
    const term = keyword.toLowerCase();
    const good = [title, description].some((text) => text.toLowerCase().includes(term));
    checks.push({
      good,
      advice: good
        ? "Main keyword appears in the snippet."
        : "Main keyword is missing from the title and description.",
    });
  }
  updateChecks(checks);
}

export function updatePreview() {
  const page = readPageDraft();
  const { snippet } = page;
  const { title, description } = getSearchText(page);
  const url = safeWebUrl(snippet.url);
  const image = safeWebUrl(snippet.image);
  const localUrl = page.slug ? location.origin + pagePath(page.slug) : "";
  const address = new URL(url || localUrl || "https://example.com/your-page");
  const previewTitle = title || "Your page title";
  const previewDescription = description || "Your page summary will appear here.";

  pageInputs.slug.placeholder = makeSlug(page.heading) || "your-page";
  byId("preview-query").textContent = snippet.keyword || title || "Search results";
  updateResultSource(address, snippet.siteName || address.host);
  updateSearchResult(previewTitle, previewDescription, snippet);
  updateSnippetChecks(title, description, snippet.keyword, Boolean(snippet.url ? url : localUrl));
  updateSocialPreview(previewTitle, previewDescription, address.host, image);
  updateTags({ title, description, url, siteName: snippet.siteName, image });
}

byId("copy-tags").addEventListener("click", async () => {
  const tags = generatedTags;
  if (!tags) return;
  const status = byId("copy-status");
  let message;
  try {
    await navigator.clipboard.writeText(tags);
    message = "Tags copied.";
  } catch {
    message = "Select the tags and copy them manually.";
  }
  if (generatedTags === tags) status.textContent = message;
});

for (const id of socialImages) {
  const image = byId(id);
  image.addEventListener("load", () => {
    image.hidden = false;
  });
  image.addEventListener("error", () => {
    image.hidden = true;
    byId(`${id}-status`).textContent = image.hasAttribute("src")
      ? "This image couldn’t be loaded."
      : "No share image yet";
  });
}

for (const button of deviceButtons) {
  button.addEventListener("click", () => {
    device = button.dataset.device;
    for (const toggle of deviceButtons) {
      toggle.setAttribute("aria-pressed", String(toggle === button));
    }
    byId("search-preview").classList.toggle("mobile", device === "mobile");
    updatePreview();
  });
}
editor.addEventListener("input", updatePreview);
updatePreview();
