import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";

export type StorageMode = "redis" | "local-file" | "ephemeral-fallback";

export interface TasbihState {
  totalCount: number;
  personalCount: number;
  liveUsers: number;
  totalParticipants: number;
  resetVersion: number;
  storage: StorageMode;
  serverTime: number;
}

const ACTIVE_WINDOW_MS = 180_000; // 3 minutes of recent tap/heartbeat activity
const TOTAL_KEY = "tasbih:ayat_karima:total";
const USERS_KEY = "tasbih:ayat_karima:users";
const ACTIVE_KEY = "tasbih:ayat_karima:active";
const RESET_VERSION_KEY = "tasbih:ayat_karima:reset_version";

const USER_ID_REGEX = /^[a-zA-Z0-9_-]{8,64}$/;

export function isValidUserId(userId: unknown): userId is string {
  return typeof userId === "string" && USER_ID_REGEX.test(userId);
}

function getRedisConfig(): { url: string; token: string } | null {
  const url =
    process.env.UPSTASH_REDIS_REST_URL || process.env.KV_REST_API_URL || "";
  const token =
    process.env.UPSTASH_REDIS_REST_TOKEN || process.env.KV_REST_API_TOKEN || "";

  if (url && token) {
    return { url: url.replace(/\/+$/, ""), token };
  }
  return null;
}

export function getStorageMode(): StorageMode {
  if (getRedisConfig()) return "redis";
  if (process.env.VERCEL) return "ephemeral-fallback";
  return "local-file";
}

async function redisPipeline(commands: (string | number)[][]): Promise<unknown[]> {
  const config = getRedisConfig();
  if (!config) {
    throw new Error("Redis configuration is missing");
  }

  const response = await fetch(`${config.url}/pipeline`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${config.token}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(commands),
    cache: "no-store",
  });

  if (!response.ok) {
    const body = await response.text().catch(() => "");
    throw new Error(`Redis pipeline failed (${response.status}): ${body}`);
  }

  const data = (await response.json()) as Array<{ result?: unknown; error?: string }>;
  return data.map((item) => {
    if (item.error) {
      throw new Error(`Redis command error: ${item.error}`);
    }
    return item.result;
  });
}

// --- Local Persistent File Store (atomic, serialized, survives restarts) ---

interface LocalStoreData {
  totalCount: number;
  resetVersion: number;
  users: Record<string, number>;
  activeUsers: Record<string, number>;
}

interface LocalStoreRuntime {
  loaded: boolean;
  data: LocalStoreData;
  queue: Promise<void>;
}

const globalForStore = globalThis as typeof globalThis & {
  __tasbihLocalStore?: LocalStoreRuntime;
};

function getLocalRuntime(): LocalStoreRuntime {
  if (!globalForStore.__tasbihLocalStore) {
    globalForStore.__tasbihLocalStore = {
      loaded: false,
      data: { totalCount: 0, resetVersion: 1, users: {}, activeUsers: {} },
      queue: Promise.resolve(),
    };
  }
  return globalForStore.__tasbihLocalStore;
}

function getLocalFilePath(): string {
  if (process.env.VERCEL) {
    return "/tmp/tasbih-store.json";
  }
  return path.join(process.cwd(), ".data", "tasbih-store.json");
}

async function ensureLocalLoaded(runtime: LocalStoreRuntime): Promise<void> {
  if (runtime.loaded) return;
  const filePath = getLocalFilePath();
  try {
    const raw = await readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as Partial<LocalStoreData>;
    runtime.data = {
      totalCount:
        typeof parsed.totalCount === "number" && Number.isFinite(parsed.totalCount)
          ? Math.max(0, Math.floor(parsed.totalCount))
          : 0,
      resetVersion:
        typeof parsed.resetVersion === "number" && Number.isFinite(parsed.resetVersion)
          ? Math.max(1, Math.floor(parsed.resetVersion))
          : 1,
      users:
        parsed.users && typeof parsed.users === "object" ? { ...parsed.users } : {},
      activeUsers:
        parsed.activeUsers && typeof parsed.activeUsers === "object"
          ? { ...parsed.activeUsers }
          : {},
    };
  } catch {
    runtime.data = { totalCount: 0, resetVersion: 1, users: {}, activeUsers: {} };
  }
  runtime.loaded = true;
}

