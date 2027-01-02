import { z } from "zod";

export const newPasswordSchema = z
  .string()
  .min(8, "La contraseña debe tener al menos 8 caracteres.")
  .max(128);

export const PASSWORDS_DIFFER = "Las contraseñas no coinciden.";
