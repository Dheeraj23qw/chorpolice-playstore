# Chor Police — Final Engineering Audit

**Date:** 2026-11-30 · **Base commit:** `7992877` (`main`, v7.5.0, versionCode 110) · **State:** all changes are **uncommitted** in the working tree; nothing has been committed, pushed or published.

Detailed reports:
- **Bugs:** `CHOR_POLICE_COMPLETE_BUG_REGISTER.md`
- **App size:** `CHOR_POLICE_APP_SIZE_OPTIMIZATION.md`
- **Performance and startup:** `CHOR_POLICE_GAME_PERFORMANCE_REPORT.md`
- **Credentials:** `CHOR_POLICE_SECURITY_REMEDIATION.md`

## 1. Outcome at a glance (all measured)

| Area | Result |
|---|---|
| Bugs | **30 findings:** 28 fixed, 1 closed as by-design (BUG-19), 1 mitigated with owner steps pending (SEC-01). **0 open.** |
| Tests | **35 tests in 8 suites pass**; `tsc --noEmit` reports **0 errors**. Regression tests were proven to **fail on the original code**. |
| Play download, arm64 phone | **28.53 → 24.59 MiB (−13.8%)** |
| APK, arm64 | **54.02 → 48.56 MiB (−10.1%)** |
| AAB | 44.90 → 43.45 MiB (−3.2%; mapping metadata grew and is never downloaded) |
| JS bundle | 7.05 → 5.70 MB (−19%) |
| Cold start to usable Home (emulator, 10 runs each) | **median 14.48 → 9.77 s (−33%)**; best 12.44 → 7.89 s |
| Release build | Baseline and optimized both **build, install and launch**; **0 R8 warnings**; 0 crashes in the logs |
| Secrets | **0** occurrences of the keystore passwords in the APK, AAB, logs, reports and all 447 tracked files |

## 2. Bug status (30)

| ID | Sev | Summary | Status |
|---|---|---|---|
| BUG-01 | P0 | TCP `stop()` became a permanent no-op (stale promise) | Fixed + test |
| BUG-02 | P0 | Client never stored its session token, so every reconnect was rejected | Fixed + test |
| BUG-03 | P0 | Wi-Fi blip led to the client forfeiting its stake while the host kept playing | Fixed (logic only) + 6 tests |
| BUG-04 | P0 | `SYNC_STATE` never reached the Chor Police engine | Fixed |
| BUG-05 | P0 | Re-sync reset the coin ledger (double debit or payout) | Fixed + test |
| BUG-06 | P1 | Re-host within 800 ms wiped the new session | Fixed + test |
| BUG-07 | P1 | A reconnecting client was cut off by its old socket's close | Fixed + test |
| BUG-08 | P1 | Client→host packets sent twice or dropped while connecting | Fixed + 2 tests |
| BUG-09 | P1 | Joining replaced the player ID with the display name | Fixed + test |
| BUG-10 | P1 | Reconnect deadline restarted and timers orphaned | Fixed |
| BUG-11 | P1 | Gameplay packets dropped during reconnect (round deadlock) | Fixed |
| BUG-12 | P1 | Stale quiz state in Chor Police `SYNC_STATE` | Fixed |
| SEC-01 | P1 | Keystore passwords committed in `credentials.json` | **Mitigated**; rotation awaits your approval |
| BUG-26 | P1 | Release build failed: R8 missing Firebase KTX class | Fixed (both builds succeed) |
| BUG-13 | P2 | Leaked and stacking player-list broadcast interval | Fixed |
| BUG-14 | P2 | Music stuck at 10 % after the first sound effect | Fixed |
| BUG-15 | P2 | Music kept playing in the background | Fixed |
| BUG-16 | P2 | Stake check used a stale coin balance | Fixed |
| BUG-17 | P2 | `lastHostSignalAtRef` never updated | Fixed |
| BUG-18 | P2 | Dead quiz bot-removal branch | Fixed (dead code removed; behaviour unchanged) |
| BUG-19 | P2 | Role secrecy | **Closed (by design):** shell-game mechanic |
| BUG-20 | P2 | Client rejecting a start was stranded | Fixed |
| BUG-21 | P2 | One reconnect cleared another player's overlay | Fixed (logic only) |
| BUG-22 | P3 | Native audio players not released | Fixed |
| BUG-23 | P3 | Implicit global `Buffer` | Fixed |
| SEC-02 | P3 | Session tokens visible to all clients | Fixed + 8 tests (static audit of all 6 send paths) |
| SEC-03 | P3 | Device binding inactive | Fixed (identifier only; token still required) + test |
| SEC-04 | P3 | Any peer could submit the police guess | Fixed (authoritative seat + bound connection) + 4 tests |
| BUG-24 | P3 | Oversized frame desynchronised the stream | Fixed (connection closed, then reconnect) + test |
| BUG-25 | P3 | Ledger grew forever | Fixed (never prunes unsettled or active records; current-match guard) + 5 tests |

