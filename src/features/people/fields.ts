import { z } from "zod";

export const nameField = z.string().trim().min(2, "Enter a name with at least 2 characters.").max(100, "Names can have at most 100 characters.");
export const loginIdField = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[a-z0-9][a-z0-9._/-]{1,29}$/, "Roll number or staff ID: use 2 to 30 letters, numbers, dots, slashes or hyphens.");
