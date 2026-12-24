// The published site, as the tests start it: each address has its own data.
import { fileURLToPath } from 'node:url';

const artifact = (path: string) => fileURLToPath(new URL(`../../../../artifacts/${path}`, import.meta.url));

export const siteOn = (port: number) => ({
    cwd: artifact('site'),
    env: {
        ASPNETCORE_URLS: `http://localhost:${port}`,
        ASPNETCORE_ENVIRONMENT: 'Production',
        GameStorage__DataPath: artifact(`site-data/${port}`),
    },
});
