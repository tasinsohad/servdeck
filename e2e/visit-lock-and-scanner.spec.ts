import pg from 'pg'
import QRCode from 'qrcode'
import { test, expect, type BrowserContext, type Page } from '@playwright/test'
import { openLiveScreen, orderDishes, payTable, setUpOrderingRestaurant } from './helpers'

try {
  process.loadEnvFile('.env.local')
} catch {
  // environment variables must then be set externally
}

test.describe.configure({ mode: 'serial' })
test.setTimeout(180_000)

let managerContext: BrowserContext
let manager: Page
let tables: string[]

async function serveRound(staff: Page, tableLabel: string, roundNo = 1) {
  const fresh = staff.getByRole('region', { name: 'New orders' }).getByRole('article', { name: `Table ${tableLabel}, round ${roundNo}` })
  await expect(fresh).toBeVisible({ timeout: 35_000 })
  await fresh.getByRole('button', { name: 'Accept', exact: true }).click()
  await staff
    .getByRole('region', { name: 'Preparing' })
    .getByRole('article', { name: `Table ${tableLabel}, round ${roundNo}` })
    .getByRole('button', { name: 'Mark ready' })
    .click()
  const ready = staff.getByRole('region', { name: 'Ready', exact: true }).getByRole('article', { name: `Table ${tableLabel}, round ${roundNo}` })
  await expect(ready).toBeVisible({ timeout: 35_000 })
  await ready.getByRole('button', { name: 'Mark served' }).click()
  await expect(staff.getByRole('article', { name: `Table ${tableLabel}, round ${roundNo}` })).toHaveCount(0)
}

async function installFakeQrCamera(page: Page, qrUrl: string) {
  const dataUrl = await QRCode.toDataURL(qrUrl, { margin: 4, width: 360 })
  await page.addInitScript((imgUrl: string) => {
    const img = new Image()
    img.src = imgUrl
    const canvas = document.createElement('canvas')
    canvas.width = 400
    canvas.height = 400
    const ctx = canvas.getContext('2d')!
    const draw = () => {
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, canvas.width, canvas.height)
      if (img.complete && img.naturalWidth > 0) ctx.drawImage(img, 20, 20, 360, 360)
    }
    img.onload = draw
    draw()
    const timer = setInterval(draw, 100)

    const fakeMediaDevices = {
      getUserMedia: async () => {
        draw()
        const stream = canvas.captureStream(10)
        const originalStop = stream.getTracks()[0]?.stop?.bind(stream.getTracks()[0])
        if (stream.getTracks()[0]) {
          stream.getTracks()[0].stop = () => {
            clearInterval(timer)
            originalStop?.()
          }
        }
        return stream
      },
    }
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: fakeMediaDevices,
    })
  }, dataUrl)
}

async function triggerIdleLockForTable(qrCode: string) {
  const dbUrl = process.env.SUPABASE_DB_URL
  if (!dbUrl) throw new Error('triggerIdleLockForTable requires SUPABASE_DB_URL in .env.local')
  const client = new pg.Client({ connectionString: dbUrl })
  await client.connect()
  try {
    const res = await client.query<{ id: string }>(
      `select s.id
       from public.table_sessions s
       join public.tables t on t.id = s.table_id
       where t.qr_code = $1 and s.status = 'open'`,
      [qrCode],
    )
    if (res.rows.length !== 1) throw new Error(`expected 1 open session for ${qrCode}, found ${res.rows.length}`)
    const sessionId = res.rows[0].id
    await client.query(
      `update public.orders
       set placed_at = now() - interval '70 minutes',
           accepted_at = now() - interval '68 minutes',
           ready_at = now() - interval '66 minutes',
           served_at = now() - interval '65 minutes'
       where session_id = $1`,
      [sessionId],
    )
    await client.query(
      `update public.table_sessions
       set opened_at = now() - interval '70 minutes',
           last_activity_at = now() - interval '65 minutes'
       where id = $1`,
      [sessionId],
    )
    await client.query('select public.lock_idle_table_sessions()')
  } finally {
    await client.end()
  }
}

test.beforeAll(async ({ browser }) => {
  test.setTimeout(240_000)
  managerContext = await browser.newContext()
  manager = await managerContext.newPage()
  tables = await setUpOrderingRestaurant(manager, 'Safety Bistro', 2)
})

test.afterAll(async () => {
  await managerContext.close()
})

test('settings saves the auto-lock idle table timeout', async () => {
  await manager.goto('/app/settings')
  const select = manager.getByLabel('Auto-lock idle table ordering')
  await expect(select).toHaveValue('60')

  await select.selectOption('off')
  await manager.getByRole('button', { name: 'Save settings' }).click()
  await expect(manager.getByRole('form', { name: 'Restaurant settings' }).getByRole('status')).toHaveText('Settings saved')
  await manager.reload()
  await expect(manager.getByLabel('Auto-lock idle table ordering')).toHaveValue('off')

  await manager.getByLabel('Auto-lock idle table ordering').selectOption('60')
  await manager.getByRole('button', { name: 'Save settings' }).click()
  await expect(manager.getByRole('form', { name: 'Restaurant settings' }).getByRole('status')).toHaveText('Settings saved')
})

