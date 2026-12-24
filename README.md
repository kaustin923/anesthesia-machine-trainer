# OR Sim

A browser operating room for practising anesthesia induction. You act as the anesthesia provider: read the chart, calculate doses, induce, secure the airway, run the anesthesia machine, and get graded.

- `index.html` — 3D operating room and case flow
- `machine.html` — machine-only trainer (checkout and fault drills)
- Optional patient complications: laryngospasm after induction, difficult mask ventilation, esophageal intubation (start screen)
- `engine.js`, `patient.js` — breathing-circuit and patient models (`node test/engine.test.js`)
- `or3d.js`, `orscene.js`, `ormach3d.js`, `orpatient.js`, `orkit.js`, `ortex.js` — the room, built in code with generated surface textures

No build step. Serve the folder with any static file server.

## Status

Educational prototype with simplified physiology. Not for clinical use. Content has not yet been reviewed by a practising anesthesia provider.

## Credits

- Patient head: "Infinite, 3D Head Scan" by Lee Perry-Smith (Infinite-Realities), licensed CC BY 3.0, loaded from the three.js examples.
- three.js (MIT).
- All equipment is generic and modelled in code. No manufacturer designs, logos or manual text are used.
