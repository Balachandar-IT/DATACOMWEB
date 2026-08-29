import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import path from "node:path";
import { Readable } from "node:stream";

export const dynamic = "force-dynamic";

type RouteContext = {
  params: Promise<{ videoId: string }> | { videoId: string };
};

async function resolveVideo(context: RouteContext) {
  const params = await context.params;
  const videoId = params.videoId;
  if (!/^[a-f0-9]{6}_[a-f0-9]{32}$/i.test(videoId)) return null;
  const filePath = path.join(process.cwd(), "public", "assets", "wix-videos", `${videoId}.mp4`);
  try {
    const file = await stat(filePath);
    if (!file.isFile()) return null;
    return { filePath, size: file.size };
  } catch {
    return null;
  }
}

function baseHeaders(size: number): Record<string, string> {
  return {
    "accept-ranges": "bytes",
    "cache-control": "public, max-age=31536000, immutable",
    "content-type": "video/mp4",
    "content-length": String(size),
  };
}

export async function HEAD(_request: Request, context: RouteContext) {
  const video = await resolveVideo(context);
  if (!video) return new Response(null, { status: 404 });
  return new Response(null, { headers: baseHeaders(video.size) });
}

export async function GET(request: Request, context: RouteContext) {
  const video = await resolveVideo(context);
  if (!video) return new Response("Video not found", { status: 404 });
  const range = request.headers.get("range")?.match(/^bytes=(\d*)-(\d*)$/i);
  let start = 0;
  let end = video.size - 1;

  if (range) {
    if (range[1]) start = Number(range[1]);
    if (range[2]) end = Math.min(Number(range[2]), video.size - 1);
    if (!Number.isSafeInteger(start) || !Number.isSafeInteger(end) || start < 0 || end < start || start >= video.size) {
      return new Response(null, {
        status: 416,
        headers: { "content-range": `bytes */${video.size}` },
      });
    }
  }

  const length = end - start + 1;
  const stream = createReadStream(video.filePath, { start, end });
  const headers = baseHeaders(length);
  if (range) headers["content-range"] = `bytes ${start}-${end}/${video.size}`;

  return new Response(Readable.toWeb(stream) as ReadableStream, {
    status: range ? 206 : 200,
    headers,
  });
}
