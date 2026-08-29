import { spawn } from "node:child_process";
import os from "node:os";
import path from "node:path";

const baseUrl = process.argv[2] || "http://127.0.0.1:3100";
const chromePath =
  process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9300 + Math.floor(Math.random() * 300);
const userDataDir = path.join(os.tmpdir(), `datacom-video-check-${process.pid}-${Date.now()}`);
const pages = ["/all-products", "/server-products", "/hp-products", "/apc-products", "/ai-workstations"];

const chrome = spawn(
  chromePath,
  [
    "--headless=new",
    "--disable-gpu",
    "--autoplay-policy=no-user-gesture-required",
    "--window-size=1440,1200",
    `--remote-debugging-port=${port}`,
    `--user-data-dir=${userDataDir}`,
    "about:blank",
  ],
  { stdio: "ignore", windowsHide: true },
);

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitForDebugger() {
  for (let attempt = 0; attempt < 50; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {
      // Chrome is still starting.
    }
    await delay(100);
  }
  throw new Error("Chrome debugging endpoint did not start");
}

async function openCdp() {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about%3Ablank`, { method: "PUT" });
  if (!response.ok) throw new Error(`Unable to create Chrome tab (${response.status})`);
  const target = await response.json();
  const socket = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    socket.addEventListener("open", resolve, { once: true });
    socket.addEventListener("error", reject, { once: true });
  });
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (!message.id || !pending.has(message.id)) return;
    const { resolve, reject } = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) reject(new Error(message.error.message));
    else resolve(message.result);
  });
  function send(method, params = {}) {
    const id = ++nextId;
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }
  return { socket, send };
}

const videoExpression = `(() => {
  const roots = [document];
  document.querySelectorAll('.wix-original-snapshot').forEach((host) => {
    if (host.shadowRoot && getComputedStyle(host).display !== 'none') roots.push(host.shadowRoot);
  });
  const videos = roots.flatMap((root) => Array.from(root.querySelectorAll('video')))
    .map((video) => {
      const rect = video.getBoundingClientRect();
      const style = getComputedStyle(video);
      return {
      src: video.currentSrc || video.src || video.getAttribute('src') || '',
      currentTime: Number(video.currentTime.toFixed(3)),
      duration: Number.isFinite(video.duration) ? Number(video.duration.toFixed(3)) : null,
      paused: video.paused,
      readyState: video.readyState,
      networkState: video.networkState,
      error: video.error ? video.error.message : null,
      display: style.display,
      width: Number(rect.width.toFixed(1)),
      height: Number(rect.height.toFixed(1)),
      visible: rect.width > 1 && rect.height > 1 && style.display !== 'none',
    }});
  return {
    href: location.href,
    title: document.title,
    readyState: document.readyState,
    bodyLength: document.body?.innerHTML.length || 0,
    documentVideos: document.querySelectorAll('video').length,
    shadowHosts: document.querySelectorAll('.wix-original-snapshot').length,
    videos,
  };
})()`;

let cdp;
try {
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Emulation.setEmulatedMedia", {
    media: "screen",
    features: [{ name: "prefers-reduced-motion", value: "no-preference" }],
  });
  const results = [];

  for (const pagePath of pages) {
    const navigation = await cdp.send("Page.navigate", { url: `${baseUrl}${pagePath}` });
    if (navigation.errorText) throw new Error(`${pagePath}: ${navigation.errorText}`);
    await delay(3500);
    const first = await cdp.send("Runtime.evaluate", {
      expression: videoExpression,
      returnByValue: true,
    });
    await delay(1600);
    const second = await cdp.send("Runtime.evaluate", {
      expression: videoExpression,
      returnByValue: true,
    });
    if (first.exceptionDetails || second.exceptionDetails) {
      throw new Error(`${pagePath}: browser evaluation failed`);
    }
    const beforeState = first.result.value || { videos: [] };
    const afterState = second.result.value || { videos: [] };
    const before = beforeState.videos || [];
    const after = afterState.videos || [];
    const videos = after.map((video, index) => ({
      ...video,
      progressed: video.currentTime > (before[index]?.currentTime || 0) + 0.25,
    }));
    results.push({ path: pagePath, page: { ...afterState, videos: undefined }, videos });
    process.stdout.write(`${pagePath}: ${videos.filter((video) => video.progressed).length}/${videos.length} playing\n`);
  }

  const failed = results.flatMap((page) =>
    page.videos.filter((video) => video.error || video.readyState < 2 || video.paused || !video.progressed),
  );
  const missing = results.filter((page) => page.videos.length === 0);
  process.stdout.write(`${JSON.stringify({ baseUrl, pages: results, failed: failed.length, missing: missing.length })}\n`);
  if (failed.length || missing.length) process.exitCode = 1;
} finally {
  cdp?.socket.close();
  chrome.kill();
}
