# Chor Police — Game Performance Report

**Audit date:** 2026-11-30 · **Branch:** `main` @ `7992877` (v7.5.0)

This report covers runtime behaviour: CPU, network, battery, memory, startup and multiplayer responsiveness. App-size work is in `CHOR_POLICE_APP_SIZE_OPTIMIZATION.md`. Bug details are in `CHOR_POLICE_COMPLETE_BUG_REGISTER.md`.

> **Measurement honesty.** I had no physical device or profiler session in this audit. Every number below is either **measured offline** (bundle bytes, packet counts from code paths, unit-test timings) or labelled **estimate**. Frame timings, battery drain and cold-start time still need confirming on a device; the procedure is at the end.

---

## 1. Multiplayer responsiveness and reliability

| Change | Before | After | Evidence |
|---|---|---|---|
| Client→host packet delivery (`sendToHost`) | Up to **2 copies** of every packet sent during a reconnect; packets sent while the socket was connecting were **dropped** | Exactly **1** delivery; queued for up to 1.5 s until the socket opens | 2 regression tests (fail before, pass after) |
| Session teardown (`GameSessionTransport.stop`) | **No-op** after the first serverless stop: server and sockets stayed alive for the whole app run | Real teardown every time | Regression test |
| Re-host within 800 ms | Stale timer wiped the new session, so the host silently ignored all packets | Single-settle close | Regression test |
| Same-device reconnect (same IP) | Host lost the new socket when the old one closed late | Old socket retired; identity-checked handlers | Regression test |
| Reconnect after a Wi-Fi blip | Always rejected, then match dismissed after 15 s | Accepted by identity; host acks the requester and sends a `SYNC_STATE` snapshot | 6 validation tests + reducer test |
| Gameplay packets during a reconnect | **Dropped** (round could deadlock) | Queued (bounded, 64) and replayed in order | Code review; on-device check pending |

## 2. Network traffic and battery

| Source | Before | After |
|---|---|---|
| Host player-list broadcast | `PLAYER_LIST_UPDATE` (full player list, about 0.5–1 KB) every 3 s to every client **for the whole match**. It **stacked** one extra interval per re-host, so 2 re-hosts meant 3 broadcasts every 3 s. | One interval, **lobby only**; stopped when the match starts and on teardown. A 10-minute match no longer sends about 200 redundant packets per client per interval. |
| Leaked TCP server and sockets after leaving (BUG-01) | Server socket kept listening; peer sockets kept the Wi-Fi radio active after the user left multiplayer | Closed on leave or match end |
| Background music | Looping track kept playing in the background unless the OS paused it | Paused explicitly on background, resumed on foreground |

## 3. Audio

- **Ducking fixed (BUG-14).** Before, the first sound effect left the background music at 10 % volume for the rest of the session. Each effect now holds a timed "duck lease" for its own duration (300 ms to 6 s), and looped effects (the timer) hold theirs until stopped.
- Native player release: `unloadAll()` now calls `player.remove()` to release native players. The method is currently unused but safe to call.

## 4. Rendering and re-renders

| Finding | Action |
|---|---|
| `GlobalReconnectOverlay` (mounted app-wide in `app/_layout.tsx`) subscribed to the **entire** `session` slice, so it re-rendered on every session dispatch (every lobby packet, every round-state update), even while hidden. | **Fixed:** three primitive selectors (`isHost`, `hostIp`, `localPlayerId`), so it re-renders only when those change. |
| `useQuizGameLogic` (`hooks/questionhook/gamelogic.tsx`), `useLobbyLogic`, `JoinScreen`, `LateJoinQrModal` and `quizResult` select the whole `session` slice. | **Open.** These are screen-scoped and read many fields. Splitting them is a larger refactor; candidates for `shallowEqual` selectors. |
| `useChorPoliceMultiplayer` holds about 40 `useState` values and rebuilds a large context object on every render. | **Open.** It works correctly. A reducer-based refactor would cut renders during reveal animations but risks gameplay regressions; recommended only with on-device profiling. |
| Production `console.log` | **Verified stripped:** release bundle contains none of `[TCP_DEBUG]`, `[CPEngine]`, `SESSION_STOP_START` (`transform-remove-console` is active under `NODE_ENV=production`). |

## 5. Startup and memory (JS bundle)

The Hermes bytecode bundle is memory-mapped at launch; a smaller bundle means less I/O, smaller string tables and less resident memory.

| Measured | Baseline | Optimized | Change |
|---|---:|---:|---:|
| Hermes bundle (`index.android.bundle`) | 7.05 MB | 5.70 MB | −19% |
| Assets referenced by the bundle | 89 files / 7.7 MB | 75 files / 5.7 MB | −14 files (unused icon fonts) |

### Startup flow (code change)

| Before | After |
|---|---|
| Native splash → JS splash card (2.5 s zoom animation) → onboarding (first launch) → **forced 2.5 s wait** + sound and asset preload → **intro video** → Home, each stage with an **800 ms fade** | Native splash (until bundled fonts load, a few ms) → **Home on the first frame**. Sounds, asset warm-up, TTS warm-up and notification setup run **after** the first frame (`InteractionManager.runAfterInteractions`). |

### Cold start to first usable Home (measured)

- **Method:** API 36 Play Store emulator (x86_64 with **ARM64 translation**, software GPU) running each build's own arm64 release APK. The only change to the test copies is `extractNativeLibs=true`, which SoLoader needs under translation; both builds got the identical change.
- **Each run:** force-stop, then `screenrecord`, then launch. "Home ready" is the first video frame from which the screen stays on the Home screen, and every run's final frame was verified against a Home reference.
- **Runs:** 10 per build (5 right after install, then 5 more).

| | Baseline | Optimized | Change |
|---|---:|---:|---:|
| Median (10 runs) | **14.48 s** | **9.77 s** | **−4.71 s (−33%)** |
| Best run | 12.44 s | 7.89 s | −37% |
| Runs after install (median of 5) | 17.47 s | 9.42 s | −46% |
| Later runs (median of 5) | 12.68 s | 11.23 s | −11% |
| Runs that reached Home | 10 / 10 | 10 / 10 | |

**Read the absolute numbers with care.** Under ARM translation and a software GPU, most of each launch is the native splash while Hermes and React Native initialise; that phase alone took about 28 s in one probe. A real arm64 phone runs that native code directly, so absolute times there will be far lower. The optimized build also no longer has the fixed delays (2.5 s splash animation, 2.5 s wait, the video, the fades), which cost the same on any device. This emulator can't give the exact real-phone figure; measure on a physical arm64 phone with the procedure below.

Raw data: `coldstart_video.py` output plus 40 MP4 recordings, kept in the audit scratchpad.

## 6. On-device verification procedure (still to do)

1. **Two-device reconnect:** start a 4-player match (2 humans + 2 bots), then toggle Wi-Fi off and on for about 5 s on the client during the police turn. Expect a "Connection unstable" overlay, then resume without match dismissal and with **no second stake debit** (check the wallet).
2. **Long blip:** keep Wi-Fi off for more than 15 s. Expect the match dismissed, innocent players refunded once, and the faulty player forfeiting once.
3. **Re-host:** host a room, leave, and host again immediately; a client must be able to join.
4. **Audio:** play several sound effects in the quiz. The background music should return to its normal level after each one. Background the app and check that the music stops.
5. **Profiling:** Android Studio Profiler → CPU and Energy during a 3-round match (host and client); compare with the 7.5.0 store build.
