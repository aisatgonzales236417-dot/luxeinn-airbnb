const EMAILJS = {
  serviceId: "service_pzxx1qs",
  templateId: "template_b2mt66m",
  publicKey: "nn4TUQXrLwNrMjg4Q"
};

// Website inquiries from the contact form are sent to this address.
const RESORT_EMAIL = "luxeinvilla@gmail.com";

let current = null;
const codeOf = r => r.code || (r.token ? r.ref + "-" + r.token : r.ref);
const trackUrl = () => new URL("reserve.html" + (current ? "?code=" + encodeURIComponent(codeOf(current)) : "") + "#track", window.location.href).href;
const reviewUrl = r => new URL("review.html?code=" + encodeURIComponent(codeOf(r)), window.location.href).href;
const t12 = t => {
  if (!/^\d{2}:\d{2}$/.test(t || "")) return "";
  const [h, m] = t.split(":").map(Number);
  return ((h % 12) || 12) + ":" + String(m).padStart(2, "0") + " " + (h < 12 ? "AM" : "PM");
};

const MESSAGES = {
  pending: () => "We received your reservation request. Please wait for the resort to confirm it. We'll email you again once it is approved.",
  confirmed: (cfg, r) => "Your reservation is confirmed! Please pay the downpayment of " + cfg.currency +
    Number(r.downpayment != null ? r.downpayment : Math.round(r.total * cfg.downpaymentPercent / 100)).toLocaleString("en-PH") +
    " (" + cfg.downpaymentPercent + "% of " + cfg.currency + Number(r.total).toLocaleString("en-PH") + "). Payment details are on your reservation page: " + trackUrl() +
    " (enter your reference code and this email address). Check-in starts at " + cfg.checkInTime + " and check-out is by " + cfg.checkOutTime + ".",
  dp_paid: (cfg, r) => "We received your downpayment. Thank you! The remaining balance of " + cfg.currency +
    Number(r.total - (r.downpayment != null ? r.downpayment : Math.round(r.total * cfg.downpaymentPercent / 100))).toLocaleString("en-PH") +
    " will be paid on arrival. See you on " + r.checkIn + "!",
  paid: (cfg, r) => "We received your full payment. Thank you! Your stay is fully paid. See you on " + r.checkIn + "!",
  proof_rejected: (cfg, r) => "We could not accept the proof of payment you uploaded" +
    (r.proofRejectReason ? " (" + r.proofRejectReason + ")" : "") +
    ". Please open your reservation page and upload a clear screenshot again: " + trackUrl() +
    " (enter your reference code and this email address).",
  reminder: (cfg, r) => "Friendly reminder: your stay at LuxeInn Staycation starts on " + r.checkIn +
    " at " + (t12(r.arrivalTime) || cfg.checkInTime) + ". Check-out is " +
    (r.stayType === "day" ? "on the same day" : "on " + r.checkOut) + " by " + (t12(r.endTime) || cfg.checkOutTime) +
    ". Please show the QR code on your reservation page at check-in: " + trackUrl() +
    " (enter your reference code and this email address). Location: SMDC Hope Residences, San Agustin, Trece Martires, Cavite. Questions? Call 0906 272 9071.",
  rejected: () => "Sorry, we could not approve this reservation. You are welcome to submit a new request for other dates.",
  cancelled: () => "This reservation was cancelled. If this is a mistake, please contact us at 0906 272 9071.",
  checked_out: (cfg, r) => "Thank you for staying with us! We hope you enjoyed LuxeInn Staycation. We'd love to hear about your stay. Please leave a review: " + reviewUrl(r)
};

const LABEL = {
  pending: "Pending", confirmed: "Confirmed", rejected: "Rejected", cancelled: "Cancelled",
  dp_paid: "Downpayment received", paid: "Fully paid",
  proof_rejected: "Proof of payment not accepted", reminder: "Reminder: your stay is coming up",
  checked_out: "Completed"
};

// r: a reservation ({ref, fullName, email, checkIn, checkOut, status}); cfg: luxe-core config
// kind: optional, e.g. "dp_paid" / "paid" / "reminder" / "proof_rejected" (defaults to the reservation status)
export async function sendStatusEmail(r, cfg, kind) {
  kind = kind || r.status;
  const make = MESSAGES[kind];
  if (!make || !r.email) return false;
  current = r;
  return send({
    to_email: r.email, guest_name: r.fullName, ref: codeOf(r), check_in: r.checkIn, check_out: r.checkOut,
    status: LABEL[kind] || kind, message: make(cfg, r)
  });
}

// Alert the resort that a guest uploaded proof of payment.
export function notifyProof(r, cfg) {
  return send({
    to_email: cfg.resortEmail, guest_name: "LuxeInn staff", ref: r.ref, check_in: r.checkIn, check_out: r.checkOut,
    status: "Proof of payment uploaded",
    message: r.fullName + " uploaded a proof of payment for " + r.ref + ". Open the staff page to review it and mark the payment."
  });
}

// A message from the website contact form. It always goes to the resort's own email address.
// input: { name, email, message }  ->  true when sent, false when it failed
export function sendInquiry(input) {
  const name = String(input.name || "").trim().slice(0, 80);
  const email = String(input.email || "").trim().slice(0, 120);
  const message = String(input.message || "").trim().slice(0, 1500);
  if (!name || !email || !message) return Promise.resolve(false);
  return send({
    to_email: RESORT_EMAIL,
    reply_to: email,
    guest_name: name,
    ref: "Website inquiry",
    check_in: "-",
    check_out: "-",
    status: "New website inquiry",
    message: "From: " + name + " <" + email + ">\n\n" + message + "\n\n(Reply to this guest at " + email + ")"
  });
}

async function send(params) {
  try {
    const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: EMAILJS.serviceId,
        template_id: EMAILJS.templateId,
        user_id: EMAILJS.publicKey,
        template_params: params
      })
    });
    if (!res.ok) console.warn("EmailJS:", res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.warn("EmailJS failed", e);
    return false;
  }
}
