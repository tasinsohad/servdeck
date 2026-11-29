# QR code styles and card text (part 10; built after part 9)

Today every table gets the same card: logo, restaurant name, table label, a plain black QR code, "Scan to order" in
English and Bangla, the link, and "Powered by Servdeck". Restaurants want codes that match their brand and cards
with their own words.

## 1. The QR designer (Tables → QR codes, managers)
A form beside a live preview of one card; the choices apply to every table (and part 3's counter QR).
- **Code style:** dots (square, rounded, round dots, joined), corner eyes (square, rounded, round), colour of the dots
  and of the eyes, background (white or a light colour), optional restaurant logo in the middle.
- **Card template:**
  - *Classic:* today's card.
  - *Tent:* folds into a standing table tent, the same face on both sides.
  - *Sticker:* a round or square sticker.
  - *Minimal:* code and table label only.
  - *Banner:* a coloured band at the top with the headline.
- **Card text:** headline (default "Scan to order"), in English, Bangla or both; edit or remove it.
  - Up to two lines of the restaurant's own text, 80 characters each (e.g. "Wi-Fi: Cafe-Guest" or "Ask us about
    today's special").
  - Show or hide the restaurant name, the logo, the table label and the link.
- **Colours:** a few ready palettes plus custom colours.
- **Contrast check:** dark dots on a light background are required. A pair below 4:1 contrast is refused with
  "Phones may not read this code; choose a darker colour", so a code never prints unreadable.
- **Reset to Servdeck default.**

## 2. "Powered by Servdeck"
- Shown on Trial and Starter.
- Standard, Pro and Custom can remove it.
- An admin can allow it for any restaurant (part 8's plan settings; per-restaurant switch
  `qr_branding_removable`).
- Enforced on the server: the saved settings keep the line when removal is not allowed.

## 3. Printing and downloads
- **Print:** in the same page, like Print bill (no new tab). Layouts: A4 with 1, 2, 4 or 6 cards per page; stickers
  at 50, 70 or 90 mm.
- **Download:** one table's card as PNG (print quality) or SVG, from its row on Tables.

## 4. How it is built
- `qr_style` jsonb on `restaurants`, checked by a schema in `src/lib/qr/style.ts` (and a size check in the database),
  saved by managers only; staff column grants as usual.
- The code is drawn as SVG from the `qrcode` package's module matrix by a pure function
  `renderQr(url, style) → svg` that runs both on the server (print page) and in the browser (live preview). No new
  runtime dependency; nothing is added to guest pages.
- With a logo, the error correction level rises to H and the logo covers at most 20% of the code.
- Card text goes through the staff dictionaries for defaults (part 1); the restaurant's own lines are printed as
  typed.

## 5. Not in this part
Codes that point somewhere other than the table's menu, scan counts per table (part 9 covers guest visits), animated
or image-filled codes.

## 6. Testing
- Unit: every dot style, eye style, logo on/off and colour pair renders to an SVG that a QR decoder (`jsqr`, a
  dev-only dependency) reads back as the table's URL; the contrast rule; the schema refuses bad input; the branding
  rule per plan.
- Database (pgTAP): only managers save `qr_style`; removal of the branding line is refused unless allowed.
- Browser (Playwright): a manager picks the Banner template, rounded dots, a custom headline and one own line, and
  removes the link; the preview and the print view show them; on Starter the "Powered by Servdeck" switch is off and
  locked; downloading a PNG works.
