import js from '@eslint/js';
import globals from 'globals';

const rules = {
    ...js.configs.recommended.rules,
    'no-empty': ['error', { allowEmptyCatch: true }],
    'no-unused-vars': ['error', { args: 'none', caughtErrors: 'none', ignoreRestSiblings: true }]
};

export default [
    {
        files: ['Pages/**/*.js', 'wwwroot/js/**/*.js'],
        languageOptions: { globals: globals.browser },
        rules
    },
    {
        files: ['tests/**/*.mjs', 'tools/**/*.mjs'],
        // Tests mock browser APIs while running in Node.
        languageOptions: { globals: { ...globals.browser, ...globals.node } },
        rules
    }
];
