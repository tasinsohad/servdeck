export const takeOrder = {
  takeOrder: 'Take order',
  panelTitle: (name: string) => `Take order · ${name}`,
  panelHint: 'Goes straight to the kitchen.',
  freeTables: 'Free tables',
  freeTablesHint: 'No open tab yet. Taking an order opens one.',
  takeOrderFor: (name: string) => `Take order: ${name}`,
  loadingMenu: 'Loading the menu…',
  emptyMenu: 'The menu has no dishes yet.',
  paused: 'Ordering is paused right now.',
  soldOut: 'Sold out',
  add: 'Add',
  addDish: (name: string) => `Add ${name}`,
  groupRule: (min: number, max: number) =>
    min === 0
      ? max === 1
        ? 'Optional'
        : `Optional · up to ${max}`
      : min === max
        ? min === 1
          ? 'Required'
          : `Choose ${min}`
        : `Choose ${min} to ${max}`,
  none: 'None',
  chooseAtLeast: (group: string, min: number) =>
    min === 1 ? `Choose an option for ${group}` : `Choose at least ${min} for ${group}`,
  chooseAtMost: (group: string, max: number) => `Choose at most ${max} for ${group}`,
  quantity: 'Quantity',
  decrease: 'Decrease quantity',
  increase: 'Increase quantity',
  noteLabel: 'Note for the kitchen (optional)',
  notePlaceholder: 'e.g. less spicy',
  addToOrder: (price: string) => `Add to order · ${price}`,
  back: 'Back to the menu',
  thisOrder: 'This order',
  noDishesYet: 'No dishes yet. Tap Add on a dish.',
  decreaseLine: (name: string) => `Decrease ${name}`,
  increaseLine: (name: string) => `Increase ${name}`,
  removeLine: (name: string) => `Remove ${name}`,
  note: (text: string) => `Note: ${text}`,
  total: 'Total',
  placeOrder: 'Place order',
  placing: 'Placing…',
  lineGone: 'No longer on the menu: remove it',
  lineSoldOut: 'Sold out: remove it',
  lineOptionsChanged: 'The options changed: remove it and add it again',
  lineTooMany: (max: number) => `At most ${max} at a time`,
}
