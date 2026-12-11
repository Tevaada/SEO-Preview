import {
  editor,
  headingInput,
  bodyInput,
  titleInput,
  slugInput,
  descriptionInput,
  makeSlug,
  updatePreview,
  readSettings,
  loadSettings,
} from "./editor.js";

const picker = document.getElementById("saved-pages");
const saveButton = document.getElementById("save-page");
const saveStatus = document.getElementById("save-status");
const openPage = document.getElementById("open-page");

const pages = new Map();
let currentPage = null;
let hasUnsavedChanges = false;
let isSaving = false;

function renderPicker() {
  picker.replaceChildren(new Option("New page", ""));
  for (const page of pages.values()) {
    picker.add(new Option(`${page.heading} (/p/${page.slug})`, page.id));
  }
  picker.value = currentPage ? String(currentPage.id) : "";
}

function updateLink() {
  openPage.hidden = !currentPage;
  if (currentPage) {
    openPage.href = `/p/${encodeURIComponent(currentPage.slug)}`;
  } else {
    openPage.removeAttribute("href");
  }
}

async function loadPages() {
  try {
    const response = await fetch("/api/pages");
    if (!response.ok) throw new Error("Could not load saved pages.");
    for (const page of await response.json()) {
      pages.set(page.id, page);
    }
    renderPicker();
  } catch {
    saveStatus.textContent = "Could not load saved pages. Refresh the editor to try again.";
  } finally {
    picker.disabled = false;
    saveButton.disabled = false;
  }
}

function switchPage() {
  if (hasUnsavedChanges && !window.confirm("Switch pages and discard your unsaved changes?")) {
    picker.value = currentPage ? String(currentPage.id) : "";
    return;
  }

  currentPage = pages.get(Number(picker.value)) ?? null;
  headingInput.value = currentPage?.heading ?? "";
  bodyInput.value = currentPage?.body ?? "";
  titleInput.value = currentPage?.seoTitle ?? "";
  slugInput.value = currentPage?.slug ?? "";
  descriptionInput.value = currentPage?.description ?? "";
  loadSettings(currentPage?.snippet);

  hasUnsavedChanges = false;
  saveStatus.textContent = "";
  updatePreview();
  updateLink();
}

async function savePage() {
  if (isSaving) return;

  const heading = headingInput.value.trim() || titleInput.value.trim();
  const body = bodyInput.value.trim();
  const slug = makeSlug(slugInput.value) || makeSlug(heading);
  if (!heading) {
    saveStatus.textContent = "Add a page heading or a search title before saving.";
    headingInput.focus();
    return;
  }
  if (!body) {
    saveStatus.textContent = "Write some article content before saving.";
    bodyInput.focus();
    return;
  }
  if (!slug) {
    saveStatus.textContent = "Enter a page address with at least one letter or number.";
    slugInput.focus();
    return;
  }

  const page = {
    heading,
    body,
    slug,
    seoTitle: titleInput.value.trim(),
    description: descriptionInput.value.trim(),
    snippet: readSettings(),
    id: currentPage?.id ?? null,
    version: currentPage?.version ?? 0,
  };

  picker.disabled = true;
  saveButton.disabled = true;
  isSaving = true;
  hasUnsavedChanges = false;
  saveStatus.textContent = "Saving…";

  try {
    const response = await fetch("/api/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(page),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok || !result?.id) {
      throw new Error(result?.error || "The server didn’t confirm the save. Try again.");
    }

    currentPage = { ...page, id: result.id, version: result.version };
    pages.set(currentPage.id, currentPage);
    renderPicker();
    updateLink();

    if (!hasUnsavedChanges) {
      slugInput.value = page.slug;
      updatePreview();
    }
    saveStatus.textContent = hasUnsavedChanges
      ? "Page saved. Changes made while it was saving still need to be saved."
      : `Saved “${heading}” (version ${result.version}).`;
  } catch (error) {
    hasUnsavedChanges = true;
    saveStatus.textContent =
      error instanceof TypeError
        ? "Couldn’t reach the server. Check that it’s running."
        : error.message;
  } finally {
    isSaving = false;
    picker.disabled = false;
    saveButton.disabled = false;
  }
}

editor.addEventListener("input", () => {
  hasUnsavedChanges = true;
});
window.addEventListener("beforeunload", (event) => {
  if (hasUnsavedChanges || isSaving) {
    event.preventDefault();
    event.returnValue = "";
  }
});
picker.addEventListener("change", switchPage);
saveButton.addEventListener("click", savePage);
loadPages();
