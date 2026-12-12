import { useEffect, useState } from "react";
import { get } from "./api";

export type Loaded<T> = { data?: T; error?: string };

/** Fetch one API path; `path` null means nothing to fetch yet. */
export function useApi<T>(path: string | null): Loaded<T> {
  const [state, setState] = useState<Loaded<T> & { path?: string | null }>({});
  useEffect(() => {
    if (path === null) return;
    let current = true;
    get<T>(path).then(
      (data) => current && setState({ data, path }),
      (error: unknown) => current && setState({ error: String(error), path }),
    );
    return () => {
      current = false;
    };
  }, [path]);
  return state.path === path ? state : {};
}
