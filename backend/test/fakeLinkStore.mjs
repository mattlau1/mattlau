export const T0 = 1_800_000_000_000;
export const CODE = "pooledcode";
export const POOLED_RESERVED_AT = T0 - 3 * 60 * 60 * 1000;
const THIRTY_DAYS_SECONDS = 30 * 24 * 60 * 60;

export class FakeLinkStore {
  constructor({ reservedAt = POOLED_RESERVED_AT, reservationExpiresAt = Math.floor(reservedAt / 1000) + THIRTY_DAYS_SECONDS } = {}) {
    this.nowMs = T0;
    this.row = { code: CODE, reservedAt, reservationExpiresAt };
    this.saved = [];
    this.boundUrls = new Set();
    this.pendingBeforeCall = {};
    this.videoStoredAt = undefined;
  }

  read() {
    return this.row === undefined ? undefined : structuredClone(this.row);
  }

  apply(op, nowMs) {
    const row = this.row;
    if (row === undefined) return false;
    if (op.kind === "bind") {
      const open = row.fullURL === undefined && row.reservationExpiresAt > Math.floor(nowMs / 1000);
      if (row.reservedAt === undefined || !(row.fullURL === op.url || open)) return false;
      this.boundUrls.add(op.url);
      row.fullURL = op.url;
      row.clicks ??= 0;
      delete row.reservationExpiresAt;
      if (op.pendingOffset === undefined) delete row.mediaPendingUntil;
      else row.mediaPendingUntil = nowMs + op.pendingOffset;
      return true;
    }
    if (op.kind === "media") {
      if (row.fullURL === undefined) return false;
      row[`${op.mediaKind}Url`] = op.accepted.url;
      row[`${op.mediaKind}ExpiresAt`] = op.accepted.expiresAt;
      if (op.mediaKind === "video") this.videoStoredAt ??= nowMs;
      return true;
    }
    if (row.fullURL === op.url) delete row.mediaPendingUntil;
    return true;
  }
}
