import { NextRequest, NextResponse } from "next/server";
import { isValidUserId, recordHeartbeat } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { userId?: unknown };
    if (!isValidUserId(body.userId)) {
      return NextResponse.json(
        { error: "Invalid userId" },
        { status: 400 }
      );
    }

    const state = await recordHeartbeat(body.userId);
    return NextResponse.json(state, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("POST /api/heartbeat error:", error);
    return NextResponse.json(
      { error: "Failed to update live presence" },
      { status: 500 }
    );
  }
}
