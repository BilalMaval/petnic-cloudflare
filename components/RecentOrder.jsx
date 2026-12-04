"use client";
import React from 'react';
import Link from 'next/link';
import { CheckCircle, Download } from 'lucide-react';
import OrderProgress from '@/components/OrderProgress';

// The order a customer has just paid for, identified by the private checkout
// reference in the link (the same one the success page and the download links
// in the confirmation email use). No account needed.
export async function fetchRecentOrder(sessionId) {
  if (!sessionId) return null;
  try {
    const res = await fetch(`/api/payments/status/${encodeURIComponent(sessionId)}`);
    if (!res.ok) return null;
    const data = await res.json();
    return data.payment_status === 'paid' ? { ...data, sessionId } : null;
  } catch {
    return null;
  }
}

export default function RecentOrder({ order }) {
  const files = order.files || [];
  return (
    <div className="bg-white rounded-2xl border border-gray-100 p-6 text-left" data-testid="recent-order">
      <div className="flex items-center gap-3 mb-4">
        <CheckCircle className="w-8 h-8 text-green-500 shrink-0" />
        <div>
          <h2 className="text-lg font-bold text-[#1A1A2E]">Your latest order</h2>
          <p className="text-sm text-gray-500">Paid ${(Number(order.amount_total || 0) / 100).toFixed(2)}</p>
        </div>
      </div>
      <div className="space-y-2">
        {(order.items || []).map((item, index) => {
          const file = files.find((f) => f.product_id === item.product_id);
          return (
            <div key={`${item.product_id}-${index}`} className="flex flex-col sm:flex-row sm:items-center justify-between gap-2 border border-gray-100 rounded-xl px-4 py-3">
              <span className="text-sm font-medium text-[#1A1A2E]">{item.product_name}{item.quantity > 1 ? ` × ${item.quantity}` : ''}</span>
              {file && (
                <a href={`/api/orders/download?session_id=${encodeURIComponent(order.sessionId)}&product_id=${encodeURIComponent(item.product_id)}`} download className="shrink-0 inline-flex items-center justify-center gap-1.5 bg-green-600 text-white px-4 py-2 rounded-lg text-sm font-semibold hover:bg-green-700">
                  <Download className="w-4 h-4" />Download
                </a>
              )}
            </div>
          );
        })}
      </div>
      <OrderProgress fulfillment={order.fulfillment} sessionId={order.sessionId} />
      {order.customer_email && (
        <p className="text-sm text-[#4A4A68] mt-4">Your confirmation goes to <strong>{order.customer_email}</strong>. Check your spam folder if you don&apos;t see it.</p>
      )}
      <p className="text-sm text-[#4A4A68] mt-2">Need help with this order? <Link href="/contact" className="text-[#F97316] font-semibold hover:underline">Contact support</Link>.</p>
    </div>
  );
}
