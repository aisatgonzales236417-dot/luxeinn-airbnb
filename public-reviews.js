/* Shows published guest reviews on index.html.
   The whole Reviews section (and its menu link) stays hidden until at least one review is published. */
import { listApproved } from "./luxe-review.js";

// 2026-12-11T05:27:14.000Z  ->  2026/12/11  (sa oras ng bisita)
function fmtDate(iso) {
  const d = new Date(iso);
  if (isNaN(d)) return "";
  const pad = n => String(n).padStart(2, "0");
  return d.getFullYear() + "/" + pad(d.getMonth() + 1) + "/" + pad(d.getDate());
}

(async () => {
  try {
    const list = await listApproved(9);
    const grid = document.getElementById("reviewGrid");
    const section = document.getElementById("reviews");
    if (!list.length || !grid || !section) return;

    list.forEach(r => {
      const n = Math.max(1, Math.min(5, Number(r.rating) || 5));
      const fig = document.createElement("figure");
      fig.className = "review";

      const st = document.createElement("div");
      st.className = "stars";
      st.setAttribute("aria-label", n + " out of 5 stars");
      st.textContent = "★".repeat(n) + "☆".repeat(5 - n);

      const p = document.createElement("p");
      p.textContent = r.comment;

      const foot = document.createElement("footer");
      foot.textContent = r.name;
      const span = document.createElement("span");
      span.textContent = fmtDate(r.createdAt);
      if (span.textContent) foot.append(span);

      fig.append(st, p, foot);
      grid.append(fig);
    });

    section.hidden = false;
    const link = document.getElementById("navReviews");
    if (link) link.style.display = "";
  } catch (e) {
    console.warn("Reviews failed to load:", e);
  }
})();
