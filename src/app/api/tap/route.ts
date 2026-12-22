import { NextRequest, NextResponse } from "next/server";
import { isValidUserId, recordTasbihTap } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { userId?: unknown; count?: unknown };
    if (!isValidUserId(body.userId)) {
      return NextResponse.json(
        { error: "Invalid userId" },
        { status: 400 }
      );
    }

    const rawCount = typeof body.count === "number" ? body.count : 1;
    if (!Number.isFinite(rawCount) || rawCount < 1 || rawCount > 50) {
      return NextResponse.json(
        { error: "Count must be an integer between 1 and 50" },
        { status: 400 }
      );
    }

    const state = await recordTasbihTap(body.userId, Math.floor(rawCount));
    return NextResponse.json(state, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("POST /api/tap error:", error);
    return NextResponse.json(
      { error: "Failed to register tasbih tap" },
      { status: 500 }
    );
  }
}
