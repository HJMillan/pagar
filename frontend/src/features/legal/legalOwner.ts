import { env } from "@/config/env";

/** Who answers for the service. Until it is configured, the pages show what is missing. */
export const LEGAL_OWNER = env.legalOwner ?? {
  name: "[nombre y apellido o razón social]",
  address: "[domicilio]",
  email: "[email de contacto]",
};
