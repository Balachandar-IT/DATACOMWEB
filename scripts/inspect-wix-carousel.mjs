import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const url = process.argv[2] || "https://www.dcom.com.sg/apple-products";
const componentId = process.argv[3] || "comp-lkuqzca2";
const outputBase = process.argv[4] || "apple-products-carousel";
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9900 + Math.floor(Math.random() * 80);
const userDataDir = path.join(os.tmpdir(), `datacom-carousel-${process.pid}-${Date.now()}`);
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
  for (let attempt = 0; attempt < 80; attempt += 1) {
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

let cdp;
try {
  await mkdir(reportRoot, { recursive: true });
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  await cdp.send("Page.navigate", { url });
  await delay(9000);

  const slides = [];
  for (let index = 0; index < 8; index += 1) {
    const state = await evaluate(cdp, `(() => {
      const root = document.getElementById(${JSON.stringify(componentId)});
      if (!root) throw new Error("Carousel not found: ${componentId}");
      root.scrollIntoView({ block: "center" });
      const rect = root.getBoundingClientRect();
      const images = Array.from(root.querySelectorAll("img")).map((image) => {
        const imageRect = image.getBoundingClientRect();
        return {
          alt: image.alt || "",
          src: image.currentSrc || image.src || "",
          originalUri: (() => {
            try { return JSON.parse(image.getAttribute("data-image-info") || "{}").imageData?.uri || ""; }
            catch { return ""; }
          })(),
          visible: imageRect.width > 2 && imageRect.height > 2 && getComputedStyle(image).visibility !== "hidden" && Number(getComputedStyle(image).opacity) > 0,
          x: Math.round(imageRect.x),
          y: Math.round(imageRect.y + window.scrollY),
          width: Math.round(imageRect.width),
          height: Math.round(imageRect.height),
        };
      });
      return {
        counter: (root.textContent || "").replace(/\\s+/g, " ").trim(),
        images,
        clip: { x: Math.max(0, rect.x + window.scrollX), y: Math.max(0, rect.y + window.scrollY), width: Math.max(1, rect.width), height: Math.max(1, rect.height), scale: 1 },
        buttonCount: root.querySelectorAll('[data-testid="gallery-nextButton"]').length,
      };
    })()`);
    slides.push(state);
    const screenshot = await cdp.send("Page.captureScreenshot", { format: "png", captureBeyondViewport: true, clip: state.clip });
    await writeFile(path.join(reportRoot, `${outputBase}-${index + 1}.png`), Buffer.from(screenshot.data, "base64"));
    await evaluate(cdp, `(() => {
      const root = document.getElementById(${JSON.stringify(componentId)});
      const button = root?.querySelector('[data-testid="gallery-nextButton"]');
      if (!button) return false;
      button.click();
      return true;
    })()`);
    await delay(1600);
  }
  await writeFile(path.join(reportRoot, `${outputBase}.json`), `${JSON.stringify({ url, componentId, slides }, null, 2)}\n`);
  process.stdout.write(`${componentId}: captured ${slides.length} states -> reports/${outputBase}.json\n`);
} finally {
  cdp?.socket.close();
  chrome.kill();
}
