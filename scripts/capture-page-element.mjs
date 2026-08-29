import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const [url, selector, outputFile, hoverSelector, viewportMode] = process.argv.slice(2);
const mobile = viewportMode === "mobile";
if (!url || !selector || !outputFile) {
  throw new Error("Usage: node scripts/capture-page-element.mjs <url> <selector> <output-file> [hover-selector] [mobile]");
}

const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9800 + Math.floor(Math.random() * 100);
const userDataDir = path.join(os.tmpdir(), `datacom-element-capture-${process.pid}-${Date.now()}`);
const destination = path.resolve(outputFile);

const chrome = spawn(chromePath, [
  "--headless=new",
  "--disable-gpu",
  "--hide-scrollbars",
  `--window-size=${mobile ? "390,844" : "1440,1000"}`,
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
  const result = await cdp.send("Runtime.evaluate", {
    expression,
    returnByValue: true,
    awaitPromise: true,
  });
  if (result.exceptionDetails) throw new Error(result.exceptionDetails.text || "Browser evaluation failed");
  return result.result.value;
}

let cdp;
try {
  await mkdir(path.dirname(destination), { recursive: true });
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  if (mobile) {
    await cdp.send("Network.enable");
    await cdp.send("Network.setUserAgentOverride", {
      userAgent: "Mozilla/5.0 (Linux; Android 15; Pixel 9 Pro) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36",
    });
  }
  await cdp.send("Emulation.setDeviceMetricsOverride", {
    width: mobile ? 390 : 1440,
    height: mobile ? 844 : 1000,
    deviceScaleFactor: 1,
    mobile,
  });
  await cdp.send("Page.navigate", { url });
  await delay(9000);

  const capture = await evaluate(cdp, `(async () => {
    const target = document.querySelector(${JSON.stringify(selector)});
    if (!target) throw new Error("Element not found: ${selector}");
    target.scrollIntoView({ block: "center" });
    await new Promise((resolve) => setTimeout(resolve, 2500));
    document.querySelectorAll("body *").forEach((element) => {
      if (element === target || element.contains(target) || target.contains(element)) return;
      const style = getComputedStyle(element);
      if (style.position === "fixed" && Number.parseInt(style.zIndex || "0", 10) > 10) {
        element.style.setProperty("visibility", "hidden", "important");
      }
    });
    await new Promise((resolve) => setTimeout(resolve, 250));
    const rect = target.getBoundingClientRect();
    const hoverTarget = ${JSON.stringify(hoverSelector || "")} ? document.querySelector(${JSON.stringify(hoverSelector || "")}) : null;
    const hoverRect = hoverTarget?.getBoundingClientRect();
    return {
      clip: {
        x: Math.max(0, rect.x + window.scrollX),
        y: Math.max(0, rect.y + window.scrollY),
        width: Math.max(1, rect.width),
        height: Math.max(1, rect.height),
        scale: 1,
      },
      hover: hoverRect ? {
        x: hoverRect.x + Math.min(hoverRect.width / 2, 30),
        y: hoverRect.y + Math.min(hoverRect.height / 2, 30),
      } : null,
      controls: Array.from(target.querySelectorAll(".wix-blog-carousel-arrow")).map((control) => {
        const controlRect = control.getBoundingClientRect();
        const style = getComputedStyle(control);
        return {
          className: control.className,
          x: Math.round(controlRect.x),
          y: Math.round(controlRect.y),
          width: Math.round(controlRect.width),
          height: Math.round(controlRect.height),
          opacity: style.opacity,
          visibility: style.visibility,
          zIndex: style.zIndex,
        };
      }),
    };
  })()`);
  if (capture.hover) {
    await cdp.send("Input.dispatchMouseEvent", {
      type: "mouseMoved",
      x: capture.hover.x,
      y: capture.hover.y,
    });
    await delay(700);
  }
  const screenshot = await cdp.send("Page.captureScreenshot", {
    format: "png",
    captureBeyondViewport: true,
    clip: capture.clip,
  });
  await writeFile(destination, Buffer.from(screenshot.data, "base64"));
  process.stdout.write(`${selector}: ${Math.round(capture.clip.width)}x${Math.round(capture.clip.height)} -> ${destination}\n`);
  if (capture.controls.length) process.stdout.write(`${JSON.stringify(capture.controls)}\n`);
} finally {
  cdp?.socket.close();
  chrome.kill();
}
