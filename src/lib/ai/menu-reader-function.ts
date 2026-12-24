import { onAmplify } from '@/lib/host'

/** The AWS function that reads menu photos (functions/menu-reader), or null when this server reads them itself. */
export const menuReaderFunction = (): string | null => process.env.MENU_READER_FUNCTION?.trim() || null

/** Amplify stops a request after 60 s, so menus can only be read there with the function in place. */
export const canReadMenus = () => !onAmplify() || menuReaderFunction() !== null
