# First release

Steps are in build order. The app works after every step.

- [x] **See any project as a 3D scene**: Run `diorama <directory>`, wait while Claude reads the project and writes a Three.js scene, then open the printed localhost URL and orbit around it. The scene is Claude's own choice of visual form, with labeled parts.
- [x] **Reopen a scene instantly**: Run `diorama` again on the same directory and get the saved scene from `~/Projects/diorama-scenes` without waiting. A `--regenerate` flag makes a new one.
- [x] **Get a working scene even when the first attempt is broken**: If the scene fails to load or throws an error, diorama sends the error to Claude and the viewer reloads with the fixed version. If repair keeps failing, the viewer shows the error.
- [x] **Explore a scene through interactions that fit the service**: Each scene offers the interactions Claude judged useful for that service, such as clicking a part to see its purpose and source files, playing a request step by step, or following a guided tour.
- [x] **Follow progress while a scene is generated**: Open the URL right away and watch what Claude is reading and building, then see the scene appear when it is ready.

# Reusable scene components

Claude writes less code per scene, and scenes share common interactions. Saved scenes keep working.

- [x] **Build scenes from a shared kit**: Claude gets reusable low-level pieces for what scenes keep rewriting: shapes and materials, paths with things moving along them, and text surfaces such as screens and signs. Using them is optional and raw Three.js stays available, so that scenes do not start to look alike. Compare generation time and code size before and after.
- [x] **Describe a flow once and play it anywhere**: A scene describes a message or item going from one part to another once, then uses it in walkthrough steps, buttons, and looping motion.
- [x] **Walk through the main flow in every scene**: Every scene has at least one walkthrough that follows the project's main flow step by step. Each step zooms in on the relevant parts, plays the animation, and explains what is happening in a short paragraph, with buttons for the next and previous steps.
