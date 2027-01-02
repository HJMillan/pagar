import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

/** Reads the token of a link sent by email and takes it out of the address bar and history. */
export function useLinkToken(): string | null {
  const { hash, pathname } = useLocation();
  const navigate = useNavigate();
  const [token] = useState(() => new URLSearchParams(hash.slice(1)).get("token"));

  useEffect(() => {
    if (hash) navigate(pathname, { replace: true });
  }, [hash, pathname, navigate]);

  return token;
}
