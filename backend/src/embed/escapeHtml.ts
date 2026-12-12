const REPLACEMENTS: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (c) => REPLACEMENTS[c]);

export const truncate = (value: string, maxChars: number) => {
  const chars = Array.from(value.trim());
  return chars.length <= maxChars ? chars.join("") : `${chars.slice(0, maxChars - 1).join("").trimEnd()}…`;
};

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'" };

const MAX_CODE_POINT = 0x10ffff;

const decodeNumeric = (match: string, hex: string | undefined, decimal: string | undefined) => {
  const codePoint = hex ? parseInt(hex, 16) : Number(decimal);
  return codePoint > 0 && codePoint <= MAX_CODE_POINT ? String.fromCodePoint(codePoint) : match;
};

export const decodeEntities = (value: string) =>
  value.replace(/&(?:(amp|lt|gt|quot|apos)|#[xX]([0-9a-fA-F]{1,6})|#([0-9]{1,7}));/g, (match, name, hex, decimal) =>
    name ? ENTITIES[name] : decodeNumeric(match, hex, decimal)
  );
