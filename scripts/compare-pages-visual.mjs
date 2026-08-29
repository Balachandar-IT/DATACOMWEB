import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const mobile = process.argv[4] === "mobile";
const reportSuffix = mobile ? "-mobile" : "";
const oldUrl = process.argv[2] || "https://www.dcom.com.sg/about";
const migratedUrl = process.argv[3] || "https://www.datacom-sg.com/about";
const reportBase = process.argv[5] || new URL(oldUrl).pathname.replace(/^\/+|\/+$/g, "") || "home";
const pages = [
  { name: `${reportBase}-official${reportSuffix}`, url: oldUrl },
  { name: `${reportBase}-migrated${reportSuffix}`, url: migratedUrl },
];
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9500 + Math.floor(Math.random() * 300);
const userDataDir = path.join(os.tmpdir(), `datacom-page-compare-${process.pid}-${Date.now()}`);
const reportRoot = path.resolve("reports");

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
  await cdp.send("Network.enable");
  if (mobile) {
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

  for (const page of pages) {
    await cdp.send("Page.navigate", { url: page.url });
    await delay(6000);
    await evaluate(cdp, `(async () => {
      const height = Math.max(document.body.scrollHeight, document.documentElement.scrollHeight);
      for (let y = 0; y < height; y += 700) {
        window.scrollTo(0, y);
        await new Promise((resolve) => setTimeout(resolve, 180));
      }
      window.scrollTo(0, 0);
      await new Promise((resolve) => setTimeout(resolve, 1000));
      return { height };
    })()`);

    const media = await evaluate(cdp, `(() => {
      const roots = [document];
      document.querySelectorAll('.wix-original-snapshot').forEach((host) => {
        if (host.shadowRoot && getComputedStyle(host).display !== 'none') roots.push(host.shadowRoot);
      });
      return roots.flatMap((root) => Array.from(root.querySelectorAll('img, video')).map((element) => {
        const rect = element.getBoundingClientRect();
        return {
          tag: element.tagName.toLowerCase(),
          alt: element.getAttribute('alt') || '',
          src: element.currentSrc || element.src || element.getAttribute('src') || '',
          x: Math.round(rect.x),
          y: Math.round(rect.y + window.scrollY),
          width: Math.round(rect.width),
          height: Math.round(rect.height),
          visible: rect.width > 1 && rect.height > 1 && getComputedStyle(element).display !== 'none',
        };
      }));
    })()`);
    const content = await evaluate(cdp, `(() => Array.from(document.querySelectorAll('h1, h2, p, .promotion-hero')).map((element) => {
      const rect = element.getBoundingClientRect();
      const style = getComputedStyle(element);
      return {
        tag: element.tagName.toLowerCase(),
        text: (element.textContent || '').replace(/\\s+/g, ' ').trim(),
        x: Math.round(rect.x),
        y: Math.round(rect.y + window.scrollY),
        width: Math.round(rect.width),
        height: Math.round(rect.height),
        color: style.color,
        display: style.display,
        opacity: style.opacity,
        visibility: style.visibility,
        position: style.position,
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
      };
    }).filter((item) => item.text))()`);
    const metrics = await cdp.send("Page.getLayoutMetrics");
    const width = Math.ceil(metrics.cssContentSize.width);
    const height = Math.ceil(metrics.cssContentSize.height);
    const screenshot = await cdp.send("Page.captureScreenshot", {
      format: "png",
      captureBeyondViewport: true,
      clip: { x: 0, y: 0, width, height, scale: 1 },
    });
    await writeFile(path.join(reportRoot, `${page.name}.png`), Buffer.from(screenshot.data, "base64"));
    await writeFile(path.join(reportRoot, `${page.name}.media.json`), `${JSON.stringify({ url: page.url, width, height, media, content }, null, 2)}\n`);
    process.stdout.write(`${page.name}: ${width}x${height}, ${media.length} media elements\n`);
  }
} finally {
  cdp?.socket.close();
  chrome.kill();
}