test('settled phone locks against accidental orders, unlocks via built-in QR scanner, and reports repeat guests', async ({ browser }) => {
  const guestContext = await browser.newContext()
  const guest = await guestContext.newPage()
  const fullTableUrl = `http://localhost:${process.env.E2E_PORT ?? '3000'}${tables[0]}`
  await installFakeQrCamera(guest, fullTableUrl)

  // 1. First visit by guest at T1
  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(guest, tables[0], ['Chicken Biryani'])
  await serveRound(manager, 'T1', 1)
  await manager.goto('/app/live')
  expect(await payTable(manager, 'T1')).toBe(1)

  // 2. Settled phone locks on My table and stays locked when navigating to the menu URL or refreshing
  await expect(guest.getByText('Your bill is settled. Thank you!')).toBeVisible({ timeout: 30_000 })
  await expect(guest.getByRole('button', { name: 'Scan table QR to order again' })).toBeVisible()
  await expect(guest.getByRole('link', { name: 'Order more' })).toHaveCount(0)

  await guest.goto(tables[0])
  await expect(guest.getByRole('heading', { name: 'Your bill is settled. Thank you!' })).toBeVisible()
  await expect(guest.getByRole('button', { name: /Add Chicken Biryani/ })).toHaveCount(0)

  // 3. Another customer opens T1; settled phone still cannot view or hijack their open tab
  const otherContext = await browser.newContext()
  const otherGuest = await otherContext.newPage()
  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(otherGuest, tables[0], ['Fish Curry'])
  await serveRound(manager, 'T1', 1)

  await guest.reload()
  await expect(guest.getByRole('heading', { name: 'Your bill is settled. Thank you!' })).toBeVisible()
  await guest.goto(`${tables[0]}/table`)
  await expect(guest.getByRole('heading', { name: 'Your bill is settled. Thank you!' })).toBeVisible()
  await expect(guest.getByText('Fish Curry')).toHaveCount(0)

  await manager.goto('/app/live')
  expect(await payTable(manager, 'T1')).toBe(2)
  await otherContext.close()

  // 4. First guest returns later and scans the table QR with the website's internal scanner
  await guest.goto(tables[0])
  await guest.getByRole('button', { name: 'Scan table QR to order again' }).click()
  const scannerDialog = guest.getByRole('dialog', { name: 'Scan table QR code' })
  await expect(scannerDialog).toBeVisible()
  // Fake camera draws the real QR; jsQR decodes and unlocks automatically, returning to the orderable menu.
  await expect(scannerDialog).toHaveCount(0, { timeout: 15_000 })
  await expect(guest.getByRole('button', { name: 'Add Mango Lassi', exact: true })).toBeVisible({ timeout: 15_000 })

  // 5. Repeat visit places an order cleanly; staff see Repeat guest · Visit #2 and Overview tracks repeat rate
  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(guest, tables[0], ['Mango Lassi'])

  await manager.goto('/app/live')
  const t1Card = manager.getByRole('region', { name: 'Table T1', exact: true })
  await expect(t1Card).toContainText('Repeat guest · Visit #2', { timeout: 15_000 })

  await manager.goto('/app/kitchen')
  await serveRound(manager, 'T1', 1)
  await manager.goto('/app/live')
  expect(await payTable(manager, 'T1')).toBe(3)

  await manager.goto('/app')
  const insights = manager.getByRole('region', { name: 'Repeat customers' })
  await expect(insights).toBeVisible()
  await expect(insights).toContainText('1 of 2 guests today visited before')
  await expect(insights).toContainText('50%')
  await expect(insights).toContainText('1 of 2 phones ordered 2+ times')

  await guestContext.close()
})

test('idle open table auto-locks after 1 hour without closing the unpaid bill, and staff can unlock it', async ({ browser }) => {
  const context = await browser.newContext()
  const guest = await context.newPage()

  await openLiveScreen(manager, '/app/kitchen')
  await orderDishes(guest, tables[1], ['Chicken Biryani'])
  await serveRound(manager, 'T2', 1)

  const qrCode = tables[1].split('/').pop()!
  await triggerIdleLockForTable(qrCode)

  await guest.goto(tables[1])
  await expect(guest.getByRole('heading', { name: 'Ordering paused after inactivity' })).toBeVisible()
  await expect(guest.getByRole('button', { name: 'Scan table QR to continue' })).toBeVisible()

  await manager.goto('/app/live')
  const t2Card = manager.getByRole('region', { name: 'Table T2', exact: true })
  await expect(t2Card).toContainText('Idle · ordering locked')
  await t2Card.getByRole('button', { name: 'Unlock ordering' }).click()
  await expect(t2Card).not.toContainText('Idle · ordering locked')

  await guest.reload()
  await expect(guest.getByRole('button', { name: 'Add Mango Lassi', exact: true })).toBeVisible()
  await context.close()
})
