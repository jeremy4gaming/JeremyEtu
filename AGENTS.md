# Working in this repository

The site of a .NET developer: content pages in plain HTML, two games and a drawing tool, on ASP.NET Core 11, Blazor and Three.js. Read `README.md` for
the choices and the structure, `docs/maintenance.md` for the checks and for what changes together, `docs/jeux.md` for the games.

## Language

- Code, comments and this file are in English. Pages, documentation and commit messages are in French: « tu », short sentences, French typography.
- No semicolon in a French text, nor a long dash: they read as written by a machine. Make two sentences, or join them with a word.
- On the site, a no-break space (⌥ Space on a Mac) comes before `: ! ? » %` and after `«`: no line may start with a colon.
- A comment says why the code is that way. No ticket, no author, no history: Git has them.

## Code

- The analyzers are errors, for C# as for TypeScript. Fix the code, do not silence the rule.
- Server: a feature keeps its endpoints, its entities and its rules together in `Features/<Name>/`. What serves them all is in `Infrastructure/`.
- TypeScript: files in kebab-case, no `enum` nor `namespace`, because Node runs the tests on the files as they are. What does not need the browser stays in
  pure modules.
- A page loads Blazor only if something is played in it (`[Island(...)]`). A run never waits for .NET: the script holds the loop.
- No inline style or script, nothing from another site: the content security policy refuses them.
- No dependency for what .NET or the browser already does. The versions are in three files only: `global.json`, `Directory.Packages.props`, `package.json`.

## Before saying it is done

- Run the checks of `docs/maintenance.md`; for a small change, those of the part you touched.
- Open the page: 320 and 1440 pixels wide, light and dark, with a keyboard, and an empty console.
- Do not push or publish unless you are asked to.
