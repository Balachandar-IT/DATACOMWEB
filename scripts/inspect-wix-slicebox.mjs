import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] || "https://www.dcom.com.sg/home";
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9986 + Math.floor(Math.random() * 10);
const userDataDir = path.join(os.tmpdir(), `datacom-slicebox-${process.pid}-${Date.now()}`);
const reportRoot = path.resolve("reports");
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
  function send(method, params = {}, sessionId) {
    const id = ++nextId;
    socket.send(JSON.stringify({ id, method, params, ...(sessionId ? { sessionId } : {}) }));
    return new Promise((resolve, reject) => pending.set(id, { resolve, reject }));
  }
  return { socket, send };
}

async function evaluate(cdp, expression, contextId, sessionId) {
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    ...(contextId ? { contextId } : {}),
    returnByValue: true,
    awaitPromise: true,
  }, sessionId);
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

function flattenFrames(node, output = []) {
  output.push(node.frame);
  for (const child of node.childFrames || []) flattenFrames(child, output);
  return output;
}

let cdp;
try {
  await mkdir(reportRoot, { recursive: true });
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url });
  await delay(10000);

  const frameTree = await cdp.send("Page.getFrameTree");
  const frames = flattenFrames(frameTree.frameTree);
  const frame = frames.find((candidate) => candidate.url.includes("slicebox") || candidate.url.includes("parastorage"));
  const targets = (await cdp.send("Target.getTargets")).targetInfos;
  const iframeTarget = targets.find((target) => target.type === "iframe" && (target.url.includes("slicebox") || target.url.includes("parastorage")));
  if (!frame && !iframeTarget) throw new Error(`Wix slicebox iframe was not found. Frames: ${JSON.stringify(frames.map(({ id, url: frameUrl, name }) => ({ id, url: frameUrl, name })))} Targets: ${JSON.stringify(targets.map(({ targetId, type, url: targetUrl }) => ({ targetId, type, url: targetUrl })))}`);
  let contextId;
  let sessionId;
  if (frame) {
    const world = await cdp.send("Page.createIsolatedWorld", {
      frameId: frame.id,
      worldName: `datacom-slicebox-inspector-${Date.now()}`,
      grantUniveralAccess: true,
    });
    contextId = world.executionContextId;
  } else {
    const attached = await cdp.send("Target.attachToTarget", { targetId: iframeTarget.targetId, flatten: true });
    sessionId = attached.sessionId;
    await cdp.send("Runtime.enable", {}, sessionId);
  }
  const detail = await evaluate(cdp, `(() => ({
    url: location.href,
    html: document.documentElement.outerHTML,
    text: (document.body?.textContent || '').replace(/\\s+/g, ' ').trim(),
    images: Array.from(document.images).map((image) => ({ src: image.currentSrc || image.src || '', alt: image.alt || '', className: image.className, parentClass: image.parentElement?.className || '', parentStyle: image.parentElement?.getAttribute('style') || '' })),
    links: Array.from(document.links).map((link) => ({ href: link.href, text: (link.textContent || '').replace(/\\s+/g, ' ').trim(), className: link.className })),
    scripts: Array.from(document.scripts).map((script) => script.src || script.textContent?.slice(0, 500) || ''),
    resources: performance.getEntriesByType('resource').map((entry) => entry.name),
  }))()`, contextId, sessionId);

  const timeline = [];
  let prior = "";
  const startedAt = Date.now();
  for (let sample = 0; sample < 80; sample += 1) {
    const state = await evaluate(cdp, `(() => ({
      plugin: (() => {
        const plugin = window.jQuery?.('#sb-slider')?.data?.('slicebox');
        if (!plugin) return null;
        return Object.fromEntries(Object.keys(plugin).filter((key) => ['string','number','boolean'].includes(typeof plugin[key])).map((key) => [key, plugin[key]]));
      })(),
      slides: Array.from(document.querySelectorAll('#sb-slider > li')).map((slide, index) => ({ index, className: slide.className, style: slide.getAttribute('style') || '' })),
      slices: Array.from(document.querySelectorAll('.sb-slices > div, [class*="sb-cube"]')).map((slice) => ({ className: slice.className, style: slice.getAttribute('style') || '', backgroundImage: getComputedStyle(slice).backgroundImage, opacity: getComputedStyle(slice).opacity, transform: getComputedStyle(slice).transform })),
      images: Array.from(document.images).map((image) => {
        const style = getComputedStyle(image);
        const parent = image.parentElement;
        const parentStyle = parent ? getComputedStyle(parent) : null;
        return {
          src: image.currentSrc || image.src || '',
          className: image.className,
          opacity: style.opacity,
          display: style.display,
          visibility: style.visibility,
          parentClass: parent?.className || '',
          parentOpacity: parentStyle?.opacity || '',
          parentDisplay: parentStyle?.display || '',
          parentTransform: parentStyle?.transform || '',
        };
      }),
      htmlClass: document.documentElement.className,
      bodyClass: document.body?.className || '',
    }))()`, contextId, sessionId);
    const signature = JSON.stringify(state);
    if (signature !== prior) {
      timeline.push({ elapsedMs: Date.now() - startedAt, state });
      prior = signature;
    }
    await delay(250);
  }

  const mainState = await evaluate(cdp, `(() => {
    const root = document.getElementById('comp-lgwzv4p4');
    const rect = root.getBoundingClientRect();
    root.scrollIntoView({ block: 'center' });
    return { clip: { x: Math.max(0, rect.x + scrollX), y: Math.max(0, rect.y + scrollY), width: Math.max(1, rect.width), height: Math.max(1, rect.height), scale: 1 } };
  })()`);
  const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: mainState.clip });
  await writeFile(path.join(reportRoot, "official-home-slicebox.png"), Buffer.from(screenshot.data, "base64"));
  await writeFile(path.join(reportRoot, "official-home-slicebox.json"), `${JSON.stringify({ frame, iframeTarget, detail, timeline }, null, 2)}\n`);
  process.stdout.write(`Captured ${detail.images.length} image(s), ${timeline.length} state changes -> reports/official-home-slicebox.json\n`);
} finally {
  cdp?.socket.close();
  chrome.kill();
}
