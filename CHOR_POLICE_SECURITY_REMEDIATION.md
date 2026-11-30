# Chor Police — Security Remediation: `credentials.json` exposure

**Date:** 2026-11-30 · **Repository:** `Dchanger/chorpolice` (remote `origin`) · **Status:** contained locally, owner actions pending

> No secret values appear in this document or in any log produced during the investigation. Values were inspected only as "present / non-empty".

## 1. What was exposed

| Item | Detail |
|---|---|
| File | `credentials.json` (EAS "local credentials" file) |
| Contents | Keystore path (`credentials/android/keystore.jks`), key alias, **keystore password**, **key password** (both non-empty) |
| First committed | `82315a8`, 2026-04-08 ("make table of 5 row") |
| Pushed | Yes: the commit is on `origin/main` |
| Still in history | Yes: every clone and fork of the repository contains it |

## 2. What was **not** exposed (verified)

I searched **all** history: current refs plus the 14 branch heads preserved from the branches deleted today. The search covered `*.jks`, `*.keystore`, `*.p12`, `*.pem`, `*.p8`, `credentials/**`, `*service-account*`, `*firebase-adminsdk*`, `chor-police-playstore-*.json` and `*.env`.

| Finding | Risk |
|---|---|
| **Upload keystore (`.jks`) was never committed** on any branch | None from git |
| `android/app/debug.keystore` committed in 2024–2026 | None. This is the standard public debug key and can't sign Play releases |
| `google-services.json` committed in `5e6d4f2` (2026-01-27), since removed | Low. This is Firebase *client* config, which ships inside every APK anyway. Make sure the Android API key is restricted to the package name and SHA-1 in Google Cloud Console |
| No service-account JSON, Play API key or `.env` was ever committed | None |

The upload keystore exists locally in two identical copies: `credentials/android/keystore.jks` and `@dheeraj_kumar_yadav__chorpolice.jks` in the project root (same SHA-256). Both are gitignored.

## 3. Who could see it

- **Repository visibility: private.** Anonymous requests to both `api.github.com/repos/Dchanger/chorpolice` and `github.com/Dchanger/chorpolice` return **404**.
- **Not determinable from this machine:** the collaborator list, forks, and third-party apps or CI integrations with repo access. The local `gh` login (`Dheeraj23qw`) can't see the repository, because the git remote uses a separate `github.com-work` SSH identity. The owner should check **Settings → Collaborators** and **Settings → Integrations / GitHub Apps** on `Dchanger/chorpolice`.
- Local AI or coding tools with repository access (for example the `kilo` worktree pool at `~/.local/share/kilo/...`) have also had the file in their working copies.

## 4. Risk assessment

To sign an update, an attacker needs **both** the `.jks` file **and** its passwords. Only the passwords leaked. Separately, uploading to Google Play also requires access to your Play Console account. Releases are AABs, so Play App Signing is in use, and Google holds the real app-signing key; the leaked material concerns only the **upload key**.

| Scenario | Likelihood | Needed response |
|---|---|---|
| The `.jks` never left your devices or EAS | Most likely | **Change the keystore and key passwords** (hygiene). No key reset needed. |
| The `.jks` was ever shared (chat, cloud drive, another repo, a collaborator's machine) | Unknown, so you need to confirm | **Request an upload-key reset** in Play Console. A password change does **not** help if an old copy of the file plus the old password are both out there. |

**Recommendation:** at minimum, rotate the passwords now. If you can't vouch that every copy of the `.jks` stayed private, do the upload-key reset as well. It is free, and Google typically processes it within a few days.

## 5. Done in this audit (no history rewrite, nothing pushed)

1. `git rm --cached credentials.json`. It's staged as a deletion; the **file remains on disk**, so local EAS builds keep working.
2. Added `credentials.json` to `.gitignore`.
3. Verified that no other secrets exist in history (section 2).

These are **uncommitted working-tree changes** awaiting your approval. Committing the deletion stops future commits from carrying the file. It does **not** remove it from past commits.

## 6. Owner actions (need your explicit approval or Play Console access)

1. **Commit the untracking** (`credentials.json` deletion + `.gitignore`).
2. **Move signing to EAS-managed credentials.** `eas.json` doesn't set `credentialsSource`, so EAS cloud builds already default to **remote** credentials; `credentials.json` is used only by `credentialsSource: "local"` builds. Run `eas credentials -p android` and confirm the production profile uses the remote keystore. Then the local file is only needed for local builds and can live outside the repo folder.
3. **Rotate the passwords** (keeps the same key and certificate, so Play accepts it unchanged):
   ```
   keytool -storepasswd -keystore credentials/android/keystore.jks
   keytool -keypasswd  -alias <alias> -keystore credentials/android/keystore.jks
   ```
   Then upload the re-protected keystore to EAS (`eas credentials`) and delete the old local copies.
4. **If needed, reset the upload key:** Play Console → *Test and release → App integrity → App signing → Request upload key reset*. Generate a new upload key and register it.
5. **Optional history purge:** `git filter-repo --path credentials.json --invert-paths`, then force-push. This requires coordinating with every clone. It is less important than step 3, because rotation makes the leaked values useless.
6. Restrict the Firebase Android API key (section 2).

## 7. Credential rotation checklist (awaiting your approval; nothing done yet)

- [ ] **1. Confirm exposure.** Check *Settings → Collaborators* and *Integrations* on `Dchanger/chorpolice`, and decide whether the `.jks` ever left your machines or EAS (chat, drive, another repo).
- [ ] **2. Back up** `credentials/android/keystore.jks` offline (encrypted) before changing anything.
- [ ] **3. Rotate the passwords** (same key and certificate, so Play accepts it unchanged):
  `keytool -storepasswd -keystore credentials/android/keystore.jks`, then
  `keytool -keypasswd -alias <alias> -keystore credentials/android/keystore.jks`.
- [ ] **4. Update EAS:** `eas credentials -p android`, then *Upload a keystore* with the new passwords. Confirm the production profile uses the remote credentials.
- [ ] **5. Verify signing:** run `eas build -p android --profile production` and check that `apksigner verify --print-certs` shows the **same** upload certificate SHA-256 as before.
- [ ] **6. Remove local copies:** delete the duplicate `@dheeraj_kumar_yadav__chorpolice.jks` in the repo root; keep `credentials.json` outside the repo or regenerate it with the new values.
- [ ] **7. Commit the untracking** (`credentials.json` deletion + `.gitignore`).
- [ ] **8. Only if step 1 shows the `.jks` may have leaked:** Play Console → *App integrity → App signing → Request upload key reset*, then register the new upload certificate.
- [ ] **9. Optional:** purge `credentials.json` from history (`git filter-repo` + force-push), coordinated with every clone.

Steps 3–9 change keys, credentials or remote history, so each one needs your explicit go-ahead.
