import { hash, verify } from "@node-rs/argon2";
import { randomInt } from "node:crypto";
import { UserError } from "@/lib/errors";

// OWASP's recommended Argon2id settings.
const options = { memoryCost: 19456, timeCost: 2, parallelism: 1 };

export const hashPassword = (password: string) => hash(password, options);
export const verifyPassword = (stored: string, password: string) => verify(stored, password);

let decoy: Promise<string> | undefined;
/** Spends the same time as a real check, so response time does not reveal which accounts exist. */
export async function verifyNothing(password: string) {
  decoy ??= hashPassword("no-such-account");
  await verifyPassword(await decoy, password);
}

// No 0/O, 1/l/I: these are read from a printed slip.
const alphabet = "abcdefghjkmnpqrstuvwxyz23456789";
export const temporaryPassword = () => Array.from({ length: 10 }, () => alphabet[randomInt(alphabet.length)]).join("");

export function checkNewPassword(password: string, loginId: string) {
  if (password.length < 8) throw new UserError("Use at least 8 characters.");
  if (password.length > 128) throw new UserError("Use at most 128 characters.");
  // Short IDs such as "12" turn up in good passwords by chance.
  if (loginId.length >= 4 && password.toLowerCase().includes(loginId.toLowerCase())) throw new UserError("Do not use your roll number or staff ID in the password.");
}
