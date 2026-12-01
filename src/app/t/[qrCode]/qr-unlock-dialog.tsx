'use client'

import jsQR from 'jsqr'
import { useRouter } from 'next/navigation'
import { useEffect, useRef, useState } from 'react'
import { QrIcon } from '@/components/icons'
import { useModalDialog } from '@/components/use-modal-dialog'
import { dictionaries, type Lang } from '@/lib/i18n'
import { extractQrCodeFromScan } from '@/lib/qr/scan'
import { unlockTableWithQr } from './order-actions'

type Props = {
  qrCode: string
  lang: Lang
  opener: HTMLElement | null
  redirectOnUnlock?: boolean
  onClose: () => void
}

const SCAN_INTERVAL_MS = 150
const MAX_FRAME_EDGE = 720

function scanErrorText(t: (typeof dictionaries)[Lang], err: 'invalid_qr' | 'inactive' | 'failed'): string {
  switch (err) {
    case 'invalid_qr':
      return t.scanQrInvalid
    case 'inactive':
      return t.scanQrInactive
    case 'failed':
      return t.scanQrFailed
  }
}

async function openRearCamera(): Promise<MediaStream> {
  try {
    return await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: 'environment' }, width: { ideal: 1280 }, height: { ideal: 720 } },
      audio: false,
    })
  } catch (err) {
    // Some devices/drivers reject resolution hints; retry with minimal environment constraints.
    if (err instanceof DOMException && err.name === 'OverconstrainedError') {
      return navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: 'environment' } }, audio: false })
    }
    throw err
  }
}

/**
 * In-page camera QR scanner that verifies a customer is physically at a Servdeck table
 * before unlocking a settled or idle-locked visit.
 */
