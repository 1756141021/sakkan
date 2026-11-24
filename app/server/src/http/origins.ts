import { API_PORT, DEV_PORT, HOST } from '@parallel/shared';

export const loopbackHosts = (port: number) => [`${HOST}:${port}`, `localhost:${port}`];

export function canvasOrigins(dev: boolean) {
  const hosts = loopbackHosts(API_PORT);
  if (dev) hosts.push(...loopbackHosts(DEV_PORT));
  return hosts.map((host) => `http://${host}`);
}
