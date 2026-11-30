"""Regenerate the lossless WebP launcher + splash images used by
plugins/withLosslessWebpBitmaps.ts.

Run this only when assets/images/adaptive-icon.png or the splash imageWidth
changes:

    CHORPOLICE_SKIP_WEBP_SWAP=1 npx expo prebuild -p android
    python scripts/generate-android-webp.py

It reads Expo's freshly generated images from android/app/src/main/res,
re-encodes each one as LOSSLESS WebP, verifies the result is pixel-identical,
and writes assets/android-bitmaps/res/** + assets/android-bitmaps/manifest.json.
Requires Pillow (pip install pillow).
"""
import glob
import hashlib
import json
import os
import re
import sys

from PIL import Image, ImageChops

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
RES = os.path.join(ROOT, "android", "app", "src", "main", "res")
OUT = os.path.join(ROOT, "assets", "android-bitmaps", "res")
SOURCE = "assets/images/adaptive-icon.png"


def sha(path):
    with open(path, "rb") as fh:
        return hashlib.sha256(fh.read()).hexdigest()


def splash_width():
    cfg = open(os.path.join(ROOT, "app.config.ts"), encoding="utf-8").read()
    block = cfg[cfg.index('"expo-splash-screen"'):]
    return int(re.search(r"imageWidth:\s*(\d+)", block).group(1))


def main():
    targets = sorted(glob.glob(os.path.join(RES, "drawable-*", "splashscreen_logo.png")))
    targets += sorted(glob.glob(os.path.join(RES, "mipmap-*", "ic_launcher*.webp")))
    if not targets:
        sys.exit("No generated images found - run the prebuild command in the docstring first.")

    files = {}
    before = after = 0
    for src in targets:
        rel = os.path.relpath(src, RES).replace(os.sep, "/")
        rel_out = re.sub(r"\.png$", ".webp", rel)
        img = Image.open(src)
        img.load()
        mode = "RGBA" if ("A" in img.mode or "transparency" in img.info) else "RGB"
        pixels = img.convert(mode)
        dst = os.path.join(OUT, rel_out)
        os.makedirs(os.path.dirname(dst), exist_ok=True)
        pixels.save(dst, "WEBP", lossless=True, quality=100, method=6, exact=True)
        if ImageChops.difference(pixels, Image.open(dst).convert(mode)).getbbox() is not None:
            sys.exit(f"Lossless round-trip mismatch for {rel}")
        before += os.path.getsize(src)
        after += os.path.getsize(dst)
        files[rel_out] = sha(dst)

    manifest = {
        "source": SOURCE,
        "sourceSha256": sha(os.path.join(ROOT, SOURCE)),
        "splashImageWidth": splash_width(),
        "files": files,
    }
    with open(os.path.join(ROOT, "assets", "android-bitmaps", "manifest.json"), "w", encoding="utf-8") as fh:
        json.dump(manifest, fh, indent=2)
        fh.write("\n")
    print(f"{len(files)} images: {before // 1024} KB -> {after // 1024} KB (pixel-identical)")


if __name__ == "__main__":
    main()
