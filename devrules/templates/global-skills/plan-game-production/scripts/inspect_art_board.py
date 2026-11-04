#!/usr/bin/env python3
"""Run mechanical PNG/image checks for an art board; manual QA remains required."""

from __future__ import annotations

import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path

try:
    from PIL import Image
except ImportError as error:  # pragma: no cover - depends on host environment
    raise SystemExit("Pillow is required: install the 'Pillow' Python package before running this checker") from error


def checkerboard_suspect(image: Image.Image) -> dict[str, object]:
    sample = image.convert("RGB")
    sample.thumbnail((128, 128))
    pixels = sample.get_flattened_data() if hasattr(sample, "get_flattened_data") else sample.getdata()
    colors = Counter(pixels)
    total = max(1, sum(colors.values()))
    top = colors.most_common(2)
    grayscale = len(top) == 2 and all(max(color) - min(color) <= 8 for color, _ in top)
    coverage = sum(count for _, count in top) / total if top else 0.0
    luminance_gap = abs(sum(top[0][0]) / 3 - sum(top[1][0]) / 3) if len(top) == 2 else 0.0
    suspected = grayscale and coverage >= 0.35 and 8 <= luminance_gap <= 96
    return {"suspected": suspected, "top_two_coverage": round(coverage, 4), "luminance_gap": round(luminance_gap, 2)}


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("image", type=Path)
    parser.add_argument("--cols", type=int)
    parser.add_argument("--rows", type=int)
    parser.add_argument("--require-alpha", action="store_true")
    parser.add_argument("--min-transparent-ratio", type=float, default=0.001)
    parser.add_argument("--expected-name")
    parser.add_argument("--fail-on-checkerboard-suspect", action="store_true")
    parser.add_argument("--json", action="store_true")
    args = parser.parse_args()
    path = args.image.expanduser().resolve()
    issues: list[str] = []
    image_sha256 = ""
    if not 0.0 <= args.min_transparent_ratio <= 1.0:
        issues.append("--min-transparent-ratio must be between 0 and 1")
    if args.expected_name and path.name != args.expected_name:
        issues.append(f"image filename does not match --expected-name: {path.name}")
    try:
        image_sha256 = hashlib.sha256(path.read_bytes()).hexdigest()
        with Image.open(path) as opened:
            opened.verify()
        with Image.open(path) as image:
            width, height = image.size
            has_alpha = image.mode in {"RGBA", "LA"} or "transparency" in image.info
            transparent_ratio = 0.0
            if has_alpha:
                alpha = image.convert("RGBA").getchannel("A")
                histogram = alpha.histogram()
                transparent_ratio = sum(histogram[:248]) / max(1, width * height)
            grid = {
                "cols": args.cols,
                "rows": args.rows,
                "divisible": None,
                "cell_width": None,
                "cell_height": None,
            }
            if (args.cols is None) != (args.rows is None):
                issues.append("--cols and --rows must be provided together")
            elif args.cols is not None and args.rows is not None:
                if args.cols <= 0 or args.rows <= 0:
                    issues.append("grid rows and columns must be positive")
                else:
                    grid["divisible"] = width % args.cols == 0 and height % args.rows == 0
                    grid["cell_width"] = width / args.cols
                    grid["cell_height"] = height / args.rows
                    if not grid["divisible"]:
                        issues.append("image dimensions are not evenly divisible by the declared grid")
            if args.require_alpha and not has_alpha:
                issues.append("required alpha channel is missing")
            if args.require_alpha and has_alpha and transparent_ratio < args.min_transparent_ratio:
                issues.append("alpha channel exists but transparent coverage is below the required ratio")
            checkerboard = checkerboard_suspect(image)
            if args.fail_on_checkerboard_suspect and checkerboard["suspected"]:
                issues.append("opaque grayscale checkerboard is suspected; verify that transparency is real")
    except Exception as error:
        width = height = 0
        has_alpha = False
        transparent_ratio = 0.0
        grid = {}
        checkerboard = {}
        issues.append(f"cannot verify image: {error}")

    report = {
        "image": str(path),
        "width": width,
        "height": height,
        "sha256": image_sha256,
        "has_alpha": has_alpha,
        "transparent_ratio": round(transparent_ratio, 6),
        "grid": grid,
        "checkerboard_heuristic": checkerboard,
        "manual_review_required": [
            "source and license",
            "style and gameplay readability",
            "text, watermark and logo",
            "cell content, padding and source-ID mapping",
            "scale, pivot, animation and representative in-engine acceptance",
        ],
        "issues": issues,
    }
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print("Art board inspection: " + ("OK (mechanical checks only)" if not issues else f"{len(issues)} issue(s)"))
        print(f"  size: {width}x{height}")
        print(f"  alpha: {has_alpha}; transparent_ratio: {transparent_ratio:.6f}")
        for issue in issues:
            print(f"  issue: {issue}")
    return 1 if issues else 0


if __name__ == "__main__":
    raise SystemExit(main())
