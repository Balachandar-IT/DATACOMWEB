/* eslint-disable @typescript-eslint/no-require-imports */
const fs = require("node:fs");
const path = require("node:path");

const root = __dirname;
const envPath = path.join(root, ".env");
const bundledNode =
  "C:\\Users\\user\\.cache\\codex-runtimes\\codex-primary-runtime\\dependencies\\node\\bin\\node.exe";

function loadEnvFile(filePath) {
  if (!fs.existsSync(filePath)) return {};

  const parsed = {};
  for (const line of fs.readFileSync(filePath, "utf8").split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;
    const separator = trimmed.indexOf("=");
    if (separator === -1) continue;
    const key = trimmed.slice(0, separator).trim();
    const value = trimmed.slice(separator + 1).trim().replace(/^["']|["']$/g, "");
    if (key) parsed[key] = value;
  }
  return parsed;
}

const fileEnv = loadEnvFile(envPath);
const nodeExecutable = process.env.DATACOM_NODE_PATH || bundledNode;

if (!fs.existsSync(nodeExecutable)) {
  throw new Error(`Node 22+ runtime was not found at ${nodeExecutable}`);
}

const sharedEnv = {
  ...fileEnv,
  NODE_ENV: "production",
};

module.exports = {
  apps: [
    {
      name: "datacom-web",
      cwd: root,
      script: path.join(root, "node_modules", "vinext", "dist", "cli.js"),
      args: ["start", "--hostname", fileEnv.FRONTEND_HOST || "127.0.0.1", "--port", fileEnv.FRONTEND_PORT || "3100"],
      interpreter: nodeExecutable,
      env: sharedEnv,
      autorestart: true,
      max_memory_restart: "700M",
      time: true,
      error_file: path.join(root, ".pm2-logs", "web-error.log"),
      out_file: path.join(root, ".pm2-logs", "web-out.log"),
    },
    {
      name: "datacom-api",
      cwd: root,
      script: path.join(root, "backend", "postgres-server.mjs"),
      interpreter: nodeExecutable,
      env: sharedEnv,
      autorestart: true,
      max_memory_restart: "400M",
      time: true,
      error_file: path.join(root, ".pm2-logs", "api-error.log"),
      out_file: path.join(root, ".pm2-logs", "api-out.log"),
    },
  ],
};

