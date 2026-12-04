"use client";
import React, { useState, useEffect, Suspense } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle, Package, ArrowRight, Loader2, Download } from 'lucide-react';
import { useCart, PENDING_CART_CHECKOUT_KEY } from '@/lib/cart-context';
import { trackPurchase } from '@/lib/analytics';
import { clearStoredCoupon } from '@/components/CouponBox';
import ReviewPopup from '@/components/reviews/ReviewPopup';
import OrderProgress from '@/components/OrderProgress';

function CheckoutSuccessContent() {
  const searchParams = useSearchParams();
  const sessionId = searchParams.get('session_id');
  const [status, setStatus] = useState('loading');
  const [orderData, setOrderData] = useState(null);
  // Ask for a review after a while, or sooner once something is downloaded.
  const [reviewDelay, setReviewDelay] = useState(10000);
  const { clearCart } = useCart();

  useEffect(() => {
    if (sessionId) {
      pollPaymentStatus(sessionId);
    } else {
      setStatus('error');
    }
  }, [sessionId]);

  const pollPaymentStatus = async (sessionId, attempts = 0) => {
    const maxAttempts = 10;
    const pollInterval = 2000;

    if (attempts >= maxAttempts) {
      setStatus('timeout');
      return;
    }

    try {
      const response = await fetch(`/api/payments/status/${sessionId}`);
      const data = await response.json();

      if (data.payment_status === 'paid') {
        setStatus('success');
        setOrderData(data);
        clearStoredCoupon();
        // Only clear the cart if THIS payment was initiated from the cart
        // page (flag set right before the Stripe redirect). Buy Now never
        // sets this flag, so a Buy Now purchase never touches the cart.
        try {
          if (window.localStorage.getItem(PENDING_CART_CHECKOUT_KEY) === '1') {
            clearCart();
            window.localStorage.removeItem(PENDING_CART_CHECKOUT_KEY);
          }
        } catch {}
        // Uses the server-confirmed Stripe amount (not any client-side
        // total) and the Stripe session ID as the transaction ID.
        // trackPurchase dedupes internally, so this is safe to reach via
        // repeated polls, re-renders, or a refresh of this same page.
        trackPurchase({
          transactionId: sessionId,
          value: (data.amount_total || 0) / 100,
          items: (data.items || []).map((it) => ({
            item_id: it.product_id,
            item_name: it.product_name,
            price: it.unit_price,
            quantity: it.quantity,
            item_variant: [it.design_name, ...(it.variation_options || [])].filter(Boolean).join(', ') || undefined,
          })),
        });
        return;
      } else if (data.status === 'expired' || data.payment_status === 'failed') {
        setStatus('failed');
        return;
      }

      // Continue polling
      setTimeout(() => pollPaymentStatus(sessionId, attempts + 1), pollInterval);
    } catch (error) {
      console.error('Error checking payment status:', error);
      if (attempts < maxAttempts - 1) {
        setTimeout(() => pollPaymentStatus(sessionId, attempts + 1), pollInterval);
      } else {
        setStatus('error');
      }
    }
  };

  if (status === 'loading') {
    return (
      <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md text-center">
          <Loader2 className="w-16 h-16 text-[#F97316] animate-spin mx-auto mb-4" />
          <h1 className="text-2xl font-bold text-[#1A1A2E] mb-2" style={{ fontFamily: 'Playfair Display, serif' }}>
            Processing Your Order
          </h1>
          <p className="text-[#4A4A68]">Please wait while we confirm your payment...</p>
        </div>
      </main>
    );
  }

  if (status === 'success') {
    return (
      <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
        <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-lg text-center">
          <div className="w-20 h-20 bg-green-100 rounded-full flex items-center justify-center mx-auto mb-6">
            <CheckCircle className="w-12 h-12 text-green-500" />
          </div>
          <h1 className="text-3xl font-bold text-[#1A1A2E] mb-2" style={{ fontFamily: 'Playfair Display, serif' }}>
            Thank You for Your Order!
          </h1>
          <p className="text-[#4A4A68] mb-6">
            Your payment was successful. We've sent a confirmation email with your order details.
          </p>
          
          {orderData && (
            <div className="bg-gray-50 rounded-xl p-4 mb-6 text-left">
              <div className="flex justify-between text-sm mb-2">
                <span className="text-gray-500">Order Total:</span>
                <span className="font-semibold">${(orderData.amount_total / 100).toFixed(2)}</span>
              </div>
              {orderData.coupon && (
                <div className="flex justify-between text-sm mb-2 text-green-600">
                  <span>Coupon ({orderData.coupon.code}):</span>
                  <span>&minus;${Number(orderData.coupon.discount).toFixed(2)}</span>
                </div>
              )}
              <div className="flex justify-between text-sm">
                <span className="text-gray-500">Transaction ID:</span>
                <span className="font-mono text-xs">{sessionId?.slice(0, 20)}...</span>
              </div>
            </div>
          )}

          <OrderProgress fulfillment={orderData?.fulfillment} sessionId={sessionId} />

          {orderData?.items?.length > 0 && (
            <div className="mb-6 text-left space-y-2" data-testid="order-downloads">
              {orderData.items.map((it) => {
                const file = (orderData.files || []).find((f) => f.product_id === it.product_id);
                return (
                  <div key={`${it.product_id}-${it.product_name}`} className="flex items-center justify-between gap-3 border border-gray-100 rounded-xl px-4 py-3">
                    <span className="text-sm font-medium text-[#1A1A2E] truncate">{it.product_name}</span>
                    {file ? (
                      <a href={`/api/orders/download?session_id=${encodeURIComponent(sessionId)}&product_id=${encodeURIComponent(it.product_id)}`} download onClick={() => setReviewDelay(2000)} className="shrink-0 inline-flex items-center gap-1.5 bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-green-700" data-testid={`download-${it.product_id}`}>
                        <Download className="w-4 h-4" />Download
                      </a>
                    ) : it.product_slug && (
                      <Link href={`/product/${it.product_slug}`} className="shrink-0 text-sm font-semibold text-[#F97316] hover:underline">View product</Link>
                    )}
                  </div>
                );
              })}
            </div>
          )}

          <ReviewPopup
            products={(orderData?.items || []).filter((it) => it.product_id).map((it) => ({ id: it.product_id, name: it.product_name }))}
            sessionId={sessionId}
            source="order"
            openAfterMs={reviewDelay}
          />

          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link
              href={sessionId ? `/account/orders?session_id=${encodeURIComponent(sessionId)}` : '/account/orders'}
              className="inline-flex items-center justify-center gap-2 bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold hover:bg-[#EA6C10] transition-colors"
            >
              <Package className="w-4 h-4" /> View Orders
            </Link>
            <Link
              href="/shop"
              className="inline-flex items-center justify-center gap-2 border border-gray-200 text-[#4A4A68] px-6 py-3 rounded-xl font-semibold hover:bg-gray-50 transition-colors"
            >
              Continue Shopping <ArrowRight className="w-4 h-4" />
            </Link>
          </div>
        </div>
      </main>
    );
  }

  // Error/Failed states
  return (
    <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-md text-center">
        <div className="w-20 h-20 bg-yellow-100 rounded-full flex items-center justify-center mx-auto mb-6">
          <Package className="w-12 h-12 text-yellow-500" />
        </div>
        <h1 className="text-2xl font-bold text-[#1A1A2E] mb-2" style={{ fontFamily: 'Playfair Display, serif' }}>
          {status === 'timeout' ? 'Order Processing' : 'Payment Issue'}
        </h1>
        <p className="text-[#4A4A68] mb-6">
          {status === 'timeout' 
            ? "Your payment is still being processed. Please check your email for confirmation."
            : "There was an issue with your payment. Please try again or contact support."}
        </p>
        <Link
          href="/shop"
          className="inline-flex items-center justify-center gap-2 bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold hover:bg-[#EA6C10] transition-colors"
        >
          Return to Shop
        </Link>
      </div>
    </main>
  );
}

export default function CheckoutSuccessPage() {
  return (
    <Suspense fallback={
      <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center">
        <Loader2 className="w-8 h-8 text-[#F97316] animate-spin" />
      </main>
    }>
      <CheckoutSuccessContent />
    </Suspense>
  );
}
