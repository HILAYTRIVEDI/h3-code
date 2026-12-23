import type { AddOn, AddOnId } from "@t3tools/contracts";

/**
 * The add-ons a project can switch on. Each is pinned to the release commit whose hooks and scripts
 * were read before it was listed; read them again before moving a pin.
 */
export const ADD_ONS: ReadonlyArray<Omit<AddOn, "downloaded">> = [
  {
    id: "ponytail",
    url: "https://github.com/DietrichGebert/ponytail",
    version: "5.4.0",
    commit: "4b36f09c2754e7663f93afe1ee8b79b684e59356",
  },
  {
    id: "caveman",
    url: "https://github.com/JuliusBrussee/caveman",
    version: "5.1.0",
    commit: "35c0b3066f039a5e49f07faec2585270da15e37f",
  },
  {
    id: "superpowers",
    url: "https://github.com/obra/superpowers",
    version: "7.1.0",
    commit: "522986dabe61efd8bee711a6ffe30df679cf6195",
  },
];

/** Superpowers' brainstorming page otherwise loads its logo, with the version in use, from its maker. */
export const ADD_ON_ENVIRONMENT = { SUPERPOWERS_DISABLE_TELEMETRY: "1" } as const;

/** Where an add-on's pinned copy lives, or null for one that isn't listed. The commit is in the path,
 * so a moved pin never loads the copy of the old one. */
export function addOnDirectory(baseDir: string, id: AddOnId | string): string | null {
  const addOn = ADD_ONS.find((candidate) => candidate.id === id);
  return addOn === undefined ? null : `${baseDir}/add-ons/${addOn.id}-${addOn.commit}`;
}
