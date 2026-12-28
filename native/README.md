# native

Parts of Rout written in [Blood](https://blood-lang.org), a young language that compiles to native code. It's an experiment: Blood is pre-alpha, so nothing in Rout depends on these to start or to work.

- `slideover` is a model, not code that ships. It describes how a panel opens above a docked app (the picture, the hole, what can go wrong halfway) and checks every order things can happen in. It found three ways to break 0.1.4, which are now in `tests/veil-test.mjs`. If you change the rules in `docks.ts` or `slideover.ts`, change them here too and see if it still holds.

`npm run native:test` downloads the version of Blood Rout uses (into `.native/`) and runs the tests.
