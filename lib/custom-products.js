// Catalogue and pricing for made-to-order portraits (the Customize page).
// Shared by the browser (to display prices) and the server (to charge them),
// so the two can never disagree. The server never trusts a price from the client.

export const CUSTOM_PRODUCTS = [
  { id: 1, name: 'Canvas Print', sizes: ['12x16"', '16x20"', '20x24"', '24x36"'], basePrice: 79.99 },
  { id: 2, name: 'Framed Poster', sizes: ['8x10"', '11x14"', '16x20"', '24x36"'], basePrice: 59.99 },
  { id: 3, name: 'Phone Case', sizes: ['iPhone 15', 'iPhone 16', 'Samsung S24', 'Pixel 9'], basePrice: 29.99 },
  { id: 4, name: 'Mug', sizes: ['11oz', '15oz'], basePrice: 24.99 },
  { id: 5, name: 'T-Shirt', sizes: ['S', 'M', 'L', 'XL', '2XL'], basePrice: 34.99 },
  { id: 6, name: 'Blanket', sizes: ['50x60"', '60x80"'], basePrice: 69.99 },
  { id: 7, name: 'Pillow', sizes: ['16x16"', '18x18"', '20x20"'], basePrice: 39.99 },
  { id: 8, name: 'Tote Bag', sizes: ['Standard', 'Large'], basePrice: 27.99 },
];

export const CUSTOM_SIZE_MAX_LENGTH = 40;

// List price before the discount, as a "12.34" string.
export function customListPrice(product, size, customSize) {
  if (!product) return '0.00';
  const sizeIndex = product.sizes.indexOf(size);
  const multiplier = customSize ? 1.3 : 1 + Math.max(0, sizeIndex) * 0.15;
  return (product.basePrice * multiplier).toFixed(2);
}

// What the customer pays: the 25% launch discount applied to the list price.
export function customSalePrice(product, size, customSize) {
  return (parseFloat(customListPrice(product, size, customSize)) * 0.75).toFixed(2);
}
