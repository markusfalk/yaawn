import { ValidationError } from "./errors.js";
import { contain } from "./paths.js";
import { JsonLocation, readJsonDocument, readObject, readString } from "./strict-json.js";

/** The package manifest inside the package root. */
export const PACKAGE_MANIFEST = "package.json";

const VERSION_PATTERN = /^[0-9A-Za-z.+-]+$/;
const PACKAGE_NAME_PATTERN = /^(@[a-z0-9-~][a-z0-9-._~]*\/)?[a-z0-9-~][a-z0-9-._~]*$/;

/** Reads the version field of the package manifest. */
export function readPackageVersion(packageRoot: string): string {
  return readManifestField(packageRoot, "version", VERSION_PATTERN);
}

/** Reads the name field of the package manifest; a missing name fails instead of guessing the npm uninstall command. */
export function readPackageName(packageRoot: string): string {
  return readManifestField(packageRoot, "name", PACKAGE_NAME_PATTERN);
}

function readManifestField(packageRoot: string, key: string, pattern: RegExp): string {
  const manifestPath = contain(packageRoot, PACKAGE_MANIFEST);
  const at = new JsonLocation(PACKAGE_MANIFEST);
  const manifest = readObject(readJsonDocument(manifestPath, PACKAGE_MANIFEST), at);
  const value = Object.hasOwn(manifest, key) ? readString(manifest[key], at.key(key)) : "";
  if (value === "") {
    throw new ValidationError(PACKAGE_MANIFEST, key, "is required");
  }
  if (!pattern.test(value)) {
    throw new ValidationError(PACKAGE_MANIFEST, key, "has an invalid format");
  }
  return value;
}
