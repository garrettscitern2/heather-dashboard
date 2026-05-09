import { createServer } from "node:http";
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { existsSync } from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const publicDir = path.join(__dirname, "public");
const dataDir = path.join(__dirname, "data");
const dataFile = path.join(dataDir, "dashboard.json");
const port = Number(process.env.PORT || 4173);
const host = process.env.HOST || "127.0.0.1";

const emptyState = {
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
      id: crypto.randomUUID(),
      name: "Pinned",
      description: "The handful of things everyone reaches for first.",
      color: "teal",
      items: [
        {
          id: crypto.randomUUID(),
          title: "Example planning doc",
          url: "https://docs.google.com/",
          kind: "doc",
          notes: "Replace this with the actual working document.",
          tags: ["planning", "team"],
          favorite: true,
          createdAt: new Date().toISOString()
        }
      ]
    }
  ],
  shares: []
};

async function ensureData() {
  await mkdir(dataDir, { recursive: true });
  if (!existsSync(dataFile)) {
    await writeFile(dataFile, JSON.stringify(emptyState, null, 2));
  }
}

async function readState() {
  await ensureData();
  return JSON.parse(await readFile(dataFile, "utf8"));
}

async function writeState(state) {
  await ensureData();
  await writeFile(dataFile, JSON.stringify(state, null, 2));
}

function sendJson(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store"
  });
  res.end(JSON.stringify(body));
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let body = "";
    req.on("data", chunk => {
      body += chunk;
      if (body.length > 1_000_000) {
        req.destroy();
        reject(new Error("Request body too large"));
      }
    });
    req.on("end", () => {
      try {
        resolve(body ? JSON.parse(body) : {});
      } catch {
        reject(new Error("Invalid JSON"));
      }
    });
    req.on("error", reject);
  });
}

function normalizeItem(input = {}) {
  return {
    id: input.id || crypto.randomUUID(),
    title: String(input.title || "Untitled").trim().slice(0, 120),
    url: String(input.url || "").trim().slice(0, 1000),
    kind: ["link", "doc", "sheet", "deck", "file", "folder", "tool"].includes(input.kind) ? input.kind : "link",
    notes: String(input.notes || "").trim().slice(0, 500),
    tags: Array.isArray(input.tags)
      ? input.tags.map(tag => String(tag).trim().toLowerCase()).filter(Boolean).slice(0, 12)
      : [],
    favorite: Boolean(input.favorite),
    createdAt: input.createdAt || new Date().toISOString(),
    slot: Number.isInteger(input.slot) && input.slot >= 0 ? input.slot : 0
  };
}

function normalizeSection(input = {}) {
  return {
    id: input.id || crypto.randomUUID(),
    name: String(input.name || "New section").trim().slice(0, 80),
    description: String(input.description || "").trim().slice(0, 240),
    color: String(input.color || "teal").trim().slice(0, 24),
    layoutSlots: Number.isInteger(input.layoutSlots) && input.layoutSlots >= 0 ? input.layoutSlots : 0,
    items: Array.isArray(input.items) ? input.items.map(normalizeItem) : []
  };
}

function normalizeWorkspace(input = {}) {
  return {
    name: String(input.name || "Project Hub").trim().slice(0, 80),
    description: String(input.description || "").trim().slice(0, 240),
    decoration: {
      theme: String(input.decoration?.theme || "sage").trim().slice(0, 40),
      accent: String(input.decoration?.accent || "teal").trim().slice(0, 40),
      customAccent: /^#[0-9a-f]{6}$/i.test(input.decoration?.customAccent || "")
        ? input.decoration.customAccent
        : "#0c7c77"
    }
  };
}

function publicState(state, token = null) {
  const share = token ? state.shares.find(candidate => candidate.token === token) : null;
  const sectionIds = share?.sectionIds?.length ? new Set(share.sectionIds) : null;
  const sections = state.sections
    .filter(section => !sectionIds || sectionIds.has(section.id))
    .map(section => ({
      ...section,
      items: section.items.map(item => ({ ...item }))
    }));

  return {
    workspace: state.workspace,
    sections,
    shares: token ? [] : state.shares
  };
}

async function handleApi(req, res, url) {
  const state = await readState();

  if (req.method === "GET" && url.pathname === "/api/dashboard") {
    return sendJson(res, 200, publicState(state));
  }

  if (req.method === "GET" && url.pathname.startsWith("/api/share/")) {
    const token = url.pathname.split("/").pop();
    const share = state.shares.find(candidate => candidate.token === token);
    if (!share) return sendJson(res, 404, { error: "Share link not found" });
    return sendJson(res, 200, {
      ...publicState(state, token),
      share: {
        name: share.name,
        token: share.token,
        createdAt: share.createdAt
      }
    });
  }

  if (req.method === "PUT" && url.pathname === "/api/dashboard") {
    const body = await readBody(req);
    const nextState = {
      workspace: normalizeWorkspace(body.workspace),
      sections: Array.isArray(body.sections) ? body.sections.map(normalizeSection) : [],
      shares: Array.isArray(body.shares) ? body.shares : state.shares
    };
    await writeState(nextState);
    return sendJson(res, 200, publicState(nextState));
  }

  if (req.method === "POST" && url.pathname === "/api/share") {
    const body = await readBody(req);
    const share = {
      token: crypto.randomBytes(9).toString("base64url"),
      name: String(body.name || "Shared view").trim().slice(0, 80),
      sectionIds: Array.isArray(body.sectionIds) ? body.sectionIds : [],
      createdAt: new Date().toISOString()
    };
    state.shares.unshift(share);
    await writeState(state);
    return sendJson(res, 201, share);
  }

  if (req.method === "DELETE" && url.pathname.startsWith("/api/share/")) {
    const token = url.pathname.split("/").pop();
    state.shares = state.shares.filter(share => share.token !== token);
    await writeState(state);
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: "Not found" });
}

async function serveStatic(req, res, url) {
  let requested = decodeURIComponent(url.pathname);
  if (requested === "/" || requested.startsWith("/s/")) requested = "/index.html";
  const filePath = path.normalize(path.join(publicDir, requested));

  if (!filePath.startsWith(publicDir)) {
    res.writeHead(403);
    res.end("Forbidden");
    return;
  }

  const ext = path.extname(filePath);
  const types = {
    ".html": "text/html; charset=utf-8",
    ".css": "text/css; charset=utf-8",
    ".js": "application/javascript; charset=utf-8",
    ".svg": "image/svg+xml"
  };

  try {
    const content = await readFile(filePath);
    res.writeHead(200, {
      "Content-Type": types[ext] || "application/octet-stream"
    });
    res.end(content);
  } catch {
    res.writeHead(404);
    res.end("Not found");
  }
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || "/", `http://${req.headers.host}`);
  try {
    if (url.pathname.startsWith("/api/")) {
      await handleApi(req, res, url);
      return;
    }
    await serveStatic(req, res, url);
  } catch (error) {
    sendJson(res, 500, { error: error.message || "Server error" });
  }
});

server.listen(port, host, () => {
  console.log(`Link Loom is running at http://${host}:${port}`);
});
