import { NextRequest, NextResponse } from "next/server";
import Stripe from "stripe";

export const runtime = "nodejs";

function getStripe() {
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) {
    return null;
  }
  return new Stripe(key);
}

export async function POST(req: NextRequest) {
  try {
    const stripe = getStripe();
    const priceId = process.env.STRIPE_PRO_PRICE_ID;

    if (!stripe || !priceId) {
      return NextResponse.json(
        { error: "Brak konfiguracji STRIPE_SECRET_KEY lub STRIPE_PRO_PRICE_ID" },
        { status: 500 }
      );
    }

    const body = await req.json().catch(() => ({}));
    const origin =
      req.headers.get("origin") ||
      process.env.NEXT_PUBLIC_APP_URL ||
      "https://www.kalendarz-mechanika.pl";

    const session = await stripe.checkout.sessions.create({
      mode: "subscription",
      line_items: [{ price: priceId, quantity: 1 }],
      customer_email: body.email || undefined,
      metadata: {
        userId: body.userId ?? "",
        workshopId: body.workshopId ?? "",
      },
      success_url: `${origin}/?checkout=success`,
      cancel_url: `${origin}/?checkout=cancel`,
    });

    return NextResponse.json({ url: session.url });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Błąd Stripe Checkout";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}