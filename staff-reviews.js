/* Adds a "Guest reviews" panel under the reservations list on staff.html.
   It runs on its own, so staff.js does not need to change. */
import { onStaffChange } from "./luxe-db.js";
import { watchReviews, setApproved, removeReview } from "./luxe-reviews.js";

let unsub = null, panel = null, body = null, title = null;

const el = (tag, props, css) => {
  const n = document.createElement(tag);
  Object.assign(n, props || {});
  if (css) n.style.cssText = css;
  return n;
};
const starText = n => "★".repeat(n) + "☆".repeat(5 - n);

function mount() {
  const host = document.getElementById("tab-list");
  if (!host) return false;
  panel = el("div", { className: "panel", id: "reviewsPanel" });
  title = el("h2", { textContent: "Guest reviews" });
  const note = el("p", {
    className: "sub",
    textContent: "New reviews wait here until you publish them. Only published reviews appear on the public website."
  });
  body = el("div");
  panel.append(title, note, body);
  host.append(panel);
  return true;
}

function item(r) {
  const row = el("div", null, "border-top:1px solid #e1e7ed;padding:14px 0;");
  const head = el("div", null, "display:flex;justify-content:space-between;gap:10px;flex-wrap:wrap;font-weight:600;");
  head.append(
    el("span", { textContent: r.name + "  " + starText(Number(r.rating) || 0) }),
    el("span", { textContent: r.approved ? "Published" : "Waiting for approval" })
  );
  const meta = el("p", { textContent: r.ref + " · " + String(r.createdAt || "").slice(0, 10) }, "font-size:.8rem;margin:0;");
  const text = el("p", { textContent: r.comment }, "margin:6px 0 10px;white-space:pre-wrap;");

  const actions = el("div", null, "display:flex;gap:8px;flex-wrap:wrap;");
  const toggle = el("button", {
    type: "button",
    className: r.approved ? "btn btn-ghost btn-xs" : "btn btn-xs",
    textContent: r.approved ? "Unpublish" : "Publish"
  });
  toggle.onclick = async () => {
    toggle.disabled = true;
    try { await setApproved(r.ref, !r.approved); }
    catch (e) { alert("Could not update the review. Check the Firestore rules."); toggle.disabled = false; }
  };
  const del = el("button", { type: "button", className: "btn btn-ghost btn-xs", textContent: "Delete" });
  del.onclick = async () => {
    if (!confirm("Delete this review permanently?")) return;
    del.disabled = true;
    try { await removeReview(r.ref); }
    catch (e) { alert("Could not delete the review."); del.disabled = false; }
  };
  actions.append(toggle, del);
  row.append(head, meta, text, actions);
  return row;
}

function render(list) {
  if (!body) return;
  body.replaceChildren();
  const pending = list.filter(r => !r.approved);
  title.textContent = "Guest reviews" + (pending.length ? " (" + pending.length + " waiting)" : "");
  if (!list.length) {
    body.append(el("p", { className: "empty", textContent: "No reviews yet." }));
    return;
  }
  // Waiting reviews first, then published ones.
  pending.concat(list.filter(r => r.approved)).forEach(r => body.append(item(r)));
}

onStaffChange(isStaff => {
  if (unsub) { unsub(); unsub = null; }
  if (isStaff) {
    if (!panel && !mount()) return;
    unsub = watchReviews(render, () => {
      if (body) body.textContent = "Could not load reviews. Check the Firestore rules.";
    });
  } else if (panel) {
    panel.remove(); panel = null; body = null; title = null;
  }
});
