/**
 * What the site says about itself (/api/config): where the Game frame is served, the limits a
 * Game is held to, which are the Playtest's and the site's own numbers (server/src/games.ts,
 * GAME_LIMITS), and how long what a visitor types may be. Fetched once per page and shared, so no page keeps a copy of a limit of its own.
 */
import { useEffect, useState } from "react";
import type { GameLimits } from "./make/rules.js";

export interface SiteConfig {
  readonly frameUrl: string;
  readonly limits: GameLimits;
  /** How long what a visitor types may be, in characters: the server's own numbers, which it enforces. */
  readonly lengths: { readonly displayNameMin: number; readonly displayNameMax: number; readonly descriptionMax: number; readonly profileDescriptionMax: number; readonly ideaMax: number; readonly noteMax: number };
  /** Whether the site's AI maker is on: a model and a key secret are both set on the server. */
  readonly aiMaker: boolean;
}

let loading: Promise<SiteConfig> | undefined;
/** The config once it has arrived, so a part of a page drawn later has it on its first draw. */
let loaded: SiteConfig | undefined;

/** The site's config. A failed fetch isn't kept, so the next call tries again. */
export function siteConfig(): Promise<SiteConfig> {
  loading ??= fetch("/api/config")
    .then((response) => {
      if (!response.ok) throw new Error(`The site's config couldn't be loaded (${response.status}).`);
      return response.json() as Promise<SiteConfig>;
    })
    .then((config) => (loaded = config))
    .catch((error: unknown) => {
      loading = undefined;
      throw error;
    });
  return loading;
}

/**
 * The site's config, for a page to draw with: undefined while it is being fetched, null if it
 * couldn't be loaded. A page that only reads a limit from it (`config?.lengths.ideaMax`) works
 * without one: the server enforces every limit itself.
 */
export function useSiteConfig(): SiteConfig | null | undefined {
  const [config, setConfig] = useState<SiteConfig | null | undefined>(loaded);
  useEffect(() => {
    let current = true;
    siteConfig().then(
      (found) => current && setConfig(found),
      () => current && setConfig(null),
    );
    return () => {
      current = false;
    };
  }, []);
  return config;
}

/** Whether the site's AI maker is on: null while the config is being fetched; off if it couldn't be. */
export function useAiMaker(): boolean | null {
  const config = useSiteConfig();
  return config === undefined ? null : (config?.aiMaker ?? false);
}
