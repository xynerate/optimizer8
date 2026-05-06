#!/usr/bin/env python3
r"""Detect rectangles in a drawing image and export their dimensions to CSV.

This script is intended as a lightweight prototype for image-based part import:
1. Detect likely rectangles with OpenCV.
2. Run OCR near each rectangle with Tesseract.
3. Prefer parsed dimension labels over raw pixel sizes when available.
4. Export a CSV that can be reviewed before any app import step.

Example:
    python scripts/import_parts_from_image.py plan.png --output parts-from-image.csv

Tesseract must be installed separately. On Windows, a common path is:
    C:\Program Files\Tesseract-OCR\tesseract.exe
"""

from __future__ import annotations

import argparse
import csv
import re
from dataclasses import dataclass
from pathlib import Path
from typing import Iterable

import cv2
import numpy as np
import pytesseract


PAIR_DIMENSION_PATTERN = re.compile(
    r"(?P<first>\d{1,5}(?:[.,]\d+)?)\s*(?P<unit1>mm|cm|m|in|[\"'])?\s*[xX]\s*"
    r"(?P<second>\d{1,5}(?:[.,]\d+)?)\s*(?P<unit2>mm|cm|m|in|[\"'])?",
    re.IGNORECASE,
)

SINGLE_DIMENSION_PATTERN = re.compile(
    r"(?P<value>\d{1,5}(?:[.,]\d+)?)\s*(?P<unit>mm|cm|m|in|[\"'])",
    re.IGNORECASE,
)

OCR_CONFIGS = (
    r'--oem 3 --psm 7 -c tessedit_char_whitelist=0123456789xXmMcCiInN."\' ',
    r'--oem 3 --psm 6 -c tessedit_char_whitelist=0123456789xXmMcCiInN."\' ',
    r'--oem 3 --psm 11 -c tessedit_char_whitelist=0123456789xXmMcCiInN."\' ',
    r'--oem 3 --psm 12 -c tessedit_char_whitelist=0123456789xXmMcCiInN."\' ',
)


@dataclass
class Rectangle:
    """A detected rectangle candidate."""

    rectangle_id: int
    x: int
    y: int
    width: int
    height: int
    area: float
    contour: np.ndarray


@dataclass
class ParsedLabel:
    """A parsed OCR label that can override pixel dimensions."""

    width_value: float
    height_value: float
    unit: str
    raw_text: str
    normalized_label: str
    source_region: str
    score: int


@dataclass
class OcrMeasurementToken:
    """A single OCR measurement token with spatial coordinates."""

    value_mm: float
    raw_text: str
    confidence: float
    x: float
    y: float
    width: float
    height: float


@dataclass
class RegionMeasurementCandidate:
    """A parsed measurement candidate from a specific OCR region."""

    value_mm: float
    region_name: str
    text: str
    score: int


@dataclass
class RectangleRecord:
    """A CSV-ready record."""

    rectangle_id: int
    pixel_width: int
    pixel_height: int
    parsed_dimension_label: str
    normalized_width: float
    normalized_height: float
    x: int
    y: int
    width: int
    height: int


def detect_rectangles(image_path: str | Path) -> list[Rectangle]:
    """Load an image and return likely rectangles detected from its contours."""

    image = cv2.imread(str(image_path))
    if image is None:
        raise FileNotFoundError(f"Could not read image: {image_path}")

    grayscale = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    blurred = cv2.GaussianBlur(grayscale, (5, 5), 0)

    # Adaptive thresholding is more forgiving with uneven lighting and pencil lines.
    threshold = cv2.adaptiveThreshold(
        blurred,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY_INV,
        31,
        9,
    )

    kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (3, 3))
    threshold = cv2.morphologyEx(threshold, cv2.MORPH_CLOSE, kernel, iterations=2)
    edges = cv2.Canny(blurred, 50, 150)
    contour_mask = cv2.bitwise_or(threshold, edges)

    contours, _ = cv2.findContours(contour_mask, cv2.RETR_LIST, cv2.CHAIN_APPROX_SIMPLE)
    image_area = image.shape[0] * image.shape[1]
    min_area = max(500.0, image_area * 0.0005)

    candidates: list[Rectangle] = []
    for contour in contours:
        area = cv2.contourArea(contour)
        if area < min_area:
            continue

        perimeter = cv2.arcLength(contour, True)
        approx = cv2.approxPolyDP(contour, 0.03 * perimeter, True)
        if len(approx) != 4 or not cv2.isContourConvex(approx):
            continue

        x, y, width, height = cv2.boundingRect(approx)
        if width < 20 or height < 20:
            continue

        bounding_area = float(width * height)
        extent = area / bounding_area if bounding_area else 0.0
        if extent < 0.45:
            continue

        if not has_rightish_angles(approx):
            continue

        candidates.append(
            Rectangle(
                rectangle_id=0,
                x=x,
                y=y,
                width=width,
                height=height,
                area=area,
                contour=approx,
            )
        )

    deduped = deduplicate_rectangles(candidates)
    for index, rectangle in enumerate(deduped, start=1):
        rectangle.rectangle_id = index

    return deduped


