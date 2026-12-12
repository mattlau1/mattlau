export const isValidCode = (code: string) => /^[A-Za-z0-9_-]{1,64}$/.test(code);