export function QrUnlockDialog({ qrCode, lang, opener, redirectOnUnlock = false, onClose }: Props) {
  const t = dictionaries[lang]
  const router = useRouter()
  const modal = useModalDialog(onClose, opener)
  const videoRef = useRef<HTMLVideoElement | null>(null)
  const canvasRef = useRef<HTMLCanvasElement | null>(null)
  const [status, setStatus] = useState<'scanning' | 'unlocking' | 'denied' | 'unsupported'>('scanning')
  const [error, setError] = useState<string | null>(null)
  const mountedRef = useRef(true)
  const unlockingRef = useRef(false)
  const lastInvalidRef = useRef(0)

  // Keep volatile callbacks/text in refs so periodic parent renders (e.g. TabView clock) never restart the camera.
  const onCloseRef = useRef(onClose)
  const routerRef = useRef(router)
  const tRef = useRef(t)
  const redirectRef = useRef(redirectOnUnlock)
  useEffect(() => {
    onCloseRef.current = onClose
    routerRef.current = router
    tRef.current = t
    redirectRef.current = redirectOnUnlock
  })

  useEffect(() => {
    mountedRef.current = true
    let stream: MediaStream | null = null
    let timer: ReturnType<typeof setInterval> | undefined

    function stopCamera() {
      clearInterval(timer)
      if (stream) {
        stream.getTracks().forEach((track) => track.stop())
        stream = null
      }
      if (videoRef.current) videoRef.current.srcObject = null
    }

    async function handleDecoded(raw: string) {
      if (unlockingRef.current || !mountedRef.current) return
      const code = extractQrCodeFromScan(raw)
      if (!code) {
        const now = Date.now()
        if (now - lastInvalidRef.current > 2000) {
          lastInvalidRef.current = now
          setError(tRef.current.scanQrInvalid)
        }
        return
      }

      unlockingRef.current = true
      setError(null)
      setStatus('unlocking')
      try {
        const result = await unlockTableWithQr(raw, qrCode)
        if (!mountedRef.current) return
        if (result.ok) {
          stopCamera()
          onCloseRef.current()
          if (result.switched || redirectRef.current) routerRef.current.push(`/t/${result.code}`)
          else routerRef.current.refresh()
          return
        }
        unlockingRef.current = false
        setStatus('scanning')
        setError(scanErrorText(tRef.current, result.error))
      } catch {
        if (!mountedRef.current) return
        unlockingRef.current = false
        setStatus('scanning')
        setError(tRef.current.scanQrFailed)
      }
    }

    async function start() {
      if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia) {
        if (mountedRef.current) setStatus('unsupported')
        return
      }
      try {
        stream = await openRearCamera()
      } catch (err) {
        if (!mountedRef.current) return
        const name = err instanceof DOMException ? err.name : ''
        setStatus(name === 'NotAllowedError' || name === 'SecurityError' ? 'denied' : 'unsupported')
        return
      }
      if (!mountedRef.current) {
        stopCamera()
        return
      }
      const video = videoRef.current
      if (!video) return
      video.srcObject = stream
      try {
        await video.play()
      } catch {
        // Browsers with muted autoplay may still populate frames on canplay.
      }

      timer = setInterval(() => {
        if (unlockingRef.current || !videoRef.current) return
        const vw = videoRef.current.videoWidth
        const vh = videoRef.current.videoHeight
        if (!vw || !vh) return

        const scale = Math.min(1, MAX_FRAME_EDGE / Math.max(vw, vh))
        const w = Math.max(1, Math.round(vw * scale))
        const h = Math.max(1, Math.round(vh * scale))
        let canvas = canvasRef.current
        if (!canvas) {
          canvas = document.createElement('canvas')
          canvasRef.current = canvas
        }
        if (canvas.width !== w || canvas.height !== h) {
          canvas.width = w
          canvas.height = h
        }
        const ctx = canvas.getContext('2d', { willReadFrequently: true })
        if (!ctx) return
        try {
          ctx.drawImage(videoRef.current, 0, 0, w, h)
          const frame = ctx.getImageData(0, 0, w, h)
          const found = jsQR(frame.data, w, h, { inversionAttempts: 'attemptBoth' })
          if (found?.data) void handleDecoded(found.data)
        } catch {
          // Transient canvas read failure while camera stream is initializing or stopping.
        }
      }, SCAN_INTERVAL_MS)
    }

    void start()

    return () => {
      mountedRef.current = false
      stopCamera()
    }
  }, [qrCode])

  return (
    <dialog
      {...modal}
      aria-labelledby="qr-scan-title"
      className="fixed inset-0 z-40 m-0 hidden h-full max-h-none w-full max-w-none items-end justify-center bg-black/50 p-0 backdrop:bg-transparent open:flex sm:items-center sm:p-4"
    >
      <div className="w-full max-w-md space-y-4 rounded-t-2xl bg-white p-5 pb-[max(1.25rem,env(safe-area-inset-bottom))] text-ink shadow-xl sm:rounded-2xl">
        <div className="flex items-start gap-3">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-tint text-brand-strong">
            <QrIcon className="h-5 w-5" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 id="qr-scan-title" className="text-[17px] font-bold tracking-tight text-ink">
              {t.scanQrModalTitle}
            </h2>
            <p className="mt-0.5 text-sm text-neutral-600">{t.scanQrHint}</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="-mr-2 -mt-1 inline-flex h-11 w-11 items-center justify-center rounded-lg text-2xl leading-none text-neutral-600 hover:bg-mist"
          >
            ×
          </button>
        </div>

        {status === 'denied' || status === 'unsupported' ? (
          <div role="alert" className="rounded-xl border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            {status === 'denied' ? t.scanQrCameraDenied : t.scanQrNoCamera}
          </div>
        ) : (
          <div className="relative aspect-square w-full overflow-hidden rounded-2xl border border-line bg-ink">
            <video ref={videoRef} playsInline muted autoPlay className="h-full w-full object-cover" />
            <div aria-hidden="true" className="pointer-events-none absolute inset-8 rounded-2xl border-2 border-white/80 shadow-[0_0_0_9999px_rgba(0,0,0,0.28)]" />
          </div>
        )}

        {error ? (
          <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
            {error}
          </p>
        ) : (
          status !== 'denied' &&
          status !== 'unsupported' && (
            <p role="status" className="text-center text-sm text-neutral-600">
              {status === 'unlocking' ? t.scanQrUnlocking : t.scanQrReading}
            </p>
          )
        )}

        <button type="button" onClick={onClose} className="btn-secondary min-h-11 w-full justify-center">
          {t.close}
        </button>
      </div>
    </dialog>
  )
}
