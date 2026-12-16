import { NextResponse } from "next/server";

export const instant = false;

const API_ORIGIN = (
  process.env.API_PROXY_URL ||
  "http://127.0.0.1:8008"
).replace(/\/$/, "");

export async function GET() {
  try {
    const res = await fetch(`${API_ORIGIN}/health`, {
      cache: "no-store",
    });
    const text = await res.text();
    return new NextResponse(text, {
      status: res.status,
      headers: { "content-type": res.headers.get("content-type") || "application/json" },
    });
  } catch (error) {
    return NextResponse.json(
      {
        ok: false,
        message:
          error instanceof Error ? error.message : "Backend unreachable",
        target: `${API_ORIGIN}/health`,
      },
      { status: 502 }
    );
  }
}
