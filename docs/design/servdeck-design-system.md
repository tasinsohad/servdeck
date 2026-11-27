# Servdeck design system — Professional (Slate & Emerald)

Stitch project: "Servdeck" (private, in your Google Stitch account) · design system "Servdeck — Professional (Slate & Emerald)".
Screens exported to `docs/design/stitch/`; logo files in `docs/design/logo/`.

## Personality
Professional, quiet, trustworthy, operational: a serious point-of-sale tool, not a food-delivery promo.
Colour is used sparingly and only with meaning; food photography supplies the warmth.

## Colour tokens
| Token | Hex | Use |
|---|---|---|
| Ink | `#0F172A` | Brand, headings, nav, primary buttons, cart bar (hover `#1E293B`) |
| Emerald | `#047857` | Actions and success: Place order, Accept, Ready, Done, I'm on it |
| Slate | `#64748B` | Muted text, icons |
| Border | `#E2E8F0` | 1px card and input borders |
| Mist | `#F1F5F9` | Subtle surfaces, chips, image placeholders |
| Paper | `#F8FAFC` | Page background |
| Surface | `#FFFFFF` | Cards, sheets |
| Amber | `#B45309` on `#FFFBEB` | Warnings only: waiting too long, sold out, needs options, confirm new table |
| Red | `#B91C1C` on `#FEF2F2` | Danger: reject, escalated help calls, destructive actions |
| Blue | `#1D4ED8` on `#EFF6FF` | Preparing |

Order status chips (colour + icon + word, never colour alone): New = slate `#334155` on `#F1F5F9`; Preparing = blue;
Ready = emerald on `#ECFDF5`; Served = muted slate; Rejected = red. Help calls: red outline; escalated: solid red banner.

Kitchen board (dark): background `#0B1220`, cards `#111827`, borders `#1F2937`, text `#F8FAFC`, secondary `#94A3B8`;
status dots slate / `#3B82F6` / `#10B981`; ticket age slate < 10 min, amber > 10, red > 20.

## Typography
Inter for everything (600–700 headings, 400–500 body), tabular numbers for prices and timers.
Bangla: Noto Sans Bengali at the same sizes, line-height 1.6. Body 16px on phones, 14px in dense desktop tables. Taka as `৳ 250`.

## Shape, space, elevation
8px radius on cards, inputs and buttons; 6px on chips; full-round only on the floating Help button.
8px spacing grid. 1px borders instead of heavy shadows; one soft shadow for sheets and popovers.
Touch targets ≥ 48px (56px on the kitchen board).

## Icons and imagery
Lucide line icons, 1.75 stroke. Real food photos; Mist placeholder with the dish initial when a dish has none. No emoji as icons.

## Logo
Cloche (food dome) on a serving deck with a QR finder square in the dome; finder centre in Emerald.
- `logo/servdeck-lockup.svg` — mark + "servdeck" (Inter 700), Ink on light
- `logo/servdeck-lockup-reversed.svg` — white on Ink
- `logo/servdeck-mark.svg`, `logo/servdeck-mark-white.svg` — mark only
- `logo/servdeck-app-icon.svg` — white mark on an Ink rounded square (PWA / favicon source)
Clear space: the knob height on every side. Minimum: 16px mark, 24px-high lockup. No gradients, shadows or bevels.

## Screen patterns
- **Customer (phone):** white sticky header (logo, restaurant, Table pill, EN | বাংলা toggle); underline category tabs; dish rows with photo right and outline "+ Add"; sticky Ink cart bar; floating white Help button with Ink border.
- **My table (phone):** help-call status card; countdown ring in Emerald; step bar Placed → Preparing → Ready → Served; running bill.
- **Kitchen (tablet, dark):** New / Preparing / Ready columns, large tickets, Emerald Accept/Ready, ETA stepper.
- **Waiter (phone):** Calls first (escalated on top), Ready to serve, then Tables; On shift switch in the header.
- **Manager (desktop):** Ink sidebar, KPI cards, live calls, kitchen now, staff on the floor with push status, tabs closed today.
