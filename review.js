import { submitReview } from "./luxe-reviews.js";

const $ = id => document.getElementById(id);
const stars = [...document.querySelectorAll(".star-btn")];
let rating = 0;

function paint(n) {
  stars.forEach((b, i) => {
    b.classList.toggle("on", i < n);
    b.setAttribute("aria-checked", String(i + 1 === rating));
  });
}
stars.forEach((b, i) => {
  b.addEventListener("click", () => { rating = i + 1; paint(rating); });
  b.addEventListener("mouseenter", () => paint(i + 1));
  b.addEventListener("mouseleave", () => paint(rating));
  b.addEventListener("focus", () => paint(i + 1));
  b.addEventListener("blur", () => paint(rating));
});

// Links like review.html?ref=LX-XXXXXXXX fill in the reference code.
const qs = new URLSearchParams(location.search);
if (qs.get("ref")) $("ref").value = qs.get("ref").toUpperCase();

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
    rating,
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
