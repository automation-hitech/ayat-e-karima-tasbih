import { NextResponse } from "next/server";
import { getStorageMode, getTasbihState } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = await getTasbihState();
    return NextResponse.json({
      ok: true,
      storage: getStorageMode(),
      persistent: getStorageMode() !== "ephemeral-fallback",
      totalCount: state.totalCount,
      liveUsers: state.liveUsers,
      totalParticipants: state.totalParticipants,
    });
  } catch (error) {
    console.error("GET /api/health error:", error);
    return NextResponse.json({ ok: false, error: "Store unavailable" }, { status: 500 });
  }
}
