# Sales reports (Bangladesh launch, part 6 of 7)

The overview shows today's takings and a 30-day sign-up chart. Owners need sales by day and month, best-selling
dishes, payment totals by method, a bills list for VAT, and files they can keep or send. Built on the bills and
payments of parts 2 and 5, the order lines, takeaway (part 3) and ringing (part 4).

## 1. The Reports page (managers only)
- **Period:** Today, Yesterday, This week, This month, Last month, or a custom range up to 366 days. Days are
  Asia/Dhaka days.
- **Summary:** sales before discount, discounts, service charge, VAT, total taken; number of bills and average bill;
  table vs takeaway (count and total); tables closed without payment (count, and the amount they had ordered).
- **Payments:** totals by method (cash, card machine, bKash, Nagad, Rocket, Upay, Bangla QR), with online gateway and
  manual shown separately.
- **Over time:** a day-by-day table and bar chart (periods longer than a day); sales by hour of the day.
- **Dishes:** best sellers by quantity and by money (with the sizes and extras chosen), grouped by category; the
  dishes that sold least (including dishes that sold none).
- **Staff:** bills closed and orders taken per person; discounts given (who, how much, reason); average time to
  receive help calls.
- **Bills list:** every paid bill: number, date and time, table or parcel, subtotal, discount, service charge, VAT,
  total, payment methods. Paged on screen; complete in the Excel file.
- Text in the manager's language (part 1); numbers with English digits and ৳.

## 2. Downloads
- **Excel (.xlsx):** sheets Summary, Daily, Hours, Dishes, Payments, Staff, Bills; numbers stored as numbers with ৳
  formatting; the period and restaurant name at the top of each sheet. File name
  `servdeck-<restaurant-slug>-<from>-<to>.xlsx`.
- **PDF:** a one-page summary of the period (summary, payments, top 10 dishes, daily totals) to print or share; a
  Bangla font is embedded so Bangla dish names render.
- Generated on the server for the signed-in manager only; nothing is stored.

## 3. How it is built
- Totals come from database functions (`report_summary`, `report_daily`, `report_hours`, `report_dishes`,
  `report_payments`, `report_staff`, `report_bills`) over `bills`, `bill_payments`, `online_payments`, orders and
  `order_items` snapshots, filtered by restaurant and the Dhaka-time period. Managers only (`acting_staff_id` with the
  manager role), suspension-aware. Indexes on `bills (restaurant_id, paid_at)` and the order tables keep a year fast.
- Dish figures use the line snapshots, so renamed or deleted dishes still report under the name they were sold as.
- Unpaid closures have no bill: they come from closed tabs with `paid = false`.

## 4. Testing
- Database (pgTAP): each report over a seeded set of bills, payments, takeaway and walk-outs, checked against
  hand-worked totals, including a bill paid at 23:59 and one at 00:01 Dhaka time; managers only.
- Unit: the Excel sheets' contents for a sample report; the PDF builds with Bangla text.
- Browser (Playwright): a manager opens This month, sees the summary and the dish table, and downloads the Excel
  and PDF files; a waiter is refused.
