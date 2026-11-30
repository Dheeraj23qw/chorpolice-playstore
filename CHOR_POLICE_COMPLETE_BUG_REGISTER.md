# Chor Police — Complete Bug Register

**Audit date:** 2026-11-30 · **Branch audited:** `main` @ `7992877` (v7.5.0, versionCode 110) · **Package:** `com.dheeraj.chorpolice`

Severity scale:

| Level | Meaning |
|---|---|
| **P0** | Breaks a core flow for many users, or loses or duplicates coins. |
| **P1** | Breaks a core flow in a common situation (re-hosting, Wi-Fi blip, same names), or is a serious security exposure. |
| **P2** | Wrong behaviour with a workaround, wasted battery or network, or degraded audio and UX. |
| **P3** | Latent, edge-case, or hardening issue. |

Status values:
- **Fixed:** code changed and covered by a test or a build check.
- **Fixed (logic only):** code changed; needs on-device multiplayer confirmation.
- **Closed (by design):** analysed; not a defect in the shipped game rules.
- **Mitigated:** contained locally; the remaining steps need the owner.

## Summary

| Severity | Found | Fixed | Closed / mitigated | Open |
|---|---:|---:|---:|---:|
| P0 | 5 | 5 | 0 | 0 |
| P1 | 9 | 8 | 1 (SEC-01, mitigated) | 0 |
| P2 | 9 | 8 | 1 (BUG-19, by design) | 0 |
| P3 | 7 | 7 | 0 | 0 |
| **Total** | **30** | **28** | **2** | **0** |

These are the original 29 findings plus **BUG-26**, a release-build failure found while building.

**Validation evidence (2026-11-30):** **35 Jest tests in 8 suites** pass, and `tsc --noEmit` reports 0 errors.
- Every transport and economy regression test was run against the **original** code and **fails** there, so each test reproduces its bug.
- The SEC-02 static audit flags all **6** unredacted send sites in the original code and **0** after the fix.
- An arm64 release build (APK + AAB) of the fixed code compiles and minifies cleanly, with no R8 missing-class warnings. See `CHOR_POLICE_FINAL_ENGINEERING_AUDIT.md` for the install, launch and runtime results.

---

## P0: critical

### BUG-01 · `GameSessionTransport.stop()` silently became a no-op for the rest of the app run · **Fixed**
- **File:** [service/network/GameSessionTransport.ts](service/network/GameSessionTransport.ts)
- **Root cause:** `stop()` stored `pendingServerStopPromise = (async () => { …; finally { pendingServerStopPromise = null } })()`. When there is no server (always true for the first stop, e.g. `initHostLobby → cleanupStaleNetworkResources` or `joinLanLobby → stopCoordinator`), the async body completes **synchronously**. The `finally` therefore cleared the variable before the outer assignment set it, so it kept a resolved promise forever. Every later `stop()` returned that promise and did nothing.
- **Impact:**
  - The TCP server kept listening and peer sockets stayed open after leaving a lobby or finishing a match.
  - Re-hosting reused the old server along with its stale peers.
  - `reconnectToHost()` never tore down the dead client socket, so reconnection wrote into a dead socket.
  - `isClosing` guards never engaged.
- **Fix:** Clear the promise asynchronously with `.finally()`, and only if it is still the current one.
- **Evidence:** Test `stop() still works after an earlier stop() that had no server`. **Fails on original code, passes after the fix.**

### BUG-02 · Mid-game reconnect always rejected: client never stored its session token · **Fixed**
- **Files:** [redux/reducers/sessionSlice.ts](redux/reducers/sessionSlice.ts), [service/network/LobbyPacketHandler.ts](service/network/LobbyPacketHandler.ts)
- **Root cause:** The host issues a random `sessionToken` per seat on join and broadcasts it in the player list. `session.sessionToken` on the client was never set, so every `RECONNECT_REQUEST` carried `sessionToken: null`, and the host rejected it as `invalid_identity`.
- **Impact:** The whole reconnect feature (15 s and 60 s windows, overlay) could never succeed. Every network drop during a match dismissed the match and forfeited or refunded stakes.
- **Fix:** `setLobbyPlayers` stores the local seat's `sessionToken` on clients.
- **Evidence:** Test `client stores its host-issued sessionToken`. **Fails on original, passes after the fix.**

