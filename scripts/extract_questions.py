#!/usr/bin/env python3
"""Extract the 國語字音字形 questions and printed answers from the source PDF."""

from __future__ import annotations

import argparse
import hashlib
import json
import math
import sys
from collections import Counter, defaultdict
from pathlib import Path

import cv2
import numpy as np
import pdfplumber
from PIL import Image, ImageDraw
from fontTools.pens.basePen import BasePen
from fontTools.ttLib import TTFont
from pypdf import PdfReader
from pypdf.generic import ContentStream


class FlatPen(BasePen):
    """Flatten TrueType curves to polygons so glyph shapes can be compared."""

    def __init__(self, glyph_set, steps: int = 16):
        super().__init__(glyph_set)
        self.contours = []
        self.current = []
        self.last = None
        self.steps = steps

    def _moveTo(self, point):
        if self.current:
            self.contours.append(self.current)
        self.current = [point]
        self.last = point

    def _lineTo(self, point):
        self.current.append(point)
        self.last = point

    def _qCurveToOne(self, control, destination):
        start = self.last
        for index in range(1, self.steps + 1):
            t = index / self.steps
            point = (
                (1 - t) ** 2 * start[0]
                + 2 * (1 - t) * t * control[0]
                + t**2 * destination[0],
                (1 - t) ** 2 * start[1]
                + 2 * (1 - t) * t * control[1]
                + t**2 * destination[1],
            )
            self.current.append(point)
        self.last = destination

    def _curveToOne(self, control1, control2, destination):
        start = self.last
        for index in range(1, self.steps + 1):
            t = index / self.steps
            point = (
                (1 - t) ** 3 * start[0]
                + 3 * (1 - t) ** 2 * t * control1[0]
                + 3 * (1 - t) * t**2 * control2[0]
                + t**3 * destination[0],
                (1 - t) ** 3 * start[1]
                + 3 * (1 - t) ** 2 * t * control1[1]
                + 3 * (1 - t) * t**2 * control2[1]
                + t**3 * destination[1],
            )
            self.current.append(point)
        self.last = destination

    def _closePath(self):
        if self.current:
            self.contours.append(self.current)
            self.current = []

    def _endPath(self):
        self._closePath()


def glyph_contours(font: TTFont, glyph_name: str):
    pen = FlatPen(font.getGlyphSet())
    font.getGlyphSet()[glyph_name].draw(pen)
    pen._endPath()
    return pen.contours


def contour_bbox(contours):
    xs = [x for contour in contours for x, _ in contour]
    ys = [y for contour in contours for _, y in contour]
    return min(xs), min(ys), max(xs), max(ys)


def contours_mask(contours, size: int = 128):
    left, bottom, right, top = contour_bbox(contours)
    width = right - left
    height = top - bottom
    scale = (size - 16) / max(width, height)
    offset_x = (size - width * scale) / 2
    offset_y = (size - height * scale) / 2
    image = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(image)
    shapes = []
    for contour in contours:
        points = [
            (
                offset_x + (x - left) * scale,
                offset_y + (top - y) * scale,
            )
            for x, y in contour
        ]
        signed_area = (
            sum(
                points[index][0] * points[(index + 1) % len(points)][1]
                - points[(index + 1) % len(points)][0] * points[index][1]
                for index in range(len(points))
            )
            / 2
        )
        shapes.append((abs(signed_area), signed_area, points))
    outer_sign = 1 if max(shapes)[1] > 0 else -1
    for _, signed_area, points in sorted(shapes, reverse=True):
        sign = 1 if signed_area > 0 else -1
        draw.polygon(points, fill=255 if sign == outer_sign else 0)
    return np.array(image)


def mask_distance(first, second):
    first_ink = first > 0
    second_ink = second > 0
    first_distance = cv2.distanceTransform(
        (~first_ink).astype(np.uint8), cv2.DIST_L2, 3
    )
    second_distance = cv2.distanceTransform(
        (~second_ink).astype(np.uint8), cv2.DIST_L2, 3
    )
    return float(
        first_distance[second_ink].mean() + second_distance[first_ink].mean()
    )


