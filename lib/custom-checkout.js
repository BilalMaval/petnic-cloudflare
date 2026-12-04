import { CUSTOM_PRODUCTS, CUSTOM_SIZE_MAX_LENGTH, customSalePrice } from './custom-products.js';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
export const CUSTOM_STYLES = {
  watercolor: 'Watercolor', 'oil-painting': 'Oil Painting', 'pop-art': 'Pop Art', renaissance: 'Renaissance',
  minimalist: 'Minimalist', cartoon: 'Cartoon', 'pencil-sketch': 'Pencil Sketch', 'neon-glow': 'Neon Glow',
};

const text = (v, max) => String(v ?? '').trim().slice(0, max);
const fail = (error, status = 400) => ({ status, body: { error } });

// Starts payment for a made-to-order portrait. No order exists until Stripe
// confirms the payment (the webhook / status poll create it, like cart orders).
export async function createCustomCheckout(input, { origin, userId, supabase, stripe, newId, resolveUploads }) {
  const body = input && typeof input === 'object' ? input : {};

  const product = CUSTOM_PRODUCTS.find((p) => p.id === Number(body.productId));
  if (!product) return fail('Choose a product');
  const style = Object.hasOwn(CUSTOM_STYLES, body.styleId) ? CUSTOM_STYLES[body.styleId] : null;
  if (!style) return fail('Choose an art style');

  const customSize = text(body.customSize, CUSTOM_SIZE_MAX_LENGTH);
  const size = customSize || text(body.size, CUSTOM_SIZE_MAX_LENGTH);
  if (!customSize && !product.sizes.includes(size)) return fail('Choose a size');

  const name = text(body.customer?.name, 100);
  const email = text(body.customer?.email, 200);
  if (!name) return fail('Enter your name');
  if (!EMAIL_RE.test(email)) return fail('Enter a valid email address');

  const a = body.shipping || {};
  const address = {
    name,
    line1: text(a.line1, 200),
    city: text(a.city, 100),
    state: text(a.state, 100),
    postal_code: text(a.postal_code, 20),
    country: text(a.country, 60),
  };
  if (!address.line1 || !address.city || !address.postal_code || !address.country) {
    return fail('Enter your full shipping address');
  }

  // Photos the customer already uploaded (checked and unused).
  let uploads = [];
  if (resolveUploads && Array.isArray(body.uploadIds) && body.uploadIds.length) {
    const files = await resolveUploads([{ upload_ids: body.uploadIds }]);
    if (!files.ok) return fail(files.error);
    uploads = files.uploads[0];
  }

  const price = Number(customSalePrice(product, size, customSize));
  const cents = Math.round(price * 100);
  const title = `Custom ${product.name} - ${style} (${size}${customSize ? ', custom size' : ''})`;

  const session = await stripe.checkout.sessions.create({
    mode: 'payment',
    payment_method_types: ['card'],
    line_items: [{ price_data: { currency: 'usd', product_data: { name: title }, unit_amount: cents }, quantity: 1 }],
    success_url: `${origin}/checkout/success?session_id={CHECKOUT_SESSION_ID}`,
    cancel_url: `${origin}/checkout/cancel`,
    customer_email: email,
    metadata: { order_type: 'custom', user_id: userId || '', user_email: email, request_id: newId?.() || '' },
  });

  const { error } = await supabase.from('payment_transactions').insert({
    session_id: session.id,
    amount: price,
    currency: 'usd',
    status: 'pending',
    payment_status: 'initiated',
    user_id: userId || null,
    user_email: email,
    metadata: {
      order_type: 'custom',
      customer: { name },
      shipping_address: address,
      items: [{
        product_id: null,
        product_name: title,
        product_slug: null,
        quantity: 1,
        unit_price: price,
        total: price,
        design_name: style,
        variation_options: [size],
        requires_photo: true,
        uploads,
        custom: { pet_description: text(body.petDescription, 500) },
      }],
    },
    created_at: new Date().toISOString(),
  });
  // Without this record a payment could not be turned into an order, so the
  // customer must not be sent to pay.
  if (error) {
    console.error('custom checkout: could not record transaction', error);
    return fail('We could not start your order. Please try again.', 500);
  }

  return { status: 200, body: { url: session.url, session_id: session.id } };
}
