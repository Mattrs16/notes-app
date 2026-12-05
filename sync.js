import { initializeApp } from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js';
import {
  getAuth,
  GoogleAuthProvider,
  signInWithPopup,
  signInWithRedirect,
  getRedirectResult,
  onAuthStateChanged,
  signOut
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js';
import {
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  doc,
  setDoc,
  onSnapshot
} from 'https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js';

export function initCloudSync(bridge) {
  const cfg = window.FIREBASE_CONFIG;
  if (!cfg || !cfg.apiKey || !cfg.authDomain || !cfg.projectId) {
    return null;
  }

  const app = initializeApp(cfg);
  const auth = getAuth(app);
  let db;
  try {
    db = initializeFirestore(app, {
      localCache: persistentLocalCache({
        tabManager: persistentMultipleTabManager()
      })
    });
  } catch {
    db = getFirestore(app);
  }

  const provider = new GoogleAuthProvider();
  const clientId =
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

  let currentUser = null;
  let unsubscribeDoc = null;
  let pushTimer = null;

  getRedirectResult(auth).catch((err) => {
    console.error('Auth redirect error:', err);
  });

  function stopListening() {
    if (unsubscribeDoc) {
      unsubscribeDoc();
      unsubscribeDoc = null;
    }
  }

  function encodeThemesForFirestore(themes) {
    if (!Array.isArray(themes)) return [];
    return themes.map((theme) => ({
      ...theme,
      notes: Array.isArray(theme.notes)
        ? theme.notes.map((item) => {
            if (item && item.type === 'table' && Array.isArray(item.rows)) {
              return {
                ...item,
                rows: item.rows.map((row) =>
                  Array.isArray(row) ? { cells: row.map((c) => String(c ?? '')) } : row
                )
              };
            }
            return item;
          })
        : []
    }));
  }

  function decodeThemesFromFirestore(themes) {
    if (!Array.isArray(themes)) return [];
    return themes.map((theme) => ({
      ...theme,
      notes: Array.isArray(theme.notes)
        ? theme.notes.map((item) => {
            if (item && item.type === 'table' && Array.isArray(item.rows)) {
              return {
                ...item,
                rows: item.rows.map((row) => {
                  if (Array.isArray(row)) return row;
                  if (row && Array.isArray(row.cells)) return row.cells;
                  return [''];
                })
              };
            }
            return item;
          })
        : []
    }));
  }

  async function writeRemote(user, state) {
    if (!user || !state) return;
    const ref = doc(db, 'users', user.uid, 'app', 'notes');
    await setDoc(ref, {
      selectedThemeId: state.selectedThemeId ?? null,
      themes: encodeThemesForFirestore(state.themes),
      updatedAt: state.updatedAt || Date.now(),
      lastClientId: clientId
    });
  }

  onAuthStateChanged(auth, (user) => {
    stopListening();
    currentUser = user || null;
    bridge.onAuthChange(currentUser);

    if (!currentUser) {
      return;
    }

    const ref = doc(db, 'users', currentUser.uid, 'app', 'notes');
    unsubscribeDoc = onSnapshot(
      ref,
      (snap) => {
        if (!snap.exists()) {
          const localState = bridge.getLocalState();
          if (localState && Array.isArray(localState.themes) && localState.themes.length > 0) {
            writeRemote(currentUser, localState).catch((err) => {
              console.error('Initial Firestore migration error:', err);
            });
          }
          return;
        }

        const remote = snap.data();
        if (remote.lastClientId === clientId) {
          return;
        }
        bridge.applyRemoteState({
          selectedThemeId: remote.selectedThemeId ?? null,
          themes: decodeThemesFromFirestore(remote.themes),
          updatedAt: remote.updatedAt || Date.now()
        });
      },
      (err) => {
        console.error('Firestore sync error:', err);
      }
    );
  });

  return {
    signIn({ selectAccount = false } = {}) {
      const authProvider = new GoogleAuthProvider();
      if (selectAccount) {
        authProvider.setCustomParameters({ prompt: 'select_account' });
      }

      const isiOS = /iphone|ipad|ipod/.test(window.navigator.userAgent.toLowerCase());
      const isStandalone =
        window.navigator.standalone === true ||
        window.matchMedia('(display-mode: standalone)').matches;

      // In iOS standalone PWA on GitHub Pages, cross-origin signInWithRedirect is blocked by Safari ITP;
      // call signInWithPopup synchronously inside the user gesture so the auth sheet completes cleanly.
      return signInWithPopup(auth, authProvider).catch((err) => {
        if (
          !(isiOS && isStandalone) &&
          (err?.code === 'auth/popup-blocked' ||
            err?.code === 'auth/operation-not-supported-in-this-environment')
        ) {
          return signInWithRedirect(auth, authProvider);
        }
        throw err;
      });
    },

    async signOutUser() {
      stopListening();
      await signOut(auth);
    },

    pushState(state) {
      if (!currentUser) return;
      if (pushTimer) {
        clearTimeout(pushTimer);
      }
      const userSnapshot = currentUser;
      pushTimer = setTimeout(() => {
        pushTimer = null;
        writeRemote(userSnapshot, state).catch((err) => {
          console.error('Firestore write error:', err);
        });
      }, 400);
    }
  };
}
