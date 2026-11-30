export const push = {
  helpTitle: (table: string, what: string) => `Table ${table}: ${what}`,
  helpBody: 'Tap to open the calls list.',
  escalationTitle: (table: string) => `Still waiting: Table ${table}`,
  escalationBody: (what: string, minutes: number) => `${what} · nobody has taken it for ${minutes} min`,
  readyTitle: (table: string) => `Ready: Table ${table}`,
  readyBody: (orderNo: string, round: number) => `Order ${orderNo} · Round ${round} is ready to serve.`,
  pendingTitle: (table: string) => `New table: ${table}`,
  parcelReadyTitle: (no: number) => `Ready: Parcel #${no}`,
  parcelPendingTitle: (no: number) => `New parcel: #${no}`,
  pendingBody: (orderNo: string, round: number) => `Order ${orderNo} · Round ${round} is waiting for your confirmation.`,
}
