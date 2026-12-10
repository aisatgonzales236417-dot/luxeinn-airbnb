/* =========================================================
   LuxeInn — automatic emails through EmailJS.
   Only the PUBLIC key goes here (it is meant to be public).
   NEVER put the EmailJS private key in this file.
   Failures never block a booking: they are just logged.
   ========================================================= */
const EMAILJS = {
  serviceId: "service_pzxx1qs",
  templateId: "template_b2mt66m",
  publicKey: "nn4TUQXrLwNrMjg4Q"
};

const trackUrl = () => new URL("reserve.html#track", window.location.href).href;

const MESSAGES = {
  pending: () => "We received your reservation request. Please wait for the resort to confirm it. We'll email you again once it is approved.",
  confirmed: cfg => "Your reservation is confirmed! Check-in starts at " + cfg.checkInTime +
    " and check-out is by " + cfg.checkOutTime + ". To get your QR code for check-in, open " + trackUrl() +
    " and enter your reference code and this email address.",
  rejected: () => "Sorry, we could not approve this reservation. You are welcome to submit a new request for other dates.",
  cancelled: () => "This reservation was cancelled. If this is a mistake, please contact us at 0906 272 9071."
};

// r: a reservation ({ref, fullName, email, checkIn, checkOut, status}); cfg: luxe-core config
export async function sendStatusEmail(r, cfg) {
  const make = MESSAGES[r.status];
  if (!make || !r.email) return false;
  try {
    const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: EMAILJS.serviceId,
        template_id: EMAILJS.templateId,
        user_id: EMAILJS.publicKey,
        template_params: {
          to_email: r.email,
          guest_name: r.fullName,
          ref: r.ref,
          check_in: r.checkIn,
          check_out: r.checkOut,
          status: ({ pending: "Pending", confirmed: "Confirmed", rejected: "Rejected", cancelled: "Cancelled" })[r.status],
          message: make(cfg)
        }
      })
    });
    if (!res.ok) console.warn("EmailJS:", res.status, await res.text());
    return res.ok;
  } catch (e) {
    console.warn("EmailJS failed", e);
    return false;
  }
}
