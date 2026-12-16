import type { NextRequest } from "next/server";

export const dynamic = "force-dynamic";

const API_ORIGIN = (
  process.env.API_PROXY_URL ||
  "http://127.0.0.1:8008"
).replace(/\/$/, "");

async function proxyAuth(request: NextRequest) {
  const incoming = new URL(request.url);
  const target = `${API_ORIGIN}${incoming.pathname}${incoming.search}`;

  const headers = new Headers(request.headers);
  headers.delete("host");
  headers.set("x-forwarded-host", incoming.host);
  headers.set(
    "x-forwarded-proto",
    incoming.protocol.replace(":", "") || "http"
  );
  headers.set("x-forwarded-for", request.headers.get("x-forwarded-for") || "127.0.0.1");

  const init: RequestInit = {
    method: request.method,
    headers,
    redirect: "manual",
  };

  if (request.method !== "GET" && request.method !== "HEAD") {
    init.body = await request.arrayBuffer();
  }

  const upstream = await fetch(target, init);
  const responseHeaders = new Headers(upstream.headers);
  // Avoid compressed-body mismatches when Next re-encodes.
  responseHeaders.delete("content-encoding");
  responseHeaders.delete("content-length");

  return new Response(upstream.body, {
    status: upstream.status,
    statusText: upstream.statusText,
    headers: responseHeaders,
  });
}

export async function GET(
  request: NextRequest,
  _ctx: { params: Promise<{ all: string[] }> }
) {
  return proxyAuth(request);
}

export async function POST(
  request: NextRequest,
  _ctx: { params: Promise<{ all: string[] }> }
) {
  return proxyAuth(request);
}

export async function PUT(
  request: NextRequest,
  _ctx: { params: Promise<{ all: string[] }> }
) {
  return proxyAuth(request);
}

export async function PATCH(
  request: NextRequest,
  _ctx: { params: Promise<{ all: string[] }> }
) {
  return proxyAuth(request);
}

export async function DELETE(
  request: NextRequest,
  _ctx: { params: Promise<{ all: string[] }> }
) {
  return proxyAuth(request);
}
