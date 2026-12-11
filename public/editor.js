import { renderTags, safeWebUrl } from "./seo.mjs";

const byId = (id) => document.getElementById(id);
export const editor = byId("page-editor");
export const headingInput = byId("page-heading");
export const bodyInput = byId("page-body");
export const titleInput = byId("seo-title");
export const slugInput = byId("page-slug");
export const descriptionInput = byId("meta-description");
const settings = {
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
  desktop: { title: 600, description: 920 },
  mobile: { title: 550, description: 680 },
};
let device = "desktop";
let generatedTags = "";

export function makeSlug(text) {
  return text
    .trim()
    .normalize("NFC")
    .toLowerCase()
    .replace(/[^\p{L}\p{M}\p{N}]+/gu, "-")
    .replace(/^-+|-+$/g, "");
}

export function readSettings() {
  return Object.fromEntries(
    Object.entries(settings).map(([key, input]) => [key, input.value.trim()]),
  );
}

export function loadSettings(data = {}) {
  for (const [key, input] of Object.entries(settings)) input.value = data[key] ?? "";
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
  byId(`${id}-count`).textContent =
    `${width} / ${limit} px · ${Array.from(value).length} characters`;
  const advice = {
    empty: `Add a ${label.toLowerCase()}.`,
    long: `Shorten the ${label.toLowerCase()} to help it fit on ${device}.`,
    short: `There’s room to make the ${label.toLowerCase()} more specific.`,
    good: `${label} fits the estimated width.`,
  }[state];
  byId(`${id}-advice`).textContent = advice;
  byId(`${id}-advice`).className = meter.className;
  const pointsByState = { empty: 0, long: 18, short: 18, good: 30 };
  return { good, advice, points: pointsByState[state], max: pointsByState.good };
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
  const total = checks.reduce((points, check) => points + check.points, 0);
  const available = checks.reduce((points, check) => points + (check.max ?? 10), 0);
  byId("score").textContent = `${Math.round((total / available) * 100)}/100`;
}

function updateSocial({ title, description, host, image }) {
  byId("facebook-site").textContent = host;
  byId("facebook-title").textContent = title;
  byId("facebook-description").textContent = description;
  byId("x-title").textContent = title;
  byId("x-site").textContent = `From ${host}`;
  for (const id of ["facebook-image", "x-image"]) {
    const element = byId(id);
    if ((element.getAttribute("src") ?? "") === image) continue;
    element.hidden = true;
    byId(`${id}-status`).textContent = image ? "Loading share image…" : "No share image yet";
    if (image) element.src = image;
    else element.removeAttribute("src");
  }
}

export function updatePreview() {
  const snippet = readSettings();
  const heading = headingInput.value.trim();
  const title = titleInput.value.trim() || heading;
  const description =
    descriptionInput.value.trim() || bodyInput.value.trim().split(/\r?\n\s*\r?\n/)[0];
  const headingSlug = makeSlug(heading || title);
  const slug = makeSlug(slugInput.value) || headingSlug;
  slugInput.placeholder = headingSlug || "your-page";
  const url = safeWebUrl(snippet.url);
  const image = safeWebUrl(snippet.image);
  const fallbackHost = slug ? location.host : "example.com";
  const host = url ? new URL(url).hostname : fallbackHost;
  const siteName = snippet.siteName || host;
  byId("site-icon").textContent = Array.from(siteName)[0]?.toUpperCase() || "W";
  byId("preview-site").textContent = siteName;
  byId("preview-url").textContent =
    url || (slug ? `${location.origin}/p/${slug}` : "https://example.com/your-page");
  const previewTitle = title || "Your page title";
  const previewDescription = description || "Your page summary will appear here.";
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

  const limits = deviceLimits[device];
  const checks = [
    updateMeter("title", title, limits.title, 20, "Search title"),
    updateMeter("description", description, limits.description, 14, "Meta description"),
    {
      good: Boolean(url),
      points: url ? 10 : 0,
      advice: url
        ? "Page URL is ready to use."
        : "Add the page’s full URL, starting with https://.",
    },
    {
      good: Boolean(image),
      points: image ? 10 : 0,
      advice: image
        ? "A share image URL is set."
        : "Add an image to see how your social cards look.",
    },
  ];
  if (snippet.keyword) {
    const keyword = snippet.keyword.toLowerCase();
    const good = [title, description].some((text) => text.toLowerCase().includes(keyword));
    checks.push({
      good,
      points: good ? 10 : 0,
      advice: good
        ? "Main keyword appears in the snippet."
        : "Main keyword is missing from the title and description.",
    });
  }
  updateChecks(checks);
  updateSocial({ title: previewTitle, description: previewDescription, host, image });
  const hasMetadata = title || description || url || snippet.siteName || image;
  const tags = hasMetadata
    ? renderTags({ title, description, url, siteName: snippet.siteName, image })
    : "";
  if (tags !== generatedTags) byId("copy-status").textContent = "";
  generatedTags = tags;
  byId("html-tags").textContent =
    tags || "Your HTML tags will appear here as you edit the snippet.";
  byId("copy-tags").disabled = !tags;
}

