/** Push status on staff lists: how many phones get this person's notifications. */
export function pushStatusLabel(devices: number): string {
  if (devices <= 0) return 'Not enabled'
  return devices === 1 ? 'On (1 phone)' : `On (${devices} phones)`
}
