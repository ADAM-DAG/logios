// Keep the sealed format compatible with backend/src/profile.rs.
import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const file = "profile-key.json";
const box = "profileSecretsV1";
const settings = "settings.json";
const devices = ["devices", "widgetDevices"];
const destination = (s) =>
  JSON.stringify([s.url, s.endpoint, s.auth, s.localApp, s.repo, s.tokenId]);

export function profileProtection(home, read, save) {
  function key(create) {
    let value = read(file, null);
    if (create && value === null) {
      for (const name of [settings, "web-push.json", "chatgpt.json"]) {
        if (Object.hasOwn(read(name, null) ?? {}, box))
          throw Error("Restore the original profile-key.json");
      }
      value = randomBytes(32).toString("hex");
      writeFileSync(join(home, file), JSON.stringify(value), {
        mode: 0o600, flag: "wx", flush: true,
      });
    }
    if (typeof value !== "string" || !/^[0-9a-f]{64}$/.test(value))
      throw Error("Missing or invalid profile-key.json");
    return Buffer.from(value, "hex");
  }

  function seal(name, value) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv("aes-256-gcm", key(true), nonce);
    cipher.setAAD(Buffer.from(box + ":" + name));
    return Buffer.concat([
      nonce, cipher.update(JSON.stringify(value)), cipher.final(), cipher.getAuthTag(),
    ]).toString("base64url");
  }

  function open(name, encoded) {
    const data = Buffer.from(encoded, "base64url");
    if (data.length <= 28) throw Error("Invalid credential");
    const cipher = createDecipheriv("aes-256-gcm", key(false), data.subarray(0, 12));
    cipher.setAAD(Buffer.from(box + ":" + name));
    cipher.setAuthTag(data.subarray(-16));
    return JSON.parse(Buffer.concat([
      cipher.update(data.subarray(12, -16)), cipher.final(),
    ]).toString("utf8"));
  }

  function saveSettings(state) {
    const copy = structuredClone(state);
    if (Object.hasOwn(copy, box)) throw Error("Invalid settings");
    const credentials = {};
    for (const [id, config] of Object.entries(copy.plugins ?? {})) {
      if (id === "mail" || !config.secret) continue;
      credentials.plugins ??= Object.create(null);
      credentials.plugins[id] = {
        destination: JSON.parse(destination(config)), secret: config.secret,
      };
      delete config.secret;
    }
    for (const field of devices) {
      if (copy[field]?.length) {
        credentials[field] = copy[field];
        copy[field] = [];
      }
    }
    if (Object.keys(credentials).length) copy[box] = seal(settings, credentials);
    save(settings, copy);
  }

  function unlock(state) {
    const migrate = Object.entries(state.plugins ?? {}).some(
      ([id, config]) => id !== "mail" && config.secret,
    ) || devices.some((field) => state[field]?.length);
    if (!Object.hasOwn(state, box)) return migrate;
    const credentials = open(settings, state[box]);
    for (const [id, saved] of Object.entries(credentials.plugins ?? {})) {
      const config = state.plugins[id];
      if (!config || Object.hasOwn(config, "secret") ||
          destination(config) !== JSON.stringify(saved.destination))
        throw Error("Connector changed");
      config.secret = saved.secret;
    }
    for (const field of devices) {
      if (credentials[field]) {
        if (state[field]?.length || !Array.isArray(credentials[field]))
          throw Error("Ambiguous notification settings");
        state[field] = credentials[field];
      }
    }
    delete state[box];
    return migrate;
  }

  function readPrivate(name) {
    const value = read(name, null);
    return Object.hasOwn(value ?? {}, box) ? open(name, value[box]) : value;
  }

  function savePrivate(name, value) {
    save(name, value === null ? null : { [box]: seal(name, value) });
  }

  function migratePrivate(name) {
    const value = read(name, null);
    if (value && !Object.hasOwn(value, box)) savePrivate(name, value);
  }

  return { saveSettings, unlock, readPrivate, savePrivate, migratePrivate };
}
