import { spawn } from "node:child_process";
import { writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

const origin = process.argv[2] || "https://www.datacom-sg.com";
const chromePath = process.env.CHROME_PATH || "C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe";
const port = 9890 + Math.floor(Math.random() * 50);
const userDataDir = path.join(os.tmpdir(), `datacom-carousel-verify-${process.pid}-${Date.now()}`);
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
  if (result.exceptionDetails) throw new Error(JSON.stringify(result.exceptionDetails));
  return result.result.value;
}

const stateExpression = `(() => {
  const host = document.querySelector('.wix-original-snapshot');
  const root = host?.shadowRoot;
  const carousel = root?.querySelector('[data-migrated-carousel]');
  const track = carousel?.querySelector('[data-carousel-track]');
  const slides = carousel ? Array.from(carousel.querySelectorAll('[data-carousel-slide]')) : [];
  const buttons = carousel ? Array.from(carousel.querySelectorAll('[data-carousel-button]')) : [];
  return {
    found: Boolean(carousel),
    interval: carousel?.getAttribute('data-carousel-interval') || '',
    slideCount: slides.length,
    uniqueImages: new Set(slides.map((slide) => slide.querySelector('img')?.src || '')).size,
    localOnly: slides.every((slide) => (slide.querySelector('img')?.src || '').startsWith(location.origin + '/assets/')),
    transform: track?.style.transform || getComputedStyle(track).transform,
    active: slides.findIndex((slide) => slide.hasAttribute('data-active')),
    buttonOpacity: buttons.map((button) => getComputedStyle(button).opacity),
    buttonSize: buttons.map((button) => ({ width: Math.round(button.getBoundingClientRect().width), height: Math.round(button.getBoundingClientRect().height) })),
  };
})()`;

let cdp;
try {
  await waitForDebugger();
  cdp = await openCdp();
  await cdp.send("Page.enable");
  await cdp.send("Runtime.enable");
  const results = [];
  for (const mode of [
    { name: "desktop", width: 1440, height: 1000, mobile: false },
    { name: "mobile", width: 390, height: 844, mobile: true },
  ]) {
    await cdp.send("Emulation.setDeviceMetricsOverride", {
      width: mode.width,
      height: mode.height,
      deviceScaleFactor: 1,
      mobile: mode.mobile,
    });
    for (const pathname of ["/home", "/apple-products"]) {
      await cdp.send("Page.navigate", { url: `${origin}${pathname}` });
      await delay(6500);
      const initial = await evaluate(cdp, stateExpression);
      await delay(3400);
      const automatic = await evaluate(cdp, stateExpression);
      const focused = await evaluate(cdp, `(() => {
        const root = document.querySelector('.wix-original-snapshot')?.shadowRoot;
        const button = root?.querySelector('[data-carousel-button="next"]');
        button?.focus();
        return button ? { opacity: getComputedStyle(button).opacity, width: Math.round(button.getBoundingClientRect().width), height: Math.round(button.getBoundingClientRect().height) } : null;
      })()`);
      await evaluate(cdp, `document.querySelector('.wix-original-snapshot')?.shadowRoot?.querySelector('[data-carousel-button="next"]')?.click()`);
      await delay(1000);
      const manual = await evaluate(cdp, stateExpression);
      results.push({ mode: mode.name, pathname, initial, automatic, focused, manual });
      process.stdout.write(`${mode.name} ${pathname}: ${initial.slideCount} slides, auto ${initial.active}->${automatic.active}, manual ->${manual.active}, local=${initial.localOnly}\n`);
    }
  }
  await writeFile(path.resolve("reports/migrated-carousel-verification.json"), `${JSON.stringify({ generatedAt: new Date().toISOString(), origin, results }, null, 2)}\n`);
} finally {
  cdp?.socket.close();
  chrome.kill();
}
