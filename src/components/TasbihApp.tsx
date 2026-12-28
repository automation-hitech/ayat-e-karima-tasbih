"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { Globe, Moon, Sun, User, Users, Vibrate, VibrateOff, Wifi, WifiOff } from "lucide-react";

interface ApiState {
  totalCount: number;
  personalCount: number;
  liveUsers: number;
  totalParticipants: number;
  resetVersion?: number;
  storage: "redis" | "local-file" | "ephemeral-fallback";
  serverTime: number;
}

const STORAGE_KEYS = {
  userId: "tasbih_ayat_karima_user_id",
  personalCount: "tasbih_ayat_karima_personal_count",
  pendingTaps: "tasbih_ayat_karima_pending_taps",
  lastGlobalCount: "tasbih_ayat_karima_last_global_count",
  resetVersion: "tasbih_ayat_karima_reset_version",
  theme: "tasbih_ayat_karima_theme",
  haptic: "tasbih_ayat_karima_haptic",
} as const;

const COOKIE_USER_ID = "tasbih_uid";

function readCookie(name: string): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie.match(new RegExp(`(?:^|; )${name}=([^;]*)`));
  return match ? decodeURIComponent(match[1]) : null;
}

function writeCookie(name: string, value: string): void {
  if (typeof document === "undefined") return;
  const maxAge = 60 * 60 * 24 * 365 * 5; // 5 years
  document.cookie = `${name}=${encodeURIComponent(value)}; path=/; max-age=${maxAge}; SameSite=Lax`;
}

function generateUserId(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== "undefined" && crypto.getRandomValues) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i++) {
      bytes[i] = Math.floor(Math.random() * 256);
    }
  }
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, "0")).join("");
  return `u_${hex}`;
}

function getOrCreateUserId(): string {
  let existing: string | null = null;
  try {
    existing = localStorage.getItem(STORAGE_KEYS.userId);
  } catch {
    existing = null;
  }
  if (!existing) {
    existing = readCookie(COOKIE_USER_ID);
  }
  if (!existing || !/^[a-zA-Z0-9_-]{8,64}$/.test(existing)) {
    existing = generateUserId();
  }
  try {
    localStorage.setItem(STORAGE_KEYS.userId, existing);
  } catch {
    // ignore storage errors
  }
  writeCookie(COOKIE_USER_ID, existing);
  return existing;
}

function readStoredInt(key: string): number {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return 0;
    const parsed = Number.parseInt(raw, 10);
    return Number.isFinite(parsed) && parsed > 0 ? parsed : 0;
  } catch {
    return 0;
  }
}

function writeStoredInt(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(Math.max(0, Math.floor(value))));
  } catch {
    // ignore storage quota errors
  }
}

const numberFormatter = new Intl.NumberFormat("en-US");

