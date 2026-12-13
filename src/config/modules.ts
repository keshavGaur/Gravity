/**
 * Known product modules and their submodules.
 *
 * Event ingestion rejects any `module` that is not a key here (case-insensitive).
 * Submodules are listed for reference/reporting; they are not enforced yet.
 *
 * PLACEHOLDER ENTRIES: replace with the real module list from the product team.
 */
export const MODULES = {
  recruit: ['requisition', 'candidate', 'interview', 'offer'],
  work_life: ['feed', 'recognition', 'survey'],
  admin_portal: ['user_management', 'settings', 'roles'],
  core_hr: ['employee_profile', 'org_chart'],
  leave: ['apply', 'approve', 'balance'],
  attendance: ['check_in', 'regularize'],
} as const satisfies Record<string, readonly string[]>;

export type ModuleName = keyof typeof MODULES;

/** In-memory lookup built once at startup: module -> set of submodules. */
export const MODULE_MAP: ReadonlyMap<string, ReadonlySet<string>> = new Map(
  Object.entries(MODULES).map(([moduleName, submodules]) => [
    moduleName.toLowerCase(),
    new Set<string>(submodules.map((submodule) => submodule.toLowerCase())),
  ]),
);

export function normalizeModuleName(name: string): string {
  return name.trim().toLowerCase();
}

export function isKnownModule(name: string): boolean {
  return MODULE_MAP.has(normalizeModuleName(name));
}

export function getSubmodules(name: string): ReadonlySet<string> | undefined {
  return MODULE_MAP.get(normalizeModuleName(name));
}
