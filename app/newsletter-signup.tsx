"use client";

import { FormEvent, useState } from "react";

const subscriptionEndpoint = "https://marketing.datacom-sg.com/api/public/subscribe";

export function NewsletterSignup() {
  const [state, setState] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const data = new FormData(form);
    const payload = {
      email: String(data.get("email") || "").trim(),
      consent: data.get("consent") === "on",
      website: String(data.get("website") || ""),
    };

    if (!payload.email || !payload.consent) {
      setState("error");
      setMessage("Enter your email and tick the consent checkbox to subscribe.");
      return;
    }

    setState("sending");
    setMessage("");

    try {
      const response = await fetch(subscriptionEndpoint, {
        body: JSON.stringify(payload),
        headers: { "content-type": "application/json" },
        method: "POST",
      });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(result.error || "Unable to subscribe right now.");
      form.reset();
      setState("sent");
      setMessage(result.message || "Check your inbox to confirm your subscription.");
    } catch (error) {
      setState("error");
      setMessage(error instanceof Error ? error.message : "Unable to subscribe right now.");
    }
  }

  return (
    <section className="footer-newsletter" aria-labelledby="footer-newsletter-heading">
      <div>
        <span>Email updates</span>
        <h2 id="footer-newsletter-heading">Subscribe to Email Updates</h2>
        <p>Receive occasional Datacom Enterprise product updates and marketing emails.</p>
      </div>
      <form className="footer-newsletter-form" onSubmit={onSubmit}>
        <label className="footer-newsletter-email">
          Email address
          <input name="email" type="email" autoComplete="email" maxLength={254} required />
        </label>
        <label className="footer-newsletter-honeypot" aria-hidden="true">
          Leave this empty
          <input name="website" tabIndex={-1} autoComplete="off" />
        </label>
        <label className="footer-newsletter-consent">
          <input name="consent" type="checkbox" required />
          <span>
            I agree to receive Datacom Enterprise product updates and marketing emails. I can unsubscribe at any time. Read our <a href="/privacy-policy">Privacy Policy</a>.
          </span>
        </label>
        <button type="submit" disabled={state === "sending"}>
          {state === "sending" ? "Subscribing..." : "Subscribe"}
        </button>
        {message ? <p className={`footer-newsletter-status ${state}`} role="status">{message}</p> : null}
      </form>
    </section>
  );
}
