/* Farmers Gate live connection: real Google sign-in and automatic updates for everyone. */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getFirestore,collection,onSnapshot,query,orderBy,addDoc,getDocs,where,deleteDoc,doc} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const cfg = window.FG_CONFIG && window.FG_CONFIG.firebase;
const start = () => {
  const FG = window.FG;
  const app = initializeApp(cfg), auth = getAuth(app), db = getFirestore(app);
  const prov = new GoogleAuthProvider();
  prov.setCustomParameters({prompt: 'select_account'});   // always show the account picker
  FG.google = {
    signIn: async () => {
      const r = await signInWithPopup(auth, prov);
      const u = r.user;
      return {email: (u.email || '').toLowerCase(), name: u.displayName || '', photo: u.photoURL || null, uid: u.uid};
    },
    signOut: () => signOut(auth).catch(() => {})
  };
  const col = collection(db, 'updates');
  FG.cloud = {
    post: u => addDoc(col, {n: u.n, note: u.note, code: u.code, at: u.at}).catch(e => FG.toast('Update not saved to the cloud: ' + (e.code || e.message))),
    remove: async ns => { for (const n of ns) { const s = await getDocs(query(col, where('n', '==', n))); s.forEach(d => deleteDoc(doc(db, 'updates', d.id))); } }
  };
  // every visitor receives new updates automatically, with no tap needed
  onSnapshot(query(col, orderBy('n')), snap => FG.syncUpdates(snap.docs.map(d => ({id: d.id, ...d.data()}))), e => console.warn('updates sync', e));
};
if (cfg) { window.FG ? start() : window.addEventListener('fg-ready', start, {once: true}); }
