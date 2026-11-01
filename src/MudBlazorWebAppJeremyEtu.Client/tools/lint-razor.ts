// Garde-fou des composants Razor (.razor). Ni Prettier ni dotnet format ne lisent ce format, donc aucun
// formateur n'est disponible ; ce contrôle applique les règles de .editorconfig à chaque composant du dépôt.
// La syntaxe et les règles Blazor restent vérifiées par le compilateur Razor pendant dotnet build.

import { globSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const rules: Array<[string, (line: string) => boolean]> = [
    ['BOM UTF-8 interdit (charset = utf-8 dans .editorconfig)', (line) => line.startsWith('\uFEFF')],
    ['fins de ligne CRLF interdites (eol = lf dans .gitattributes)', (line) => line.includes('\r')],
    ['tabulation interdite (indent_style = space dans .editorconfig)', (line) => line.includes('\t')],
    ['espace en fin de ligne interdit', (line) => /[ \t]$/.test(line)],
];

export function razorViolations(text: string): string[] {
    const messages: string[] = [];
    const lines = text.split('\n');
    for (const [message, violated] of rules) {
        lines.forEach((line, index) => {
            if (violated(line)) messages.push(`ligne ${index + 1} : ${message}`);
        });
    }
    if (text.length > 0 && !text.endsWith('\n')) messages.push('fin de fichier : retour à la ligne final manquant');
    return messages;
}

export function razorFiles(root: string): string[] {
    return globSync('**/*.razor', {
        cwd: root,
        exclude: ['**/bin/**', '**/obj/**', '**/node_modules/**'],
    }).sort();
}

function main() {
    const root = fileURLToPath(new URL('../../../', import.meta.url));
    const failures: string[] = [];
    for (const file of razorFiles(root)) {
        const text = readFileSync(join(root, file), 'utf8');
        for (const message of razorViolations(text)) failures.push(`${file} ${message}`);
    }
    if (failures.length > 0) {
        console.error(failures.join('\n'));
        process.exitCode = 1;
    }
}

if (process.argv[1] !== undefined && import.meta.url === pathToFileURL(process.argv[1]).href) main();
