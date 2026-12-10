/* =========================================================
   LuxeInn — Firestore layer. Guests and staff now share ONE
   database, so a reservation made on a guest's phone shows up
   on the staff page right away.

   Collections
     reservations/{ref}  full reservation (staff can list; a guest can
                         only open their own by its reference code)
     blocked/{YYYY-MM-DD} one doc per reserved night (public, used for
                         the calendar and to prevent double booking)
   ========================================================= */
import { auth, db } from "./firebase.js";
import {
  signInWithEmailAndPassword, signOut as fbSignOut, onAuthStateChanged,
  EmailAuthProvider, reauthenticateWithCredential, updatePassword
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-auth.js";
import {
  collection, doc, getDoc, getDocs, runTransaction, onSnapshot, updateDoc
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import * as C from "./luxe-core.js";

const NOT_STAFF = { ok: false, error: "Not authorized. Please sign in as staff." };
const fbMessage = e => {
  const c = e && e.code || "";
  if (c === "permission-denied") return "Not allowed by the database rules. Check the Firestore rules.";
  if (c === "unavailable" || c === "auth/network-request-failed") return "No internet connection. Please try again.";
  return "Something went wrong. Please try again.";
};

/* ---------- availability ---------- */
export async function blockedDates() {
  const set = new Set(C.config.reservedDates);
  const snap = await getDocs(collection(db, "blocked"));
  snap.forEach(d => set.add(d.id));
  return set;
}
// Live updates: calls cb(Set of blocked nights) now and every time anyone books/cancels.
export function watchBlocked(cb, errCb) {
  const base = C.config.reservedDates;
  return onSnapshot(collection(db, "blocked"), snap => {
    const set = new Set(base);
    snap.forEach(d => set.add(d.id));
    cb(set);
  }, errCb || (() => {}));
}
export async function isAvailable(checkIn, checkOut) {
  if (!C.isDateStr(checkIn) || !C.isDateStr(checkOut) || checkOut <= checkIn) return false;
  const set = await blockedDates();
  return !C.nightList(checkIn, checkOut).some(n => set.has(n));
}

/* ---------- guest ---------- */
export function publicView(r) {
  const v = Object.assign({}, r);
  delete v.token; delete v.history; delete v.createdAt;
  v.proofUploaded = !!r.proofImage; delete v.proofImage;
  if (r.status === "confirmed" || r.status === "checked_in") v.qr = C.qrPayload(r);
  return v;
}

export async function createReservation(input) {
  // Stay type: "night" (default) or "day". Day use = 1 day only (check-out is check-in + 1 for blocking).
  input = Object.assign({}, input, { stayType: input.stayType === "day" ? "day" : "night" });
  if (input.stayType === "day" && C.isDateStr(input.checkIn)) input.checkOut = C.addDays(input.checkIn, 1);

  const v = C.validate(input);
  if (!v.ok) return { ok: false, code: "invalid", errors: v.errors };
  const nights = C.nightList(input.checkIn, input.checkOut);
  const owner = new Set(C.config.reservedDates);
  if (nights.some(n => owner.has(n)))
    return { ok: false, code: "conflict", errors: { checkIn: "Those dates are not available. Please choose different dates." } };

  const ref = C.newRef();
  const now = new Date().toISOString();
  const price = C.priceFor(input.stayType, input.guests, input.checkIn, input.checkOut);
  const startTime = String(input.arrivalTime || "") || (input.stayType === "night" ? C.config.defaultCheckIn : "");
  const endTime = C.endTimeFor(input.stayType, startTime, input.dayHours);
  const durationHours = input.stayType === "day" ? Number(input.dayHours) : C.config.nightHours;
  const res = {
    ref, token: C.newToken(),
    fullName: String(input.fullName).trim(),
    email: String(input.email).trim().toLowerCase(),
    phone: String(input.phone).trim(),
    checkIn: input.checkIn, checkOut: input.checkOut,
    guests: Number(input.guests), arrivalTime: String(input.arrivalTime || ""), nights: nights.length,
    durationHours, endTime,
    stayType: price.stayType, baseRate: price.base, extraPax: price.extraPax, extraAmount: price.extra,
    total: price.total,
    downpayment: C.downpaymentFor(price.total),
    paymentStatus: "unpaid",
    status: "pending", createdAt: now, checkedInAt: null,
    history: [{ status: "pending", at: now, by: "customer" }]
  };
  try {
    await runTransaction(db, async tx => {
      for (const n of nights) {
        if ((await tx.get(doc(db, "blocked", n))).exists()) throw new Error("CONFLICT");
      }
      nights.forEach(n => tx.set(doc(db, "blocked", n), { ref }));
      tx.set(doc(db, "reservations", ref), res);
    });
  } catch (e) {
    if (e && e.message === "CONFLICT")
      return { ok: false, code: "conflict", errors: { checkIn: "Sorry, those dates were just taken. Please choose different dates." } };
    return { ok: false, code: "error", errors: {}, error: fbMessage(e) };
  }
  return { ok: true, reservation: publicView(res) };
}

export async function lookup(ref, email) {
  ref = String(ref || "").trim().toUpperCase();
  if (!/^LX-[A-Z0-9]{4,12}$/.test(ref)) return { ok: false };
  try {
    const s = await getDoc(doc(db, "reservations", ref));
    if (!s.exists()) return { ok: false };
    const r = s.data();
    if (r.email !== String(email || "").trim().toLowerCase()) return { ok: false };
    return { ok: true, reservation: publicView(r) };
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

/* ---------- staff access (Firebase Auth: staff email + PIN as password) ---------- */
export function onStaffChange(cb) {
  return onAuthStateChanged(auth, u => cb(!!u && u.email === C.config.staffEmail));
}
export async function signIn(pin) {
  pin = String(pin || "");
  if (pin.length < 6) return { ok: false, error: "Incorrect PIN." };
  try {
    await signInWithEmailAndPassword(auth, C.config.staffEmail, pin);
    return { ok: true };
  } catch (e) {
    const c = e.code || "";
    if (c === "auth/too-many-requests") return { ok: false, error: "Too many attempts. Try again in a few minutes." };
    if (c === "auth/operation-not-allowed") return { ok: false, error: "Email/Password sign-in is not enabled in Firebase yet." };
    if (c === "auth/network-request-failed") return { ok: false, error: "No internet connection." };
    if (c === "auth/unauthorized-domain") return { ok: false, error: "This website's domain is not authorized in Firebase yet." };
    return { ok: false, error: "Incorrect PIN." };
  }
}
export const signOut = () => fbSignOut(auth);
const isStaff = () => !!auth.currentUser && auth.currentUser.email === C.config.staffEmail;

export async function changePin(oldPin, newPin) {
  if (!isStaff()) return NOT_STAFF;
  if (String(newPin || "").length < 6) return { ok: false, error: "New PIN must be at least 6 characters." };
  try {
    await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(C.config.staffEmail, String(oldPin || "")));
    await updatePassword(auth.currentUser, String(newPin));
    return { ok: true };
  } catch (e) {
    if (e.code === "auth/too-many-requests") return { ok: false, error: "Too many attempts. Try again later." };
    if (e.code === "auth/invalid-credential" || e.code === "auth/wrong-password") return { ok: false, error: "Current PIN is incorrect." };
    return { ok: false, error: fbMessage(e) };
  }
}

/* ---------- staff actions ---------- */
export async function listAll() {
  if (!isStaff()) return null;
  const snap = await getDocs(collection(db, "reservations"));
  return snap.docs.map(d => d.data()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1));
}

// Live list for the staff dashboard.
export function watchAll(cb, errCb) {
  if (!isStaff()) return () => {};
  return onSnapshot(collection(db, "reservations"), snap => {
    cb(snap.docs.map(x => x.data()).sort((a, b) => (a.createdAt < b.createdAt ? 1 : -1)));
  }, errCb || (() => {}));
}

// Cancels pending requests that nobody confirmed in time (frees their dates).
export async function expireStale(list) {
  if (!isStaff()) return 0;
  const limit = Date.now() - C.config.pendingHours * 3600 * 1000;
  const stale = list.filter(r => r.status === "pending" && Date.parse(r.createdAt) < limit);
  for (const r of stale) await updateStatus(r.ref, "cancelled", "system");
  return stale.length;
}

export async function updateStatus(ref, next, by) {
  if (!isStaff()) return NOT_STAFF;
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      if (!(C.TRANSITIONS[r.status] || []).includes(next)) {
        out = { ok: false, error: "Can't change " + C.STATUS_LABEL[r.status] + " to " + C.STATUS_LABEL[next] + "." }; return;
      }
      const nights = C.nightList(r.checkIn, r.checkOut);
      let toFree = [];
      if (C.RELEASES_DATES.includes(next)) {
        for (const n of nights) {
          const b = await tx.get(doc(db, "blocked", n));
          if (b.exists() && b.data().ref === ref) toFree.push(n);
        }
      }
      r.status = next;
      r.history = (r.history || []).concat([{ status: next, at: new Date().toISOString(), by: by || "staff" }]);
      tx.set(rr, r);
      toFree.forEach(n => tx.delete(doc(db, "blocked", n)));
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

export async function verifyQr(text, now) {
  if (!isStaff()) return NOT_STAFF;
  now = now || C.todayStr();
  const bad = { ok: false, reason: "invalid", error: "Invalid, expired or unknown QR code. No reservation details shown." };
  // Accepts the full QR text (LUXEINN:LX-XXXXXX:token) OR just the reference code (LX-XXXXXX).
  const raw = String(text || "").trim();
  let q = C.parseQr(raw);
  if (!q && /^LX-[A-Z0-9]{4,12}$/i.test(raw)) q = { ref: raw.toUpperCase(), token: null };
  if (!q) return bad;
  try {
    const s = await getDoc(doc(db, "reservations", q.ref));
    if (!s.exists()) return bad;
    const r = s.data();
    if ((q.token !== null && r.token !== q.token) || !["confirmed", "checked_in"].includes(r.status) || now > r.checkOut) return bad;
    return { ok: true, reservation: r };
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

export async function recordCheckIn(ref, now) {
  if (!isStaff()) return NOT_STAFF;
  now = now || C.todayStr();
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      if (r.status === "checked_in") { out = { ok: false, error: "Guest is already checked in." }; return; }
      if (r.status !== "confirmed") { out = { ok: false, error: "Only confirmed reservations can be checked in." }; return; }
      if (now < r.checkIn) { out = { ok: false, error: "Too early: check-in starts on " + r.checkIn + "." }; return; }
      if (now > r.checkOut) { out = { ok: false, error: "This reservation has expired." }; return; }
      r.status = "checked_in";
      r.checkedInAt = new Date().toISOString();
      r.history = (r.history || []).concat([{ status: "checked_in", at: r.checkedInAt, by: "staff" }]);
      tx.set(rr, r);
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Staff marks payment: "unpaid" | "dp_paid" | "paid"
export async function setPayment(ref, state) {
  if (!isStaff()) return NOT_STAFF;
  if (!["unpaid", "dp_paid", "paid"].includes(state)) return { ok: false, error: "Invalid payment status." };
  try {
    let out;
    await runTransaction(db, async tx => {
      const rr = doc(db, "reservations", ref);
      const s = await tx.get(rr);
      if (!s.exists()) { out = { ok: false, error: "Reservation not found." }; return; }
      const r = s.data();
      r.paymentStatus = state;
      r.history = (r.history || []).concat([{ status: r.status, payment: state, at: new Date().toISOString(), by: "staff" }]);
      tx.set(rr, r);
      out = { ok: true, reservation: r };
    });
    return out;
  } catch (e) { return { ok: false, error: fbMessage(e) }; }
}

// Guest uploads a (compressed) screenshot of the payment. Stored on the reservation itself.
export async function submitProof(ref, dataUrl) {
  if (typeof dataUrl !== "string" || !dataUrl.startsWith("data:image/")) return { ok: false, error: "Please choose an image." };
  if (dataUrl.length > 700000) return { ok: false, error: "The image is too large. Please try a smaller screenshot." };
  try {
    await updateDoc(doc(db, "reservations", ref), { proofImage: dataUrl, proofAt: new Date().toISOString() });
    return { ok: true };
  } catch (e) {
    return { ok: false, error: fbMessage(e) };
  }
}
