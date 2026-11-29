import { account } from './account'
import { auth } from './auth'
import { bill } from './bill'
import { common } from './common'
import { kitchen } from './kitchen'
import { live } from './live'
import { importScreens } from './import'
import { menu } from './menu'
import { nav } from './nav'
import { orders } from './orders'
import { overview } from './overview'
import { push } from './push'
import { settings } from './settings'
import { staffAdmin } from './staffAdmin'
import { tables } from './tables'

// The English staff texts. Its type is the shape every language must match (src/lib/i18n/staff/bn).
export const staffEn = {
  common,
  nav,
  account,
  auth,
  bill,
  settings,
  staffAdmin,
  push,
  kitchen,
  orders,
  live,
  overview,
  menu,
  import: importScreens,
  tables,
}

export type StaffText = typeof staffEn
