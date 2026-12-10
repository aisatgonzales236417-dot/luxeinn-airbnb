/* =========================================================
   LuxeInn — guest reviews (Firestore collection: reviews/{ref})

   Flow
     1. A guest whose reservation is "Checked out" submits a review using the
        full reference code (LX-XXXXXXXX-YYYYYYYYYYYY) + email.
        It is saved with approved:false (nobody else can see it).
     2. Staff publish it (staff-reviews.html). Sa pag-publish, binubura ang
        pansamantalang 'token' para hindi ito lumabas sa publiko.
     3. The public site only reads reviews where approved == true.
   One review per reservation: the document id is the short ref.
   ========================================================= */
import { auth, db } from "./firebase.js";
import {
  collection, doc, getDocs, onSnapshot, query, where, setDoc, updateDoc, deleteDoc, deleteField
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";
import * as C from "./luxe-core.js";
import { lookup, parseCode } from "./luxe-db.js";

const isStaff = () => !!auth.currentUser && auth.currentUser.email === C.config.staffEmail;
const newestFirst = (a, b) => ((a.createdAt || "") < (b.createdAt || "") ? 1 : -1);

/* ---------- guest ---------- */
export async function submitReview(input) {
  const p = parseCode(input.ref);
  const name = String(input.name || "").trim();
  const comment = String(input.comment || "").trim();
  const rating = Number(input.rating);

  if (!p || !String(input.email || "").trim())
    return { ok: false, error: "Enter the full reference code (like LX-ABCD2345-K7Q9M2XW4P3R) and the email you booked with." };
  if (!Number.isInteger(rating) || rating < 1 || rating > 5)
    return { ok: false, error: "Please choose a star rating." };
  if (name.length < 1 || name.length > 60)
    return { ok: false, error: "Enter the name to show with your review (60 characters max)." };
  if (comment.length < 5 || comment.length > 600)
    return { ok: false, error: "Please write 5 to 600 characters about your stay." };

  const found = await lookup(input.ref, input.email);
  if (!found.ok) return { ok: false, error: "We couldn't find a reservation with that reference code and email." };
  if (found.reservation.status !== "checked_out")
    return { ok: false, error: "You can leave a review once your stay is completed." };

  try {
    await setDoc(doc(db, "reviews", p.ref), {
      ref: p.ref, name, rating, comment, approved: false,
      createdAt: new Date().toISOString(), token: p.token
    });
    return { ok: true };
  } catch (e) {
    if (e && e.code === "permission-denied")
      return { ok: false, error: "A review was already sent for this reservation." };
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/* ---------- public ---------- */
export async function listApproved(max) {
  const q = query(collection(db, "reviews"), where("approved", "==", true));
  const snap = await getDocs(q);
  return snap.docs.map(d => d.data()).sort(newestFirst).slice(0, max || 12);
}

/* ---------- staff ---------- */
export function watchReviews(cb, errCb) {
  if (!isStaff()) return () => {};
  return onSnapshot(collection(db, "reviews"),
    snap => cb(snap.docs.map(d => d.data()).sort(newestFirst)),
    errCb || (() => {}));
}
export async function setApproved(ref, approved) {
  if (!isStaff()) return { ok: false, error: "Not authorized." };
  try {
    await updateDoc(doc(db, "reviews", ref), approved ? { approved: true, token: deleteField() } : { approved: false });
    return { ok: true };
  } catch (e) { return { ok: false, error: "Could not save. Check your connection and the Firestore rules." }; }
}
export async function removeReview(ref) {
  if (!isStaff()) return { ok: false, error: "Not authorized." };
  try {
    await deleteDoc(doc(db, "reviews", ref));
    return { ok: true };
  } catch (e) { return { ok: false, error: "Could not delete. Check your connection and the Firestore rules." }; }
}
