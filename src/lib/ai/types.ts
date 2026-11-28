import type { ImageContentType } from '@/lib/images'
import type { ImportErrorCode } from '@/lib/menu-import/status'
import type { ExtractedMenu } from './menu-schema'
import type { AiProviderId } from './providers/registry'

/** One menu photo for the reader: base64 bytes and their real type (from the file signature). */
export type MenuImage = { data: string; mediaType: ImageContentType }

/** Stored on the import: the model that answered and its tokens (null for the canned reader). */
export type ExtractionUsage = {
  model: string
  inputTokens: number
  outputTokens: number
  cacheReadTokens: number
  cacheWriteTokens: number
}

export type ExtractionResult =
  | { ok: true; menu: ExtractedMenu; usage: ExtractionUsage | null }
  | { ok: false; error: ImportErrorCode; usage: ExtractionUsage | null }

/** Reads menu photos with one provider. Never throws for a provider's answer or HTTP error, only for bugs. */
export type MenuExtractor = (images: MenuImage[]) => Promise<ExtractionResult>

/**
 * The configured reader, whatever provider is behind it. `provider` and `model` are what was configured (the served
 * model is `usage.model` when the provider reports it); the canned reader has provider 'fake' and no model.
 */
export type MenuReader = {
  mode: 'live' | 'fake'
  provider: AiProviderId | 'fake'
  model: string | null
  read: MenuExtractor
}