### BUG-03 · A brief Wi-Fi blip made the client forfeit its stake while the host kept playing · **Fixed (logic only)**
- **File:** [service/lanGameService.ts](service/lanGameService.ts) (`RECONNECT_REQUEST`), new [service/network/reconnectValidation.ts](service/network/reconnectValidation.ts)
- **Root cause:** The host also required (a) an open reconnect window and (b) the player's status to be `RECONNECTING`/`DISCONNECTED`. The host **never set** `RECONNECTING`. A blip shorter than the 10 s heartbeat stale threshold reconnects before the host notices anything. So the host answered every `RECONNECT_REQUEST` with `RECONNECT_FAIL: timeout` (with toast spam every 3 s). After 15 s the client's local timer dismissed the match and forfeited its stake.
- **Fix:**
  - Validation is now identity-based: room, match, seat, non-empty token, and device.
  - The host marks stale seats `RECONNECTING`.
  - If the host never saw the drop, it acknowledges only the requester (`PLAYER_RECONNECTED`, `RECONNECT_SUCCESS`, `SYNC_STATE`) without re-broadcasting.
- **Evidence:** 6 tests in `reconnectValidation.test.ts`, including "accepts a quick blip the host never noticed" and "rejects forged/missing token". An end-to-end check on two devices is still required (see the audit).

### BUG-04 · Host's full-state `SYNC_STATE` never reached the Chor Police engine · **Fixed**
- **File:** [service/ChorPoliceEngine.ts](service/ChorPoliceEngine.ts)
- **Root cause:** `canHandle()` accepted only `CP_*` types, but the packet type is `"SYNC_STATE"`. `handleSyncState()` was dead code, so a reconnected client kept a stale round, roles and phase.
- **Fix:** `canHandle` accepts `SYNC_STATE`. It is processed before the reconnect pause and only for Chor Police matches. The packet now also carries `gameType`, `matchId`, `investigationTargets` and `selectedTargetId`.

### BUG-05 · Re-syncing the same match reset the coin ledger (double stake debit, double payout) · **Fixed**
- **File:** [redux/reducers/sessionSlice.ts](redux/reducers/sessionSlice.ts) (`initMatchEconomy`)
- **Root cause:** `initMatchEconomy` always set `stakeDebited = false` and `settlementStatus = "PENDING"`. Both engines call it from `handleSyncState`. `useCPEconomy` then debited the stake again, and a settled match could be paid out again. The quiz path was reachable today. The Chor Police path would have become reachable as soon as BUG-02 to BUG-04 were fixed.
- **Fix:** Re-initialising the **same** `matchId` is a no-op for the ledger. A new match still resets it.
- **Evidence:** 2 tests. "Same match keeps stakeDebited and settlement" **fails on original, passes after the fix.**

---

## P1: high

### BUG-06 · Re-hosting within 800 ms: a stale timer wiped the new session · **Fixed**
- **File:** [service/network/GameSessionTransport.ts](service/network/GameSessionTransport.ts)
- **Root cause:** `stop()` ran `cleanup()` from both the `server.close` callback and an 800 ms fallback timer that was never cleared. `Server.close()` often emits synchronously, so the fallback fired after `start()` had begun the next session. It nulled `packetHandler`, set `isHost = false` and cleared the socket maps. The host then silently dropped every packet, so clients couldn't join. BUG-01 had been hiding this.
- **Fix:** Single-settle promise; the fallback is cleared once close completes.
- **Evidence:** Test `does not wipe a NEW session…`. **Fails on original + BUG-01 fix only, passes after the full fix.**

### BUG-07 · Reconnecting client from the same IP was cut off by its old socket's late close · **Fixed**
- **File:** [service/network/GameSessionTransport.ts](service/network/GameSessionTransport.ts)
- **Root cause:** The new socket replaced the map entry. The old socket's `close` handler then deleted `clientSockets[ip]`, which was now the new socket, so the host stopped sending to that player.
- **Fix:** The old socket is retired explicitly, and the `close` and `data` handlers check socket identity.
- **Evidence:** Test `keeps the new socket…`. **Fails on original, passes after the fix.**

### BUG-08 · Client→host packets delivered twice, or dropped while connecting · **Fixed**
- **File:** [service/network/GameSessionTransport.ts](service/network/GameSessionTransport.ts) (`sendToHost`)
- **Root cause:** When the socket had to reconnect, the packet was re-sent at both 300 ms and 800 ms, giving duplicate guesses or joins. When the socket existed but was still connecting, `safeSend` refused and the packet was lost.
- **Fix:** Retry at 300, 800 and 1500 ms until the first successful write, then stop.
- **Evidence:** 2 tests. Both **fail on original, pass after the fix.**

