"use client";
import React, { useState, useEffect } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import RecentOrder, { fetchRecentOrder } from '@/components/RecentOrder';
import { ShoppingBag, LogOut, Package, DollarSign, Download, Mail, ExternalLink } from 'lucide-react';

// ordersView: used by /account/orders, which guests reach right after paying,
// so they get an explanation instead of being bounced to the login form.
export default function UserDashboard({ ordersView = false }) {
  const [user, setUser] = useState(null);
  const [orders, setOrders] = useState([]);
  const [loading, setLoading] = useState(true);
  const [guest, setGuest] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const [recent, setRecent] = useState(null);
  const router = useRouter();

  useEffect(() => {
    // Coming straight from checkout: /account/orders?session_id=...
    const sessionId = ordersView ? new URLSearchParams(window.location.search).get('session_id') : null;
    const recentOrder = fetchRecentOrder(sessionId).then(setRecent);
    const signedOut = async () => {
      if (!ordersView) { router.push('/auth'); return; }
      await recentOrder;
      setGuest(true); setLoading(false);
    };
    const token = localStorage.getItem('user_token');
    if (!token) { signedOut(); return; }

    fetch('/api/user/profile', { headers: { Authorization: `Bearer ${token}` } })
      .then(async (r) => {
        // Only an expired or invalid login signs the user out; a server or
        // network problem must not.
        if (r.status === 401) { localStorage.removeItem('user_token'); await signedOut(); return; }
        if (!r.ok) throw new Error();
        const d = await r.json();
        await recentOrder;
        setUser(d.user); setOrders(d.orders || []); setLoading(false);
      })
      .catch(async () => { await recentOrder; setLoadError(true); setLoading(false); });
  }, [router, ordersView]);

  const handleLogout = () => {
    localStorage.removeItem('user_token');
    localStorage.removeItem('user_data');
    window.dispatchEvent(new Event('auth-change'));
    router.push('/');
  };

  if (loading) return <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center"><div className="animate-spin w-8 h-8 border-2 border-[#F97316] border-t-transparent rounded-full" /></main>;

  // A guest who just paid sees that order and its downloads; no account needed.
  if (guest && recent) return (
    <main className="min-h-screen bg-[#FAFAFA] py-16 px-4" data-testid="orders-guest-recent">
      <div className="max-w-lg mx-auto space-y-6">
        <h1 className="text-3xl font-bold text-[#1A1A2E] text-center" style={{ fontFamily: 'Playfair Display, serif' }}>Your Order</h1>
        <RecentOrder order={recent} />
        <div className="bg-white rounded-2xl border border-gray-100 p-6 text-center">
          <p className="text-[#4A4A68] mb-4">Want to keep your order history? Create an account with the same email you used at checkout. This is optional.</p>
          <div className="flex flex-col sm:flex-row gap-3 justify-center">
            <Link href="/auth" className="inline-flex items-center justify-center border border-gray-200 text-[#4A4A68] px-6 py-3 rounded-xl font-semibold hover:bg-gray-50 transition-colors">Sign In or Register</Link>
            <Link href="/shop" className="inline-flex items-center justify-center bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold hover:bg-[#EA6C10] transition-colors">Continue Shopping</Link>
          </div>
        </div>
      </div>
    </main>
  );

  if (guest) return (
    <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4" data-testid="orders-guest">
      <div className="bg-white rounded-2xl shadow-xl p-8 w-full max-w-lg text-center">
        <div className="w-16 h-16 bg-orange-50 rounded-full flex items-center justify-center mx-auto mb-4"><Mail className="w-8 h-8 text-[#F97316]" /></div>
        <h1 className="text-2xl font-bold text-[#1A1A2E] mb-3" style={{ fontFamily: 'Playfair Display, serif' }}>View Your Orders</h1>
        <p className="text-[#4A4A68] mb-3">Bought as a guest? Your order details and any download links are sent to the email address you used at checkout. Check your spam folder too.</p>
        <p className="text-[#4A4A68] mb-6">To see your order history here, sign in, or create an account with that same email address.</p>
        <div className="flex flex-col sm:flex-row gap-3 justify-center">
          <Link href="/auth" className="inline-flex items-center justify-center bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold hover:bg-[#EA6C10] transition-colors">Sign In or Register</Link>
          <Link href="/contact" className="inline-flex items-center justify-center border border-gray-200 text-[#4A4A68] px-6 py-3 rounded-xl font-semibold hover:bg-gray-50 transition-colors">Contact Support</Link>
        </div>
      </div>
    </main>
  );

  if (loadError) return (
    <main className="min-h-screen bg-[#FAFAFA] flex items-center justify-center py-16 px-4">
      <div className="text-center max-w-lg w-full">
        {recent && <div className="mb-6"><RecentOrder order={recent} /></div>}
        <p className="text-[#4A4A68] mb-4">We couldn&apos;t load your orders. Please try again.</p>
        <button onClick={() => window.location.reload()} className="bg-[#F97316] text-white px-6 py-3 rounded-xl font-semibold">Retry</button>
      </div>
    </main>
  );

  return (
    <main className="min-h-screen bg-[#FAFAFA] py-12" data-testid="user-dashboard">
      <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-8">
          <div>
            <h1 className="text-3xl font-bold text-[#1A1A2E]" style={{ fontFamily: 'Playfair Display, serif' }}>My Account</h1>
            <p className="text-[#4A4A68]">Welcome back, {user?.name || 'Pet Lover'}!</p>
          </div>
          <button onClick={handleLogout} className="flex items-center gap-2 text-sm text-gray-500 hover:text-red-500 transition-colors" data-testid="user-logout-btn"><LogOut className="w-4 h-4" />Sign Out</button>
        </div>

        {recent && (
          <div className="mb-8"><RecentOrder order={recent} /></div>
        )}

        {/* Profile Card */}
        <div className="bg-white rounded-2xl border border-gray-100 p-6 mb-8">
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-[#F97316] flex items-center justify-center text-white text-2xl font-bold">{user?.name?.[0] || 'P'}</div>
            <div>
              <h2 className="text-xl font-bold text-[#1A1A2E]">{user?.name}</h2>
              <p className="text-[#4A4A68] text-sm">{user?.email}</p>
              <p className="text-xs text-gray-400 mt-1">Member since {new Date(user?.created_at).toLocaleDateString('en-US', { month: 'long', year: 'numeric' })}</p>
            </div>
          </div>
        </div>

        {/* Quick Stats */}
        <div className="grid sm:grid-cols-3 gap-4 mb-8">
          <div className="bg-white rounded-xl border border-gray-100 p-5 flex items-center gap-4">
            <div className="w-12 h-12 bg-blue-50 rounded-xl flex items-center justify-center"><ShoppingBag className="w-6 h-6 text-blue-500" /></div>
            <div><p className="text-2xl font-bold text-[#1A1A2E]">{orders.length}</p><p className="text-sm text-gray-500">Total Orders</p></div>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-5 flex items-center gap-4">
            <div className="w-12 h-12 bg-green-50 rounded-xl flex items-center justify-center"><DollarSign className="w-6 h-6 text-green-500" /></div>
            <div><p className="text-2xl font-bold text-[#1A1A2E]">${orders.reduce((s, o) => s + parseFloat(o.total), 0).toFixed(2)}</p><p className="text-sm text-gray-500">Total Spent</p></div>
          </div>
          <div className="bg-white rounded-xl border border-gray-100 p-5 flex items-center gap-4">
            <div className="w-12 h-12 bg-purple-50 rounded-xl flex items-center justify-center"><Package className="w-6 h-6 text-purple-500" /></div>
            <div><p className="text-2xl font-bold text-[#1A1A2E]">{orders.filter(o => o.status === 'confirmed' || o.status === 'paid').length}</p><p className="text-sm text-gray-500">Active Orders</p></div>
          </div>
        </div>

        {/* Orders */}
        <div className="bg-white rounded-2xl border border-gray-100 overflow-hidden">
          <div className="p-6 border-b border-gray-100"><h3 className="text-lg font-semibold text-[#1A1A2E]">Order History</h3></div>
          {orders.length === 0 ? (
            <div className="p-12 text-center">
              <ShoppingBag className="w-12 h-12 text-gray-300 mx-auto mb-4" />
              <p className="text-gray-500 mb-4">No orders yet</p>
              <Link href="/shop" className="text-[#F97316] font-semibold hover:underline">Start Shopping</Link>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-gray-50">
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Order</th>
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Product</th>
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Total</th>
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Status</th>
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Date</th>
                  <th className="text-left py-3 px-6 font-medium text-gray-500">Downloads</th>
                </tr></thead>
                <tbody>
                  {orders.map(o => (
                    <tr key={o.id} className="border-b border-gray-50">
                      <td className="py-4 px-6 font-mono text-xs">{o.order_id}</td>
                      <td className="py-4 px-6 font-medium">{o.product_name}</td>
                      <td className="py-4 px-6 font-semibold">${parseFloat(o.total).toFixed(2)}</td>
                      <td className="py-4 px-6"><span className={`px-2.5 py-1 rounded-full text-xs font-medium ${(o.status === 'confirmed' || o.status === 'paid' || o.status === 'processing') ? 'bg-green-100 text-green-700' : o.status === 'shipped' ? 'bg-blue-100 text-blue-700' : o.status === 'delivered' ? 'bg-purple-100 text-purple-700' : 'bg-yellow-100 text-yellow-700'}`}>{o.status}</span></td>
                      <td className="py-4 px-6 text-gray-500">{new Date(o.created_at).toLocaleDateString()}
                        {o.tracking_number && <p className="mt-1 text-xs">{o.tracking_url ? <a href={o.tracking_url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 text-blue-600 font-semibold hover:underline">Track {o.tracking_number}<ExternalLink className="w-3 h-3" /></a> : <>Tracking: {o.tracking_number}</>}</p>}
                        {o.payment_session_id && !o.is_digital && <a href={`/account/orders?session_id=${encodeURIComponent(o.payment_session_id)}`} className="block mt-1 text-xs text-[#F97316] font-semibold hover:underline">Order details &amp; photos</a>}
                      </td>
                      <td className="py-4 px-6">
                        {o.downloads?.length ? o.downloads.map((f) => (
                          <a key={f.product_id} href={`/api/orders/download?session_id=${encodeURIComponent(o.payment_session_id)}&product_id=${encodeURIComponent(f.product_id)}`} download title={f.title} className="inline-flex items-center gap-1 mr-3 text-green-700 font-semibold hover:underline whitespace-nowrap">
                            <Download className="w-4 h-4" />Download
                          </a>
                        )) : <span className="text-gray-400">&ndash;</span>}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
