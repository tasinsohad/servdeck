import { account } from './account'
import { common } from './common'
import { nav } from './nav'

// The English staff texts. Its type is the shape every language must match (src/lib/i18n/staff/bn).
export const staffEn = { common, nav, account }

export type StaffText = typeof staffEn
