import type { StaffText } from '../en'
import { account } from './account'
import { auth } from './auth'
import { common } from './common'
import { nav } from './nav'
import { push } from './push'
import { settings } from './settings'

export const staffBn: StaffText = { common, nav, account, auth, settings, push }