def extract_labels(image: np.ndarray, rectangles: list[Rectangle]) -> list[RectangleRecord]:
    """Run OCR around each rectangle and return CSV-ready rows."""

    global_tokens = extract_global_measurement_tokens(image)
    records: list[RectangleRecord] = []
    for rectangle in rectangles:
        parsed_label = find_best_label_for_rectangle(image, rectangle, global_tokens)

        if parsed_label is not None:
            resolved_width = parsed_label.width_value
            resolved_height = parsed_label.height_value
            parsed_dimension_label = parsed_label.normalized_label
        else:
            resolved_width = float(rectangle.width)
            resolved_height = float(rectangle.height)
            parsed_dimension_label = ""

        scale = max(resolved_width, resolved_height, 1.0)
        records.append(
            RectangleRecord(
                rectangle_id=rectangle.rectangle_id,
                pixel_width=rectangle.width,
                pixel_height=rectangle.height,
                parsed_dimension_label=parsed_dimension_label,
                normalized_width=round(resolved_width / scale, 4),
                normalized_height=round(resolved_height / scale, 4),
                x=rectangle.x,
                y=rectangle.y,
                width=rectangle.width,
                height=rectangle.height,
            )
        )

    return records


def export_to_csv(data: list[RectangleRecord], output_path: str | Path) -> None:
    """Write the requested rectangle summary columns to CSV."""

    output_file = Path(output_path)
    output_file.parent.mkdir(parents=True, exist_ok=True)

    with output_file.open("w", newline="", encoding="utf-8") as handle:
        writer = csv.DictWriter(
            handle,
            fieldnames=[
                "Rectangle ID",
                "Pixel Width",
                "Pixel Height",
                "Parsed Dimension Label",
                "Normalized Width",
                "Normalized Height",
            ],
        )
        writer.writeheader()
        for row in data:
            writer.writerow(
                {
                    "Rectangle ID": row.rectangle_id,
                    "Pixel Width": row.pixel_width,
                    "Pixel Height": row.pixel_height,
                    "Parsed Dimension Label": row.parsed_dimension_label,
                    "Normalized Width": row.normalized_width,
                    "Normalized Height": row.normalized_height,
                }
            )


def has_rightish_angles(polygon: np.ndarray, max_cosine: float = 0.35) -> bool:
    """Accept slightly imperfect right angles so hand-drawn rectangles still pass."""

    points = polygon.reshape(4, 2).astype(np.float32)
    largest_cosine = 0.0

    for index in range(4):
        previous_point = points[index]
        current_point = points[(index + 1) % 4]
        next_point = points[(index + 2) % 4]
        vector_a = previous_point - current_point
        vector_b = next_point - current_point
        denominator = np.linalg.norm(vector_a) * np.linalg.norm(vector_b)
        if denominator == 0:
            return False
        cosine = abs(float(np.dot(vector_a, vector_b) / denominator))
        largest_cosine = max(largest_cosine, cosine)

    return largest_cosine <= max_cosine


def deduplicate_rectangles(rectangles: Iterable[Rectangle]) -> list[Rectangle]:
    """Suppress overlapping contour detections of the same rectangle."""

    ordered = sorted(rectangles, key=lambda item: item.area, reverse=True)
    selected: list[Rectangle] = []

    for candidate in ordered:
        overlaps_existing = any(intersection_over_union(candidate, current) > 0.7 for current in selected)
        if not overlaps_existing:
            selected.append(candidate)

    return sorted(selected, key=lambda item: (item.y, item.x))


