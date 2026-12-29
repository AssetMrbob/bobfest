import fs from "fs";
import path from "path";
import { gunzipSync } from "zlib";
import type { Font, PathCommand } from "opentype.js";

/**
 * Menggambar teks sebagai bentuk (path), bukan <text>.
 * Server Vercel tidak punya font, dan perender SVG milik sharp mengabaikan
 * @font-face, jadi <text> akan tampil sebagai kotak-kotak di sana.
 */

const EMOJI_PACK_PATH = path.join(process.cwd(), "public/fonts/emoji.json.gz");
const EMOJI_WIDTH_EM = 1.15;
const EMOJI_BASELINE_EM = 0.92;
const EMOJI_LIKE = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\u20E3/u;
const INVISIBLE = /[\u200B-\u200F\u2060\uFE00-\uFE0F\uFEFF]|[\u{1F3FB}-\u{1F3FF}]|[\u{E0000}-\u{E007F}]/gu;

let emojiPack: Record<string, string> | null = null;

function getEmojiPack(): Record<string, string> {
  if (!emojiPack) {
    emojiPack = JSON.parse(gunzipSync(fs.readFileSync(EMOJI_PACK_PATH)).toString("utf8")) as Record<string, string>;
  }
  return emojiPack;
}

const segmenter = new Intl.Segmenter("id", { granularity: "grapheme" });

export function splitGraphemes(text: string): string[] {
  return Array.from(segmenter.segment(text), (s) => s.segment);
}

function hasGlyph(font: Font, char: string): boolean {
  return font.charToGlyphIndex(char) > 0;
}

function emojiShape(grapheme: string): string | undefined {
  if (!EMOJI_LIKE.test(grapheme)) return undefined;
  const pack = getEmojiPack();
  const points = Array.from(grapheme, (c) => c.codePointAt(0)!.toString(16));
  const plain = points.filter((p) => p !== "fe0f");
  const withoutTone = plain.filter((p) => !/^1f3f[b-f]$/.test(p));
  return pack[points.join("-")] || pack[plain.join("-")] || pack[withoutTone.join("-")] || pack[plain[0]];
}

type Piece = { type: "text"; value: string } | { type: "emoji"; value: string; shape: string };

function toPieces(font: Font, text: string): Piece[] {
  const pieces: Piece[] = [];
  const addText = (value: string) => {
    const last = pieces[pieces.length - 1];
    if (last?.type === "text") last.value += value;
    else if (value) pieces.push({ type: "text", value });
  };

  for (const grapheme of splitGraphemes(text)) {
    // Simbol seperti (c) yang sudah ada di font tetap digambar sebagai huruf biasa.
    const drawableAsText = Array.from(grapheme).every((c) => hasGlyph(font, c));
    const shape = drawableAsText ? undefined : emojiShape(grapheme);
    if (shape) {
      pieces.push({ type: "emoji", value: grapheme, shape });
      continue;
    }
    for (const char of grapheme.replace(INVISIBLE, "")) {
      if (hasGlyph(font, char)) {
        addText(char);
        continue;
      }
      // Huruf hias dari generator font dikembalikan ke huruf biasa.
      addText(Array.from(char.normalize("NFKC")).filter((c) => hasGlyph(font, c)).join(""));
    }
  }
  return pieces;
}

/** Huruf atau angka yang tidak bisa digambar, misalnya aksara Arab atau Jepang. */
export function findUndrawableLetters(font: Font, text: string): string[] {
  const missing = new Set<string>();
  for (const char of text) {
    if (!/[\p{L}\p{N}]/u.test(char) || hasGlyph(font, char)) continue;
    if (!Array.from(char.normalize("NFKC")).some((c) => hasGlyph(font, c))) missing.add(char);
  }
  return [...missing];
}

function walk(
  font: Font,
  text: string,
  fontSize: number,
  letterSpacing: number,
  draw?: { glyph: (d: ReturnType<Font["stringToGlyphs"]>[number], x: number) => void; emoji: (shape: string, x: number) => void }
): number {
  let x = 0;
  let drawn = 0;
  for (const piece of toPieces(font, text)) {
    if (piece.type === "emoji") {
      if (drawn++ > 0) x += letterSpacing;
      draw?.emoji(piece.shape, x);
      x += fontSize * EMOJI_WIDTH_EM;
      continue;
    }
    const glyphs = font.stringToGlyphs(piece.value);
    glyphs.forEach((glyph, i) => {
      if (drawn++ > 0) x += letterSpacing;
      if (i > 0) x += (font.getKerningValue(glyphs[i - 1], glyph) / font.unitsPerEm) * fontSize;
      draw?.glyph(glyph, x);
      x += ((glyph.advanceWidth || 0) / font.unitsPerEm) * fontSize;
    });
  }
  return x;
}

export function measureTextWidth(font: Font, text: string, fontSize: number, letterSpacing: number = 0): number {
  return text ? walk(font, text, fontSize, letterSpacing) : 0;
}

export interface TextShapeOptions {
  x: number;
  y: number;
  fontSize: number;
  fill: string;
  letterSpacing?: number;
  opacity?: number;
  anchor?: "start" | "middle" | "end";
}

const num = (value: number) => String(Math.round(value * 100) / 100);

/**
 * Pengganti toPathData() milik opentype.js, yang menghasilkan NaN untuk angka
 * sangat kecil dan membuat sisa kalimat tidak tergambar.
 */
function pathData(commands: PathCommand[]): string {
  return commands
    .map((c) => {
      switch (c.type) {
        case "M":
        case "L":
          return `${c.type}${num(c.x)} ${num(c.y)}`;
        case "Q":
          return `Q${num(c.x1)} ${num(c.y1)} ${num(c.x)} ${num(c.y)}`;
        case "C":
          return `C${num(c.x1)} ${num(c.y1)} ${num(c.x2)} ${num(c.y2)} ${num(c.x)} ${num(c.y)}`;
        default:
          return "Z";
      }
    })
    .join("");
}

function escapeAttr(text: string): string {
  return text.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
}

export function textToSvgShapes(font: Font, text: string, options: TextShapeOptions): string {
  const { y, fontSize, fill, letterSpacing = 0, opacity = 1, anchor = "start" } = options;
  const width = anchor === "start" ? 0 : measureTextWidth(font, text, fontSize, letterSpacing);
  const startX = options.x - (anchor === "end" ? width : anchor === "middle" ? width / 2 : 0);

  const letters: string[] = [];
  const emojis: string[] = [];
  walk(font, text, fontSize, letterSpacing, {
    glyph: (glyph, x) => {
      const d = pathData(glyph.getPath(startX + x, y, fontSize).commands);
      if (d) letters.push(d);
    },
    emoji: (shape, x) => {
      const left = startX + x + fontSize * 0.05;
      const top = y - fontSize * EMOJI_BASELINE_EM;
      const scale = (fontSize * 1.05) / 36;
      emojis.push(`<g transform="translate(${left.toFixed(2)} ${top.toFixed(2)}) scale(${scale.toFixed(4)})">${shape}</g>`);
    },
  });

  return `<g data-text="${escapeAttr(text)}" opacity="${opacity}"><path fill="${escapeAttr(fill)}" d="${letters.join("")}"/>${emojis.join("")}</g>`;
}
