const app = document.querySelector("#app");
const shareMatch = location.pathname.match(/^\/s\/([^/]+)/);
const shareToken = shareMatch?.[1] || null;
const isReadOnly = Boolean(shareToken);
const storageKey = "link-loom-dashboard";

let state = null;
let activeSectionId = "all";
let searchText = "";
let kindFilter = "all";
let editMode = false;
let draggedItem = null;
let searchOpen = false;

const colors = ["teal", "rose", "amber", "blue"];
const kinds = ["link", "doc", "sheet", "deck", "file", "folder", "tool"];
const themes = {
  sage: {
    name: "Sage",
    page: "#edf2ee",
    sidebar: "#18272c",
    sidebarMuted: "#b8c7c5",
    paper: "#ffffff",
    ink: "#172126",
    muted: "#667179",
    line: "#dde4e8",
    highlight: "#f4b860"
  },
  studio: {
    name: "Studio",
    page: "#f2f0ec",
    sidebar: "#25211d",
    sidebarMuted: "#c8c0b6",
    paper: "#fffdfa",
    ink: "#221f1b",
    muted: "#756e65",
    line: "#ded7ce",
    highlight: "#d98b5f"
  },
  marina: {
    name: "Marina",
    page: "#eef3f7",
    sidebar: "#17303c",
    sidebarMuted: "#b7cad4",
    paper: "#ffffff",
    ink: "#17252d",
    muted: "#657681",
    line: "#d9e4ea",
    highlight: "#e3b44b"
  },
  graphite: {
    name: "Graphite",
    page: "#eeeeea",
    sidebar: "#202326",
    sidebarMuted: "#bfc3c5",
    paper: "#fbfbf8",
    ink: "#1c2024",
    muted: "#646b70",
    line: "#d7dad7",
    highlight: "#9bbf8a"
  }
};
const accents = {
  teal: "#0c7c77",
  rose: "#a13d63",
  amber: "#b4691f",
  blue: "#3367a8",
  green: "#4f7f34",
  slate: "#596773"
};

