import { NextRequest, NextResponse } from 'next/server';
import { headers } from 'next/headers';
import admin from 'firebase-admin';
import { adminDb } from '@/lib/firebase-admin';
import { getStripe } from '@/lib/stripe';
import { computePlanWindow, normalizeBillingPlan } from '@/lib/billing';

async function syncOwnedCompanies(userId: string, data: Record<string, unknown>) {
  const companiesQuery = await adminDb
    .collection('companies')
    .where('ownerId', '==', userId)
    .get();

  if (companiesQuery.empty) {
    return;
  }

  const batch = adminDb.batch();
  companiesQuery.docs.forEach((companyDoc) => {
    batch.update(companyDoc.ref, data);
  });
  await batch.commit();
}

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
    console.error('Webhook signature verification failed:', err.message);
    return NextResponse.json({ error: err.message }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'checkout.session.completed': {
        const session = event.data.object;
        const userId = session.client_reference_id;
        const plan = normalizeBillingPlan(session.metadata?.plan);
        const planWindow = computePlanWindow(plan);

        if (userId) {
          await adminDb.collection('users').doc(userId).update({
            plan,
            stripeCustomerId: session.customer,
            stripeSubscriptionId: session.subscription,
            subscriptionStatus: 'active',
            billingSource: 'stripe',
            planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
            planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
            planDurationDays: planWindow.validityDays,
            updatedAt: new Date().toISOString(),
          });

          await syncOwnedCompanies(userId, {
            plan,
            subscriptionStatus: 'active',
            billingSource: 'stripe',
            planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
            planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
            planDurationDays: planWindow.validityDays,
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

          console.log(`Usuario ${userId} actualizado al plan ${plan}`);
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
          await userDoc.ref.update({
            subscriptionStatus: subscription.status,
            billingSource: 'stripe',
            updatedAt: new Date().toISOString(),
          });

          await syncOwnedCompanies(userDoc.id, {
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
          const planWindow = computePlanWindow('trial');
          await userDoc.ref.update({
            plan: 'trial',
            subscriptionStatus: 'canceled',
            billingSource: 'stripe',
            planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
            planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
            planDurationDays: planWindow.validityDays,
            updatedAt: new Date().toISOString(),
          });

          await syncOwnedCompanies(userDoc.id, {
            plan: 'trial',
            subscriptionStatus: 'canceled',
            billingSource: 'stripe',
            planActivatedAt: admin.firestore.Timestamp.fromDate(planWindow.activatedAt),
            planExpiresAt: admin.firestore.Timestamp.fromDate(planWindow.expiresAt),
            planDurationDays: planWindow.validityDays,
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
    console.error('Error procesando webhook:', error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