### BUG-09 · Joining a room replaced the unique player ID with the display name · **Fixed**
- **File:** [service/lanLobbyCoordinator.ts](service/lanLobbyCoordinator.ts) (`joinLanLobby`)
- **Root cause:** `setLocalSessionIdentity({ localPlayerId: name, … })`.
- **Impact:**
  - Two clients with the same name (the default is "User") collided on the host.
  - The join-retry "already in list" check compared against the original ID, so it never matched.
  - The corrupted ID survived `clearSession()` for the rest of the app run, including later hosting.
- **Fix:** Pass `{ name, avatarId }`.
- **Evidence:** Reducer test (ID preserved).

### BUG-10 · Reconnect deadline restarted and dismissal timers orphaned · **Fixed**
- **File:** [service/lanGameService.ts](service/lanGameService.ts)
- **Root cause:** Each `LOCAL_SOCKET_CLOSED` (every failed connect attempt closes the socket again) restarted the 15 s overlay deadline and overwrote `reconnectTimers[id]` without clearing the previous timer. An orphaned earlier timer then dismissed the match while the UI still showed seconds left. The host-side and client-side stale paths overwrote timers the same way.
- **Fix:** Ignore repeat closes while the window is running, and always clear the previous timer before arming a new one.

### BUG-11 · Gameplay packets during a reconnect were dropped, not deferred · **Fixed**
- **File:** [service/ChorPoliceEngine.ts](service/ChorPoliceEngine.ts)
- **Root cause:** The "pause guard" logged "deferred" but returned. A police guess or bot action that landed during any player's reconnect window was lost, and the round could never finish.
- **Fix:** Packets are queued (bounded to 64) and replayed in order when the reconnect resolves. They are discarded if the match was dismissed or changed. The queue is cleared on `reset()`.

### BUG-12 · `SYNC_STATE` in a Chor Police match carried stale quiz state · **Fixed**
- **File:** [service/lanGameService.ts](service/lanGameService.ts)
- **Root cause:** `quizState: QuizEngine.state` was always attached. A leftover quiz `matchId` re-initialised the client economy to the wrong match.
- **Fix:** `quizState` is sent only for `gameType === "QUIZ"`.

### SEC-01 · Upload-keystore passwords committed to git · **Mitigated (owner steps pending)**
- **File:** `credentials.json` (tracked; contains `keystorePassword` and `keyPassword`; the `.jks` itself is ignored).
- **Done:**
  - `credentials.json` is untracked (staged deletion, file kept on disk) and in `.gitignore`.
  - The repository is private.
  - The `.jks` upload key was never committed on any branch.
  - A scan found **0** occurrences of either password in the release APK and AAB, the build logs, these reports, and all 447 tracked files.
- **Pending your approval:** rotate the passwords, and if needed reset the upload key, following the checklist in `CHOR_POLICE_SECURITY_REMEDIATION.md`. No history rewrite or force-push has been done.

### BUG-26 · Release build failed: R8 "Missing class com.google.firebase.ktx.Firebase" · **Fixed**
- **File:** [app.config.ts](app.config.ts) (`extraProguardRules`)
- **Root cause:** The broad `-keep class com.google.firebase.** { *; }` rule retains `InstallationsKt`, a Kotlin extension that references `com.google.firebase.ktx.Firebase`. That class has been removed from current `firebase-common`, so R8 aborted `minifyReleaseWithR8` and the release could not be built locally.
- **Fix:** `-dontwarn com.google.firebase.ktx.**`. The KTX extension is never called at runtime.
- **Evidence:** Both the baseline and optimized release builds now succeed, with no missing-class lines in the R8 output.

---

## P2: medium

### BUG-13 · Host "self-healing" player-list broadcast leaked and stacked · **Fixed**
- **File:** [service/lanLobbyCoordinator.ts](service/lanLobbyCoordinator.ts)
- **Root cause:** An anonymous `setInterval` was created on every `initHostLobby()`.
  - It was never stored, so intervals stacked across re-hosts.
  - It cancelled itself if hosting started more than 3 s after init (permission prompts).
  - It kept broadcasting the player list every 3 s for the **entire match**.
