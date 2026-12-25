const BASE = '/api/immersive/';

async function answerOf(path: string, request?: RequestInit) {
    const response = await fetch(BASE + path, request);
    if (!response.ok) throw new Error(`${path}: ${response.status}`);
    return response;
}

export async function getJson<T>(path: string) {
    const response = await answerOf(path);
    return (await response.json()) as T;
}

export const postJson = (path: string, body: object) =>
    answerOf(path, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
    });
