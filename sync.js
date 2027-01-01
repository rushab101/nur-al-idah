"use strict";
// Talks to Firebase. Loaded only when the reader opens the Sync box or has already signed in.
// These values identify the project and are public by design; the database rules are what protect the data:
//   match /users/{uid} { allow read, write: if request.auth != null && request.auth.uid == uid; }
window.NurCloud = (async () => {
  const base = "https://www.gstatic.com/firebasejs/13.5.1/firebase-";
  const [{ initializeApp }, A, F] = await Promise.all(["app", "auth", "firestore"].map((m) => import(`${base}${m}.js`)));
  const app = initializeApp({
    apiKey: "AIzaSyC-zcDZ1blXyLDkaKuOlqduK_X8oM_iLEA",
    authDomain: "nur-al-idah.firebaseapp.com",
    projectId: "nur-al-idah",
    appId: "1:957321556366:web:c98fd5d1eb4e84d5e6b4df",
  });
  const auth = A.getAuth(app), db = F.getFirestore(app);
  const ref = (uid) => F.doc(db, "users", uid);
  // Ask AI. The libraries load with the first question. App Check proves to Google that the request comes
  // from this website; the site key below is public by design and works only on this site's domain.
  let ai = null;
  const loadAI = () => ai ||= (async () => {
    const [C, G] = await Promise.all(["app-check", "ai"].map((m) => import(`${base}${m}.js`)));
    C.initializeAppCheck(app, { provider: new C.ReCaptchaEnterpriseProvider("6LcLKFYuAAAAALhHnCny0Ihe3oIaM3YnQ24ZNZCv"), isTokenAutoRefreshEnabled: false });
    const service = G.getAI(app, { backend: new G.GoogleAIBackend() });
    return (model, system) => G.getGenerativeModel(service, { model, systemInstruction: system, generationConfig: { temperature: 0.2, maxOutputTokens: 8192, thinkingConfig: { thinkingLevel: "LOW" } } }, { timeout: 90000 });
  })();
  // Tries the models in order. One that is out of free quota, busy, silent or gone hands over to the next,
  // and a silent one goes to the back of the line for a while.
  const SILENCE = 12000, REST = 600000, silent = new Map();
  async function generate({ models, system, contents, onText }) {
    let make, failure;
    try { make = await loadAI(); } catch (err) { ai = null; throw err; }
    const resting = (name) => Date.now() - (silent.get(name) ?? -Infinity) < REST;
    for (const name of [...models.filter((m) => !resting(m)), ...models.filter(resting)]) {
      let text = "", timer, tooLong;
      const stop = new AbortController();
      const waited = new Promise((_, fail) => { tooLong = () => { fail(Object.assign(new Error("no answer in time"), { code: "silent" })); stop.abort(); }; });
      const heard = () => { clearTimeout(timer); timer = setTimeout(tooLong, SILENCE); };
      waited.catch(() => {});
      try {
        heard();
        const { stream, response } = await Promise.race([make(name, system).generateContentStream({ contents }, { signal: stop.signal }), waited]);
        response.catch(() => {});
        const parts = stream[Symbol.asyncIterator]();
        for (let step; !(step = await Promise.race([parts.next(), waited])).done;) { heard(); text += step.value.text(); if (text) onText(text); }
        if (text.trim()) { silent.delete(name); return { text, model: name }; }
        failure ||= Object.assign(new Error("empty answer"), { code: "empty" });
      } catch (err) {
        const status = err.customErrorData?.status;
        if (err.code === "silent") silent.set(name, Date.now());
        else if (![404, 429, 500, 503].includes(status)) throw err;
        if (!failure || status === 429) failure = err; // running out of quota is the useful thing to report
        console.info("Ask:", name, status || err.code);
      } finally { clearTimeout(timer); }
    }
    throw failure;
  }

  return {
    generate,
    onUser: (cb) => A.onAuthStateChanged(auth, cb),
    signIn: () => {
      const google = new A.GoogleAuthProvider();
      google.setCustomParameters({ prompt: "select_account" });
      return A.signInWithPopup(auth, google);
    },
    signOut: () => A.signOut(auth),
    listen: (uid, cb, fail) => F.onSnapshot(ref(uid), (s) => cb(s.data() || null), fail),
    // pick(saved) returns the fields to add to what is saved, or null for nothing.
    push: (uid, pick) => F.runTransaction(db, async (t) => {
      const change = pick((await t.get(ref(uid))).data() || null);
      if (change) t.set(ref(uid), change, { merge: true });
    }),
  };
})();