def intersection_over_union(first: Rectangle, second: Rectangle) -> float:
    """Compute axis-aligned IoU for duplicate suppression."""

    x1 = max(first.x, second.x)
    y1 = max(first.y, second.y)
    x2 = min(first.x + first.width, second.x + second.width)
    y2 = min(first.y + first.height, second.y + second.height)

    intersection_width = max(0, x2 - x1)
    intersection_height = max(0, y2 - y1)
    intersection_area = intersection_width * intersection_height

    first_area = first.width * first.height
    second_area = second.width * second.height
    union_area = first_area + second_area - intersection_area
    if union_area <= 0:
        return 0.0

    return intersection_area / union_area


def find_best_label_for_rectangle(
    image: np.ndarray,
    rectangle: Rectangle,
    global_tokens: list[OcrMeasurementToken] | None = None,
) -> ParsedLabel | None:
    """OCR text around a rectangle and pick the most useful dimension label."""

    local_match = find_local_label_for_rectangle(image, rectangle)
    if local_match is not None:
        return local_match

    best_match: ParsedLabel | None = None
    for region_name, region_image in extract_search_regions(image, rectangle):
        for text in run_ocr_candidates(region_image, region_name):
            parsed = parse_dimension_label(text, rectangle, region_name)
            if parsed is None:
                continue
            if best_match is None or parsed.score > best_match.score:
                best_match = parsed

    spatial_match = find_spatial_label_for_rectangle(rectangle, global_tokens or [])
    if spatial_match is not None and (best_match is None or spatial_match.score > best_match.score):
        return spatial_match

    return best_match


def find_local_label_for_rectangle(image: np.ndarray, rectangle: Rectangle) -> ParsedLabel | None:
    """Prefer OCR directly around the rectangle before global heuristics."""

    pair_match: ParsedLabel | None = None
    horizontal_candidates: list[RegionMeasurementCandidate] = []
    vertical_candidates: list[RegionMeasurementCandidate] = []

    for region_name, region_image in extract_search_regions(image, rectangle):
        for text in run_ocr_candidates(region_image, region_name):
            parsed_pair = parse_dimension_label(text, rectangle, region_name)
            if parsed_pair is not None and "x" in parsed_pair.raw_text.lower():
                parsed_pair.score += 40 if region_name == "inside" else 20
                if pair_match is None or parsed_pair.score > pair_match.score:
                    pair_match = parsed_pair

            value_mm = parse_single_dimension_value(text)
            if value_mm is None:
                continue

            base_score = score_single_measurement_text(text)
            candidate = RegionMeasurementCandidate(
                value_mm=round(value_mm, 2),
                region_name=region_name,
                text=text,
                score=base_score,
            )
            if region_name in {"top", "bottom"}:
                horizontal_candidates.append(candidate)
            if region_name in {"left", "right"}:
                vertical_candidates.append(candidate)

    paired_match = pair_local_measurements(rectangle, horizontal_candidates, vertical_candidates)
    if pair_match is not None and paired_match is not None:
        return pair_match if pair_match.score >= paired_match.score else paired_match
    if pair_match is not None:
        return pair_match
    if paired_match is not None:
        return paired_match
    return None


def score_single_measurement_text(text: str) -> int:
    """Assign a rough OCR quality score to a single measurement string."""

    cleaned = normalize_ocr_text(text)
    score = 10
    if "mm" in cleaned.lower() or "cm" in cleaned.lower() or "in" in cleaned.lower():
        score += 12
    if cleaned[:1].isdigit():
        score += 6
    if cleaned[-1:].isalpha():
        score += 3
    if len(cleaned) <= 12:
        score += 4
    return score


def pair_local_measurements(
    rectangle: Rectangle,
    horizontal_candidates: list[RegionMeasurementCandidate],
    vertical_candidates: list[RegionMeasurementCandidate],
) -> ParsedLabel | None:
    """Pair local horizontal and vertical OCR measurements around a rectangle."""

    if not horizontal_candidates or not vertical_candidates:
        return None

    expected_ratio = rectangle.width / max(rectangle.height, 1)
    best_pair: tuple[float, RegionMeasurementCandidate, RegionMeasurementCandidate] | None = None

    for horizontal in horizontal_candidates:
        for vertical in vertical_candidates:
            candidate_ratio = horizontal.value_mm / max(vertical.value_mm, 1e-6)
            ratio_penalty = abs(float(np.log(max(candidate_ratio, 1e-6) / max(expected_ratio, 1e-6)))) * 30
            region_bonus = 4 if horizontal.region_name != vertical.region_name else 0
            score = horizontal.score + vertical.score + region_bonus - ratio_penalty
            if best_pair is None or score > best_pair[0]:
                best_pair = (score, horizontal, vertical)

    if best_pair is None:
        return None

    horizontal = best_pair[1]
    vertical = best_pair[2]
    width_value = round(horizontal.value_mm, 2)
    height_value = round(vertical.value_mm, 2)
    return ParsedLabel(
        width_value=width_value,
        height_value=height_value,
        unit="mm",
        raw_text=f"{horizontal.text} | {vertical.text}",
        normalized_label=f"{width_value}x{height_value} mm",
        source_region=f"{horizontal.region_name}+{vertical.region_name}",
        score=int(best_pair[0]),
    )


