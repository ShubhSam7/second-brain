import { useCallback, useEffect, useState } from "react";
import { createShareLink, getShareHash, removeShareLink } from "../lib/api";

/** Whether this library is public, as the server knows it. */
export const useSharing = () => {
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");
  const [hash, setHash] = useState<string | null>(null);
  const check = useCallback(async () => {
    setState("loading");
    try {
      setHash(await getShareHash());
      setState("ready");
    } catch {
      setState("error");
    }
  }, []);
  useEffect(() => {
    void check();
  }, [check]);

  const toLink = (code: string) => `${window.location.origin}/brain/${code}`;
  return {
    state,
    link: hash && toLink(hash),
    check,
    start: async () => {
      const response = await createShareLink();
      setHash(response.hash);
      return toLink(response.hash);
    },
    stop: async () => {
      await removeShareLink();
      setHash(null);
    },
  };
};
