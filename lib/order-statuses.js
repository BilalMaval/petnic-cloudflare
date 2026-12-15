// Order statuses and who an order is waiting on. Plain data: safe to import
// from both server code and the admin screens.

// paid -> photo check -> artwork -> proof -> approved -> production -> shipped -> delivered
export const STATUSES = [
  'pending', 'paid', 'confirmed',
  'photo_review', 'photo_reupload_requested', 'art_in_progress', 'proof_sent', 'revision_requested', 'approved', 'in_production',
  'processing', 'shipped', 'delivered', 'cancelled', 'refunded',
];

export const STATUS_LABELS = {
  pending: 'Pending payment',
  paid: 'Paid',
  confirmed: 'Confirmed',
  photo_review: 'Photo check',
  photo_reupload_requested: 'Waiting for customer photo',
  art_in_progress: 'Artwork in progress',
  proof_sent: 'Proof sent, waiting for customer',
  revision_requested: 'Changes requested',
  approved: 'Approved by customer',
  in_production: 'In production',
  processing: 'Processing (older orders)',
  shipped: 'Shipped',
  delivered: 'Delivered',
  cancelled: 'Cancelled',
  refunded: 'Refunded',
};

// Admin list tabs.
export const WAITING_ON_ME = ['photo_review', 'art_in_progress', 'revision_requested', 'approved'];
export const WAITING_ON_CUSTOMER = ['proof_sent', 'photo_reupload_requested'];

// Changes the customer may ask for without paying extra.
export const FREE_REVISIONS = 2;

// Orders that go through photo check and a proof: made-to-order items that
// need the customer's photo. Digital downloads and standard items do not.
export function usesProofFlow(order) {
  const items = order?.items || [];
  if (order?.is_digital) return false;
  if (order?.custom_order) return true;
  return items.some((i) => i.requires_photo || i.custom) && !items.every((i) => i.is_digital === true);
}