function id() {
  return crypto.randomUUID ? crypto.randomUUID() : `id-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function api(path, options = {}) {
  try {
    const response = await fetch(path, {
      headers: { "Content-Type": "application/json" },
      ...options
    });
    if (!response.ok) {
      const body = await response.json().catch(() => ({}));
      throw new Error(body.error || "Request failed");
    }
    return response.json();
  } catch (error) {
    return staticApi(path, options, error);
  }
}

function starterState() {
  return {
    workspace: {
      name: "Project Hub",
      description: "A shared launchpad for links, files, dashboards, docs, and reference material.",
      decoration: {
        theme: "sage",
        accent: "teal",
        customAccent: "#0c7c77"
      }
    },
    sections: [
      {
        id: id(),
        name: "Pinned",
        description: "The handful of things everyone reaches for first.",
        color: "teal",
        layoutSlots: 6,
        items: [
          {
            id: id(),
            title: "Example planning doc",
            url: "https://docs.google.com/",
            kind: "doc",
            notes: "Replace this with the actual working document.",
            tags: ["planning", "team"],
            favorite: true,
            createdAt: new Date().toISOString(),
            slot: 0
          }
        ]
      }
    ],
    shares: []
  };
}

function readStaticState() {
  try {
    const saved = localStorage.getItem(storageKey);
    return saved ? JSON.parse(saved) : starterState();
  } catch {
    return starterState();
  }
}

function writeStaticState(nextState) {
  localStorage.setItem(storageKey, JSON.stringify(nextState));
}

function encodeShare(payload) {
  const json = JSON.stringify(payload);
  const bytes = new TextEncoder().encode(json);
  let binary = "";
  bytes.forEach(byte => binary += String.fromCharCode(byte));
  return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replaceAll("=", "");
}

function decodeShare(token) {
  const padded = token.replaceAll("-", "+").replaceAll("_", "/").padEnd(Math.ceil(token.length / 4) * 4, "=");
  const binary = atob(padded);
  const bytes = Uint8Array.from(binary, char => char.charCodeAt(0));
  return JSON.parse(new TextDecoder().decode(bytes));
}

async function staticApi(path, options = {}, originalError) {
  if (path.startsWith("/api/share/") && options.method !== "DELETE") {
    const token = path.split("/").pop();
    if (token?.startsWith("static-")) return decodeShare(token.slice(7));
  }

  const current = readStaticState();

  if (path === "/api/dashboard" && !options.method) return current;

  if (path === "/api/dashboard" && options.method === "PUT") {
    const nextState = JSON.parse(options.body || "{}");
    writeStaticState(nextState);
    return nextState;
  }

  if (path === "/api/share" && options.method === "POST") {
    const body = JSON.parse(options.body || "{}");
    const sectionIds = Array.isArray(body.sectionIds) ? new Set(body.sectionIds) : null;
    const shareState = {
      workspace: current.workspace,
      sections: current.sections.filter(section => !sectionIds || sectionIds.has(section.id)),
      shares: [],
      share: {
        name: body.name || "Shared view",
        token: "",
        createdAt: new Date().toISOString()
      }
    };
    const token = `static-${encodeShare(shareState)}`;
    const share = { ...shareState.share, token, sectionIds: [...(sectionIds || [])] };
    current.shares = [share, ...(current.shares || [])];
    writeStaticState(current);
    return share;
  }

  if (path.startsWith("/api/share/") && options.method === "DELETE") {
    const token = path.split("/").pop();
    current.shares = (current.shares || []).filter(share => share.token !== token);
    writeStaticState(current);
    return { ok: true };
  }

  throw originalError;
}

async function load() {
  state = await api(shareToken ? `/api/share/${shareToken}` : "/api/dashboard");
  state.sections.forEach(normalizeSlots);
  activeSectionId = state.sections[0]?.id || "all";
  render();
}

function escapeHtml(value) {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function workspaceDecoration() {
  const decoration = state?.workspace?.decoration || {};
  return {
    theme: themes[decoration.theme] ? decoration.theme : "sage",
    accent: accents[decoration.accent] || decoration.accent === "custom" ? decoration.accent : "teal",
    customAccent: /^#[0-9a-f]{6}$/i.test(decoration.customAccent || "") ? decoration.customAccent : accents.teal
  };
}

function hexToRgb(hex) {
  const value = hex.replace("#", "");
  return {
    r: parseInt(value.slice(0, 2), 16),
    g: parseInt(value.slice(2, 4), 16),
    b: parseInt(value.slice(4, 6), 16)
  };
}

function mix(hex, amount = 0.82) {
  const rgb = hexToRgb(hex);
  const channel = value => Math.round(value + (255 - value) * amount);
  return `rgb(${channel(rgb.r)}, ${channel(rgb.g)}, ${channel(rgb.b)})`;
}

function decorationStyle() {
  const decoration = workspaceDecoration();
  const theme = themes[decoration.theme];
  const accent = decoration.accent === "custom" ? decoration.customAccent : accents[decoration.accent];
  const vars = {
    "--page": theme.page,
    "--sidebar": theme.sidebar,
    "--sidebar-muted": theme.sidebarMuted,
    "--paper": theme.paper,
    "--ink": theme.ink,
    "--muted": theme.muted,
    "--line": theme.line,
    "--accent": accent,
    "--accent-soft": mix(accent),
    "--highlight": theme.highlight
  };
  return Object.entries(vars).map(([key, value]) => `${key}: ${value}`).join("; ");
}

function shareUrl(token) {
  const basePath = location.pathname.includes("/s/")
    ? location.pathname.split("/s/")[0]
    : location.pathname.replace(/\/(?:index\.html)?$/, "");
  return `${location.origin}${basePath}/s/${token}`;
}

function filteredSections() {
  const query = searchText.trim().toLowerCase();
  return state.sections
    .filter(section => activeSectionId === "all" || section.id === activeSectionId)
    .map(section => ({
      ...section,
      items: section.items.filter(item => {
        const haystack = [item.title, item.url, item.notes, item.kind, ...item.tags].join(" ").toLowerCase();
        const matchesSearch = !query || haystack.includes(query);
        const matchesKind = kindFilter === "all" || item.kind === kindFilter;
        return matchesSearch && matchesKind;
      })
    }));
}

function hasActiveFilters() {
  return Boolean(searchText.trim()) || kindFilter !== "all";
}

function itemSlot(item, fallback) {
  return Number.isInteger(item.slot) && item.slot >= 0 ? item.slot : fallback;
}

function normalizeSlots(section) {
  const used = new Set();
  section.items.forEach((item, index) => {
    let slot = itemSlot(item, index);
    while (used.has(slot)) slot += 1;
    item.slot = slot;
    used.add(slot);
  });
  section.layoutSlots = Math.max(sectionLayoutSlots(section), highestSlot(section) + 1);
}

function slottedItems(section) {
  return section.items
    .map((item, index) => ({ item, slot: itemSlot(item, index) }))
    .sort((a, b) => a.slot - b.slot);
}

function highestSlot(section) {
  return section.items.reduce((max, item, index) => Math.max(max, itemSlot(item, index)), -1);
}

function sectionLayoutSlots(section) {
  return Number.isInteger(section.layoutSlots) && section.layoutSlots >= 0 ? section.layoutSlots : 0;
}

async function persist(nextState = state) {
  if (isReadOnly) return;
  state = await api("/api/dashboard", {
    method: "PUT",
    body: JSON.stringify(nextState)
  });
  render();
}

function iconFor(kind) {
  return {
    link: "->",
    doc: "D",
    sheet: "S",
    deck: "P",
    file: "F",
    folder: "[]",
    tool: "*"
  }[kind] || "->";
}

function render() {
  const sections = filteredSections();
  const searchExpanded = searchOpen || Boolean(searchText);
  app.className = [
    isReadOnly ? "readonly" : "",
    editMode ? "edit-mode" : "",
    searchExpanded ? "search-open" : ""
  ].filter(Boolean).join(" ");
  app.innerHTML = `
    <main class="shell" style="${escapeHtml(decorationStyle())}">
      <aside class="sidebar">
        <div class="brand">
          <div class="mark">LL</div>
          <div>
            <h1>Link Loom</h1>
            <p>${isReadOnly ? "Shared view" : "Owner dashboard"}</p>
          </div>
        </div>
        <div>
          <small>Sections</small>
          <div class="nav-list">
            <button class="nav-button ${activeSectionId === "all" ? "active" : ""}" data-nav="all">
              <span>All resources</span><strong>${countItems(state.sections)}</strong>
            </button>
            ${state.sections.map(section => `
              <button class="nav-button ${activeSectionId === section.id ? "active" : ""}" data-nav="${section.id}">
                <span>${escapeHtml(section.name)}</span><strong>${section.items.length}</strong>
              </button>
            `).join("")}
          </div>
        </div>
        <div class="edit-only share-panel">
          <small>Share links</small>
          <div class="share-list">
            ${state.shares.length ? state.shares.map(share => `
              <div class="share-row">
                <span>${escapeHtml(share.name)}</span>
                <button class="button icon" title="Copy share link" data-copy-share="${share.token}">C</button>
                <button class="button icon danger" title="Remove share link" data-delete-share="${share.token}">X</button>
              </div>
            `).join("") : `<small>No shared views yet.</small>`}
          </div>
        </div>
      </aside>

      <section class="content">
        <div class="hero">
          <div>
            <h2>${escapeHtml(state.workspace.name)}</h2>
            <p>${escapeHtml(state.workspace.description)}</p>
          </div>
          <div class="actions owner-tools">
            <button class="button ${editMode ? "primary" : ""}" aria-pressed="${editMode}" data-toggle-edit>
              ${editMode ? "Done editing" : "Edit mode"}
            </button>
            <button class="button edit-only" data-open-workspace>Edit title</button>
            <button class="button edit-only" data-open-decoration>Decorate</button>
            <button class="button edit-only" data-open-section>Add section</button>
            <button class="button primary edit-only" data-open-item>Add resource</button>
            <button class="button edit-only" data-open-share>Share</button>
          </div>
        </div>

        <div class="toolbar">
          <div class="search-control">
            <button class="button icon" title="Search" aria-label="Search" aria-expanded="${searchExpanded}" data-toggle-search>⌕</button>
            <input class="field search-field" type="search" placeholder="Search links, notes, tags" value="${escapeHtml(searchText)}" tabindex="${searchExpanded ? "0" : "-1"}" data-search>
          </div>
          <select class="select" data-kind-filter>
            <option value="all">All types</option>
            ${kinds.map(kind => `<option value="${kind}" ${kindFilter === kind ? "selected" : ""}>${kind}</option>`).join("")}
          </select>
          <button class="button edit-only" data-export>Export JSON</button>
        </div>

        <div class="board">
          ${sections.length ? sections.map(renderSection).join("") : `<div class="section empty">No matching resources.</div>`}
        </div>
      </section>
    </main>
    <dialog class="modal" id="modal"></dialog>
    <div class="toast" id="toast"></div>
  `;
}

function countItems(sections) {
  return sections.reduce((total, section) => total + section.items.length, 0);
}

function renderSection(section) {
  const gridContent = hasActiveFilters()
    ? section.items.map(item => renderItem(section.id, item)).join("")
    : renderGridSlots(section);

  return `
    <article class="section">
      <header class="section-header">
        <div class="stripe ${escapeHtml(section.color)}"></div>
        <div>
          <h3>${escapeHtml(section.name)}</h3>
          <p>${escapeHtml(section.description)}</p>
        </div>
        <div class="actions edit-only">
          <button class="button icon" title="Edit section" data-edit-section="${section.id}">E</button>
          <button class="button icon danger" title="Delete section" data-delete-section="${section.id}">X</button>
        </div>
      </header>
      ${section.items.length ? `
        <div class="item-grid" data-grid-section="${section.id}">
          ${gridContent}
        </div>
      ` : `<div class="empty">Nothing here yet.</div>`}
    </article>
  `;
}

function renderGridSlots(section) {
  const entries = slottedItems(section);
  const bySlot = new Map(entries.map(entry => [entry.slot, entry.item]));
  const neededSlots = highestSlot(section) + 1;
  const totalSlots = editMode
    ? Math.max(sectionLayoutSlots(section), neededSlots + 5, 6)
    : Math.max(sectionLayoutSlots(section), neededSlots);

  return Array.from({ length: totalSlots }, (_, slot) => {
    const item = bySlot.get(slot);
    if (item) return renderItem(section.id, item);
    return `<div class="grid-slot ${editMode ? "editable" : ""}" data-section-id="${section.id}" data-slot="${slot}" aria-label="Empty card space"></div>`;
  }).join("");
}

function renderItem(sectionId, item) {
  return `
    <article class="item-card" role="${editMode ? "article" : "link"}" tabindex="${editMode ? "-1" : "0"}" draggable="${editMode}" data-section-id="${sectionId}" data-item-id="${item.id}" data-slot="${itemSlot(item, 0)}" data-resource-url="${escapeHtml(item.url)}" aria-label="${editMode ? "Reorder or edit" : "Open"} ${escapeHtml(item.title)}">
      <div class="item-top">
        <span class="kind">${iconFor(item.kind)} ${escapeHtml(item.kind)}</span>
        <div class="actions edit-only">
          <button class="button icon" title="Edit resource" data-edit-item="${sectionId}:${item.id}">E</button>
          <button class="button icon danger" title="Delete resource" data-delete-item="${sectionId}:${item.id}">X</button>
        </div>
      </div>
      <div>
        <h4>${item.favorite ? "* " : ""}${escapeHtml(item.title)}</h4>
        <span class="open-indicator">${editMode ? "Drag to reorder" : "Open resource"}</span>
      </div>
      <div class="notes">${escapeHtml(item.notes || "No notes yet.")}</div>
      <div class="tags">${item.tags.map(tag => `<span class="tag">${escapeHtml(tag)}</span>`).join("")}</div>
    </article>
  `;
}

function openModal(title, fields, onSubmit) {
  const modal = document.querySelector("#modal");
  modal.innerHTML = `
    <form>
      <h3>${escapeHtml(title)}</h3>
      ${fields}
      <div class="modal-actions">
        <button class="button" type="button" data-close-modal>Cancel</button>
        <button class="button primary" type="submit">Save</button>
      </div>
    </form>
  `;
  modal.querySelector("[data-close-modal]").addEventListener("click", () => modal.close());
  modal.querySelector("form").addEventListener("submit", async event => {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await onSubmit(Object.fromEntries(form.entries()), event.currentTarget);
      modal.close();
    } catch (error) {
      toast(error.message || "Something went wrong");
    }
  });
  modal.showModal();
}

function sectionFields(section = {}) {
  return `
    <label class="label">Name<input class="field" name="name" required value="${escapeHtml(section.name || "")}"></label>
    <label class="label">Description<textarea class="textarea" name="description">${escapeHtml(section.description || "")}</textarea></label>
    <label class="label">Color
      <select class="select" name="color">
        ${colors.map(color => `<option value="${color}" ${section.color === color ? "selected" : ""}>${color}</option>`).join("")}
      </select>
    </label>
  `;
}

function itemFields(sectionId = activeSectionId, item = {}) {
  return `
    <div class="form-grid">
      <label class="label">Section
        <select class="select" name="sectionId">
          ${state.sections.map(section => `<option value="${section.id}" ${section.id === sectionId ? "selected" : ""}>${escapeHtml(section.name)}</option>`).join("")}
        </select>
      </label>
      <label class="label">Type
        <select class="select" name="kind">
          ${kinds.map(kind => `<option value="${kind}" ${item.kind === kind ? "selected" : ""}>${kind}</option>`).join("")}
        </select>
      </label>
    </div>
    <label class="label">Title<input class="field" name="title" required value="${escapeHtml(item.title || "")}"></label>
    <label class="label">URL or file path<input class="field" name="url" required value="${escapeHtml(item.url || "")}"></label>
    <label class="label">Notes<textarea class="textarea" name="notes">${escapeHtml(item.notes || "")}</textarea></label>
    <label class="label">Tags<input class="field" name="tags" placeholder="planning, finance, client" value="${escapeHtml((item.tags || []).join(", "))}"></label>
    <label class="label"><span><input type="checkbox" name="favorite" ${item.favorite ? "checked" : ""}> Favorite</span></label>
  `;
}

function workspaceFields() {
  return `
    <label class="label">Workspace name<input class="field" name="name" required value="${escapeHtml(state.workspace.name)}"></label>
    <label class="label">Description<textarea class="textarea" name="description">${escapeHtml(state.workspace.description)}</textarea></label>
  `;
}

function decorationFields() {
  const decoration = workspaceDecoration();
  return `
    <div class="form-grid">
      <label class="label">Theme
        <select class="select" name="theme">
          ${Object.entries(themes).map(([id, theme]) => `<option value="${id}" ${decoration.theme === id ? "selected" : ""}>${theme.name}</option>`).join("")}
        </select>
      </label>
      <label class="label">Accent
        <select class="select" name="accent">
          ${Object.entries(accents).map(([id]) => `<option value="${id}" ${decoration.accent === id ? "selected" : ""}>${id}</option>`).join("")}
          <option value="custom" ${decoration.accent === "custom" ? "selected" : ""}>custom</option>
        </select>
      </label>
    </div>
    <label class="label">Custom accent<input class="field" type="color" name="customAccent" value="${escapeHtml(decoration.customAccent)}"></label>
  `;
}

function shareFields() {
  return `
    <label class="label">Share name<input class="field" name="name" required value="Team view"></label>
    <label class="label">Visible sections
      <select class="select" name="sectionIds" multiple size="${Math.min(5, Math.max(2, state.sections.length))}">
        ${state.sections.map(section => `<option value="${section.id}" selected>${escapeHtml(section.name)}</option>`).join("")}
      </select>
    </label>
  `;
}

function toast(message) {
  const element = document.querySelector("#toast");
  element.textContent = message;
  element.classList.add("show");
  setTimeout(() => element.classList.remove("show"), 2200);
}

function itemFromForm(form, oldItem = {}) {
  return {
    ...oldItem,
    title: form.title,
    url: form.url,
    kind: form.kind,
    notes: form.notes,
    tags: form.tags.split(",").map(tag => tag.trim()).filter(Boolean),
    favorite: form.favorite === "on",
    createdAt: oldItem.createdAt || new Date().toISOString(),
    slot: Number.isInteger(oldItem.slot) ? oldItem.slot : nextOpenSlot(form.sectionId)
  };
}

function nextOpenSlot(sectionId) {
  const section = state.sections.find(candidate => candidate.id === sectionId);
  if (!section) return 0;
  const used = new Set(section.items.map((item, index) => itemSlot(item, index)));
  let slot = 0;
  while (used.has(slot)) slot += 1;
  return slot;
}

app.addEventListener("click", async event => {
  const target = event.target.closest("button");
  if (!target) {
    const card = event.target.closest("[data-resource-url]");
    if (card && !editMode) openResource(card.dataset.resourceUrl);
    return;
  }

  if (target.dataset.nav) {
    activeSectionId = target.dataset.nav;
    render();
  }

  if (target.dataset.toggleEdit !== undefined) {
    editMode = !editMode;
    render();
  }

  if (target.dataset.toggleSearch !== undefined) {
    searchOpen = !searchOpen;
    render();
    if (searchOpen) requestAnimationFrame(() => document.querySelector("[data-search]")?.focus());
  }

  if (target.dataset.openWorkspace !== undefined) {
    openModal("Edit workspace", workspaceFields(), form => {
      state.workspace = { ...state.workspace, name: form.name, description: form.description };
      persist();
    });
  }

  if (target.dataset.openDecoration !== undefined) {
    openModal("Decorate dashboard", decorationFields(), form => {
      state.workspace.decoration = {
        theme: form.theme,
        accent: form.accent,
        customAccent: form.customAccent
      };
      persist();
    });
  }

  if (target.dataset.openSection !== undefined) {
    openModal("Add section", sectionFields(), form => {
      state.sections.push({ id: id(), ...form, items: [] });
      activeSectionId = state.sections.at(-1).id;
      persist();
    });
  }

  if (target.dataset.editSection) {
    const section = state.sections.find(candidate => candidate.id === target.dataset.editSection);
    openModal("Edit section", sectionFields(section), form => {
      Object.assign(section, form);
      persist();
    });
  }

  if (target.dataset.deleteSection) {
    if (!confirm("Delete this section and its resources?")) return;
    state.sections = state.sections.filter(section => section.id !== target.dataset.deleteSection);
    activeSectionId = "all";
    persist();
  }

  if (target.dataset.openItem !== undefined) {
    if (!state.sections.length) {
      toast("Add a section first");
      return;
    }
    const sectionId = activeSectionId === "all" ? state.sections[0]?.id : activeSectionId;
    openModal("Add resource", itemFields(sectionId), form => {
      const section = state.sections.find(candidate => candidate.id === form.sectionId);
      section.items.unshift(itemFromForm(form));
      persist();
    });
  }

  if (target.dataset.editItem) {
    const [sectionId, itemId] = target.dataset.editItem.split(":");
    const section = state.sections.find(candidate => candidate.id === sectionId);
    const item = section.items.find(candidate => candidate.id === itemId);
    openModal("Edit resource", itemFields(sectionId, item), form => {
      const nextItem = itemFromForm(form, item);
      if (form.sectionId !== sectionId) nextItem.slot = nextOpenSlot(form.sectionId);
      section.items = section.items.filter(candidate => candidate.id !== itemId);
      state.sections.find(candidate => candidate.id === form.sectionId).items.push(nextItem);
      persist();
    });
  }

  if (target.dataset.deleteItem) {
    if (!confirm("Delete this resource?")) return;
    const [sectionId, itemId] = target.dataset.deleteItem.split(":");
    const section = state.sections.find(candidate => candidate.id === sectionId);
    section.items = section.items.filter(item => item.id !== itemId);
    persist();
  }

  if (target.dataset.openShare !== undefined) {
    openModal("Create read-only share", shareFields(), async (form, formElement) => {
      const selected = [...formElement.querySelectorAll("[name='sectionIds'] option:checked")].map(option => option.value);
      const share = await api("/api/share", {
        method: "POST",
        body: JSON.stringify({ name: form.name, sectionIds: selected })
      });
      await load();
      const url = shareUrl(share.token);
      await navigator.clipboard?.writeText(url);
      toast(navigator.clipboard ? "Share link copied" : url);
    });
  }

  if (target.dataset.copyShare) {
    const url = shareUrl(target.dataset.copyShare);
    await navigator.clipboard?.writeText(url);
    toast(navigator.clipboard ? "Share link copied" : url);
  }

  if (target.dataset.deleteShare) {
    await api(`/api/share/${target.dataset.deleteShare}`, { method: "DELETE" });
    await load();
  }

  if (target.dataset.export !== undefined) {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = "link-loom-dashboard.json";
    link.click();
    URL.revokeObjectURL(url);
  }
});

app.addEventListener("keydown", event => {
  if (editMode) return;
  if (event.target.closest("button, input, select, textarea")) return;
  const card = event.target.closest("[data-resource-url]");
  if (!card || !["Enter", " "].includes(event.key)) return;
  event.preventDefault();
  openResource(card.dataset.resourceUrl);
});

app.addEventListener("dragstart", event => {
  if (!editMode) return;
  const card = event.target.closest("[data-item-id]");
  if (!card) return;
  draggedItem = {
    sectionId: card.dataset.sectionId,
    itemId: card.dataset.itemId
  };
  card.classList.add("dragging");
  event.dataTransfer.effectAllowed = "move";
});

app.addEventListener("dragend", event => {
  draggedItem = null;
  event.target.closest("[data-item-id]")?.classList.remove("dragging");
});

app.addEventListener("dragover", event => {
  if (!editMode || !event.target.closest("[data-item-id], [data-slot]")) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
});

app.addEventListener("drop", event => {
  if (!editMode || !draggedItem) return;
  const target = event.target.closest("[data-item-id], [data-slot]");
  if (!target) return;
  event.preventDefault();
  moveItemToSlot(draggedItem.sectionId, draggedItem.itemId, target.dataset.sectionId, Number(target.dataset.slot));
});

function openResource(url) {
  if (!url) return;
  const opened = window.open(url, "_blank", "noopener,noreferrer");
  if (opened) opened.opener = null;
}

function moveItemToSlot(fromSectionId, itemId, toSectionId, targetSlot) {
  const fromSection = state.sections.find(section => section.id === fromSectionId);
  const toSection = state.sections.find(section => section.id === toSectionId);
  const fromIndex = fromSection?.items.findIndex(item => item.id === itemId) ?? -1;
  if (!fromSection || !toSection || fromIndex < 0 || !Number.isInteger(targetSlot) || targetSlot < 0) return;

  fromSection.layoutSlots = Math.max(sectionLayoutSlots(fromSection), highestSlot(fromSection) + 1);
  toSection.layoutSlots = Math.max(sectionLayoutSlots(toSection), highestSlot(toSection) + 1, targetSlot + 1);

  const [item] = fromSection.items.splice(fromIndex, 1);
  const fromSlot = itemSlot(item, fromIndex);
  const occupantIndex = toSection.items.findIndex(candidate => itemSlot(candidate, 0) === targetSlot);
  const occupant = occupantIndex >= 0 ? toSection.items[occupantIndex] : null;

  if (occupant) {
    if (fromSection === toSection) {
      occupant.slot = fromSlot;
    } else {
      toSection.items.splice(occupantIndex, 1);
      occupant.slot = fromSlot;
      fromSection.items.push(occupant);
    }
  }

  item.slot = targetSlot;
  toSection.items.push(item);
  fromSection.layoutSlots = Math.max(sectionLayoutSlots(fromSection), fromSlot + 1, highestSlot(fromSection) + 1);
  toSection.layoutSlots = Math.max(sectionLayoutSlots(toSection), targetSlot + 1, highestSlot(toSection) + 1);
  persist();
}

app.addEventListener("input", event => {
  if (event.target.matches("[data-search]")) {
    searchText = event.target.value;
    render();
    requestAnimationFrame(() => {
      const search = document.querySelector("[data-search]");
      search?.focus();
      search?.setSelectionRange(search.value.length, search.value.length);
    });
  }
});

app.addEventListener("change", event => {
  if (event.target.matches("[data-kind-filter]")) {
    kindFilter = event.target.value;
    render();
  }
});

load().catch(error => {
  app.innerHTML = `<div class="empty">${escapeHtml(error.message)}</div>`;
});
