"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Globe,
  Plus,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Users,
} from "lucide-react";

interface AdminState {
  totalCount: number;
  liveUsers: number;
  totalParticipants: number;
  resetVersion: number;
  storage: "redis" | "local-file" | "ephemeral-fallback";
}

const PRESET_AMOUNTS = [10, 33, 100, 500, 1000] as const;
const numberFormatter = new Intl.NumberFormat("en-US");

export default function AdminDashboard() {
  const [state, setState] = useState<AdminState | null>(null);
  const [customAmount, setCustomAmount] = useState("100");
  const [busy, setBusy] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "err"; text: string } | null>(null);

  const loadState = useCallback(async () => {
    try {
      const res = await fetch("/api/admin", { cache: "no-store" });
      if (!res.ok) throw new Error("Failed to fetch admin state");
      const data = (await res.json()) as AdminState;
      setState(data);
    } catch {
      setFeedback({ type: "err", text: "Could not reach server. Retrying..." });
    }
  }, []);

  useEffect(() => {
    void loadState();
    const interval = setInterval(() => {
      if (document.visibilityState === "visible") {
        void loadState();
      }
    }, 3000);
    return () => clearInterval(interval);
  }, [loadState]);

  const showToast = (type: "ok" | "err", text: string) => {
    setFeedback({ type, text });
  };

  const handleBulkAdd = async (amount: number) => {
    if (!Number.isFinite(amount) || amount < 1 || amount > 1_000_000) {
      showToast("err", "Enter a valid number between 1 and 1,000,000.");
      return;
    }

    setBusy(true);
    setConfirmReset(false);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "bulk_add", amount: Math.floor(amount) }),
        cache: "no-store",
      });
      const data = (await res.json()) as AdminState & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Bulk add failed");
      }
      setState(data);
      showToast(
        "ok",
        `Added +${numberFormatter.format(Math.floor(amount))} tasbih! Live total is now ${numberFormatter.format(data.totalCount)}.`
      );
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Bulk add failed.");
    } finally {
      setBusy(false);
    }
  };

  const handleCustomSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const parsed = Number.parseInt(customAmount.replace(/,/g, "").trim(), 10);
    void handleBulkAdd(parsed);
  };

  const handleReset = async () => {
    setBusy(true);
    try {
      const res = await fetch("/api/admin", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ action: "reset" }),
        cache: "no-store",
      });
      const data = (await res.json()) as AdminState & { error?: string };
      if (!res.ok) {
        throw new Error(data.error || "Reset failed");
      }
      setState(data);
      setConfirmReset(false);
      showToast("ok", "Tasbih reset to 0 live for everyone!");
    } catch (err) {
      showToast("err", err instanceof Error ? err.message : "Reset failed.");
    } finally {
      setBusy(false);
    }
  };

  return (
    <main className="tasbih-page admin-page">
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            ت
          </div>
          <div>
            <h1 className="brand-title">Tasbih Admin</h1>
            <p className="brand-subtitle">Live Control Panel</p>
          </div>
        </div>

        <div className="top-right">
          <Link href="/" className="admin-back-link">
            <ArrowLeft size={16} aria-hidden="true" />
            <span>Live Counter</span>
          </Link>
          <button
            type="button"
            className="icon-btn"
            onClick={() => void loadState()}
            aria-label="Refresh live stats"
            title="Refresh"
          >
            <RefreshCw size={16} aria-hidden="true" />
          </button>
        </div>
      </header>

      {feedback && (
        <div
          className={`admin-toast ${feedback.type === "err" ? "admin-toast--err" : "admin-toast--ok"}`}
          role="status"
          aria-live="polite"
          data-testid="admin-feedback"
        >
          <CheckCircle2 size={17} aria-hidden="true" />
          <span>{feedback.text}</span>
        </div>
      )}

      {/* Live Stats */}
      <section className="admin-card" aria-label="Live Statistics">
        <div className="admin-stats-grid">
          <div className="admin-stat admin-stat--primary">
            <span className="counter-label">
              <Globe size={14} aria-hidden="true" />
              Live Total Tasbih
            </span>
            <span className="counter-value" data-testid="admin-total-count">
              {state ? numberFormatter.format(state.totalCount) : "—"}
            </span>
          </div>

          <div className="admin-stat">
            <span className="counter-label">
              <Users size={14} aria-hidden="true" />
              Live Users
            </span>
            <span className="admin-stat-num" data-testid="admin-live-users">
              {state ? numberFormatter.format(state.liveUsers) : "—"}
            </span>
            <span className="counter-hint">
              {state ? `${numberFormatter.format(state.totalParticipants)} total` : ""}
            </span>
          </div>

          <div className="admin-stat">
            <span className="counter-label">
              <Database size={14} aria-hidden="true" />
              Storage
            </span>
            <span className="admin-stat-badge">
              {state?.storage === "redis"
                ? "Redis Cloud"
                : state?.storage === "local-file"
                  ? "Local File"
                  : state
                    ? "Fallback"
                    : "—"}
            </span>
            <span className="counter-hint">
              {state ? `Session #${state.resetVersion}` : ""}
            </span>
          </div>
        </div>
      </section>

      {/* Bulk Add Section */}
      <section className="admin-card" aria-label="Bulk Add Tasbih">
        <h2 className="admin-section-title">Add Tasbih in Bulk</h2>
        <p className="admin-section-desc">
          Instantly adds to the live global total shown to all employees.
        </p>

        <div className="preset-grid">
          {PRESET_AMOUNTS.map((amount) => (
            <button
              key={amount}
              type="button"
              className="preset-btn"
              disabled={busy}
              onClick={() => void handleBulkAdd(amount)}
              data-testid={`bulk-preset-${amount}`}
            >
              +{numberFormatter.format(amount)}
            </button>
          ))}
        </div>

        <form className="bulk-form" onSubmit={handleCustomSubmit}>
          <label htmlFor="custom-bulk-amount" className="sr-only">
            Custom tasbih count to add
          </label>
          <input
            id="custom-bulk-amount"
            type="number"
            inputMode="numeric"
            min={1}
            max={1000000}
            step={1}
            value={customAmount}
            onChange={(e) => setCustomAmount(e.target.value)}
            placeholder="e.g. 250"
            className="bulk-input"
            data-testid="custom-bulk-input"
            disabled={busy}
          />
          <button
            type="submit"
            className="bulk-submit-btn"
            disabled={busy}
            data-testid="custom-bulk-submit"
          >
            <Plus size={18} aria-hidden="true" />
            <span>Add to Total</span>
          </button>
        </form>
      </section>

      {/* Reset to Zero Section */}
      <section className="admin-card admin-card--danger" aria-label="Reset Counter">
        <div className="admin-danger-head">
          <ShieldAlert size={20} aria-hidden="true" />
          <h2 className="admin-section-title">Reset Tasbih to Zero</h2>
        </div>
        <p className="admin-section-desc">
          Resets the live global count and everyone&apos;s personal count to <strong>0</strong> across all devices automatically.
        </p>

        {!confirmReset ? (
          <button
            type="button"
            className="reset-trigger-btn"
            disabled={busy}
            onClick={() => setConfirmReset(true)}
            data-testid="admin-reset-trigger"
          >
            <RotateCcw size={18} aria-hidden="true" />
            <span>Reset All Counts to Zero</span>
          </button>
        ) : (
          <div className="reset-confirm-box" role="alert">
            <p className="reset-confirm-text">
              Confirm live reset? All employees&apos; screens will update to 0 within seconds.
            </p>
            <div className="reset-confirm-actions">
              <button
                type="button"
                className="reset-confirm-yes"
                disabled={busy}
                onClick={() => void handleReset()}
                data-testid="admin-reset-confirm"
              >
                {busy ? "Resetting..." : "Yes, Reset to 0"}
              </button>
              <button
                type="button"
                className="reset-confirm-cancel"
                disabled={busy}
                onClick={() => setConfirmReset(false)}
              >
                Cancel
              </button>
            </div>
          </div>
        )}
      </section>
    </main>
  );
}
