// Read-only check against official stable releases. Run this deliberately (or
// weekly in CI); normal builds remain reproducible and never fetch "latest" code.
import { readFileSync } from 'node:fs';
import { readProperties, resolveProperty } from './msbuild-properties.ts';
import { required } from '../Scripts/shared/required.ts';

const root = new URL('../../../', import.meta.url);
const client = new URL('../', import.meta.url);

async function getJson<T>(url: string): Promise<T> {
    const response = await fetch(url, { signal: AbortSignal.timeout(20_000) });
    if (!response.ok) throw new Error(`${url}: HTTP ${response.status}`);
    return response.json() as Promise<T>;
}

function row(dependency: string, configured: string | undefined, currentStable: string | undefined) {
    return { dependency, configured, currentStable, status: configured === currentStable ? 'OK' : 'UPDATE' };
}

async function check() {
    const global = JSON.parse(readFileSync(new URL('global.json', root), 'utf8'));
    const packages = readFileSync(new URL('Directory.Packages.props', root), 'utf8');
    const pkg = JSON.parse(readFileSync(new URL('package.json', client), 'utf8'));
    const properties = readProperties(packages);
    const aspnetVersion = packages.match(/<AspNetCoreVersion>([^<]+)<\/AspNetCoreVersion>/)?.[1];
    if (!aspnetVersion) throw new Error('The centralized ASP.NET Core version is missing.');
    const aspnet = resolveProperty(aspnetVersion, properties);
    const packageVersions = [...packages.matchAll(/<PackageVersion\s+Include="([^"]+)"\s+Version="([^"]+)"/g)]
        .map(([, name, version]) => ({
            name: required(name, 'PackageVersion Include'),
            version: required(version, 'PackageVersion Version'),
        }))
        .filter(({ name }) => !name.startsWith('Microsoft.AspNetCore.'));
    const requests = [
        getJson<{ 'latest-sdk': string; 'latest-release': string }>(
            'https://builds.dotnet.microsoft.com/dotnet/release-metadata/11.0/releases.json'
        ).then((releases) => [
            row('.NET 11 SDK', global.sdk.version, releases['latest-sdk']),
            row('ASP.NET Core / Blazor 11', aspnet, releases['latest-release']),
        ]),
        ...packageVersions.map(async ({ name, version }) => {
            const data = await getJson<{ versions: string[] }>(
                `https://api.nuget.org/v3-flatcontainer/${name.toLowerCase()}/index.json`
            );
            return [
                row(
                    name,
                    resolveProperty(version, properties),
                    data.versions.filter((value) => !value.includes('-')).at(-1)
                ),
            ];
        }),
        ...Object.entries<string>({ ...pkg.dependencies, ...pkg.devDependencies }).map(async ([name, version]) => {
            const data = await getJson<{ version: string }>(
                `https://registry.npmjs.org/${encodeURIComponent(name)}/latest`
            );
            return [row(name, version, data.version)];
        }),
    ];
    const rows = (await Promise.all(requests)).flat();
    console.table(rows);
    if (rows.some((result) => result.status !== 'OK')) {
        console.error(
            'Update the pinned versions, refresh the lockfiles/browser maps, then run the full validation suite.'
        );
        process.exitCode = 1;
    }
}

try {
    await check();
} catch (error) {
    console.error(`Cannot verify current stable releases: ${error instanceof Error ? error.message : String(error)}`);
    process.exitCode = 1;
}
