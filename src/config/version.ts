import { readFileSync } from 'node:fs';

const pkg = JSON.parse(readFileSync('package.json', 'utf8')) as { version: string; name: string };

export const appVersion = pkg.version;
export const appName = pkg.name;