class PronunciationDecoder:
    """Read the proprietary phonetic-answer glyphs embedded in the PDF."""

    TONE_CODEPOINTS = (0x02CA, 0x02C7, 0x02CB, 0x02D9)

    def __init__(self, embedded_font: Path, reference_font: Path):
        self.embedded = TTFont(embedded_font)
        self.reference = TTFont(reference_font)
        reference_cmap = self.reference.getBestCmap()
        self.symbol_templates = {
            chr(codepoint): contours_mask(
                glyph_contours(self.reference, reference_cmap[codepoint])
            )
            for codepoint in range(0x3105, 0x312A)
        }
        self.tone_templates = {
            chr(codepoint): contours_mask(
                glyph_contours(self.reference, reference_cmap[codepoint])
            )
            for codepoint in self.TONE_CODEPOINTS
        }
        self.cache = {}
        self.group_masks = {}

    def decode(self, cid: int):
        if cid in self.cache:
            return self.cache[cid]
        glyph = self.embedded["glyf"][self.embedded.getGlyphName(cid)]
        base_name = glyph.components[0].glyphName
        contours = glyph_contours(self.embedded, base_name)
        main_contours = []
        tone_contours = []
        for contour in contours:
            bounds = contour_bbox([contour])
            destination = tone_contours if bounds[0] >= 350 else main_contours
            destination.append((bounds, contour))

        main_contours.sort(key=lambda entry: entry[0][3], reverse=True)
        groups = []
        for bounds, contour in main_contours:
            for group in groups:
                group_bounds = contour_bbox([item[1] for item in group])
                overlap = min(group_bounds[3], bounds[3]) - max(
                    group_bounds[1], bounds[1]
                )
                minimum_height = min(
                    group_bounds[3] - group_bounds[1], bounds[3] - bounds[1]
                )
                if overlap > minimum_height * 0.25:
                    group.append((bounds, contour))
                    break
            else:
                groups.append([(bounds, contour)])
        groups.sort(
            key=lambda group: contour_bbox([item[1] for item in group])[3],
            reverse=True,
        )
        self.group_masks[cid] = [
            contours_mask([item[1] for item in group]) for group in groups
        ]

        symbols = []
        confidence = []
        for group_mask in self.group_masks[cid]:
            matches = sorted(
                (
                    mask_distance(group_mask, template),
                    symbol,
                )
                for symbol, template in self.symbol_templates.items()
            )
            symbols.append(matches[0][1])
            confidence.append(
                {
                    "choice": matches[0][1],
                    "distance": round(matches[0][0], 4),
                    "runnerUp": matches[1][1],
                    "gap": round(matches[1][0] - matches[0][0], 4),
                }
            )

        tone = ""
        tone_confidence = None
        if tone_contours:
            tone_mask = contours_mask([item[1] for item in tone_contours])
            matches = sorted(
                (
                    mask_distance(tone_mask, template),
                    symbol,
                )
                for symbol, template in self.tone_templates.items()
            )
            tone = matches[0][1]
            tone_confidence = {
                "choice": tone,
                "distance": round(matches[0][0], 4),
                "runnerUp": matches[1][1],
                "gap": round(matches[1][0] - matches[0][0], 4),
            }
        reading = "".join(symbols) + tone
        result = {
            "reading": reading,
            "baseGlyph": base_name,
            "symbols": confidence,
            "tone": tone_confidence,
        }
        self.cache[cid] = result
        return result


def raw_cids(reader: PdfReader, page_index: int):
    stream = ContentStream(reader.pages[page_index].get_contents(), reader)
    font = None
    result = []
    for operands, operator in stream.operations:
        if operator == b"Tf":
            font = str(operands[0])
            continue
        if font != "/TT8" or operator not in (b"Tj", b"TJ", b"'", b'"'):
            continue
        if operator == b"TJ":
            values = [
                value
                for value in operands[0]
                if isinstance(value, (bytes, bytearray, str))
            ]
        elif operator == b'"':
            values = [operands[2]]
        else:
            values = [operands[0]]
        for value in values:
            encoded = getattr(value, "original_bytes", None)
            if encoded is None:
                encoded = (
                    value
                    if isinstance(value, (bytes, bytearray))
                    else bytes(value, "latin1", "ignore")
                )
            result.extend(
                int.from_bytes(encoded[index : index + 2], "big")
                for index in range(0, len(encoded), 2)
            )
    return [cid for cid in result if cid != 0x21]


