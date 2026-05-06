# Plan image import (OCR extraction)

The **From plan image** flow on the Nesting page lets you upload a photo or scan of a 2D plan and, when OCR is configured, extracts part dimensions into the review table.

## How it works

1. You upload an image (JPEG, PNG, WebP, or GIF) of a plan.
2. If the **analyze-plan-image** Edge Function is deployed and **GOOGLE_VISION_API_KEY** is set, the image is sent to Google Cloud Vision API (DOCUMENT_TEXT_DETECTION). The returned text is parsed for dimension patterns.
3. Extracted parts appear in the table for review and edit; you can also add rows manually.
4. **Add to layout** imports the table rows as parts (same as CSV import).

If OCR is not configured or fails, the dialog shows a message and you add parts manually from your plan.

## Expected plan format (for best extraction)

The parser looks for dimension patterns in the OCR text. Best results when the plan has clear labels like:

- **600 x 400** or **600×400**
- **600 x 400 mm** or **1200 mm x 600 mm**
- **24" x 48"** or **24 in x 48 in**
- **100 x 200 cm** (converted to mm)
- Optional label: **Worktop A: 600 x 400 mm**, **Part 1 - 1200 x 600**
- Optional quantity: **600 x 400 x2** or **600 x 400 qty 2**

Supported units: **mm** (default), **cm**, **in** or **"**.

## Scale (for hand-drawn or gridded plans)

If your plan uses a scale (e.g. 1 square = 100 mm), enter it in the **Scale** field before clicking **Extract parts from image**:

- **Scale (optional):** e.g. `100` means “1 unit on the plan = 100 mm”.

Parsed numbers without a unit (e.g. `6 x 4`) are then multiplied by this value to get mm (e.g. 600 x 400 mm).

## Sample images for testing

To test extraction:

1. Use a clear photo or scan of a plan that includes dimension labels in one of the formats above.
2. You can create a simple test image: draw or print a plan with lines like “Worktop A: 600 x 400 mm” and “Shelf: 24 x 48 in”, then upload it.
3. Place sample plan images in `docs/sample-plans/` (e.g. `printed-plan.png`, `hand-drawn-plan.jpg`) for local testing. Do not commit large binaries if not needed; a short description in this doc is enough.

## Edge Function secrets

| Secret | Required | Description |
|--------|----------|-------------|
| **GOOGLE_VISION_API_KEY** | Optional | Google Cloud API key with Vision API enabled. If unset, extraction is skipped and the user adds parts manually. |

See [supabase/DEPLOY-FUNCTIONS.md](../supabase/DEPLOY-FUNCTIONS.md) for how to add secrets and deploy the function.
