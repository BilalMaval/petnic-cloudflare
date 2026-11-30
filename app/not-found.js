import Link from 'next/link';

export const metadata = { title: 'Page Not Found | PETNIC STUDIO' };

export default function NotFound() {
  return (
    <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
      <div className="text-center max-w-md">
        <p className="text-6xl font-bold text-[#F97316] mb-4" style={{ fontFamily: 'Playfair Display, serif' }}>404</p>
        <h1 className="text-2xl font-bold text-[#1A1A2E] mb-2">Page not found</h1>
        <p className="text-[#4A4A68] mb-6">The page you are looking for doesn&apos;t exist or has moved.</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/shop" className="bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold hover:bg-[#EA6C10] transition-colors">Continue Shopping</Link>
          <Link href="/" className="border border-gray-200 text-[#4A4A68] px-6 py-3 rounded-xl font-semibold hover:bg-gray-50 transition-colors">Go Home</Link>
        </div>
      </div>
    </main>
  );
}