def extract_global_measurement_tokens(image: np.ndarray) -> list[OcrMeasurementToken]:
    """OCR the whole image and keep dimension-like tokens with positions."""

    grayscale = cv2.cvtColor(image, cv2.COLOR_BGR2GRAY)
    upscaled = cv2.resize(grayscale, None, fx=2, fy=2, interpolation=cv2.INTER_CUBIC)
    variants = [("gray-1x", grayscale, 1.0), ("gray-2x", upscaled, 2.0)]
    tokens: list[OcrMeasurementToken] = []

    for _variant_name, variant, scale in variants:
        for psm in (11, 12):
            data = pytesseract.image_to_data(
                variant,
                config=f"--oem 3 --psm {psm}",
                output_type=pytesseract.Output.DICT,
            )
            count = len(data.get("text", []))
            for index in range(count):
                raw_text = normalize_ocr_text(str(data["text"][index]))
                if not raw_text:
                    continue

                parsed_value = parse_single_dimension_value(raw_text)
                if parsed_value is None:
                    continue

                confidence_raw = str(data["conf"][index]).strip()
                confidence = float(confidence_raw) if confidence_raw and confidence_raw != "-1" else -1.0
                if confidence < 20:
                    continue

                x = float(data["left"][index]) / scale
                y = float(data["top"][index]) / scale
                width = float(data["width"][index]) / scale
                height = float(data["height"][index]) / scale

                tokens.append(
                    OcrMeasurementToken(
                        value_mm=parsed_value,
                        raw_text=raw_text,
                        confidence=confidence,
                        x=x,
                        y=y,
                        width=width,
                        height=height,
                    )
                )

    return deduplicate_measurement_tokens(tokens)


def deduplicate_measurement_tokens(tokens: list[OcrMeasurementToken]) -> list[OcrMeasurementToken]:
    """Merge repeated OCR detections of the same nearby dimension token."""

    ordered = sorted(tokens, key=lambda item: item.confidence, reverse=True)
    selected: list[OcrMeasurementToken] = []

    for candidate in ordered:
        duplicate = False
        for existing in selected:
            if abs(existing.value_mm - candidate.value_mm) > 1.0:
                continue
            center_dx = abs((existing.x + existing.width / 2) - (candidate.x + candidate.width / 2))
            center_dy = abs((existing.y + existing.height / 2) - (candidate.y + candidate.height / 2))
            if center_dx <= 18 and center_dy <= 18:
                duplicate = True
                break
        if not duplicate:
            selected.append(candidate)

    return selected


def parse_single_dimension_value(text: str) -> float | None:
    """Parse a single measurement token into millimeters."""

    match = SINGLE_DIMENSION_PATTERN.search(text)
    if not match:
        return None

    value = convert_to_mm(match.group("value"), match.group("unit"))
    if value <= 0:
        return None
    return value


