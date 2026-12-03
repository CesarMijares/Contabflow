import { NextRequest, NextResponse } from 'next/server';
import { accessDeniedResponse } from '@/lib/http-error';
import { headers } from 'next/headers';
import admin from 'firebase-admin';
import { adminDb } from '@/lib/firebase-admin';
import { getStripe } from '@/lib/stripe';
import { normalizeBillingPlan } from '@/lib/billing';
import { applyBillingPlanToUserAndCompanies } from '@/lib/billing-admin';

async function registerStripeTransaction(data: Record<string, unknown>) {
  await adminDb.collection('billing_transactions').add({
    provider: 'stripe',
    ...data,
    createdAt: admin.firestore.FieldValue.serverTimestamp(),
    updatedAt: admin.firestore.FieldValue.serverTimestamp(),
  });
}

export async function POST(request: NextRequest) {
  const body = await request.text();
  const headersList = await headers();
  const signature = headersList.get('stripe-signature');

  if (!signature) {
    return NextResponse.json({ error: 'No signature' }, { status: 400 });
  }

  let event;

  try {
    const stripe = getStripe();
    event = stripe.webhooks.constructEvent(
      body,
      signature,
      process.env.STRIPE_WEBHOOK_SECRET!
    );
  } catch (err: any) {
    const accessDenied = accessDeniedResponse(err);
    if (accessDenied) return accessDenied;
    console.error('Webhook signature verification failed:', err.message);
    return NextResponse.json({ error: err.message }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.client_reference_id;
        const plan = normalizeBillingPlan(session.metadata?.plan);

        if (userId) {
          await applyBillingPlanToUserAndCompanies({
            userId,
            requestedPlan: plan,
            subscriptionStatus: 'active',
            billingSource: 'stripe',
            extraUserPayload: {
              stripeCustomerId: session.customer,
              stripeSubscriptionId: session.subscription,
            },
          });

          await registerStripeTransaction({
            eventType: event.type,
            status: 'completed',
            userId,
            customerId: session.customer,
            subscriptionId: session.subscription,
            checkoutSessionId: session.id,
            plan,
            amount: typeof session.amount_total === 'number' ? session.amount_total / 100 : 0,
            currency: session.currency || 'usd',
          });
        }
        break;
      }

      case 'customer.subscription.updated': {
        const subscription = event.data.object;
        const userQuery = await adminDb
          .collection('users')
          .where('stripeSubscriptionId', '==', subscription.id)
          .get();

        if (!userQuery.empty) {
          const userDoc = userQuery.docs[0];
          const currentUser = userDoc.data() as Record<string, unknown>;
          const currentPlan = normalizeBillingPlan(String(currentUser.plan || subscription.metadata?.plan || 'trial'));
          await applyBillingPlanToUserAndCompanies({
            userId: userDoc.id,
            requestedPlan: currentPlan,
            subscriptionStatus: subscription.status,
            billingSource: 'stripe',
          });

          await registerStripeTransaction({
            eventType: event.type,
            status: subscription.status,
            userId: userDoc.id,
            subscriptionId: subscription.id,
            plan: subscription.metadata?.plan || null,
            amount:
              typeof subscription.items?.data?.[0]?.price?.unit_amount === 'number'
                ? subscription.items.data[0].price.unit_amount / 100
                : 0,
            currency: subscription.currency || 'usd',
          });
        }
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object;
        const userQuery = await adminDb
          .collection('users')
          .where('stripeSubscriptionId', '==', subscription.id)
          .get();

        if (!userQuery.empty) {
          const userDoc = userQuery.docs[0];
          await applyBillingPlanToUserAndCompanies({
            userId: userDoc.id,
            requestedPlan: 'trial',
            subscriptionStatus: 'canceled',
            billingSource: 'stripe',
          });

          await registerStripeTransaction({
            eventType: event.type,
            status: 'canceled',
            userId: userDoc.id,
            subscriptionId: subscription.id,
            plan: 'trial',
            amount: 0,
            currency: subscription.currency || 'usd',
          });
        }
        break;
      }
    }

    return NextResponse.json({ received: true });
  } catch (error: any) {
    const accessDenied = accessDeniedResponse(error);
    if (accessDenied) return accessDenied;
    console.error('Error procesando webhook:', error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
