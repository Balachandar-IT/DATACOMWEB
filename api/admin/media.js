import { createHash } from "node:crypto";
import { mkdir, writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { handleError, handleOptions, readJson, sendJson } from "../_helpers.js";
import { requireAdmin } from "../_admin-auth.js";

const allowedTypes = new Map([
  ["image/jpeg", "jpg"],
  ["image/png", "png"],
  ["image/webp", "webp"],
  ["image/gif", "gif"],
]);

function cleanBaseName(fileName = "upload") {
  const parts = String(fileName).toLowerCase().split(".");
  if (parts.length > 1) parts.pop();
  return parts.join(".").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "product-image";
}

function validatedUpload({ contentType, dataBase64, fileName }) {
  const extension = allowedTypes.get(contentType);
  if (!extension) {
    const error = new Error("Only JPEG, PNG, WebP, and GIF images are allowed");
    error.statusCode = 400;
    throw error;
  }

  const buffer = Buffer.from(dataBase64, "base64");
  if (!buffer.length || buffer.length > 4 * 1024 * 1024) {
    const error = new Error("Image must be smaller than 4MB");
    error.statusCode = 400;
    throw error;
  }

  const base = cleanBaseName(fileName);
  const hash = createHash("sha256").update(buffer).digest("hex").slice(0, 12);
  const storedName = `${base}-${hash}.${extension}`;
  return { base, buffer, storedName };
}

function publicMediaUrl(storedName) {
  const baseUrl = String(process.env.MEDIA_PUBLIC_URL || "/assets/uploads").replace(/\/+$/, "");
  return `${baseUrl}/${storedName}`;
}

async function uploadToLocal(payload) {
  const { buffer, storedName } = validatedUpload(payload);
  const uploadDirectory = resolve(process.env.UPLOADS_DIR || "var/uploads");
  await mkdir(uploadDirectory, { recursive: true });
  await writeFile(resolve(uploadDirectory, storedName), buffer);

  return {
    imageUrl: publicMediaUrl(storedName),
    storage: "local",
    storedName,
  };
}

async function uploadToGitHub({ contentType, dataBase64, fileName }) {
  const token = process.env.GITHUB_TOKEN;
  const owner = process.env.GITHUB_OWNER || "Balachandar-IT";
  const repo = process.env.GITHUB_REPO || "DATACOMWEB";
  const branch = process.env.GITHUB_BRANCH || "main";
  if (!token) {
    const error = new Error("GITHUB_TOKEN is required for media uploads");
    error.statusCode = 400;
    throw error;
  }

  const { buffer, storedName } = validatedUpload({ contentType, dataBase64, fileName });
  const repoPath = `public/assets/uploads/${storedName}`;
  const apiUrl = `https://api.github.com/repos/${owner}/${repo}/contents/${repoPath}`;

  const response = await fetch(apiUrl, {
    method: "PUT",
    headers: {
      accept: "application/vnd.github+json",
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
      "user-agent": "datacom-dashboard",
      "x-github-api-version": "2022-11-28",
    },
    body: JSON.stringify({
      branch,
      content: buffer.toString("base64"),
      message: `Upload product media ${storedName}`,
    }),
  });

  if (!response.ok) {
    const body = await response.text();
    const error = new Error(`GitHub upload failed: ${response.status} ${body}`);
    error.statusCode = 502;
    throw error;
  }

  return {
    imageUrl: `/assets/uploads/${storedName}`,
    repoPath,
    storage: "github",
  };
}

export default async function handler(req, res) {
  if (handleOptions(req, res)) return;
  if (!requireAdmin(req, res)) return;
  if (req.method !== "POST") return sendJson(res, 405, { error: "Method not allowed" });

  try {
    const payload = await readJson(req);
    const storage = String(process.env.MEDIA_STORAGE || "github").toLowerCase();
    const result = storage === "local" ? await uploadToLocal(payload) : await uploadToGitHub(payload);
    sendJson(res, 201, result);
  } catch (error) {
    handleError(res, error);
  }
}
