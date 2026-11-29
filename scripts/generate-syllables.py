#!/usr/bin/env python
"""按音节拆分内置词库，生成 src/data/syllables.ts。

使用 pyphen（离线音节词典，en_US）：“basketball” → bas·ket·ball。
短语按空格分组，连字符保留在所在音节末尾，保证拼接后与原文一致。

依赖：pip install pyphen
用法：python scripts/generate-syllables.py
"""
import re
from pathlib import Path

import pyphen

ROOT = Path(__file__).resolve().parent.parent
WORDS_FILE = ROOT / "src" / "data" / "words.ts"
OUT_FILE = ROOT / "src" / "data" / "syllables.ts"

ENTRY_RE = re.compile(r"\{\s*id: '([^']+)',\s*word: '([^']+)'")
dic = pyphen.Pyphen(lang="en_US")


def split_segment(segment: str) -> list[str]:
    """拆分不含空格的片段，保留原大小写与连字符位置。"""
    if not segment:
        return []

    # 连字符逐个拆开处理，连字符附加到前一片段最后一个音节
    if "-" in segment:
        parts = segment.split("-")
        syllables: list[str] = []
        for index, part in enumerate(parts):
            piece = split_segment(part)
            if index < len(parts) - 1 and piece:
                piece[-1] += "-"
            syllables.extend(piece)
        return syllables

    lower = segment.lower()
    inserted = dic.inserted(lower)
    if "-" not in inserted:
        return [segment]

    result: list[str] = []
    cursor = 0
    for chunk in inserted.split("-"):
        length = len(chunk)
        result.append(segment[cursor : cursor + length])
        cursor += length
    return [item for item in result if item]


def split_word(word: str) -> list[list[str]]:
    return [split_segment(part) for part in word.split(" ") if part]


def main() -> None:
    source = WORDS_FILE.read_text(encoding="utf-8")
    entries = ENTRY_RE.findall(source)
    if not entries:
        raise SystemExit("未从 words.ts 解析到词条")

    lines = ["// 由 scripts/generate-syllables.py 自动生成，请勿手改", "", "export const SYLLABLES: Record<string, string[][]> = {"]
    problems: list[str] = []
    for word_id, word in entries:
        groups = split_word(word)
        joined = "".join("".join(group) for group in groups).replace(" ", "")
        if joined.lower() != word.replace(" ", "").lower():
            problems.append(f"{word_id}: {word} -> {groups}")
        serialized = ", ".join("[" + ", ".join(f"'{s}'" for s in group) + "]" for group in groups)
        key = word_id if re.fullmatch(r"[A-Za-z_$][\w$]*", word_id) else f"'{word_id}'"
        lines.append(f"  {key}: [{serialized}],")
    lines.append("}")
    lines.append("")

    OUT_FILE.write_text("\n".join(lines), encoding="utf-8")
    print(f"已生成 {len(entries)} 个词条 -> {OUT_FILE.relative_to(ROOT)}")
    if problems:
        print("以下词条拼接校验失败：")
        for item in problems:
            print("  " + item)
        raise SystemExit(1)


if __name__ == "__main__":
    main()
