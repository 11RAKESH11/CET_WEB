import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

// Six-digit codes that change every 30 seconds (RFC 6238), as phone apps make them.

const alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567";
export const newTotpSecret = () => Array.from(randomBytes(32), (b) => alphabet[b % 32]).join("");

function bytesOf(secret: string): Buffer {
  const bits = [...secret].map((c) => alphabet.indexOf(c).toString(2).padStart(5, "0")).join("");
  return Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
}

export const currentStep = () => Math.floor(Date.now() / 30_000);
export function totpCode(secret: string, step: number): string {
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(step));
  const hash = createHmac("sha1", bytesOf(secret)).update(counter).digest();
  return String((hash.readUInt32BE(hash[19]! & 15) & 0x7fffffff) % 1_000_000).padStart(6, "0");
}

/** Allows a phone clock that is up to 30 seconds off. A code works once. */
export function matchingStep(secret: string, code: string, lastUsed: number): number | undefined {
  if (!/^\d{6}$/.test(code)) return;
  const now = currentStep();
  return [now, now - 1, now + 1].find((step) => step > lastUsed && timingSafeEqual(Buffer.from(totpCode(secret, step)), Buffer.from(code)));
}

export const totpLink = (secret: string, brand: string, loginId: string) => `otpauth://totp/${encodeURIComponent(`${brand}:${loginId}`)}?secret=${secret}&issuer=${encodeURIComponent(brand)}`;
