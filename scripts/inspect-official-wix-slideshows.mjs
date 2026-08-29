import { spawn } from "node:child_process";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const audit = JSON.parse(await readFile(path.resolve("reports/official-wix-widget-audit.json"), "utf8"));
const pages = audit.affectedPages.map((page) => page.finalUrl || `${audit.origin}${page.pathname}`);
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9950 + Math.floor(Math.random() * 35);
const userDataDir = path.join(os.tmpdir(), `datacom-wix-slideshows-${process.pid}-${Date.now()}`);
const reportPath = path.resolve("reports/official-wix-slideshows.json");
const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  "--window-size=1440,1000",
  `--remote-debugging-port=${port}`,
  `--user-data-dir=${userDataDir}`,
  "about:blank",
], { stdio: "ignore", windowsHide: true });

const delay = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function waitForDebugger() {
  for (let attempt = 0; attempt < 100; attempt += 1) {
    try {
      const response = await fetch(`http://127.0.0.1:${port}/json/version`);
      if (response.ok) return;
    } catch {}
    await delay(100);
  }
  throw new Error("Chrome debugging endpoint did not start");
}

async function openCdp() {
  const response = await fetch(`http://127.0.0.1:${port}/json/new?about%3Ablank`, { method: "PUT" });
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
    const handlers = pending.get(message.id);
    pending.delete(message.id);
    if (message.error) handlers.reject(new Error(message.error.message));
    else handlers.resolve(message.result);
  });
  function send(method, params = {}) {
    const id = ++nextId;
    socket.send(JSON.stringify({ id, method, params }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }
  return { socket, send };
}

async function evaluate(cdp, expression) {
  const result = await cdp.send("Runtime.evaluate", { expression, returnByValue: true, awaitPromise: true });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "Browser evaluation failed");
  return result.result.value;
}

const inspectExpression = `(() => {
  const visible = (element) => {
    const rect = element.getBoundingClientRect();
    const style = getComputedStyle(element);
    return rect.width > 2 && rect.height > 2 && style.display !== "none" && style.visibility !== "hidden" && Number(style.opacity) > 0;
  };
  const roots = Array.from(document.querySelectorAll('.wixui-slideshow, [data-testid="slide-show-gallery-items"]'));
  return {
    url: location.href,
    title: document.title,
    iframes: Array.from(document.querySelectorAll('iframe')).map((frame) => ({
      id: frame.id || frame.parentElement?.id || "",
      title: frame.title || "",
      src: frame.src || "",
      visible: visible(frame),
    })),
    roots: roots.map((root) => ({
      id: root.id,
      className: root.className,
      text: (root.textContent || "").replace(/\\s+/g, " ").trim(),
      testIds: [...new Set(Array.from(root.querySelectorAll('[data-testid]')).map((node) => node.getAttribute('data-testid')).filter(Boolean))],
      buttons: Array.from(root.querySelectorAll('button,[role="button"]')).map((button) => ({
        tag: button.tagName,
        testId: button.getAttribute('data-testid') || "",
        ariaLabel: button.getAttribute('aria-label') || "",
        className: button.className,
        text: (button.textContent || "").replace(/\\s+/g, " ").trim(),
        visible: visible(button),
      })),
      images: Array.from(root.querySelectorAll('img')).map((image) => ({
        alt: image.alt || "",
        src: image.currentSrc || image.src || "",
        originalUri: (() => { try { return JSON.parse(image.parentElement?.getAttribute('data-image-info') || image.getAttribute('data-image-info') || '{}').imageData?.uri || ""; } catch { return ""; } })(),
        visible: visible(image),
      })),
    })),
  };
})()`;

let cdp;
try {
  await mkdir(path.dirname(reportPath), { recursive: true });
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  const results = [];
  for (const url of pages) {
    await cdp.send("Page.navigate", { url });
    await delay(8500);
    const initial = await evaluate(cdp, inspectExpression);
    const timeline = [];
    let previousSignature = "";
    const startedAt = Date.now();
    for (let sample = 0; sample < 48; sample += 1) {
      const state = await evaluate(cdp, `(() => Array.from(document.querySelectorAll('.wixui-slideshow, [data-testid="slide-show-gallery-items"]')).map((root) => ({ id: root.id, text: (root.textContent || '').replace(/\\s+/g, ' ').trim(), images: Array.from(root.querySelectorAll('img')).filter((image) => { const rect = image.getBoundingClientRect(); const style = getComputedStyle(image); return rect.width > 2 && rect.height > 2 && style.visibility !== 'hidden' && Number(style.opacity) > 0; }).map((image) => image.currentSrc || image.src || '') })))()`);
      const signature = JSON.stringify(state);
      if (signature !== previousSignature) {
        timeline.push({ elapsedMs: Date.now() - startedAt, state });
        previousSignature = signature;
      }
      await delay(250);
    }
    results.push({ ...initial, timeline });
    process.stdout.write(`${new URL(url).pathname}: ${initial.roots.length} slideshow root(s), ${initial.iframes.length} iframe(s), ${timeline.length} timed state(s)\n`);
  }
  await writeFile(reportPath, `${JSON.stringify({ generatedAt: new Date().toISOString(), results }, null, 2)}\n`);
  process.stdout.write(`Wrote ${reportPath}\n`);
} finally {
  cdp?.socket.close();
  chrome.kill();
}
