import { writeFile } from "node:fs/promises";
import path from "node:path";

const url = process.argv[2] || "https://www.dcom.com.sg/home";
const html = await (await fetch(url)).text();
const match = html.match(/<script type="application\/json" id="wix-warmup-data">([\s\S]*?)<\/script>/);
if (!match) throw new Error("Official Wix warmup data was not found");
const data = JSON.parse(match[1]);
const matches = [];

function visit(value, trail = []) {
  if (!value || typeof value !== "object") return;
  if (Array.isArray(value)) {
    value.forEach((item, index) => visit(item, [...trail, index]));
    return;
  }
  for (const [key, child] of Object.entries(value)) {
    const nextTrail = [...trail, key];
    if (key.includes("comp-lgwzv4p4") || (typeof child === "string" && child.includes("comp-lgwzv4p4"))) {
      matches.push({ trail: nextTrail, value: child });
    }
    visit(child, nextTrail);
  }
}

visit(data);
const report = {
  url,
  appIds: Object.keys(data.appsWarmupData || {}),
  matches,
};
const destination = path.resolve("reports/official-home-slicebox-config.json");
await writeFile(destination, `${JSON.stringify(report, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ appIds: report.appIds, matchTrails: matches.map((item) => item.trail.join(".")) }, null, 2)}\n`);
