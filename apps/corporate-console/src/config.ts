export interface AppConfig {
  apiUrl: string;
  organizationSlug: string;
  /** Where store staff sign in (for invitation links). Optional. */
  franchisePortalUrl: string | null;
  /** Names of required settings that are missing. */
  missing: string[];
}

export function readConfig(env: Record<string, string | boolean | undefined>): AppConfig {
  const apiUrl = String(env.VITE_TOGIVA_API_URL ?? "").replace(/\/+$/, "");
  const organizationSlug = String(env.VITE_TOGIVA_ORGANIZATION_SLUG ?? "");
  const missing = [!apiUrl && "VITE_TOGIVA_API_URL", !organizationSlug && "VITE_TOGIVA_ORGANIZATION_SLUG"].filter(Boolean) as string[];
  const franchisePortalUrl = String(env.VITE_FRANCHISE_PORTAL_URL ?? "").replace(/\/+$/, "") || null;
  return { apiUrl, organizationSlug, franchisePortalUrl, missing };
}
