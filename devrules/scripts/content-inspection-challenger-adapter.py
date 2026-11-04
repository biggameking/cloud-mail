#!/usr/bin/env python3
"""Narrow local-only adapters used by the content-inspection bake-off."""

from __future__ import annotations

import argparse
import asyncio
from pathlib import Path


def markitdown_text(source: Path) -> str:
    from markitdown import MarkItDown

    result = MarkItDown(enable_plugins=False).convert_local(source)
    return result.text_content


async def xberg_text(source: Path) -> str:
    from xberg import ExtractInput, ExtractionConfig, extract

    result = await extract(
        ExtractInput(kind="uri", uri=str(source)),
        ExtractionConfig(use_cache=False, disable_ocr=True, extraction_timeout_secs=60),
    )
    if result.errors:
        raise RuntimeError("; ".join(str(error) for error in result.errors))
    if len(result.results) != 1:
        raise RuntimeError(f"expected one result, received {len(result.results)}")
    return result.results[0].content


def docling_text(source: Path) -> str:
    from docling.document_converter import DocumentConverter

    result = DocumentConverter().convert(source)
    return result.document.export_to_markdown()


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("engine", choices=("markitdown", "xberg", "docling"))
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    source = args.source.resolve(strict=True)
    if not source.is_file():
        raise ValueError(f"source is not a regular file: {source}")
    if args.engine == "markitdown":
        output = markitdown_text(source)
    elif args.engine == "xberg":
        output = asyncio.run(xberg_text(source))
    else:
        output = docling_text(source)
    print(output, end="" if output.endswith("\n") else "\n")


if __name__ == "__main__":
    main()