def nearest_chars(chars, x_position, minimum_top, maximum_top, tolerance=10):
    return sorted(
        (
            char
            for char in chars
            if abs(char["x0"] - x_position) < tolerance
            and minimum_top <= char["top"] < maximum_top
            and char["text"].strip()
        ),
        key=lambda char: char["top"],
    )


def extract_items(
    pdf_path: Path, decoder: PronunciationDecoder, maximum_pages: int | None = None
):
    reader = PdfReader(pdf_path)
    items = []
    with pdfplumber.open(pdf_path) as document:
        for page_index, page in enumerate(document.pages):
            if maximum_pages is not None and page_index >= maximum_pages:
                break
            mode = "sound" if page_index % 2 == 0 else "form"
            year = 100 + page_index // 4
            level = "elementary" if page_index % 4 < 2 else "junior"
            cids = raw_cids(reader, page_index)
            all_phonetic_chars = [
                char
                for char in page.chars
                if "PoIn" in char["fontname"] and char["text"].strip()
            ]
            phonetic_chars = [
                char
                for char in all_phonetic_chars
                if char["top"] >= 75 and char["x0"] < 950
            ]
            context_chars = [
                char
                for char in page.chars
                if "DFKaiShu" in char["fontname"]
                and math.isclose(char["size"], 24, abs_tol=0.1)
                and char["text"].strip()
                and char["x0"] < 950
            ]
            if len(cids) != len(phonetic_chars):
                raise RuntimeError(
                    f"Page {page_index + 1}: got {len(cids)} CIDs and "
                    f"{len(phonetic_chars)} phonetic chars"
                )

            phonetic_pairs = list(zip(cids, phonetic_chars))
            for source_order in range(100):
                row = source_order // 25
                row_start = 82.5 + 175.8 * row
                column = source_order % 25
                x_position = (68.6 if mode == "sound" else 66.8) + 34.45 * column
                row_pairs = [
                    pair
                    for pair in phonetic_pairs
                    if row_start - 8 <= pair[1]["top"] < row_start + 155
                    and round(
                        (
                            pair[1]["x0"]
                            - (68.6 if mode == "sound" else 66.8)
                        )
                        / 34.45
                    )
                    == column
                ]
                if not row_pairs:
                    raise RuntimeError(
                        f"Page {page_index + 1}, item {source_order + 1}: "
                        "missing phonetic glyph"
                    )
                if mode == "sound":
                    cid, phonetic_char = min(
                        row_pairs,
                        key=lambda pair: (
                            abs(pair[1]["x0"] - x_position),
                            abs(pair[1]["top"] - row_start),
                        ),
                    )
                    phrase_chars = nearest_chars(
                        context_chars,
                        x_position,
                        row_start + 28,
                        row_start + 155,
                    )
                    phrase = "".join(char["text"] for char in phrase_chars)
                    underline_candidates = [
                        rectangle
                        for rectangle in page.rects
                        if 0.7 <= rectangle["width"] <= 1.6
                        and 20 <= rectangle["height"] <= 27
                        and abs(rectangle["x0"] - x_position) < 4
                        and row_start + 28
                        <= rectangle["top"]
                        < row_start + 155
                    ]
                    if underline_candidates and phrase_chars:
                        underline = min(
                            underline_candidates,
                            key=lambda rectangle: abs(
                                rectangle["x0"] - x_position
                            ),
                        )
                        target_index = min(
                            range(len(phrase_chars)),
                            key=lambda index: abs(
                                phrase_chars[index]["top"]
                                - (underline["top"] - 4.8)
                            ),
                        )
                    else:
                        target_index = next(
                            (
                                index
                                for index, char in enumerate(phrase_chars)
                                if char["text"] == phonetic_char["text"]
                            ),
                            0,
                        )
                    target = (
                        phrase_chars[target_index]["text"]
                        if phrase_chars
                        else phonetic_char["text"]
                    )
                else:
                    row_pairs = sorted(row_pairs, key=lambda pair: pair[1]["top"])
                    cid, phonetic_char = row_pairs[0]
                    answer_candidates = nearest_chars(
                        context_chars,
                        x_position,
                        row_start - 4,
                        row_start + 28,
                    )
                    if not answer_candidates:
                        raise RuntimeError(
                            f"Page {page_index + 1}, item {source_order + 1}: "
                            "missing printed character answer"
                        )
                    target = answer_candidates[0]["text"]
                    phrase_tail = nearest_chars(
                        context_chars,
                        x_position,
                        row_start + 28,
                        row_start + 155,
                    )
                    phrase_parts = [
                        (char["top"], char["text"]) for char in phrase_tail
                    ]
                    phrase_parts.extend(
                        (pair_char["top"], target) for _, pair_char in row_pairs
                    )
                    phrase_parts.sort()
                    phrase = "".join(text for _, text in phrase_parts)
                    target_index = next(
                        index
                        for index, (top, text) in enumerate(phrase_parts)
                        if text == target
                        and math.isclose(top, phonetic_char["top"], abs_tol=1)
                    )

                decoded = decoder.decode(cid)
                source_number = row * 25 + (25 - source_order % 25)
                items.append(
                    {
                        "id": f"{year}-{level}-{mode}-{source_number}",
                        "year": year,
                        "level": level,
                        "mode": mode,
                        "sourcePage": page_index + 1,
                        "sourceNumber": source_number,
                        "phrase": phrase,
                        "target": target,
                        "targetIndex": target_index,
                        "bopomofo": decoded["reading"],
                        "cid": cid,
                        "baseGlyph": decoded["baseGlyph"],
                        "_decode": {
                            "symbols": decoded["symbols"],
                            "tone": decoded["tone"],
                        },
                    }
                )
    return items


