# First release

Steps are in build order. The app works after every step.

- [ ] **See any project as a 3D scene**: Run `diorama <directory>`, wait while Claude reads the project and writes a Three.js scene, then open the printed localhost URL and orbit around it. The scene is Claude's own choice of visual form, with labeled parts.
- [ ] **Reopen a scene instantly**: Run `diorama` again on the same directory and get the saved scene from `~/Projects/diorama-scenes` without waiting. A `--regenerate` flag makes a new one.
- [ ] **Get a working scene even when the first attempt is broken**: If the scene fails to load or throws an error, diorama sends the error to Claude and the viewer reloads with the fixed version. If repair keeps failing, the viewer shows the error.
- [ ] **Explore a scene through interactions that fit the service**: Each scene offers the interactions Claude judged useful for that service, such as clicking a part to see its purpose and source files, playing a request step by step, or following a guided tour.
- [ ] **Follow progress while a scene is generated**: Open the URL right away and watch what Claude is reading and building, then see the scene appear when it is ready.