## 3. Changes in the working tree

- **Bug fixes:**
  - `service/network/GameSessionTransport.ts`, `TcpClient.ts`, `TcpFraming.ts`, `LobbyPacketHandler.ts`, `LobbyDataHelpers.ts`
  - `service/lanGameService.ts`, `lanLobbyCoordinator.ts`, `ChorPoliceEngine.ts`, `PacketRouter.ts`
  - `redux/reducers/sessionSlice.ts`, `hooks/useLobbyLogic.ts`, `hooks/chorPoliceMultiplayer/handlers/packetRouter.ts`
  - `audio/audioEngine.ts`, `storage/userStorage.ts`
  - New pure modules: `reconnectValidation.ts`, `playerRedaction.ts`, `settlementLedger.ts`, `cpGuessAuthorization.ts`
- **Startup:** `redux/reducers/appFlowReducer.ts`, `components/AppController.tsx`, `app/_layout.tsx`, `components/NotificationController.tsx`
- **Performance:** `components/multiplayer/GlobalReconnectOverlay.tsx`
- **Size:**
  - 87 icon-import files, `components/icons/lucide.ts`, `types/lucide-icons.d.ts`, `metro.config.js`
  - `app.config.ts`
  - `plugins/withR8Optimization.ts`, `plugins/withLosslessWebpBitmaps.ts`
  - `assets/android/**`, `scripts/generate-android-webp.py`
  - Disabled, not registered: `plugins/withUnbundledMlKitBarcode.ts`
- **Tests:** `jest.config.js`, `__mocks__/`, 8 `*.test.ts` files, and an `npm test` script.
- **Security:** `credentials.json` untracked (staged deletion, file kept on disk), `.gitignore` updated.

## 4. Runtime validation performed

| Check | Result |
|---|---|
| Release APK installs (baseline and optimized) | ✅ `adb install` Success |
| Launches without crash | ✅ Both builds; crash buffer empty for the optimized build across 11 launches |
| Optimized opens **directly to Home** (no onboarding, splash card or video) | ✅ Screenshot on first launch |
| Icon fonts and lucide icons render after the import rewrite | ✅ Home header (Ionicons), arrows and lightbulb (lucide) visible |
| Navigation to Single Player | ✅ |
| Runtime-loaded assets survive resource shrinking | ✅ All 63 RN asset resources present (`aapt2 dump`) |
| R8 warnings or missing classes | ✅ None |
| Multiplayer, TCP, reconnect, wallet and settlement **logic** | ✅ Unit and regression tests (transport races, reconnect authorisation, token redaction, guess authorisation, ledger and settlement) |
| Multiplayer on **two physical devices** (host + client, Wi-Fi blip, reconnect, coin settlement) | ❌ **Not done:** needs two devices on one network; procedure in the performance report §6 |
| Full single-player round and quiz round played on device | ❌ **Not done in this session:** navigation verified; gameplay logic covered by tests |
| QR scan on a real camera | ❌ Not testable on the emulator (no change to the camera or ML Kit code) |
| Ads | Not applicable: the app contains no ads SDK |

## 5. Remaining risks and known issues

1. **Two-device multiplayer is unverified on hardware.** The reconnect and settlement fixes change real behaviour (reconnects now succeed). Run the performance report §6 checklist before release.
2. **Absolute cold-start numbers come from an emulator with ARM translation.** The −33% median is measured; real-phone times will be much lower in absolute terms and still need measuring on a device.
3. **The 10–12 MB target is not met.** The download is 24.6 MiB. Native code is 26.9 MiB of the APK; the largest remaining lever is ML Kit unbundling (−4.7 MiB), which is disabled at your request.
4. **SEC-01 owner steps:** approve the password rotation (and an upload-key reset only if the `.jks` was ever shared), then commit the untracking.
5. **Incremental builds can ship stale assets.** Always build release from clean (`:app:clean` or `prebuild --clean`); EAS does this automatically.
6. **Mixed-version play:** the host now sends per-peer player lists. Older clients are already blocked by the version gate, so release to all players together, as usual.

## 6. Build reproducibility

Both builds used the identical arm64 Gradle command. Artifacts, sha256 hashes, `BUILD_RECORD.txt` files and `bundletool` outputs are kept in the audit scratchpad (`builds/baseline`, `builds/optimized-clean`).