def find_spatial_label_for_rectangle(
    rectangle: Rectangle,
    tokens: list[OcrMeasurementToken],
) -> ParsedLabel | None:
    """Pair top/bottom and left/right measurement tokens around one rectangle."""

    margin_x = max(28.0, min(90.0, rectangle.width * 0.45))
    margin_y = max(28.0, min(90.0, rectangle.height * 0.6))
    horizontal_candidates: list[tuple[float, OcrMeasurementToken]] = []
    vertical_candidates: list[tuple[float, OcrMeasurementToken]] = []

    for token in tokens:
        token_center_x = token.x + (token.width / 2)
        token_center_y = token.y + (token.height / 2)
        overlap_x = max(
            0.0,
            min(rectangle.x + rectangle.width, token.x + token.width) - max(rectangle.x, token.x),
        )
        overlap_y = max(
            0.0,
            min(rectangle.y + rectangle.height, token.y + token.height) - max(rectangle.y, token.y),
        )
        distance_to_horizontal_edges = min(
            abs(token_center_y - rectangle.y),
            abs(token_center_y - (rectangle.y + rectangle.height)),
        )
        distance_to_vertical_edges = min(
            abs(token_center_x - rectangle.x),
            abs(token_center_x - (rectangle.x + rectangle.width)),
        )

        if overlap_x >= max(12.0, token.width * 0.35) and distance_to_horizontal_edges <= margin_y:
            score = token.confidence - (distance_to_horizontal_edges * 0.8)
            horizontal_candidates.append((score, token))

        if overlap_y >= max(10.0, token.height * 0.35) and distance_to_vertical_edges <= margin_x:
            score = token.confidence - (distance_to_vertical_edges * 0.8)
            vertical_candidates.append((score, token))

    horizontal_candidates.sort(key=lambda item: item[0], reverse=True)
    vertical_candidates.sort(key=lambda item: item[0], reverse=True)

    best_horizontal = horizontal_candidates[0][1] if horizontal_candidates else None
    best_vertical = vertical_candidates[0][1] if vertical_candidates else None

    best_pair: tuple[float, OcrMeasurementToken, OcrMeasurementToken] | None = None
    expected_ratio = rectangle.width / max(rectangle.height, 1)
    for horizontal_score, horizontal_token in horizontal_candidates:
        for vertical_score, vertical_token in vertical_candidates:
            candidate_ratio = horizontal_token.value_mm / max(vertical_token.value_mm, 1e-6)
            ratio_penalty = abs(float(np.log(max(candidate_ratio, 1e-6) / max(expected_ratio, 1e-6)))) * 30
            pair_score = horizontal_score + vertical_score - ratio_penalty
            if best_pair is None or pair_score > best_pair[0]:
                best_pair = (pair_score, horizontal_token, vertical_token)

    if best_pair is not None:
        best_horizontal = best_pair[1]
        best_vertical = best_pair[2]
        width_value = round(best_horizontal.value_mm, 2)
        height_value = round(best_vertical.value_mm, 2)
        return ParsedLabel(
            width_value=width_value,
            height_value=height_value,
            unit="mm",
            raw_text=f"{best_horizontal.raw_text} | {best_vertical.raw_text}",
            normalized_label=f"{width_value}x{height_value} mm",
            source_region="spatial-global-ocr",
            score=int(best_pair[0]),
        )

    best_single: OcrMeasurementToken | None = None
    if best_horizontal is not None:
        best_single = best_horizontal
    elif best_vertical is not None:
        best_single = best_vertical

    if best_single is None:
        return None

    value = round(best_single.value_mm, 2)
    if rectangle.width >= rectangle.height:
        width_value = value
        height_value = round(value * (rectangle.height / max(rectangle.width, 1)), 2)
    else:
        height_value = value
        width_value = round(value * (rectangle.width / max(rectangle.height, 1)), 2)

    return ParsedLabel(
        width_value=width_value,
        height_value=height_value,
        unit="mm",
        raw_text=best_single.raw_text,
        normalized_label=f"{width_value}x{height_value} mm",
        source_region="spatial-global-ocr-single",
        score=int(best_single.confidence),
    )


