// jest-dom adds custom jest matchers for asserting on DOM nodes.
// allows you to do things like:
// expect(element).toHaveTextContent(/react/i)
// learn more: https://github.com/testing-library/jest-dom
import '@testing-library/jest-dom';

import { TextEncoder } from "util";

const nodeCrypto = require("crypto");

if (!globalThis.crypto?.subtle) {
  Object.defineProperty(globalThis, "crypto", { value: nodeCrypto.webcrypto, configurable: true });
}
if (!globalThis.TextEncoder) {
  Object.defineProperty(globalThis, "TextEncoder", { value: TextEncoder, configurable: true });
}
