import { Link } from "react-router-dom";

import { env } from "@/config/env";
import { ROUTES } from "@/config/routes";

/** For the footer. Hidden while the pages are a draft. */
export function LegalLinks() {
  if (!env.legalOwner) return null;
  return (
    <nav aria-label="Legales" className="flex flex-wrap gap-x-5">
      <Link to={ROUTES.terms} className="py-1 underline underline-offset-4">
        Términos
      </Link>
      <Link to={ROUTES.privacy} className="py-1 underline underline-offset-4">
        Privacidad
      </Link>
    </nav>
  );
}

/** For the sign-up form. The pages open in a new tab, to keep what was typed. */
export function LegalAcceptance() {
  if (!env.legalOwner) return null;
  const newTab = { target: "_blank", rel: "noopener", className: "underline underline-offset-4" };
  return (
    <p className="text-sm text-foreground">
      Al crear tu cuenta aceptás los{" "}
      <Link to={ROUTES.terms} {...newTab}>
        Términos y condiciones
      </Link>{" "}
      y la{" "}
      <Link to={ROUTES.privacy} {...newTab}>
        Política de privacidad
      </Link>
      .
    </p>
  );
}
