import { submitReview } from "./luxe-reviews.js";

const $ = id => document.getElementById(id);

// Links like review.html?ref=LX-XXXXXXXX fill in the reference code.
const qs = new URLSearchParams(location.search);
const pre = qs.get("code") || qs.get("ref"); if (pre) $("ref").value = pre.toUpperCase();

$("comment").addEventListener("input", () => { $("count").textContent = $("comment").value.length; });

function show(text, kind) {
  const m = $("msg");
  m.textContent = text;
  m.className = "notice " + kind;
}

$("reviewForm").addEventListener("submit", async e => {
  e.preventDefault();
  const btn = $("sendBtn");
  btn.disabled = true;
  show("Sending your review…", "info");
  const res = await submitReview({
    ref: $("ref").value,
    email: $("email").value,
    name: $("name").value,
    rating: Number($("rating").value),
    comment: $("comment").value
  });
  btn.disabled = false;
  if (res.ok) {
    $("formPanel").classList.add("hidden");
    $("thanksPanel").classList.remove("hidden");
    window.scrollTo({ top: 0, behavior: "smooth" });
  } else {
    show(res.error || "Something went wrong. Please try again.", "bad");
  }
});
