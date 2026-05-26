import { first, list } from "./userscript.js";

export function createManifest(config, scripts, target, identity, assets = {}) {
  const permissions = new Set(config.browserDefaults.permissions || []);
  const hostPermissions = new Set(config.browserDefaults.hostPermissions || []);
  const webAccessibleResources = new Set(assets.webAccessibleResources || []);

  for (const script of scripts) {
    for (const grant of list(script.meta.grant)) {
      mapGrant(grant, permissions);
    }
    for (const match of script.contentScript.matches) hostPermissions.add(match);
    for (const exclude of script.contentScript.exclude_matches || []) hostPermissions.add(exclude);
  }

  const manifest = {
    manifest_version: 3,
    name: config.name,
    version: normalizeVersion(config.version),
    description: config.description || first(scripts[0]?.meta.description) || "Built with userext.",
    content_scripts: scripts.map((script) => script.contentScript),
    permissions: [...permissions].sort(),
    host_permissions: [...hostPermissions].sort()
  };

  if (config.homepageUrl) manifest.homepage_url = config.homepageUrl;
  if (config.author) manifest.author = config.author;

  if (Object.keys(assets.icons || {}).length) {
    manifest.icons = assets.icons;
  }

  if (webAccessibleResources.size) {
    manifest.web_accessible_resources = [
      {
        resources: [...webAccessibleResources].sort(),
        matches: [...hostPermissions].sort().length ? [...hostPermissions].sort() : ["<all_urls>"]
      }
    ];
  }

  if (assets.hasLocales) manifest.default_locale = config.defaultLocale || "en";

  if (target === "firefox") {
    manifest.browser_specific_settings = {
      gecko: {
        id: identity.ids.firefoxAddonId,
        strict_min_version: "109.0"
      }
    };
  }

  if (target === "safari") {
    manifest.browser_specific_settings = {
      safari: {
        strict_min_version: "17.0"
      }
    };
    manifest.name = `${config.name} Safari`;
  }

  const merged = deepMerge(manifest, targetManifestOverrides(config, target));
  if (merged.action && Object.keys(assets.icons || {}).length && !merged.action.default_icon) {
    merged.action = {
      default_icon: assets.icons,
      ...merged.action
    };
  }

  return pruneEmpty(merged);
}

function mapGrant(grant, permissions) {
  if (!grant || grant === "none") return;
  if (grant === "GM_xmlhttpRequest") permissions.add("webRequest");
  if (grant === "GM_setValue" || grant === "GM_getValue" || grant === "GM_deleteValue" || grant === "GM_listValues") {
    permissions.add("storage");
  }
  if (grant.startsWith("GM_")) permissions.add("scripting");
}

function normalizeVersion(value) {
  const version = String(value || "0.1.0").match(/\d+(\.\d+){0,3}/)?.[0] || "0.1.0";
  return version.split(".").slice(0, 4).join(".");
}

function targetManifestOverrides(config, target) {
  return deepMerge(config.manifest || {}, config.targetOverrides?.[target]?.manifest || {});
}

function deepMerge(base, override) {
  if (!override || typeof override !== "object" || Array.isArray(override)) return base;
  const result = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (
      value &&
      typeof value === "object" &&
      !Array.isArray(value) &&
      result[key] &&
      typeof result[key] === "object" &&
      !Array.isArray(result[key])
    ) {
      result[key] = deepMerge(result[key], value);
    } else {
      result[key] = value;
    }
  }
  return result;
}

function pruneEmpty(value) {
  return Object.fromEntries(
    Object.entries(value).filter(([, entry]) => {
      if (Array.isArray(entry)) return entry.length > 0;
      if (entry && typeof entry === "object") return Object.keys(entry).length > 0;
      return entry !== undefined && entry !== "";
    })
  );
}
