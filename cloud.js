/* Farmers Gate live connection: Google sign-in, shared database, chats and automatic updates. */
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,GoogleAuthProvider,signInWithPopup,signOut,onAuthStateChanged} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getFirestore,collection,doc,onSnapshot,query,orderBy,where,addDoc,setDoc,getDoc,getDocs,deleteDoc,serverTimestamp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js';

const cfg = window.FG_CONFIG && window.FG_CONFIG.firebase;
const start = () => {
  const FG = window.FG, S = FG.S;
  const app = initializeApp(cfg), auth = getAuth(app), db = getFirestore(app);
  const prov = new GoogleAuthProvider();
  prov.setCustomParameters({prompt: 'select_account'});
  FG.db = db;
  let uid = null, email = '', lastEmail = '', lastA = '', lastF = '', lastP = '', refPub = false, chatsUn = null;
  const warn = e => console.warn('farmers-gate', e && (e.code || e.message || e));
  const js = o => JSON.stringify(o, Object.keys(o).sort());
  const strip = (o, keys) => { const r = {}; for (const k in o) if (!keys.includes(k) && o[k] !== undefined) r[k] = o[k]; return r; };
  const nowT = () => new Date().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'});
  const fmt = ts => (ts && ts.toDate) ? ts.toDate().toLocaleTimeString([], {hour: '2-digit', minute: '2-digit'}) : nowT();
  const soft = () => {
    const a = document.activeElement;
    if (a && a.id === 'mt') { const v = a.value; FG.render(); const i = document.getElementById('mt'); if (i) { i.value = v; i.focus(); } return; }
    if (a && /^(INPUT|TEXTAREA|SELECT)$/.test(a.tagName) && a.closest('#view')) return;
    FG.render();
  };
  const upsertAccount = a => { const i = S.accounts.findIndex(x => x.email === a.email); if (i < 0) S.accounts.push(a); else S.accounts[i] = a; };

  /* ---------- Google sign-in ---------- */
  FG.google = {
    signIn: async () => {
      const r = await signInWithPopup(auth, prov);
      const u = r.user; uid = u.uid; email = (u.email || '').toLowerCase();
      const snap = await getDoc(doc(db, 'accounts', uid));
      if (snap.exists()) upsertAccount(snap.data());
      return {email, name: u.displayName || '', photo: u.photoURL || null, uid};
    },
    signOut: () => signOut(auth).catch(warn)
  };

  /* ---------- automatic updates ---------- */
  const ucol = collection(db, 'updates');
  FG.cloud = {
    post: u => addDoc(ucol, {n: u.n, note: u.note, code: u.code, at: u.at}).catch(e => FG.toast('Update not saved: ' + (e.code || e.message))),
    remove: async ns => { for (const n of ns) { const s = await getDocs(query(ucol, where('n', '==', n))); s.forEach(d => deleteDoc(doc(db, 'updates', d.id))); } }
  };
  onSnapshot(query(ucol, orderBy('n')), snap => FG.syncUpdates(snap.docs.map(d => ({id: d.id, ...d.data()}))), warn);

  /* ---------- shared farms, buyers and products ---------- */
  let farmsR = [], peopleR = [];
  const mine = new Map();
  const mergeFarms = () => { S.farms = [...farmsR, ...peopleR.map(p => ({...p, buyer: true, loc: '', about: '', c: 5}))]; FG.renderNav(); soft(); };
  const rebuildMine = () => { mine.clear(); S.products.forEach(p => { if (uid && p.farmId === uid) mine.set(p.id, js(strip(p, ['ownerUid']))); }); };
  onSnapshot(collection(db, 'farms'), s => { farmsR = s.docs.map(d => ({id: d.id, ...d.data()})); mergeFarms(); }, warn);
  onSnapshot(collection(db, 'people'), s => { peopleR = s.docs.map(d => ({id: d.id, ...d.data()})); mergeFarms(); }, warn);
  onSnapshot(collection(db, 'products'), s => { S.products = s.docs.map(d => ({id: d.id, ...d.data()})); rebuildMine(); soft(); }, warn);
  onSnapshot(collection(db, 'refcodes'), s => { s.docs.forEach(d => { const c = d.data(); if (!S.accounts.some(a => a.refCode === c.refCode)) S.accounts.push({email: '', refCode: c.refCode, stub: true}); }); }, warn);
  // buyers are not farms: hide them from the Farms page and the farm count
  const ovF = FG.views.farms;
  FG.views.farms = el => { const all = S.farms; S.farms = all.filter(f => !f.buyer); try { ovF(el); } finally { S.farms = all; } };
  const st = FG.home.find(s => s.id === 'stats');
  if (st) { const oh = st.html; st.html = () => { const all = S.farms; S.farms = all.filter(f => !f.buyer); try { return oh(); } finally { S.farms = all; } }; }

  /* ---------- private chats ---------- */
  const chatSubs = new Map(), ready = new Map();
  const chatReady = (tid, other) => {
    if (!ready.has(tid)) ready.set(tid, setDoc(doc(db, 'chats', tid), {members: [uid, other].sort()}, {merge: true}).catch(e => { ready.delete(tid); throw e; }));
    return ready.get(tid);
  };
  const subscribeChats = () => {
    if (chatsUn) chatsUn();
    chatsUn = onSnapshot(query(collection(db, 'chats'), where('members', 'array-contains', uid)), snap => {
      snap.docs.forEach(d => {
        const tid = d.id; if (chatSubs.has(tid)) return;
        const other = (d.data().members || []).find(m => m !== uid); if (!other) return;
        const un = onSnapshot(query(collection(db, 'chats', tid, 'messages'), orderBy('ts')), ms => {
          const msgs = ms.docs.map(x => { const m = x.data(); return {cid: x.id, f: m.from === uid ? 'me' : 'them', k: m.k, t: m.t, img: m.img, at: fmt(m.ts)}; });
          let t = S.chats.find(c => c.tid === tid) || S.chats.find(c => c.farmId === other);
          if (!t) { t = {id: tid, farmId: other, msgs: []}; S.chats.push(t); }
          t.tid = tid; t.farmId = other;
          const pend = t.msgs.filter(m => m.f === 'me' && !m.cid && !msgs.some(x => x.f === 'me' && x.k === m.k && (x.t || '') === (m.t || '') && (x.img || null) === (m.img || null)));
          t.msgs = [...msgs, ...pend];
          soft();
        }, warn);
        chatSubs.set(tid, un);
      });
    }, warn);
  };

  /* ---------- save to the database whenever the app saves ---------- */
  let timer = null;
  FG.onSave = () => { clearTimeout(timer); timer = setTimeout(sync, 250); };
  async function wipe() {
    const ids = [...mine.keys()];
    try {
      for (const id of ids) await deleteDoc(doc(db, 'products', id));
      await deleteDoc(doc(db, 'farms', uid)); await deleteDoc(doc(db, 'people', uid));
      if (lastRef) await deleteDoc(doc(db, 'refcodes', lastRef));
      await deleteDoc(doc(db, 'accounts', uid));
    } catch (e) { warn(e); }
    try { await auth.currentUser.delete(); } catch (e) { await signOut(auth).catch(warn); }
    lastEmail = ''; lastA = lastF = lastP = ''; refPub = false;
  }
  let lastRef = '';
  async function sync() {
    if (!uid) return;
    const me = S.me;
    if (!me) { if (lastEmail && !S.accounts.some(a => a.email === lastEmail)) await wipe(); return; }
    if (me.email !== email) return;
    lastEmail = me.email; me.uid = uid;
    if (me.farmId && me.farmId !== uid) {
      const old = me.farmId;
      S.farms.forEach(f => { if (f.id === old) f.id = uid; });
      S.products.forEach(p => { if (p.farmId === old) p.farmId = uid; });
      me.farmId = uid;
    }
    const acct = strip(me, []); const aj = js(acct);
    if (aj !== lastA) { lastA = aj; setDoc(doc(db, 'accounts', uid), acct).catch(e => { lastA = ''; warn(e); }); }
    if (me.refCode && !refPub) { refPub = true; lastRef = me.refCode; setDoc(doc(db, 'refcodes', me.refCode), {uid, refCode: me.refCode}).catch(e => { refPub = false; warn(e); }); }
    if (me.farmId) {
      const f = S.farms.find(x => x.id === uid && !x.buyer);
      if (f) { const fd = strip(f, ['buyer']); fd.ownerUid = uid; const fj = js(fd); if (fj !== lastF) { lastF = fj; setDoc(doc(db, 'farms', uid), fd).catch(e => { lastF = ''; warn(e); }); } }
    } else {
      const pd = {name: me.name, photo: me.photo || null, ownerUid: uid}; const pj = js(pd);
      if (pj !== lastP) { lastP = pj; setDoc(doc(db, 'people', uid), pd).catch(e => { lastP = ''; warn(e); }); }
    }
    if (me.farmId) {
      const cur = S.products.filter(p => p.farmId === uid);
      for (const p of cur) {
        const pj = js(strip(p, ['ownerUid']));
        if (mine.get(p.id) !== pj) { mine.set(p.id, pj); setDoc(doc(db, 'products', p.id), {...strip(p, ['ownerUid']), ownerUid: uid}).catch(e => { mine.delete(p.id); warn(e); }); }
      }
      for (const id of [...mine.keys()]) if (!cur.some(p => p.id === id)) { mine.delete(id); deleteDoc(doc(db, 'products', id)).catch(warn); }
    }
    for (const t of S.chats) {
      const other = t.farmId; if (!other || other === uid) continue;
      const tid = [uid, other].sort().join('_'); t.tid = tid;
      for (const m of t.msgs) {
        if (m.f === 'me' && !m.cid && !m.sending) {
          m.sending = true;
          chatReady(tid, other)
            .then(() => addDoc(collection(db, 'chats', tid, 'messages'), {from: uid, k: m.k, t: m.t || '', img: m.img || null, ts: serverTimestamp()}))
            .then(r => { m.cid = r.id; })
            .catch(e => { m.sending = false; warn(e); FG.toast('Message not sent. Check your connection.'); });
        }
      }
    }
  }

  /* ---------- who is signed in ---------- */
  onAuthStateChanged(auth, async u => {
    if (!u) {
      uid = null; email = ''; lastA = lastF = lastP = ''; refPub = false;
      chatSubs.forEach(f => f()); chatSubs.clear(); ready.clear(); if (chatsUn) { chatsUn(); chatsUn = null; }
      S.chats = []; S.me = null; mine.clear(); FG.renderNav(); soft(); return;
    }
    uid = u.uid; email = (u.email || '').toLowerCase(); rebuildMine();
    try {
      const snap = await getDoc(doc(db, 'accounts', uid));
      if (snap.exists()) { const a = snap.data(); upsertAccount(a); S.me = S.accounts.find(x => x.email === a.email); lastEmail = a.email; lastA = js(strip(a, [])); }
    } catch (e) { warn(e); }
    subscribeChats(); FG.renderNav(); soft();
  });
};
if (cfg) { window.FG ? start() : window.addEventListener('fg-ready', start, {once: true}); }
