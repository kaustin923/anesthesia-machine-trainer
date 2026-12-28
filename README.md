# OR Sim

Free browser practice on hospital equipment, for anesthesia, nursing, respiratory and EMS students. Each trainer has equipment drawn to look like the real thing, a patient that responds, and a grade at the end.

- `sim.html` — 3D operating room: induce, intubate, run the anesthesia machine, wake the patient (`?mode=demo`, `?tour=1`, `?drill=<id>`, `?pt=<id>`)
- `ventlab.html` — ICU ventilator, eight beds
- `pumplab.html` — infusion pump, eight beds
- `codelab.html` — monitor-defibrillator, eight cases
- `airwaylab.html` — prehospital airway and oxygen: cylinder, bag-mask, suction, airway kit, ten calls
- `review.html` — questions for clinicians: what each trainer needs an instructor to confirm
- `skills.html` — ten-question drills on five tracks
- `index.html` — landing page
- `sim.html` — 3D operating room and case flow (`?mode=demo`, `?tour=1` open straight into a mode)
- `progress.html` — saved scores, best per scenario, steps missed most
- `legal.html` — terms and privacy notice
- `platform.js` — accounts, saved scores, feedback, interest list, anonymous usage counts
- `supabase/` — database tables and access rules for the account service (`node test/backend-check.mjs` checks them against the live project with throwaway accounts)
- `machine.html` — machine-only trainer (checkout and fault drills)
- `engine.js`, `patient.js` — breathing-circuit and patient models (`node test/engine.test.js`); each trainer has its own `test/<name>.test.js` and plays itself with `?notrack=1&auto=all`
- `or3d.js`, `orscene.js`, `ormach3d.js`, `orpatient.js`, `orkit.js`, `ortex.js` — the room, built in code with generated surface textures

No build step. Serve the folder with any static file server.

## Status

Training aid with simplified patient models. Not for patient care. No clinician has reviewed the content yet.

## Credits

- Patient head: "Infinite, 3D Head Scan" by Lee Perry-Smith (Infinite-Realities), licensed CC BY 3.0, loaded from the three.js examples.
- three.js (MIT).
- All equipment is generic and modelled in code. No manufacturer designs, logos or manual text are used; alarm and screen wording is our own.