- **Fix:** A single managed interval, started when hosting begins, lobby-only (`gamePhase === "idle"`), and stopped in `stopCoordinator()`.

### BUG-14 · Background music stuck at 10 % volume after the first sound effect · **Fixed**
- **File:** [audio/audioEngine.ts](audio/audioEngine.ts)
- **Root cause:** A duck counter was incremented on every sound effect but decremented only by an explicit `stop()`. One-shot effects end on their own, so the music was never restored.
- **Fix:** Per-sound duck leases. One-shots release after their own duration (300 ms to 6 s); looped sounds release on stop.

### BUG-15 · Looping background track kept running while the app was backgrounded · **Fixed**
- **File:** [audio/audioEngine.ts](audio/audioEngine.ts)
- **Fix:** Explicitly pause the music on background; it resumes on foreground as before.

### BUG-16 · Client stake validation used a stale coin balance · **Fixed**
- **File:** [hooks/useLobbyLogic.ts](hooks/useLobbyLogic.ts)
- **Root cause:** `bet > userCoins` read a closure that is not in the effect's dependencies, so a valid stake could be rejected after the balance changed.
- **Fix:** Read `store.getState().wallet.coins` at validation time.

### BUG-17 · `lastHostSignalAtRef` never updated · **Fixed**
- **File:** [hooks/chorPoliceMultiplayer/handlers/packetRouter.ts](hooks/chorPoliceMultiplayer/handlers/packetRouter.ts)
- **Root cause:** The code assigned a number over the ref object instead of to `.current`.

### BUG-18 · Quiz "remove bots when 2+ humans" logic never ran · **Fixed (dead code removed)**
- **File:** [service/network/LobbyPacketHandler.ts](service/network/LobbyPacketHandler.ts)
- **Root cause:** It compared `gameType === "THINK_AND_COUNT"`, but the app uses `"QUIZ"`, so the branch never ran.
- **Resolution:** Both dead branches were removed. The shipped behaviour (bots stay seated in quiz rooms) is deliberately unchanged, so no gameplay rule changed.

### BUG-19 · Role secrecy relies on client honesty · **Closed (by design)**
- **Analysis:** The Chor Police round is a shell game:
  - `MysteryCard` renders each target's `role`, and the reveal shows each suspect's name under their card.
  - The police watches the cards shuffle on screen.
  - Card identities are therefore shown to every client by the game itself.
- **Why no change:** Hiding roles from the protocol would mean changing the gameplay. The real authorisation gap, *who may submit the guess*, is fixed separately as **SEC-04**.

### BUG-20 · Client that rejects a start packet was left stranded · **Fixed**
- **File:** [hooks/useLobbyLogic.ts](hooks/useLobbyLogic.ts)
- **Fix:** A client that rejects `GAME_START` (invalid or unaffordable stake) now leaves via `leaveLanLobby()`. That sends `PLAYER_LEAVE` to the host, which applies its existing "player left" handling instead of starting the match with a seat nobody plays. The client keeps an explanatory error.

### BUG-21 · One player's reconnect cleared another player's overlay · **Fixed (logic only)**
- **File:** [service/lanGameService.ts](service/lanGameService.ts)
- **Fix:** `PLAYER_RECONNECTED` clears the overlay only when it refers to the player the overlay is showing. A `"host"` overlay clears when the host acknowledges **this** device.

---

## P3: low and hardening

| ID | Issue | Status |
|---|---|---|
| BUG-22 | `AudioEngine.unloadAll()` dropped JS references without `player.remove()`, leaking native players (latent: currently unused). | **Fixed** |
| BUG-23 | `lanLobbyCoordinator` used the global `Buffer` without importing it, relying on `app/index.tsx` polyfilling it first. | **Fixed** (explicit import) |
| SEC-02 | Every player's `sessionToken` reached every client (lobby list, join re-send, lobby-stage broadcast, both `GAME_START`s, `SYNC_STATE`, and `NETWORK_BOT_REPLACED`), so one client could impersonate another's reconnect. | **Fixed.** Lists are sent **per peer** with only the recipient's own token; broadcasts carry no tokens or device IDs. A static audit test covers every send site. |
| SEC-03 | The host never recorded a `deviceId`: it read `packet.deviceId`, the client sent `player.deviceId`, and the client's value was always `null`. | **Fixed.** The client sends a persistent per-install **identifier**; the host stores it from `player.deviceId`. It is **not** a credential: reconnect authorisation still requires room + match + seat + host-issued token, and a device mismatch can only reject. |
| SEC-04 | `POLICE_GUESS` wasn't checked against the sender, so any peer could submit the guess. | **Fixed.** The host authorises using its **own** role assignment (`players[policeIndex]`) and the player ID it bound to the sending TCP connection. Client-supplied `playerId` and roles are ignored. Host-local UI and bots are allowed. |
| BUG-24 | An oversized TCP frame reset the buffer without resynchronising, so later frames from that peer were garbage. | **Fixed.** `extractFrames` reports `overflow`; host, client and join-probe close that connection, and the normal reconnect path restores a clean stream. |
| BUG-25 | `matchSettlementLedger` grew forever. | **Fixed.** Pruned to 32 records, and pruning **never** removes unsettled records or the active match. Also new: dismissal settlement applies **only to the device's current match**, so a late packet for an older match can't refund or forfeit coins (financial-correctness guard). |

