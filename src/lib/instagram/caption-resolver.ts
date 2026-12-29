export const BUILT_IN_DEFAULT_INSTAGRAM_CAPTION =
  "Ada cerita yang belum sempat kamu sampaikan?\n\nYuk, kirim Fess secara anonim melalui kampunginggrisfess.my.id\n\n#BOBFESS #KampungInggris #Pare";

export const INSTAGRAM_CAPTION_MAX_LENGTH = 2200;

/**
 * Resolves the authoritative Instagram Feed caption with strict priority:
 * 1. Non-empty administrator-provided custom batch caption.
 * 2. Configured default Instagram caption (from brand_settings).
 * 3. Built-in meaningful default caption.
 *
 * For 2 and 3, the fess text comes first, then a blank line, then the caption.
 * Whitespace-only captions are treated as empty.
 */
export function resolveInstagramCaption(params: {
  batchCaption?: string | null;
  configuredDefaultCaption?: string | null;
  fessText?: string | null;
}): string {
  const custom = params.batchCaption?.trim();
  if (custom && custom.length > 0) {
    return custom.slice(0, INSTAGRAM_CAPTION_MAX_LENGTH);
  }

  const closing = (params.configuredDefaultCaption?.trim() || BUILT_IN_DEFAULT_INSTAGRAM_CAPTION).slice(
    0,
    INSTAGRAM_CAPTION_MAX_LENGTH
  );
  const fessText = params.fessText?.trim();
  if (!fessText) return closing;

  const room = INSTAGRAM_CAPTION_MAX_LENGTH - closing.length - 2;
  return room > 0 ? `${fessText.slice(0, room).trimEnd()}\n\n${closing}` : closing;
}
