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

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", "#39": "'" };

export const decodeEntities = (value: string) =>
  value.replace(/&(amp|lt|gt|quot|apos|#39);/g, (_, name: string) => ENTITIES[name]);