---

## Test inventory added

| File | Tests | Covers |
|---|---:|---|
| `service/network/GameSessionTransport.test.ts` | 5 | BUG-01, 06, 07, 08 (×2) |
| `service/network/reconnectValidation.test.ts` | 6 | BUG-03 + token, room, match and device rules (SEC-03) |
| `redux/reducers/sessionSlice.test.ts` | 4 | BUG-02, 05, 09 |
| `service/network/TcpFraming.test.ts` | 2 | Framing across chunks, UTF-8, oversized frame → `overflow` (BUG-24) |
| `service/network/playerRedaction.test.ts` | 8 | SEC-02 redaction + static audit of every player-list send site |
| `service/settlementLedger.test.ts` | 5 | BUG-25 pruning rules + settle-once / current-match guard |
| `service/cpGuessAuthorization.test.ts` | 4 | SEC-04 authorisation from authoritative state |
| `redux/reducers/appFlowReducer.test.ts` | 1 | Direct-to-Home startup |

Run with `npm test`. Native modules are replaced by in-memory fakes in `__mocks__/`.

---

## Addendum: update, version-gate and crash-recovery review (`feature/excitement-pack`)

| ID | Sev | Issue | Status |
|---|---|---|---|
| BUG-27 | **P0** | `checkAppUpdate` reported an update whenever the versions **differed** (`current !== latest`). Any build newer than the remote config (7.6.0 while the gist says 7.5.0) was told to "update" to the **older** version, and was **locked out** if the config was mandatory. | **Fixed:** an update is offered only for a strictly newer remote version. Test fails on the old code and passes now. |
| BUG-28 | **P1** | The multiplayer version gate was inverted. `isNewerVersion(host, client)` rejected **newer** clients (telling them to "update" to the host's older version) and **admitted older** ones. | **Fixed:** the gate now rejects clients older than the host. **Correction:** earlier reports said older clients were already blocked; that was only true after this fix. |
| BUG-29 | P2 | The update config fetch had no timeout, so on a bad network it could hang indefinitely and hold the update lock. | **Fixed:** 8 s `AbortController` timeout; it fails closed (no prompt). Tested. |
| BUG-30 | P2 | The OTA check and download timeouts (`Promise.race` + `setTimeout`) never cleared their timers. Every successful check later fired a stray "timed out" rejection. | **Fixed:** `withTimeout()` clears its timer. |
| BUG-31 | P2 | After tapping **Update**, the Play Store opened but the button stayed in the "updating" state if the user came back without updating. On a mandatory update this left the user stuck. | **Fixed** in both the modal and the provider. |
| BUG-32 | P2 | The update check ran during startup and only once per launch. | **Fixed:** it runs after Home's first interactions and again on returning to the foreground (5-minute cooldown). |
| BUG-33 | P1 | After a crash mid-match, the error boundary's "Start Playing" only navigated: the TCP server, heartbeat, timers and peers kept running, and the engine state was stale. There was also no way out of a crash loop. | **Fixed:** guarded teardown (leave match + notify peers, stop network, reset engines and session, stop audio) before recovering; a **Restart App** button (`Updates.reloadAsync`); after 3 crashes in 60 s, the screen explains the problem and makes Restart the primary action. |

Also checked, and fine: every startup storage load (`JSON.parse` of wallet, stats, streak, locks, rewards, redeemed codes) is guarded, so corrupt saved data can't crash-loop launches.

Tests on this branch: **50 in 11 suites pass**; `tsc` reports 0 errors.
