#!/usr/bin/env python3
"""Convert extracted question JSON into the compact browser data module."""

from __future__ import annotations

import argparse
import json
from pathlib import Path

from pypinyin.constants import PINYIN_DICT
from pypinyin.contrib.tone_convert import to_normal
from pypinyin.style.bopomofo import BopomofoConverter


def pronunciation_map():
    converter = BopomofoConverter()
    pinyin_bases = {
        to_normal(pronunciation).replace("ü", "v")
        for pronunciations in PINYIN_DICT.values()
        for pronunciation in pronunciations.split(",")
        if pronunciation
    }
    result = {}
    for base in sorted(pinyin_bases):
        for tone in (1, 2, 3, 4, 0):
            numeric = f"{base}{tone}"
            bopomofo = converter.to_bopomofo(numeric.replace("v", "ü"))
            result.setdefault(bopomofo, numeric)
    result["ㄧㄞˊ"] = "yai2"
    return result


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("input", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    reverse_readings = pronunciation_map()
    reading_corrections = {
        "101-junior-form-28": "ㄆㄠˋ",
    }
    extracted = json.loads(args.input.read_text(encoding="utf-8"))
    questions = []
    missing = []
    for item in extracted:
        item["bopomofo"] = reading_corrections.get(
            item["id"], item["bopomofo"]
        )
        pinyin = reverse_readings.get(item["bopomofo"])
        if pinyin is None:
            missing.append((item["id"], item["bopomofo"]))
            continue
        questions.append(
            {
                "id": item["id"],
                "y": item["year"],
                "l": item["level"],
                "m": item["mode"],
                "n": item["sourceNumber"],
                "q": item["phrase"],
                "t": item["target"],
                "i": item["targetIndex"],
                "z": item["bopomofo"],
                "p": pinyin,
            }
        )
    if missing:
        raise RuntimeError(f"Missing pinyin mappings: {missing}")
    args.output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(questions, ensure_ascii=False, separators=(",", ":"))
    args.output.write_text(
        "window.QUESTIONS=" + payload + ";\n", encoding="utf-8"
    )
    print(f"Wrote {len(questions)} questions to {args.output}")


if __name__ == "__main__":
    main()
