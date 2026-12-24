import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { siteOn } from './server.ts';
import { expect, test as base } from './site.ts';

/** A site that the other tests do not visit, and that can be switched off. */
export const test = base.extend<{ site: { url: string; stop: () => Promise<void> } }>({
    site: async ({ page }, use, { workerIndex }) => {
        const port = 5300 + workerIndex;
        const { cwd, env } = siteOn(port);
        const server = spawn('dotnet', ['JeremyEtu.dll'], { cwd, env: { ...process.env, ...env }, stdio: 'ignore' });
        const stopped = once(server, 'exit');
        const stop = async () => {
            server.kill();
            await stopped;
        };
        const url = `http://localhost:${port}`;
        const answers = () =>
            fetch(`${url}/health`).then(
                ({ ok }) => ok,
                () => false
            );
        await expect.poll(answers).toBe(true);
        await use({ url, stop });
        // A page still open would complain about the site that goes away.
        await page.goto('about:blank');
        await stop();
    },
});
