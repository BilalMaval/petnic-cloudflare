import React from 'react';
import { Star } from 'lucide-react';

export function Stars({ value = 0, className = 'w-4 h-4' }) {
  const filled = Math.round(Number(value) || 0);
  return (
    <span className="inline-flex" role="img" aria-label={`${Number(value) || 0} out of 5 stars`}>
      {[1, 2, 3, 4, 5].map((s) => <Star key={s} aria-hidden="true" className={`${className} ${s <= filled ? 'text-yellow-400 fill-current' : 'text-gray-200'}`} />)}
    </span>
  );
}

// Stars and count for a product card. Shows nothing until real reviews exist.
export function CardRating({ product, className = '' }) {
  const count = Number(product?.review_count) || 0;
  if (count < 1) return null;
  return (
    <span className={`inline-flex items-center gap-1.5 ${className}`} data-testid="card-rating">
      <Stars value={product.rating} className="w-3.5 h-3.5" />
      <span className="text-xs text-gray-500">{Number(product.rating).toFixed(1)} ({count.toLocaleString()})</span>
    </span>
  );
}
