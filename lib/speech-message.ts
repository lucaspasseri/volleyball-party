import { z } from "zod";

export const speechMessageLimit = 80;

export function speechMessageLength(value: string) {
  return Array.from(value.normalize("NFC")).length;
}

export const speechMessageError =
  "Digite até 80 caracteres, sem quebras de linha ou caracteres de controle.";

export const speechMessageSchema = z
  .string()
  .refine((value) => !/[\p{Cc}\p{Cs}\u2028-\u202E\u2066-\u2069]/u.test(value), speechMessageError)
  .transform((value) => value.trim().normalize("NFC"))
  .refine((value) => speechMessageLength(value) <= speechMessageLimit, speechMessageError)
  .transform((value) => value || null)
  .nullable();