def refine_symbol_labels(questions, decoder: PronunciationDecoder):
    """Use repeated glyph shapes to correct visually similar 注音 symbols."""

    from pypinyin import Style, pinyin

    shape_labels = defaultdict(Counter)
    for item in questions:
        converted = pinyin(
            item["phrase"],
            style=Style.BOPOMOFO,
            errors=lambda text: list(text),
        )
        if item["targetIndex"] >= len(converted):
            continue
        candidate = converted[item["targetIndex"]][0]
        candidate_symbols = [
            char for char in candidate if "\u3105" <= char <= "\u3129"
        ]
        masks = decoder.group_masks[item["cid"]]
        if len(candidate_symbols) != len(masks):
            continue
        for mask, symbol in zip(masks, candidate_symbols):
            digest = hashlib.sha1(mask.tobytes()).hexdigest()
            shape_labels[digest][symbol] += 1

    accepted_labels = {}
    for digest, counts in shape_labels.items():
        symbol, frequency = counts.most_common(1)[0]
        total = sum(counts.values())
        if total >= 2 and frequency / total >= 0.6:
            accepted_labels[digest] = symbol

    changed = 0
    for item in questions:
        old_reading = item["bopomofo"]
        fallback_symbols = [
            match["choice"] for match in item["_decode"]["symbols"]
        ]
        corrected_symbols = []
        for mask, fallback in zip(
            decoder.group_masks[item["cid"]], fallback_symbols
        ):
            digest = hashlib.sha1(mask.tobytes()).hexdigest()
            corrected_symbols.append(accepted_labels.get(digest, fallback))
        tone = old_reading[-1] if old_reading[-1:] in "ˊˇˋ˙" else ""
        item["bopomofo"] = "".join(corrected_symbols) + tone
        if item["bopomofo"] != old_reading:
            changed += 1
    return changed, len(accepted_labels)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("pdf", type=Path)
    parser.add_argument("--font", type=Path, required=True)
    parser.add_argument("--reference-font", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--max-pages", type=int)
    args = parser.parse_args()
    decoder = PronunciationDecoder(args.font, args.reference_font)
    questions = extract_items(args.pdf, decoder, args.max_pages)
    changed, learned_shapes = refine_symbol_labels(questions, decoder)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    args.output.write_text(
        json.dumps(questions, ensure_ascii=False, indent=2), encoding="utf-8"
    )
    reading_counts = Counter(item["bopomofo"] for item in questions)
    weak_symbols = [
        (item["id"], symbol)
        for item in questions
        for symbol in item["_decode"]["symbols"]
        if symbol["gap"] < 0.4
    ]
    print(f"Wrote {len(questions)} questions to {args.output}")
    print(f"Unique readings: {len(reading_counts)}")
    print(
        f"Refined {changed} readings using {learned_shapes} repeated glyph shapes"
    )
    print(f"Low-gap symbol matches: {len(weak_symbols)}")
    for item_id, match in weak_symbols[:30]:
        print(f"  {item_id}: {match}")


if __name__ == "__main__":
    main()
