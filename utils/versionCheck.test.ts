jest.mock("expo-constants", () => ({
  __esModule: true,
  default: { expoConfig: { version: "7.6.0" } },
}));

import { checkAppUpdate } from "./versionCheck";
import { isNewerVersion } from "./semver";

const respond = (body: unknown) =>
  (global as any).fetch = jest.fn().mockResolvedValue({ ok: true, json: async () => body });

const config = (latestVersion: string, isMandatory = true) => ({
  latestVersion,
  isMandatory,
  updateUrl: "https://play.google.com/store/apps/details?id=com.dheeraj.chorpolice",
});

describe("isNewerVersion(current, latest)", () => {
  it("is true only when `latest` is strictly newer", () => {
    expect(isNewerVersion("7.5.0", "7.6.0")).toBe(true);
    expect(isNewerVersion("7.6.0", "7.5.0")).toBe(false);
    expect(isNewerVersion("7.6.0", "7.6.0")).toBe(false);
  });
});

describe("checkAppUpdate", () => {
  afterEach(() => jest.restoreAllMocks());

  it("does NOT tell a newer build to 'update' to an older remote version (even if mandatory)", async () => {
    respond(config("7.5.0"));
    expect((await checkAppUpdate()).isAvailable).toBe(false);
  });

  it("does not prompt when versions are equal", async () => {
    respond(config("7.6.0"));
    expect((await checkAppUpdate()).isAvailable).toBe(false);
  });

  it("prompts for a strictly newer remote version", async () => {
    respond(config("7.7.0"));
    const result = await checkAppUpdate();
    expect(result).toMatchObject({ isAvailable: true, latestVersion: "7.7.0", isMandatory: true });
  });

  it("fails closed (no prompt) when the network errors or hangs", async () => {
    (global as any).fetch = jest.fn().mockRejectedValue(new Error("offline"));
    expect((await checkAppUpdate()).isAvailable).toBe(false);

    jest.useFakeTimers();
    (global as any).fetch = jest.fn(
      (_url: string, init: { signal: AbortSignal }) =>
        new Promise((_, reject) => init.signal.addEventListener("abort", () => reject(new Error("aborted")))),
    );
    const pending = checkAppUpdate();
    jest.advanceTimersByTime(8000);
    expect((await pending).isAvailable).toBe(false);
    jest.useRealTimers();
  });
});
