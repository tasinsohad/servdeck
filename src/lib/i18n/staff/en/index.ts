import { account } from './account'
import { auth } from './auth'
import { bill } from './bill'
import { common } from './common'
import { kitchen } from './kitchen'
import { live } from './live'
import { importScreens } from './import'
import { menu } from './menu'
import { mobileApp } from './mobileApp'
import { nav } from './nav'
import { orders } from './orders'
import { overview } from './overview'
import { push } from './push'
import { settings } from './settings'
import { staffAdmin } from './staffAdmin'
import { subscription } from './subscription'
import { tables } from './tables'
import { takeOrder } from './takeOrder'
import { takeaway } from './takeaway'
import { tickets } from './tickets'

// The English staff texts. Its type is the shape every language must match (src/lib/i18n/staff/bn).
export const staffEn = {
  common,
  nav,
  mobileApp,
  account,
  auth,
  bill,
  settings,
  staffAdmin,
  subscription,
  push,
  kitchen,
  orders,
  live,
  overview,
  menu,
  import: importScreens,
  tables,
  takeOrder,
  takeaway,
  tickets,
}

export type StaffText = typeof staffEn
