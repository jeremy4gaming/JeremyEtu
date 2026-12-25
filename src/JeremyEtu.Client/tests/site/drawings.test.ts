import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { drawings, fileOf } from '../../tools/draw.ts';

void test('the drawings sent by the server are the first state of the scripts', () => {
    for (const [name, markup] of Object.entries(drawings())) {
        assert.ok(readFileSync(fileOf(name), 'utf8') === markup, `${name}: run npm run draw`);
    }
});

void test('the drawings need no inline style, which the pages forbid', () => {
    for (const [name, markup] of Object.entries(drawings())) {
        assert.doesNotMatch(markup, /style=|<style|<script|on\w+=/, name);
    }
});
