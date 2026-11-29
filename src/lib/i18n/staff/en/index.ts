import { account } from './account'
import { auth } from './auth'
import { common } from './common'
import { nav } from './nav'
import { push } from './push'
import { settings } from './settings'

// The English staff texts. Its type is the shape every language must match (src/lib/i18n/staff/bn).
export const staffEn = { common, nav, account, auth, settings, push }

export type StaffText = typeof staffEn
