# Ayat-e-Karima Live Tasbih

A mobile-first, real-time collaborative Tasbih counter for reciting **Ayat-e-Karima** (*La ilaha illa anta subhanaka inni kuntu minaz-zalimin*) together across offices and devices.

## Features

- **Live Users Counter**: Shows how many people are actively reciting right now at the top of the screen. Every person who taps is counted as a live user.
- **Global Total Count**: Aggregates every `+1` click from all users across any device or location in real time.
- **Persistent Personal Count**: Tracks each user's individual tasbih count on the other side of the screen. Saved in `localStorage`, cookie backup, and synced with the backend — never resets to zero on browser refresh.
- **Zero-Loss Tap Queue**: Rapid taps and temporary network drops are queued locally and flushed atomically so not a single recitation is lost.
- **Mobile-First & Accessible**: Built for one-handed phone tapping (`100dvh`, `touch-action: manipulation`, optional haptic feedback, dark/light theme, and Spacebar support on desktop).

## Local Development

```bash
npm install
npm run dev
```

Open [http://localhost:3000](http://localhost:3000).

## Deploying on Vercel with Permanent Persistence

1. Deploy this repository to Vercel.
2. Add **Upstash Redis** from the Vercel Marketplace (free tier) to your project so `UPSTASH_REDIS_REST_URL` and `UPSTASH_REDIS_REST_TOKEN` (or `KV_REST_API_URL` and `KV_REST_API_TOKEN`) are injected automatically.
3. Redeploy — all global counts, personal counts, and live user counts are stored atomically in Redis and never reset.
