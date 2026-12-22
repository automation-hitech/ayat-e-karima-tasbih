import { NextRequest, NextResponse } from "next/server";
import { getTasbihState, isValidUserId } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET(request: NextRequest) {
  try {
    const userId = request.nextUrl.searchParams.get("userId") ?? undefined;
    const validUserId = userId && isValidUserId(userId) ? userId : undefined;
    const state = await getTasbihState(validUserId);
    return NextResponse.json(state, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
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