async function persistLocalData(data: LocalStoreData): Promise<void> {
  const filePath = getLocalFilePath();
  const dir = path.dirname(filePath);
  await mkdir(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  await writeFile(tmpPath, JSON.stringify(data), "utf8");
  await rename(tmpPath, filePath);
}

function pruneActiveLocal(data: LocalStoreData, now: number): number {
  const cutoff = now - ACTIVE_WINDOW_MS;
  let count = 0;
  for (const [uid, ts] of Object.entries(data.activeUsers)) {
    if (ts < cutoff) {
      delete data.activeUsers[uid];
    } else {
      count += 1;
    }
  }
  return count;
}

function runSerialized<T>(fn: (runtime: LocalStoreRuntime) => Promise<T>): Promise<T> {
  const runtime = getLocalRuntime();
  const result = runtime.queue.then(() => fn(runtime));
  runtime.queue = result.then(
    () => undefined,
    () => undefined
  );
  return result;
}

// --- Public Store API ---

export async function getTasbihState(userId?: string): Promise<TasbihState> {
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;
  const storage = getStorageMode();

  if (storage === "redis") {
    const commands: (string | number)[][] = [
      ["GET", TOTAL_KEY],
      ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", cutoff],
      ["ZCARD", ACTIVE_KEY],
      ["HLEN", USERS_KEY],
      ["GET", RESET_VERSION_KEY],
    ];
    if (userId && isValidUserId(userId)) {
      commands.push(["HGET", USERS_KEY, userId]);
    }

    const results = await redisPipeline(commands);
    const totalCount = Number(results[0] ?? 0) || 0;
    const liveUsers = Number(results[2] ?? 0) || 0;
    const totalParticipants = Number(results[3] ?? 0) || 0;
    const resetVersion = Math.max(1, Number(results[4] ?? 1) || 1);
    const personalCount =
      userId && isValidUserId(userId) ? Number(results[5] ?? 0) || 0 : 0;

    return {
      totalCount,
      personalCount,
      liveUsers,
      totalParticipants,
      resetVersion,
      storage,
      serverTime: now,
    };
  }

  return runSerialized(async (runtime) => {
    await ensureLocalLoaded(runtime);
    const liveUsers = pruneActiveLocal(runtime.data, now);
    const totalParticipants = Object.keys(runtime.data.users).length;
    const personalCount =
      userId && isValidUserId(userId) ? runtime.data.users[userId] ?? 0 : 0;

    return {
      totalCount: runtime.data.totalCount,
      personalCount,
      liveUsers,
      totalParticipants,
      resetVersion: runtime.data.resetVersion,
      storage,
      serverTime: now,
    };
  });
}

export async function recordTasbihTap(
  userId: string,
  delta: number
): Promise<TasbihState> {
  const safeDelta = Math.max(1, Math.min(50, Math.floor(delta)));
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;
  const storage = getStorageMode();

  if (storage === "redis") {
    const results = await redisPipeline([
      ["INCRBY", TOTAL_KEY, safeDelta],
      ["HINCRBY", USERS_KEY, userId, safeDelta],
      ["ZADD", ACTIVE_KEY, now, userId],
      ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", cutoff],
      ["ZCARD", ACTIVE_KEY],
      ["HLEN", USERS_KEY],
      ["GET", RESET_VERSION_KEY],
    ]);

    return {
      totalCount: Number(results[0] ?? 0) || 0,
      personalCount: Number(results[1] ?? 0) || 0,
      liveUsers: Number(results[4] ?? 0) || 0,
      totalParticipants: Number(results[5] ?? 0) || 0,
      resetVersion: Math.max(1, Number(results[6] ?? 1) || 1),
      storage,
      serverTime: now,
    };
  }

  return runSerialized(async (runtime) => {
    await ensureLocalLoaded(runtime);
    runtime.data.totalCount += safeDelta;
    runtime.data.users[userId] = (runtime.data.users[userId] ?? 0) + safeDelta;
    runtime.data.activeUsers[userId] = now;
    const liveUsers = pruneActiveLocal(runtime.data, now);
    await persistLocalData(runtime.data);

    return {
      totalCount: runtime.data.totalCount,
      personalCount: runtime.data.users[userId],
      liveUsers,
      totalParticipants: Object.keys(runtime.data.users).length,
      resetVersion: runtime.data.resetVersion,
      storage,
      serverTime: now,
    };
  });
}

export async function recordHeartbeat(userId: string): Promise<TasbihState> {
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;
  const storage = getStorageMode();

  if (storage === "redis") {
    const existing = await redisPipeline([["HGET", USERS_KEY, userId]]);
    const personalCount = Number(existing[0] ?? 0) || 0;

    const commands: (string | number)[][] = [];
    if (personalCount > 0) {
      commands.push(["ZADD", ACTIVE_KEY, now, userId]);
    }
    commands.push(
      ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", cutoff],
      ["ZCARD", ACTIVE_KEY],
      ["GET", TOTAL_KEY],
      ["HLEN", USERS_KEY],
      ["GET", RESET_VERSION_KEY]
    );

    const results = await redisPipeline(commands);
    const offset = personalCount > 0 ? 1 : 0;

    return {
      totalCount: Number(results[offset + 2] ?? 0) || 0,
      personalCount,
      liveUsers: Number(results[offset + 1] ?? 0) || 0,
      totalParticipants: Number(results[offset + 3] ?? 0) || 0,
      resetVersion: Math.max(1, Number(results[offset + 4] ?? 1) || 1),
      storage,
      serverTime: now,
    };
  }

  return runSerialized(async (runtime) => {
    await ensureLocalLoaded(runtime);
    const personalCount = runtime.data.users[userId] ?? 0;
    if (personalCount > 0) {
      runtime.data.activeUsers[userId] = now;
    }
    const liveUsers = pruneActiveLocal(runtime.data, now);
    if (personalCount > 0) {
      await persistLocalData(runtime.data);
    }

    return {
      totalCount: runtime.data.totalCount,
      personalCount,
      liveUsers,
      totalParticipants: Object.keys(runtime.data.users).length,
      resetVersion: runtime.data.resetVersion,
      storage,
      serverTime: now,
    };
  });
}

// --- Admin Operations ---

export async function adminBulkAdd(amount: number): Promise<TasbihState> {
  const safeAmount = Math.max(1, Math.min(1_000_000, Math.floor(amount)));
  const now = Date.now();
  const cutoff = now - ACTIVE_WINDOW_MS;
  const storage = getStorageMode();

  if (storage === "redis") {
    const results = await redisPipeline([
      ["INCRBY", TOTAL_KEY, safeAmount],
      ["ZREMRANGEBYSCORE", ACTIVE_KEY, "-inf", cutoff],
      ["ZCARD", ACTIVE_KEY],
      ["HLEN", USERS_KEY],
      ["GET", RESET_VERSION_KEY],
    ]);

    return {
      totalCount: Number(results[0] ?? 0) || 0,
      personalCount: 0,
      liveUsers: Number(results[2] ?? 0) || 0,
      totalParticipants: Number(results[3] ?? 0) || 0,
      resetVersion: Math.max(1, Number(results[4] ?? 1) || 1),
      storage,
      serverTime: now,
    };
  }

  return runSerialized(async (runtime) => {
    await ensureLocalLoaded(runtime);
    runtime.data.totalCount += safeAmount;
    const liveUsers = pruneActiveLocal(runtime.data, now);
    await persistLocalData(runtime.data);

    return {
      totalCount: runtime.data.totalCount,
      personalCount: 0,
      liveUsers,
      totalParticipants: Object.keys(runtime.data.users).length,
      resetVersion: runtime.data.resetVersion,
      storage,
      serverTime: now,
    };
  });
}

export async function adminResetAll(): Promise<TasbihState> {
  const now = Date.now();
  const storage = getStorageMode();

  if (storage === "redis") {
    const results = await redisPipeline([
      ["SET", TOTAL_KEY, 0],
      ["DEL", USERS_KEY],
      ["DEL", ACTIVE_KEY],
      ["INCR", RESET_VERSION_KEY],
    ]);

    const nextResetVersion = Math.max(2, Number(results[3] ?? 2) || 2);

    return {
      totalCount: 0,
      personalCount: 0,
      liveUsers: 0,
      totalParticipants: 0,
      resetVersion: nextResetVersion,
      storage,
      serverTime: now,
    };
  }

  return runSerialized(async (runtime) => {
    await ensureLocalLoaded(runtime);
    runtime.data.totalCount = 0;
    runtime.data.users = {};
    runtime.data.activeUsers = {};
    runtime.data.resetVersion = (runtime.data.resetVersion || 1) + 1;
    await persistLocalData(runtime.data);

    return {
      totalCount: 0,
      personalCount: 0,
      liveUsers: 0,
      totalParticipants: 0,
      resetVersion: runtime.data.resetVersion,
      storage,
      serverTime: now,
    };
  });
}