export default function TasbihApp() {
  const [hydrated, setHydrated] = useState(false);
  const [totalCount, setTotalCount] = useState(0);
  const [personalCount, setPersonalCount] = useState(0);
  const [liveUsers, setLiveUsers] = useState(0);
  const [totalParticipants, setTotalParticipants] = useState(0);
  const [isOnline, setIsOnline] = useState(true);
  const [isSyncing, setIsSyncing] = useState(false);
  const [storageMode, setStorageMode] = useState<ApiState["storage"] | null>(null);
  const [pressed, setPressed] = useState(false);
  const [bump, setBump] = useState(false);
  const [floats, setFloats] = useState<number[]>([]);
  const [theme, setTheme] = useState<"light" | "dark">("light");
  const [hapticEnabled, setHapticEnabled] = useState(true);

  const userIdRef = useRef<string>("");
  const pendingTapsRef = useRef<number>(0);
  const personalCountRef = useRef<number>(0);
  const totalCountRef = useRef<number>(0);
  const resetVersionRef = useRef<number>(1);
  const flushingRef = useRef<boolean>(false);
  const flushTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastTapSyncAtRef = useRef<number>(0);
  const backoffMsRef = useRef<number>(0);
  const floatIdRef = useRef<number>(0);

  const applyServerState = useCallback((data: ApiState, includePersonal = true) => {
    const serverResetVersion = Math.max(1, data.resetVersion ?? 1);

    // If an admin triggered a global reset, sync everyone cleanly to the new epoch
    if (serverResetVersion > resetVersionRef.current) {
      resetVersionRef.current = serverResetVersion;
      pendingTapsRef.current = 0;
      personalCountRef.current = includePersonal ? data.personalCount : 0;
      totalCountRef.current = data.totalCount;

      writeStoredInt(STORAGE_KEYS.resetVersion, serverResetVersion);
      writeStoredInt(STORAGE_KEYS.pendingTaps, 0);
      writeStoredInt(STORAGE_KEYS.personalCount, personalCountRef.current);
      writeStoredInt(STORAGE_KEYS.lastGlobalCount, totalCountRef.current);

      setPersonalCount(personalCountRef.current);
      setTotalCount(totalCountRef.current);
      setLiveUsers(data.liveUsers);
      setTotalParticipants(data.totalParticipants);
      setStorageMode(data.storage);
      setIsOnline(true);
      return;
    }

    const pending = pendingTapsRef.current;
    // Normal mode: never allow counts to regress or reset to zero on refresh
    const nextPersonal = includePersonal
      ? Math.max(personalCountRef.current, data.personalCount + pending)
      : personalCountRef.current;
    const nextTotal = Math.max(data.totalCount + pending, nextPersonal);

    personalCountRef.current = nextPersonal;
    totalCountRef.current = nextTotal;

    writeStoredInt(STORAGE_KEYS.personalCount, nextPersonal);
    writeStoredInt(STORAGE_KEYS.lastGlobalCount, nextTotal);

    setPersonalCount(nextPersonal);
    setTotalCount(nextTotal);
    setLiveUsers(data.liveUsers);
    setTotalParticipants(data.totalParticipants);
    setStorageMode(data.storage);
    setIsOnline(true);
  }, []);

  const flushPendingTaps = useCallback(async () => {
    if (flushingRef.current) return;
    if (pendingTapsRef.current <= 0) return;
    if (!userIdRef.current) return;

    flushingRef.current = true;
    setIsSyncing(true);

    try {
      while (pendingTapsRef.current > 0) {
        const batch = Math.min(50, pendingTapsRef.current);
        const response = await fetch("/api/tap", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ userId: userIdRef.current, count: batch }),
          cache: "no-store",
        });

        if (!response.ok) {
          throw new Error(`Tap sync failed: ${response.status}`);
        }

        const data = (await response.json()) as ApiState;
        pendingTapsRef.current = Math.max(0, pendingTapsRef.current - batch);
        writeStoredInt(STORAGE_KEYS.pendingTaps, pendingTapsRef.current);
        lastTapSyncAtRef.current = Date.now();
        backoffMsRef.current = 0;
        applyServerState(data, true);
      }
    } catch {
      setIsOnline(false);
      backoffMsRef.current = Math.min(15000, Math.max(2000, backoffMsRef.current * 2));
    } finally {
      flushingRef.current = false;
      setIsSyncing(false);
    }
  }, [applyServerState]);

  const scheduleFlush = useCallback(
    (immediate = false) => {
      if (flushTimerRef.current) {
        clearTimeout(flushTimerRef.current);
        flushTimerRef.current = null;
      }
      if (immediate) {
        void flushPendingTaps();
        return;
      }
      const delay = backoffMsRef.current > 0 ? backoffMsRef.current : 1200;
      flushTimerRef.current = setTimeout(() => {
        flushTimerRef.current = null;
        void flushPendingTaps();
      }, delay);
    },
    [flushPendingTaps]
  );

  const fetchState = useCallback(
    async (withUserId = false) => {
      if (withUserId && !userIdRef.current) return;
      try {
        const url = withUserId
          ? `/api/state?userId=${encodeURIComponent(userIdRef.current)}`
          : "/api/state";
        const response = await fetch(url, { cache: withUserId ? "no-store" : "default" });
        if (!response.ok) throw new Error("State fetch failed");
        const data = (await response.json()) as ApiState;
        applyServerState(data, withUserId);
      } catch {
        setIsOnline(false);
      }
    },
    [applyServerState]
  );

  const sendHeartbeat = useCallback(async () => {
    if (!userIdRef.current || personalCountRef.current <= 0) return;
    try {
      const response = await fetch("/api/heartbeat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ userId: userIdRef.current }),
        cache: "no-store",
      });
      if (!response.ok) return;
      const data = (await response.json()) as ApiState;
      applyServerState(data);
    } catch {
      // ignore transient heartbeat failure
    }
  }, [applyServerState]);

  // Initial client hydration from localStorage + server sync
  useEffect(() => {
    const uid = getOrCreateUserId();
    userIdRef.current = uid;

    const savedPersonal = readStoredInt(STORAGE_KEYS.personalCount);
    const savedPending = readStoredInt(STORAGE_KEYS.pendingTaps);
    const savedGlobal = readStoredInt(STORAGE_KEYS.lastGlobalCount);
    const savedResetVersion = Math.max(1, readStoredInt(STORAGE_KEYS.resetVersion));

    personalCountRef.current = savedPersonal;
    pendingTapsRef.current = savedPending;
    totalCountRef.current = Math.max(savedGlobal, savedPersonal);
    resetVersionRef.current = savedResetVersion;

    setPersonalCount(savedPersonal);
    setTotalCount(Math.max(savedGlobal, savedPersonal));

    try {
      const savedTheme = localStorage.getItem(STORAGE_KEYS.theme);
      if (savedTheme === "dark" || savedTheme === "light") {
        setTheme(savedTheme);
        document.documentElement.dataset.theme = savedTheme;
      } else if (window.matchMedia("(prefers-color-scheme: dark)").matches) {
        setTheme("dark");
      }

      const savedHaptic = localStorage.getItem(STORAGE_KEYS.haptic);
      if (savedHaptic === "0") {
        setHapticEnabled(false);
      }
    } catch {
      // ignore
    }

    setHydrated(true);

    // Sync state and flush any leftover pending taps from before refresh
    void (async () => {
      if (pendingTapsRef.current > 0) {
        await flushPendingTaps();
      }
      await fetchState(true);
      if (personalCountRef.current > 0) {
        await sendHeartbeat();
      }
    })();

    // Poll CDN-cached global /api/state every 5s (scales cleanly to 100+ users)
    const pollInterval = setInterval(() => {
      if (document.visibilityState === "visible") {
        if (pendingTapsRef.current > 0) {
          void flushPendingTaps();
        } else if (Date.now() - lastTapSyncAtRef.current > 4000) {
          void fetchState(false);
        }
      }
    }, 5000);

    // Send heartbeat every 60s only if user hasn't tapped recently
    const heartbeatInterval = setInterval(() => {
      if (
        document.visibilityState === "visible" &&
        personalCountRef.current > 0 &&
        Date.now() - lastTapSyncAtRef.current > 45000
      ) {
        void sendHeartbeat();
      }
    }, 60000);

    const onOnline = () => {
      setIsOnline(true);
      backoffMsRef.current = 0;
      if (pendingTapsRef.current > 0) {
        void flushPendingTaps();
      } else {
        void fetchState(false);
      }
    };

    const flushOnLeave = () => {
      if (pendingTapsRef.current > 0 && userIdRef.current) {
        const batch = Math.min(50, pendingTapsRef.current);
        const payload = JSON.stringify({ userId: userIdRef.current, count: batch });
        if (typeof navigator !== "undefined" && navigator.sendBeacon) {
          const blob = new Blob([payload], { type: "application/json" });
          const sent = navigator.sendBeacon("/api/tap", blob);
          if (sent) {
            pendingTapsRef.current = Math.max(0, pendingTapsRef.current - batch);
            writeStoredInt(STORAGE_KEYS.pendingTaps, pendingTapsRef.current);
          }
        }
      }
    };

    const onVisibility = () => {
      if (document.visibilityState === "hidden") {
        flushOnLeave();
      } else if (document.visibilityState === "visible") {
        if (pendingTapsRef.current > 0) {
          void flushPendingTaps();
        } else {
          void fetchState(false);
        }
      }
    };

    window.addEventListener("online", onOnline);
    window.addEventListener("pagehide", flushOnLeave);
    document.addEventListener("visibilitychange", onVisibility);

    return () => {
      clearInterval(pollInterval);
      clearInterval(heartbeatInterval);
      if (flushTimerRef.current) clearTimeout(flushTimerRef.current);
      window.removeEventListener("online", onOnline);
      window.removeEventListener("pagehide", flushOnLeave);
      document.removeEventListener("visibilitychange", onVisibility);
    };
  }, [fetchState, flushPendingTaps, sendHeartbeat]);

  const handleTap = useCallback(() => {
    const nextPersonal = personalCountRef.current + 1;
    const nextTotal = totalCountRef.current + 1;
    const nextPending = pendingTapsRef.current + 1;

    personalCountRef.current = nextPersonal;
    totalCountRef.current = nextTotal;
    pendingTapsRef.current = nextPending;

    // Persist immediately BEFORE network so refresh NEVER loses a tap
    writeStoredInt(STORAGE_KEYS.personalCount, nextPersonal);
    writeStoredInt(STORAGE_KEYS.pendingTaps, nextPending);
    writeStoredInt(STORAGE_KEYS.lastGlobalCount, nextTotal);

    setPersonalCount(nextPersonal);
    setTotalCount(nextTotal);
    setLiveUsers((prev) => Math.max(1, prev));

    // Tactile & visual feedback
    if (hapticEnabled && typeof navigator !== "undefined" && "vibrate" in navigator) {
      try {
        navigator.vibrate(12);
      } catch {
        // ignore unsupported vibrate
      }
    }

    setBump(true);
    setTimeout(() => setBump(false), 130);

    const id = ++floatIdRef.current;
    setFloats((prev) => [...prev.slice(-4), id]);
    setTimeout(() => {
      setFloats((prev) => prev.filter((item) => item !== id));
    }, 650);

    // Batch rapid taps over 1.2s to keep API usage tiny for 100+ concurrent users
    scheduleFlush(false);
  }, [hapticEnabled, scheduleFlush]);

  // Allow desktop office users to press Spacebar to count tasbih
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.code === "Space" && !event.repeat) {
        const tag = (event.target as HTMLElement | null)?.tagName;
        if (tag === "BUTTON" || tag === "INPUT" || tag === "TEXTAREA") return;
        event.preventDefault();
        setPressed(true);
        handleTap();
      }
    };
    const onKeyUp = (event: KeyboardEvent) => {
      if (event.code === "Space") {
        setPressed(false);
      }
    };
    window.addEventListener("keydown", onKeyDown);
    window.addEventListener("keyup", onKeyUp);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      window.removeEventListener("keyup", onKeyUp);
    };
  }, [handleTap]);

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try {
      localStorage.setItem(STORAGE_KEYS.theme, next);
    } catch {
      // ignore
    }
  };

  const toggleHaptic = () => {
    const next = !hapticEnabled;
    setHapticEnabled(next);
    try {
      localStorage.setItem(STORAGE_KEYS.haptic, next ? "1" : "0");
    } catch {
      // ignore
    }
  };

  return (
    <main className="tasbih-page">
      {/* Top Bar: Brand on left, Live Users + controls on right */}
      <header className="top-bar">
        <div className="brand-group">
          <div className="brand-mark" aria-hidden="true">
            ت
          </div>
          <div>
            <h1 className="brand-title">Ayat-e-Karima Tasbih</h1>
            <p className="brand-subtitle">Live Collective Counter</p>
          </div>
        </div>

        <div className="top-right">
          <div
            className="live-pill"
            role="status"
            aria-live="polite"
            data-testid="live-users-badge"
            title={`${totalParticipants} total people have participated`}
          >
            <span className="live-dot" aria-hidden="true" />
            <Users size={15} aria-hidden="true" />
            <span data-testid="live-users-count">
              {hydrated ? numberFormatter.format(liveUsers) : "—"}
            </span>
            <span>Live</span>
          </div>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleHaptic}
            aria-label={hapticEnabled ? "Disable vibration feedback" : "Enable vibration feedback"}
            title={hapticEnabled ? "Vibration on" : "Vibration off"}
          >
            {hapticEnabled ? <Vibrate size={17} aria-hidden="true" /> : <VibrateOff size={17} aria-hidden="true" />}
          </button>

          <button
            type="button"
            className="icon-btn"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
            title={theme === "dark" ? "Light mode" : "Dark mode"}
          >
            {theme === "dark" ? <Sun size={17} aria-hidden="true" /> : <Moon size={17} aria-hidden="true" />}
          </button>
        </div>
      </header>

      {/* Ayat-e-Karima Recitation Card */}
      <section className="ayat-card" aria-label="Ayat-e-Karima">
        <p className="ayat-arabic" dir="rtl" lang="ar">
          لَا إِلَٰهَ إِلَّا أَنْتَ سُبْحَانَكَ إِنِّي كُنْتُ مِنَ الظَّالِمِينَ
        </p>
        <p className="ayat-translit">
          La ilaha illa anta subhanaka inni kuntu minaz-zalimin
        </p>
        <p className="ayat-meaning">
          &ldquo;There is no deity except You; exalted are You. Indeed, I have been of the wrongdoers.&rdquo; — Surah Al-Anbiya 21:87
        </p>
      </section>

      {/* Split Counters: Left = Total Global Count, Right = Personal Count */}
      <section className="counters-wrap" aria-label="Tasbih Counts">
        <div className="counters-grid">
          <div className="counter-card counter-card--global">
            <span className="counter-label">
              <Globe size={14} aria-hidden="true" />
              Total Count
            </span>
            <span
              className={`counter-value ${bump ? "counter-value--bump" : ""}`}
              data-testid="global-count"
              aria-live="polite"
            >
              {hydrated ? numberFormatter.format(totalCount) : "—"}
            </span>
            <span className="counter-hint">
              All offices &amp; devices ({numberFormatter.format(totalParticipants)}{" "}
              {totalParticipants === 1 ? "user" : "users"})
            </span>
          </div>

          <div className="counter-card counter-card--personal">
            <span className="counter-label">
              <User size={14} aria-hidden="true" />
              Your Count
            </span>
            <span
              className={`counter-value ${bump ? "counter-value--bump" : ""}`}
              data-testid="personal-count"
              aria-live="polite"
            >
              {hydrated ? numberFormatter.format(personalCount) : "—"}
            </span>
            <span className="counter-hint">Saved permanently on this device</span>
          </div>
        </div>
      </section>

      {/* Centerpiece Tap Button */}
      <section className="tap-section" aria-label="Tasbih Tap Control">
        <div className="tap-ring">
          {floats.map((id) => (
            <span key={id} className="tap-float" aria-hidden="true">
              +1
            </span>
          ))}
          <button
            type="button"
            className={`tap-button ${pressed ? "tap-button--pressed" : ""}`}
            onClick={handleTap}
            data-testid="tasbih-tap-button"
            aria-label="Add one Ayat-e-Karima tasbih"
          >
            <span className="tap-button-plus">+1</span>
            <span className="tap-button-label">Tap for Tasbih</span>
          </button>
        </div>
        <p className="tap-caption">
          Press the button (or Spacebar) once after each recitation
        </p>
      </section>

      {/* Footer Sync Status */}
      <footer className="footer-bar">
        <span className="status-chip">
          {isOnline ? (
            <>
              <Wifi size={14} aria-hidden="true" />
              {isSyncing ? "Syncing..." : "Live synced"}
            </>
          ) : (
            <>
              <WifiOff size={14} aria-hidden="true" />
              Offline — taps saved locally &amp; will sync
            </>
          )}
        </span>

        {storageMode === "ephemeral-fallback" ? (
          <span className="status-warn">Connect Upstash Redis on Vercel for permanent cloud sync</span>
        ) : (
          <span>Counts never reset on refresh</span>
        )}
      </footer>
    </main>
  );
}
