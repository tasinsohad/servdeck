export const tickets = {
  printTicket: 'Print ticket',
  printTicketFor: (orderNo: string) => `Print ticket ${orderNo}`,
  printing: 'Printing…',
  takeaway: 'Takeaway',
  parcelTicketLabel: (name: string, round: number) => `${name}, round ${round}`,
  newParcelTitle: (name: string) => `New order: ${name}`,
  placedBy: (name: string) => `By ${name}`,
  placedByGuest: 'By guest',
  // Printer station (kitchen page)
  stationTitle: 'Kitchen tickets',
  stationToggle: 'This device prints kitchen tickets',
  stationHint:
    'Each new order prints once, even with several stations. Orders that came while this device was offline print when it is back (last 30 minutes).',
  stationOn: 'Printing new orders on this device',
  printWith: 'Print with',
  bluetoothPrinter: (name: string) => `Bluetooth printer: ${name}`,
  bluetoothNone: 'Bluetooth printer (none paired on this device)',
  browserPrint: 'Browser print',
  browserPrintHint:
    'On a PC, start Chrome in kiosk-printing mode to print without the dialog. On phones the print dialog opens for each ticket.',
  couldNotPrint: (orderNo: string) => `Couldn't print ticket ${orderNo}`,
  printAgain: 'Print again',
  dismiss: 'Dismiss',
  // On the printed ticket (the station's language)
  ticketTable: (label: string) => `TABLE ${label}`,
  ticketParcel: (no: number) => `PARCEL #${no}`,
  ticketBanner: '*** TAKEAWAY ***',
  ticketOrder: (orderNo: string) => `Order ${orderNo}`,
  ticketByGuest: 'Guest order',
  ticketBy: (name: string) => `By ${name}`,
  ticketNote: (note: string) => `NOTE: ${note}`,
}
