import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { razorFiles, razorViolations } from '../../tools/lint-razor.ts';

void test('a clean component has no violation', () => {
    assert.deepEqual(razorViolations('@page "/"\n<h1>Accueil</h1>\n'), []);
});

void test('each .editorconfig and .gitattributes rule is enforced with its line', () => {
    assert.deepEqual(razorViolations('\uFEFF<h1>x</h1>\n'), [
        'ligne 1 : BOM UTF-8 interdit (charset = utf-8 dans .editorconfig)',
    ]);
    assert.deepEqual(razorViolations('<h1>x</h1>\r\n'), [
        'ligne 1 : fins de ligne CRLF interdites (eol = lf dans .gitattributes)',
    ]);
    assert.deepEqual(razorViolations('<div>\n\t<p>x</p>\n</div>\n'), [
        'ligne 2 : tabulation interdite (indent_style = space dans .editorconfig)',
    ]);
    assert.deepEqual(razorViolations('<p>x</p>  \n<p>y</p>\n'), ['ligne 1 : espace en fin de ligne interdit']);
});

void test('a missing final newline is reported', () => {
    assert.deepEqual(razorViolations('<p>x</p>'), ['fin de fichier : retour à la ligne final manquant']);
});

void test('the search finds the Razor components of the solution, and all of them are clean', () => {
    const root = fileURLToPath(new URL('../../../../', import.meta.url));
    const files = razorFiles(root);
    assert.ok(files.length > 0, 'no .razor file found: the check would pass without checking anything');
    assert.ok(
        files.every((file) => !file.includes('/bin/') && !file.includes('/obj/')),
        'generated folders are excluded'
    );
    const failures = files.flatMap((file) =>
        razorViolations(readFileSync(join(root, file), 'utf8')).map((message) => `${file} ${message}`)
    );
    assert.deepEqual(failures, []);
});
