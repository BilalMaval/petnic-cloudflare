"use client";
import React, { useState } from 'react';
import { AlertCircle, Camera, Check, ExternalLink, FileText, Truck } from 'lucide-react';
import OrderUploader from '@/components/OrderUploader';

const STEPS = [['paid', 'Paid'], ['processing', 'In production'], ['shipped', 'Shipped'], ['delivered', 'Delivered']];
// Older or alternative statuses map onto the same four steps.
const STEP_OF = { pending: 0, paid: 0, confirmed: 0, processing: 1, shipped: 2, delivered: 3 };

// Where a customer's order stands, its tracking, and the files they sent.
// `sessionId` lets them add a photo to an order they have already paid for.
export default function OrderProgress({ fulfillment, sessionId, onFilesChanged }) {
  const [added, setAdded] = useState([]);
  if (!fulfillment) return null;
  const { status, statusLabel, carrier, trackingNumber, trackingUrl, needsPhoto, wantsPhoto, files = [] } = fulfillment;
  const stopped = status === 'cancelled' || status === 'refunded';
  const current = STEP_OF[status] ?? 0;
  const rejected = files.filter((f) => f.needsNew);

  return (
    <div className="mt-5 space-y-4 text-left" data-testid="order-progress">
      {fulfillment.orderNumber && <p className="text-sm text-gray-500">Order <span className="font-mono font-semibold text-[#1A1A2E]">{fulfillment.orderNumber}</span></p>}

      {stopped ? (
        <p className="text-sm font-semibold text-red-600" data-testid="order-stopped">This order is {statusLabel?.toLowerCase()}.</p>
      ) : (
        <ol className="flex items-start" aria-label="Order progress">
          {STEPS.map(([key, label], i) => (
            <li key={key} className="flex-1 text-center relative" aria-current={i === current ? 'step' : undefined}>
              {i > 0 && <span className={`absolute top-3 right-1/2 w-full h-0.5 ${i <= current ? 'bg-green-500' : 'bg-gray-200'}`} aria-hidden="true" />}
              <span className={`relative z-10 inline-flex w-6 h-6 rounded-full items-center justify-center text-xs ${i <= current ? 'bg-green-500 text-white' : 'bg-gray-200 text-gray-500'}`}>{i <= current ? <Check className="w-3.5 h-3.5" /> : i + 1}</span>
              <span className={`block text-xs mt-1 ${i === current ? 'font-bold text-[#1A1A2E]' : 'text-gray-500'}`}>{label}</span>
            </li>
          ))}
        </ol>
      )}

      {(trackingNumber || trackingUrl) && (
        <div className="flex flex-wrap items-center gap-3 bg-blue-50 rounded-xl p-3" data-testid="tracking-box">
          <Truck className="w-5 h-5 text-blue-600 shrink-0" />
          <div className="flex-1 min-w-0 text-sm">
            <p className="font-semibold text-blue-900">{carrier ? `${carrier} tracking` : 'Tracking'}</p>
            {trackingNumber && <p className="text-blue-800 break-all">{trackingNumber}</p>}
          </div>
          {trackingUrl && <a href={trackingUrl} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 bg-blue-600 text-white text-sm font-semibold px-4 py-2 rounded-lg hover:bg-blue-700">Track package<ExternalLink className="w-3.5 h-3.5" /></a>}
        </div>
      )}

      {rejected.length > 0 && (
        <div className="flex gap-2 bg-red-50 border border-red-100 rounded-xl p-3 text-sm text-red-800" role="alert" data-testid="photo-rejected">
          <AlertCircle className="w-5 h-5 shrink-0" /><span>We couldn&apos;t use your photo. Please send a clearer one below.</span>
        </div>
      )}

      {wantsPhoto && !stopped && (
        <div data-testid="order-files">
          {files.filter((f) => !f.needsNew).length > 0 && (
            <ul className="mb-3 space-y-1">
              {files.filter((f) => !f.needsNew).map((f) => <li key={f.id} className="flex items-center gap-2 text-sm text-green-700"><FileText className="w-4 h-4" />{f.name}</li>)}
            </ul>
          )}
          {(needsPhoto || rejected.length > 0 || added.length > 0) && (
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold text-[#1A1A2E] mb-2"><Camera className="w-4 h-4 text-[#F97316]" />{needsPhoto ? 'Send us your pet photo so we can start' : 'Add another photo'}</p>
              <OrderUploader value={added} onChange={(list) => { setAdded(list); onFilesChanged?.(); }} sessionId={sessionId} compact title="Upload your pet photo" />
            </div>
          )}
        </div>
      )}
    </div>
  );
}
