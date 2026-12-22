# diorama

Point diorama at a directory containing an application or service, and it generates an interactive 3D representation of how that service works. It is a personal tool for understanding codebases: Claude Code reads the project, decides which visual form explains it best, and writes a custom Three.js scene for it, which diorama serves in a local web viewer.

## Usage

Requires Node 24, pnpm, and a logged-in Claude Code CLI.

```bash
pnpm install
./src/cli.ts <directory>
```

The first run on a directory generates its scene, which takes a few minutes, and saves it in `~/Projects/diorama-scenes`. Open the printed URL right away to see what Claude reads and to watch the scene grow part by part while Claude writes it. The interactions work when the scene is complete. Later runs reopen the saved scene. Add `--regenerate` to replace it with a new one.

To get a scene that answers a question about the project, add the question in quotes:

```bash
./src/cli.ts <directory> "How does this handle failed payments?"
```

Each question gets its own saved scene, next to the scene of the whole project. Ask it again in the same words to reopen it. `--regenerate` and `--export` work on that scene when you give the question with them.

Drag to orbit and scroll to zoom. The first button in the top left corner starts a walkthrough of the project's main flow, or of the answer to your question. Each step zooms in on the parts involved, plays what happens, and explains it, with buttons for the next and previous steps. Each scene also has the interactions Claude chose for that project: click a part to see its purpose and source files, or use the other buttons to play more walkthroughs or try something out. Scenes saved before these interactions existed need `--regenerate` to get them.

If the scene fails in the viewer, Claude gets the error and the viewer reloads with the fixed scene. After three repairs, the viewer shows the error instead. Run `diorama` again to retry.

Scenes can use a shared kit from `src/viewer/kit.js` for shapes and materials, paths with things moving along them, surfaces with text, and flows. A flow describes once how a message or item goes from part to part, and walkthrough steps, buttons, and looping motion can all play it. Saved scenes call the kit of the installed version, so changes to it must keep them working.

To share a scene, export the saved scene as a single HTML file:

```bash
./src/cli.ts --export scene.html <directory>
```

The file contains the scene, the viewer, and Three.js, so it opens without diorama or a network connection. It has the same interactions, but Claude cannot repair errors in it. It includes everything the scene says about the project, so check it before sharing.

Run `pnpm link --global` to get the `diorama` command. The tests use an installed Google Chrome.

## Planned features for the first version

- **One command:** run `diorama <directory>` to analyze a project and get a localhost URL for its scene.
- **Any language or framework:** analysis runs through the Claude Code CLI (`claude -p`) with its existing login, so there are no language-specific parsers and no API key.
- **A scene designed for each service:** Claude writes the Three.js code itself and is free to choose the visual form, whether that is an architecture map, a working machine, or something else.
- **Interactions that fit the service:** beyond orbiting and zooming, each scene offers what makes sense for its subject, such as inspecting parts, playing flows step by step, or a guided tour.
- **Automatic repair:** when a generated scene fails to load or run, the error goes back to Claude to fix.
- **Live progress:** the URL opens right away and shows what Claude is reading, then the scene as it is being built, until it is ready.
- **Saved scenes:** scenes are kept in `~/Projects/diorama-scenes`, keyed by project path, so they reopen instantly and the analyzed project is left untouched.

## Planned stack

TypeScript, pnpm, and Three.js.
