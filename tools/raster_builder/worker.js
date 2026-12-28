// Cloudflare Worker: CORS + HTTP Range proxy for 0Quake/SeismologyMaps Releases
// Deploy this on Cloudflare Workers (Free plan, no credit card required).

const ALLOWED_REPO = "https://github.com/0Quake/SeismologyMaps/releases/download/";

export default {
  async fetch(request) {
    if (request.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET, HEAD, OPTIONS",
          "Access-Control-Allow-Headers": "Range, If-Match, If-None-Match",
          "Access-Control-Max-Age": "86400",
        },
      });
    }

    if (request.method !== "GET" && request.method !== "HEAD") {
      return new Response("Method Not Allowed", { status: 405 });
    }

    const url = new URL(request.url);
    const relPath = url.pathname.replace(/^\/+/, "");
    if (!relPath || relPath.includes("..") || !relPath.endsWith(".pmtiles")) {
      return new Response("Not Found", { status: 404 });
    }

    const targetUrl = ALLOWED_REPO + relPath;
    const headers = new Headers();
    const range = request.headers.get("Range");
    if (range) headers.set("Range", range);
    const ifNoneMatch = request.headers.get("If-None-Match");
    if (ifNoneMatch) headers.set("If-None-Match", ifNoneMatch);

    const upstream = await fetch(targetUrl, {
      method: request.method,
      headers,
      redirect: "follow",
    });

    const respHeaders = new Headers(upstream.headers);
    respHeaders.set("Access-Control-Allow-Origin", "*");
    respHeaders.set(
      "Access-Control-Expose-Headers",
      "Accept-Ranges, Content-Range, Content-Length, ETag"
    );
    respHeaders.set("Cache-Control", "public, max-age=86400");

    return new Response(upstream.body, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: respHeaders,
    });
  },
};