def extract_search_regions(image: np.ndarray, rectangle: Rectangle) -> list[tuple[str, np.ndarray]]:
    """Create OCR windows around each rectangle edge plus the interior."""

    image_height, image_width = image.shape[:2]
    pad_x = max(18, rectangle.width // 4)
    pad_y = max(18, rectangle.height // 4)
    band_height = max(30, rectangle.height // 3)
    band_width = max(30, rectangle.width // 3)

    regions = [
        ("top", clip_region(image, rectangle.x - pad_x, rectangle.y - band_height - pad_y, rectangle.width + (2 * pad_x), band_height + pad_y)),
        ("bottom", clip_region(image, rectangle.x - pad_x, rectangle.y + rectangle.height - max(4, pad_y // 2), rectangle.width + (2 * pad_x), band_height + pad_y)),
        ("right", clip_region(image, rectangle.x + rectangle.width - max(4, pad_x // 2), rectangle.y - pad_y, band_width + pad_x, rectangle.height + (2 * pad_y))),
        ("left", clip_region(image, rectangle.x - band_width - pad_x, rectangle.y - pad_y, band_width + pad_x, rectangle.height + (2 * pad_y))),
        ("inside", clip_region(image, rectangle.x + 2, rectangle.y + 2, max(1, rectangle.width - 4), max(1, rectangle.height - 4))),
    ]

    valid_regions: list[tuple[str, np.ndarray]] = []
    for region_name, region in regions:
        if region is None:
            continue
        if region.shape[0] < 10 or region.shape[1] < 10:
            continue
        valid_regions.append((region_name, region))

    if not valid_regions and image_height > 0 and image_width > 0:
        fallback = clip_region(image, rectangle.x, rectangle.y, rectangle.width, rectangle.height)
        if fallback is not None:
            valid_regions.append(("inside", fallback))

    return valid_regions


def clip_region(image: np.ndarray, x: int, y: int, width: int, height: int) -> np.ndarray | None:
    """Safely clip a sub-region to the image bounds."""

    image_height, image_width = image.shape[:2]
    left = max(0, x)
    top = max(0, y)
    right = min(image_width, x + width)
    bottom = min(image_height, y + height)
    if right <= left or bottom <= top:
        return None
    return image[top:bottom, left:right]


def run_ocr_candidates(region_image: np.ndarray, region_name: str = "") -> list[str]:
    """Run OCR on a few lightweight preprocessing variants of the same region."""

    texts: list[str] = []
    seen: set[str] = set()
    variants = prepare_region_for_ocr(region_image)
    if region_name in {"left", "right"}:
        variants.extend(prepare_rotated_region_variants(region_image))

    for variant in variants:
        for config in OCR_CONFIGS:
            text = pytesseract.image_to_string(variant, config=config).strip()
            cleaned = normalize_ocr_text(text)
            if not cleaned or cleaned in seen:
                continue
            seen.add(cleaned)
            texts.append(cleaned)
    return texts


def prepare_region_for_ocr(region_image: np.ndarray) -> list[np.ndarray]:
    """Return a few small OCR-friendly variants without expensive processing."""

    grayscale = cv2.cvtColor(region_image, cv2.COLOR_BGR2GRAY)
    scale = 2 if min(grayscale.shape[:2]) < 100 else 1
    if scale > 1:
        grayscale = cv2.resize(
            grayscale,
            None,
            fx=scale,
            fy=scale,
            interpolation=cv2.INTER_CUBIC,
        )

    blurred = cv2.GaussianBlur(grayscale, (3, 3), 0)
    adaptive = cv2.adaptiveThreshold(
        blurred,
        255,
        cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
        cv2.THRESH_BINARY,
        31,
        11,
    )
    otsu_threshold, otsu = cv2.threshold(
        blurred,
        0,
        255,
        cv2.THRESH_BINARY + cv2.THRESH_OTSU,
    )
    del otsu_threshold

    return [
        grayscale,
        adaptive,
        cv2.bitwise_not(adaptive),
        otsu,
    ]


def prepare_rotated_region_variants(region_image: np.ndarray) -> list[np.ndarray]:
    """Rotate vertical label regions so Tesseract can read them horizontally."""

    variants: list[np.ndarray] = []
    rotated_images = [
        cv2.rotate(region_image, cv2.ROTATE_90_CLOCKWISE),
        cv2.rotate(region_image, cv2.ROTATE_90_COUNTERCLOCKWISE),
    ]
    for rotated in rotated_images:
        variants.extend(prepare_region_for_ocr(rotated))
    return variants


def normalize_ocr_text(text: str) -> str:
    """Normalize common OCR substitutions before regex parsing."""

    return (
        text.replace("\u2014", "-")
        .replace("\u2013", "-")
        .replace("\u00d7", "x")
        .replace("X", "x")
        .replace("*", "x")
        .replace("|", "1")
        .replace("O", "0")
        .replace("o", "0")
        .replace("\n", " ")
        .replace("\r", " ")
        .strip()
    )


def parse_dimension_label(text: str, rectangle: Rectangle, source_region: str) -> ParsedLabel | None:
    """Parse OCR text into dimensions, falling back to rectangle aspect ratio when needed."""

    pair_match = PAIR_DIMENSION_PATTERN.search(text)
    if pair_match:
        unit = pair_match.group("unit1") or pair_match.group("unit2") or "mm"
        width_value = convert_to_mm(pair_match.group("first"), unit)
        height_value = convert_to_mm(pair_match.group("second"), pair_match.group("unit2") or unit)
        if width_value > 0 and height_value > 0:
            return ParsedLabel(
                width_value=width_value,
                height_value=height_value,
                unit="mm",
                raw_text=text,
                normalized_label=f"{round(width_value, 2)}x{round(height_value, 2)} mm",
                source_region=source_region,
                score=30 + (5 if "mm" in text.lower() or "cm" in text.lower() or "in" in text.lower() else 0),
            )

    single_match = SINGLE_DIMENSION_PATTERN.search(text)
    if single_match:
        unit = single_match.group("unit")
        value = convert_to_mm(single_match.group("value"), unit)
        if value > 0:
            if rectangle.width >= rectangle.height:
                width_value = value
                height_value = value * (rectangle.height / max(rectangle.width, 1))
            else:
                height_value = value
                width_value = value * (rectangle.width / max(rectangle.height, 1))
            return ParsedLabel(
                width_value=width_value,
                height_value=height_value,
                unit="mm",
                raw_text=text,
                normalized_label=f"{round(width_value, 2)}x{round(height_value, 2)} mm",
                source_region=source_region,
                score=15,
            )

    return None


def convert_to_mm(raw_value: str, unit: str | None) -> float:
    """Convert a numeric value to millimeters."""

    value = float(raw_value.replace(",", "."))
    normalized_unit = (unit or "mm").lower()
    if normalized_unit == "mm":
        return value
    if normalized_unit == "cm":
        return value * 10.0
    if normalized_unit == "m":
        return value * 1000.0
    if normalized_unit in {"in", '"', "'"}:
        return value * 25.4
    return value


def annotate_debug_image(image: np.ndarray, records: list[RectangleRecord], output_path: str | Path) -> None:
    """Draw detected rectangles and labels for quick visual validation."""

    debug_image = image.copy()
    for record in records:
        top_left = (record.x, record.y)
        bottom_right = (record.x + record.width, record.y + record.height)
        cv2.rectangle(debug_image, top_left, bottom_right, (40, 180, 40), 2)

        label = f"#{record.rectangle_id}"
        if record.parsed_dimension_label:
            label = f"{label} {record.parsed_dimension_label}"

        label_origin = (record.x, max(20, record.y - 8))
        cv2.putText(
            debug_image,
            label,
            label_origin,
            cv2.FONT_HERSHEY_SIMPLEX,
            0.5,
            (25, 25, 220),
            2,
            cv2.LINE_AA,
        )

    output_file = Path(output_path)
    output_file.parent.mkdir(parents=True, exist_ok=True)
    cv2.imwrite(str(output_file), debug_image)


def parse_args() -> argparse.Namespace:
    """Define a small CLI for the prototype importer."""

    parser = argparse.ArgumentParser(description="Detect rectangles in an image and export dimension data to CSV.")
    parser.add_argument("image", help="Path to the input image.")
    parser.add_argument(
        "--output",
        default="parts-from-image.csv",
        help="Path to the CSV file to write.",
    )
    parser.add_argument(
        "--debug-image",
        help="Optional path for an annotated preview image.",
    )
    parser.add_argument(
        "--tesseract-cmd",
        help="Optional full path to the Tesseract executable.",
    )
    return parser.parse_args()


def main() -> None:
    """Run the detection and export pipeline."""

    args = parse_args()
    if args.tesseract_cmd:
        pytesseract.pytesseract.tesseract_cmd = args.tesseract_cmd

    image_path = Path(args.image)
    image = cv2.imread(str(image_path))
    if image is None:
        raise FileNotFoundError(f"Could not read image: {image_path}")

    rectangles = detect_rectangles(image_path)
    try:
        records = extract_labels(image, rectangles)
    except pytesseract.TesseractNotFoundError as error:
        raise SystemExit(
            "Tesseract OCR was not found. Install Tesseract or pass --tesseract-cmd "
            "with the full executable path."
        ) from error

    export_to_csv(records, args.output)

    if args.debug_image:
        annotate_debug_image(image, records, args.debug_image)

    print(f"Detected {len(records)} rectangle(s).")
    print(f"CSV written to: {Path(args.output).resolve()}")
    if args.debug_image:
        print(f"Debug image written to: {Path(args.debug_image).resolve()}")


if __name__ == "__main__":
    main()
