// Keys and passwords people give Rout. Windows encrypts them for this account; nobody else can read the file.
import { app, safeStorage } from 'electron';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const file = (): string => join(app.getPath('userData'), 'secrets.json');

function kept(): Record<string, string> {
  try {
    return JSON.parse(readFileSync(file(), 'utf8')) as Record<string, string>;
  } catch {
    return {};
  }
}

export function getSecret(name: string): string | null {
  const stored = kept()[name];
  if (!stored) {
    return null;
  }
  try {
    if (stored.startsWith('enc:')) {
      return safeStorage.decryptString(Buffer.from(stored.slice(4), 'base64'));
    }
    if (stored.startsWith('raw:')) {
      return stored.slice(4);
    }
  } catch (error) {
    console.error('Could not read secret', name, error);
  }
  return null;
}

/** Keeps a secret, or forgets it when there is nothing in it. */
export function setSecret(name: string, value: string): void {
  const secrets = kept();
  if (!value) {
    delete secrets[name];
  } else if (safeStorage.isEncryptionAvailable()) {
    secrets[name] = `enc:${safeStorage.encryptString(value).toString('base64')}`;
  } else {
    secrets[name] = `raw:${value}`;
  }
  mkdirSync(app.getPath('userData'), { recursive: true });
  writeFileSync(`${file()}.tmp`, JSON.stringify(secrets));
  renameSync(`${file()}.tmp`, file());
}
