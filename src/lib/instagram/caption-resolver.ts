export const BUILT_IN_DEFAULT_INSTAGRAM_CAPTION =
  "Ada cerita yang belum sempat kamu sampaikan?\n\nYuk, kirim Fess secara anonim melalui kampunginggrisfess.my.id\n\n#KampungInggrisFess #KampungInggris #Pare";

export const INSTAGRAM_CAPTION_MAX_LENGTH = 2200;

/**
 * Resolves the authoritative Instagram Feed caption with strict priority:
 * 1. Non-empty administrator-provided custom batch caption.
 * 2. Configured default Instagram caption (from brand_settings).
 * 3. Built-in meaningful default caption.
 *
 * Whitespace-only captions are treated as empty.
 */
export function resolveInstagramCaption(params: {
  batchCaption?: string | null;
  configuredDefaultCaption?: string | null;
}): string {
  const custom = params.batchCaption?.trim();
  if (custom && custom.length > 0) {
    return custom.slice(0, INSTAGRAM_CAPTION_MAX_LENGTH);
  }

  const configured = params.configuredDefaultCaption?.trim();
  if (configured && configured.length > 0) {
    return configured.slice(0, INSTAGRAM_CAPTION_MAX_LENGTH);
  }

  return BUILT_IN_DEFAULT_INSTAGRAM_CAPTION;
}
