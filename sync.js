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
  return {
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
