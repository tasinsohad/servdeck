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

## 7. Decisions made while planning

1. **The designer is its own page, `/app/tables/qr` ("QR design")**, linked from the Tables header and from the print view. The print view stays at `/app/tables/print` (the existing "Print QR codes" link and the "QR codes" page), now with a layout switch. It prints with `window.print()` in that same page: no new tab, nothing else on paper (the staff layout's nav and header are already `print:hidden`). The off-screen portal of Print bill is not needed because the print view already is the page being printed.
2. **The whole card is one SVG** (text included), not HTML around an SVG code: preview, print and both downloads are then the same drawing. Text is wrapped by an average-glyph-width estimate (0.56 × font size) and a line that could still overflow is squeezed with `textLength`; the link is always one line.
3. **"Powered by Servdeck" stays on every template while it must** (also Minimal and Sticker, in small type); otherwise a Starter restaurant could drop it by choosing Minimal.
4. **Function patterns are always drawn as squares** (timing, alignment, format, version modules: `isReserved` in the matrix). Round dots on alignment patterns stopped decoding at some sizes during planning (57 of 288 combinations failed with jsQR); with square function patterns all 288 combinations of URL length × dots × eyes × logo × colours decode at 300–1200 px.
5. **Logo:** a centred square of `floor(0.34 × modules)` modules (same parity as the code), about 12 % of the code's area, always ≤ 20 %; error correction H only when a logo is drawn (M otherwise, as today). The logo comes from the restaurant logo (Settings → Logo); with no logo uploaded the switch is disabled.
6. **Background:** "white or a light colour" means relative luminance ≥ 0.6 ("Choose a white or light background"); dots and eyes must each be darker than the background with contrast ≥ 4:1 ("Phones may not read this code; choose a darker colour"). The whole card uses the code's background colour, so the code sits on the same colour as the card.
7. **Downloads** inline the logo as a 256 px PNG `data:` URI made on the server with sharp (an SVG drawn as an image, as the PNG export does, loads no outside files). Downloaded files are named `qr-<label>.png` / `.svg`.
8. **Part 3's counter (takeaway) QR** (`restaurants.takeaway_qr_code`, served on `/p/<code>`) uses the same design: its thumbnail, its card on the print view (first, before the tables, labelled "Takeaway") and its downloads.
