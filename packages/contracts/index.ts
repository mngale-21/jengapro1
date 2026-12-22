import { z } from "zod";

// Values must round-trip through PostgreSQL numeric without float conversion.
export const money = z
  .string()
  .regex(/^(0|[1-9]\d{0,15})(\.\d{1,2})?$/)
  .regex(/[1-9]/, "Expected a positive TZS amount");
export const quantity = z.string().regex(/^(0|[1-9]\d{0,14})(\.\d{1,3})?$/);
export const positiveQuantity = quantity.regex(/[1-9]/, "Expected a positive quantity");
export const newPassword = z
  .string()
  .min(12)
  .refine((value) => new TextEncoder().encode(value).byteLength <= 72, "Maximum 72 bytes");
export const email = z.string().trim().max(254).toLowerCase().pipe(z.email());
