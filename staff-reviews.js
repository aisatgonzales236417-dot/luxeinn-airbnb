/* Staff: publish / hide / delete guest reviews */
import * as C from "./luxe-core.js";
import { onStaffChange } from "./luxe-db.js";
import { watchReviews, setApproved, removeReview } from "./luxe-reviews.js";

const $ = id => document.getElementById(id);
let unsub = null;

function say(kind, text) {
  const m = $("msg");
  m.className = "notice " + kind;
  m.textContent = text;
}

function render(list) {
  if (!list.length) { $("list").innerHTML = '<p class="empty">No reviews yet.</p>'; return; }
  $("list").innerHTML = list.map(r => {
    const n = Math.max(1, Math.min(5, Number(r.rating) || 5));
    return '<div class="res-card" style="margin-bottom:14px">' +
      "<p><strong>" + C.esc(r.name) + "</strong> · " + "★".repeat(n) + "☆".repeat(5 - n) +
      " <small>· " + C.esc(String(r.createdAt || "").slice(0, 10)) + " · " + C.esc(r.ref) + "</small></p>" +
      "<p>" + C.esc(r.comment) + "</p>" +
      '<p><span class="badge ' + (r.approved ? "confirmed" : "pending") + '">' + (r.approved ? "Published" : "Waiting for approval") + "</span> " +
      (r.approved
        ? '<button class="btn btn-xs btn-ghost" data-act="hide" data-ref="' + C.esc(r.ref) + '">Hide</button> '
        : '<button class="btn btn-xs" data-act="publish" data-ref="' + C.esc(r.ref) + '">Publish</button> ') +
      '<button class="btn btn-xs btn-danger" data-act="delete" data-ref="' + C.esc(r.ref) + '">Delete</button></p></div>';
  }).join("");
}

$("list").addEventListener("click", async e => {
  const b = e.target.closest("button");
  if (!b) return;
  const ref = b.dataset.ref, act = b.dataset.act;
  b.disabled = true;
  let out;
  if (act === "publish") out = await setApproved(ref, true);
  else if (act === "hide") out = await setApproved(ref, false);
  else if (act === "delete") {
    if (!confirm("Delete this review for good?")) { b.disabled = false; return; }
    out = await removeReview(ref);
  } else return;
  $("msg").classList.remove("hidden");
  say(out.ok ? "ok" : "bad", out.ok ? "Saved." : out.error);
  if (!out.ok) b.disabled = false;
});

onStaffChange(on => {
  if (unsub) { unsub(); unsub = null; }
  $("gate").classList.toggle("hidden", on);
  $("app").classList.toggle("hidden", !on);
  if (on) {
    unsub = watchReviews(render, () => {
      $("msg").classList.remove("hidden");
      say("bad", "Could not load reviews. Check your connection and the Firestore rules.");
    });
  } else {
    $("list").innerHTML = "";
  }
});
