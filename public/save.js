import {
  editor,
  pageInputs,
  snippetInputs,
  readPageDraft,
  loadPageDraft,
  updatePreview,
} from "./editor.js";
import { invalidSnippetUrl, pagePath } from "./seo.mjs";

const picker = document.getElementById("saved-pages");
const resetButton = document.getElementById("reset-page");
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
    openPage.href = pagePath(currentPage.slug);
  } else {
    openPage.removeAttribute("href");
  }
}

function setActionsDisabled(disabled) {
  picker.disabled = disabled;
  resetButton.disabled = disabled;
  saveButton.disabled = disabled;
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
    setActionsDisabled(false);
  }
}

function switchPage() {
  if (hasUnsavedChanges && !window.confirm("Switch pages and discard your unsaved changes?")) {
    picker.value = currentPage ? String(currentPage.id) : "";
    return;
  }

  currentPage = pages.get(Number(picker.value)) ?? null;
  fillPageEditor();
}

function fillPageEditor() {
  loadPageDraft(currentPage ?? undefined);
  hasUnsavedChanges = false;
  saveStatus.textContent = "";
  updateLink();
}

function resetPage() {
  if (hasUnsavedChanges && !window.confirm("Reset this form and discard your unsaved changes?")) {
    return;
  }
  fillPageEditor();
}

async function savePage() {
  if (isSaving) return;

  const draft = readPageDraft();
  const { heading, body, slug } = draft;
  if (!heading) {
    saveStatus.textContent = "Add a title before saving.";
    pageInputs.heading.focus();
    return;
  }
  if (!body) {
    saveStatus.textContent = "Add a description before saving.";
    pageInputs.body.focus();
    return;
  }
  if (!slug) {
    saveStatus.textContent = "Enter a page address with at least one letter or number.";
    pageInputs.slug.focus();
    return;
  }
  const invalidUrl = invalidSnippetUrl(draft.snippet);
  if (invalidUrl) {
    const input = snippetInputs[invalidUrl.field];
    input.closest("details").open = true;
    input.focus();
    saveStatus.textContent = invalidUrl.message;
    return;
  }

  const isUpdate = currentPage !== null;
  const page = {
    ...draft,
    id: currentPage?.id ?? null,
    version: currentPage?.version ?? 0,
  };

  setActionsDisabled(true);
  isSaving = true;
  hasUnsavedChanges = false;
  saveStatus.textContent = "Saving…";

  try {
    const response = await fetch("/api/pages", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      // A server started before the override fields were removed still expects these keys.
      body: JSON.stringify({ ...page, seoTitle: "", description: "" }),
    });
    const result = await response.json().catch(() => null);
    if (!response.ok) {
      if (result?.error === "The saved version has changed.") {
        throw new Error(
          "This page changed in another session. Keep a copy of your edits, then refresh and reopen it.",
        );
      }
      throw new Error(result?.error || "The server didn’t confirm the save. Try again.");
    }
    if (
      !Number.isSafeInteger(result?.id) ||
      !Number.isSafeInteger(result?.version) ||
      (isUpdate && result.id !== page.id)
    ) {
      throw new Error("The server didn’t confirm the save. Refresh before trying again.");
    }

    currentPage = { ...page, id: result.id, version: result.version };
    pages.set(currentPage.id, currentPage);
    renderPicker();
    updateLink();

    if (!hasUnsavedChanges) {
      pageInputs.heading.value = page.heading;
      pageInputs.slug.value = page.slug;
      updatePreview();
    }
    saveStatus.textContent = hasUnsavedChanges
      ? "Page saved. Changes made while it was saving still need to be saved."
      : `${isUpdate ? "Updated" : "Saved"} “${heading}” (version ${result.version}).`;
  } catch (error) {
    hasUnsavedChanges = true;
    saveStatus.textContent =
      error instanceof TypeError
        ? "Couldn’t reach the server. Check that it’s running."
        : error.message;
  } finally {
    isSaving = false;
    setActionsDisabled(false);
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
resetButton.addEventListener("click", resetPage);
saveButton.addEventListener("click", savePage);
loadPages();
