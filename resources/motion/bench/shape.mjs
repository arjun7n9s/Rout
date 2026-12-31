// Builds a model from an agent's script, in a worker: a script that never ends is ended with it. The shapes are made by
// Sculta (MIT), which Rout fetches the first time somebody wants a model.
onmessage = async ({ data: { lib, wasm, code, topic } }) => {
  try {
    const { loadSculta } = await import(lib);
    const engine = await loadSculta(fetch(wasm));
    if (topic) {
      postMessage({ words: engine.specTopic(topic) });
      return;
    }
    const session = engine.createSession();
    const seen = session.eval(code, { strict: false });
    const parts = Object.entries(seen.parts).map(([name, { tris }]) => ({ name, tris }));
    if (!parts.length) {
      throw new Error(seen.ok ? 'The script makes no part: give at least one a name, like cup = cyl(0.5, 1).' : seen.text);
    }
    // Open or folded shapes can be filmed all the same. Whoever wrote them should know.
    const open = Object.entries(seen.parts).filter(([, one]) => !one.watertight).map(([name]) => name);
    const { text } = session.lint({ profile: 'visual' });
    const glb = session.exportSceneBytes('glb');
    postMessage({ glb, parts, notes: [open.length ? `${open.join(', ')}: not a closed shape, light may fall through it.` : '', ...seen.warnings, text].filter(Boolean).join('\n') }, [glb.buffer]);
  } catch (error) {
    postMessage({ error: String(error?.message ?? error) });
  }
};
