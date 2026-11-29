// Browser only (canvas): import this from client components.
import { escposRaster } from './escpos'
import { layoutReceipt } from './layout'
import { toMonochrome } from './raster'
import type { ReceiptDoc } from './receipt'

/**
 * A receipt drawn on a canvas as wide as the printer's dots, black on white, in the system sans-serif (Android ships
 * Bangla glyphs in it, so Bangla prints without a web font). The logo is left out: the printed text carries the bill.
 */
export function drawReceipt(doc: ReceiptDoc, widthDots: number): HTMLCanvasElement {
  const canvas = document.createElement('canvas')
  canvas.width = widthDots
  const measuring = canvas.getContext('2d')
  if (!measuring) throw new Error('Canvas is not available')
  const { height, ops } = layoutReceipt(doc.lines, widthDots, (text, font) => {
    measuring.font = font
    return measuring.measureText(text).width
  })

  canvas.height = height // resets the context
  const ctx = canvas.getContext('2d')!
  ctx.fillStyle = '#fff'
  ctx.fillRect(0, 0, widthDots, height)
  ctx.fillStyle = '#000'
  ctx.strokeStyle = '#000'
  ctx.textBaseline = 'middle'
  ctx.textAlign = 'left'
  for (const op of ops) {
    if (op.kind === 'text') {
      ctx.font = op.font
      ctx.fillText(op.text, op.x, op.y)
    } else {
      ctx.lineWidth = 2
      ctx.setLineDash([8, 6])
      ctx.beginPath()
      ctx.moveTo(op.x1, op.y)
      ctx.lineTo(op.x2, op.y)
      ctx.stroke()
    }
  }
  return canvas
}

/** A receipt → the ESC/POS bytes for a printer `widthDots` wide. */
export function receiptBytes(doc: ReceiptDoc, widthDots: number): Uint8Array {
  const canvas = drawReceipt(doc, widthDots)
  const { data } = canvas.getContext('2d')!.getImageData(0, 0, canvas.width, canvas.height)
  return escposRaster(toMonochrome(data, canvas.width, canvas.height), canvas.width, canvas.height)
}
