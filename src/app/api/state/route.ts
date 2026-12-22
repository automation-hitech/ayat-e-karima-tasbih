import { NextRequest, NextResponse } from "next/server";
import { getTasbihState, isValidUserId } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId") ?? undefined;
    const validUserId = userId && isValidUserId(userId) ? userId : undefined;
    const state = await getTasbihState(validUserId);

    // When polling global state without userId, allow Vercel Edge CDN to cache
    // for 2s so 100+ concurrent employees share a single backend read every 2s.
    const cacheHeader = validUserId
      ? "no-store, no-cache, must-revalidate"
      : "public, s-maxage=2, stale-while-revalidate=3";

    return NextResponse.json(state, {
      headers: {
        "Cache-Control": cacheHeader,
      },
    });
  } catch (error) {
    console.error("GET /api/state error:", error);
    return NextResponse.json(
      { error: "Failed to load tasbih state" },
      { status: 500 }
    );
  }
}