function changeSnippet(data) {
  titleInput.value = data.title ?? "";
  descriptionInput.value = data.description ?? "";
  loadSettings(data);
  editor.dispatchEvent(new Event("input"));
}

function snapshotSnippet() {
  return JSON.stringify({
    title: titleInput.value,
    description: descriptionInput.value,
    settings: readSettings(),
    pageId: byId("saved-pages").value,
  });
}

for (const id of ["facebook-image", "x-image"]) {
  const image = byId(id);
  image.addEventListener("load", () => {
    image.hidden = false;
  });
  image.addEventListener("error", () => {
    image.hidden = true;
    byId(`${id}-status`).textContent = "This image couldn’t be loaded.";
  });
}
for (const button of document.querySelectorAll("[data-device]")) {
  button.addEventListener("click", () => {
    device = button.dataset.device;
    for (const toggle of document.querySelectorAll("[data-device]")) {
      toggle.setAttribute("aria-pressed", String(toggle === button));
    }
    byId("search-result").classList.toggle("mobile", device === "mobile");
    updatePreview();
  });
}
byId("fill-example").addEventListener("click", () =>
  changeSnippet({
    title: "A Weekend in Phnom Penh: Markets, Food & Museums",
    description:
      "Plan a weekend in Phnom Penh with a two-day itinerary covering the Royal Palace, riverside walks, local markets, and where to eat.",
    url: "https://example.com/weekend-in-phnom-penh",
    keyword: "weekend in Phnom Penh",
    siteName: "City Notes",
  }),
);
byId("clear-snippet").addEventListener("click", () => changeSnippet({}));
byId("copy-tags").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(generatedTags);
    byId("copy-status").textContent = "HTML tags copied.";
  } catch {
    const range = document.createRange();
    range.selectNodeContents(byId("html-tags"));
    const selection = window.getSelection();
    if (selection) {
      selection.removeAllRanges();
      selection.addRange(range);
    }
    byId("copy-status").textContent = "Copy the selected tags with Ctrl+C or Command+C.";
  }
});
byId("import-form").addEventListener("submit", async (event) => {
  event.preventDefault();
  const urlInput = byId("import-url");
  const languageInput = byId("import-language");
  const button = byId("import-button");
  if (button.disabled) return;

  const status = byId("import-status");
  const enteredUrl = urlInput.value.trim();
  const url = safeWebUrl(
    /^[a-z][a-z\d+.-]*:/i.test(enteredUrl) ? enteredUrl : `https://${enteredUrl}`,
  );
  if (!url) {
    status.textContent = "Enter a website address, such as example.com.";
    urlInput.focus();
    return;
  }

  const originalSnippet = snapshotSnippet();
  button.disabled = true;
  urlInput.disabled = true;
  languageInput.disabled = true;
  status.textContent = "Fetching metadata…";
  try {
    const response = await fetch("/api/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ url, language: languageInput.value }),
    });
    const data = await response.json();
    if (!response.ok) throw new Error(data.error);
    if (snapshotSnippet() !== originalSnippet) {
      status.textContent =
        "Your snippet changed during import. Fetch again to replace its metadata.";
      return;
    }
    const importedFields = Object.fromEntries(
      Object.entries(data.snippet).filter(([, value]) => value),
    );
    if (!importedFields.title && !importedFields.description && !importedFields.image) {
      status.textContent =
        "This page didn’t provide a title, description, or share image to import.";
      return;
    }
    changeSnippet({
      ...readSettings(),
      title: titleInput.value,
      description: descriptionInput.value,
      ...importedFields,
    });
    const source = new URL(data.source);
    status.textContent = `Imported from ${source.hostname}. You can edit the details below.`;
  } catch (error) {
    status.textContent = error.message || "Could not fetch metadata.";
  } finally {
    button.disabled = false;
    urlInput.disabled = false;
    languageInput.disabled = false;
  }
});

editor.addEventListener("input", updatePreview);
updatePreview();
