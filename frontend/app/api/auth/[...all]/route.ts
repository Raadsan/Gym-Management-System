import type { NextRequest } from "next/server";

export const instant = false;

const API_ORIGIN = (
  process.env.API_PROXY_URL ||
  "http://127.0.0.1:8008"
).replace(/\/$/, "");

const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-authenticate",
  "proxy-authorization",
  "te",
  "trailers",
  "transfer-encoding",
  "upgrade",
  "host",
  "content-length",
]);

type RouteCtx = { params: Promise<{ all: string[] }> };

async function proxyAuth(request: NextRequest) {
  const incoming = new URL(request.url);
  const target = `${API_ORIGIN}${incoming.pathname}${incoming.search}`;

  try {
    const headers = new Headers();
    for (const [key, value] of request.headers.entries()) {
      if (HOP_BY_HOP.has(key.toLowerCase())) continue;
      headers.set(key, value);
    }
    headers.set("x-forwarded-host", incoming.host);
    headers.set(
      "x-forwarded-proto",
      incoming.protocol.replace(":", "") || "http"
    );
    headers.set(
      "x-forwarded-for",
      request.headers.get("x-forwarded-for") || "127.0.0.1"
    );

    const hasBody = request.method !== "GET" && request.method !== "HEAD";
    const body = hasBody ? Buffer.from(await request.arrayBuffer()) : undefined;

    const upstream = await fetch(target, {
      method: request.method,
      headers,
      body,
      redirect: "manual",
      ...(hasBody ? ({ duplex: "half" } as RequestInit) : {}),
    });

    const responseHeaders = new Headers();
    for (const [key, value] of upstream.headers.entries()) {
      const lower = key.toLowerCase();
      if (
        lower === "content-encoding" ||
        lower === "content-length" ||
        lower === "transfer-encoding"
      ) {
        continue;
      }
      responseHeaders.append(key, value);
    }

    const payload = Buffer.from(await upstream.arrayBuffer());
    return new Response(payload, {
      status: upstream.status,
      statusText: upstream.statusText,
      headers: responseHeaders,
    });
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Auth proxy failed";
    console.error("[api/auth proxy]", { target, message });
    return Response.json(
      {
        message: `Auth proxy error: ${message}. Is backend listening on ${API_ORIGIN}?`,
        code: "AUTH_PROXY_ERROR",
        target,
      },
      { status: 502 }
    );
  }
}

async function handle(request: NextRequest, ctx: RouteCtx) {
  // Next 16: params is async; must be awaited or the route returns empty 500.
  await ctx.params;
  return proxyAuth(request);
}

export const GET = handle;
export const POST = handle;
export const PUT = handle;
export const PATCH = handle;
export const DELETE = handle;
