export const orders = {
  note: (note: string) => `Note: ${note}`,
  reject: 'Reject',
  rejectOrder: 'Reject order',
  reason: 'Reason',
  confirmRejection: 'Confirm rejection',
  quickReasons: ['Sold out', 'Kitchen is closing', 'Duplicate order'],
  status: {
    pending_confirm: 'Waiting for confirmation',
    placed: 'New',
    accepted: 'Preparing',
    ready: 'Ready',
    served: 'Served',
    rejected: 'Rejected',
  },
}
