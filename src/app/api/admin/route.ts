import { NextRequest, NextResponse } from "next/server";
import { adminBulkAdd, adminResetAll, getTasbihState } from "@/lib/store";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const state = await getTasbihState();
    return NextResponse.json(state, {
      headers: {
        "Cache-Control": "no-store, no-cache, must-revalidate",
      },
    });
  } catch (error) {
    console.error("GET /api/admin error:", error);
    return NextResponse.json(
      { error: "Failed to load admin state" },
      { status: 500 }
    );
  }
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { action?: unknown; amount?: unknown };

    if (body.action === "reset") {
      const state = await adminResetAll();
      return NextResponse.json(state, {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    if (body.action === "bulk_add") {
      const rawAmount = typeof body.amount === "number" ? body.amount : Number(body.amount);
      if (!Number.isFinite(rawAmount) || rawAmount < 1 || rawAmount > 1_000_000) {
        return NextResponse.json(
          { error: "Amount must be a whole number between 1 and 1,000,000" },
          { status: 400 }
        );
      }

      const state = await adminBulkAdd(Math.floor(rawAmount));
      return NextResponse.json(state, {
        headers: {
          "Cache-Control": "no-store, no-cache, must-revalidate",
        },
      });
    }

    return NextResponse.json(
      { error: "Invalid action. Expected 'reset' or 'bulk_add'." },
      { status: 400 }
    );
  } catch (error) {
    console.error("POST /api/admin error:", error);
    return NextResponse.json(
      { error: "Failed to perform admin action" },
      { status: 500 }
    );
  }
}
