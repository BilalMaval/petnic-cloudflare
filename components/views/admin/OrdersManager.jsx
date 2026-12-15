"use client";
import React, { useState, useEffect } from 'react';
import { Truck, Download, Search, Calendar, Filter, Package, DollarSign, ShoppingBag, Camera, AlertCircle } from 'lucide-react';
import OrderDetail from './OrderDetail';
import { STATUSES as ORDER_STATUSES, STATUS_LABELS, WAITING_ON_ME, WAITING_ON_CUSTOMER } from '@/lib/order-statuses';

export default function OrdersManager({ token }) {
  const [orders, setOrders] = useState([]);
  const [filteredOrders, setFilteredOrders] = useState([]);
  const [filter, setFilter] = useState('all');
  const [typeFilter, setTypeFilter] = useState('all');
  const [search, setSearch] = useState('');
  const [dateRange, setDateRange] = useState('all');
  const [openId, setOpenId] = useState(null);
  const [queue, setQueue] = useState('all'); // all | me | customer
  const [jobs, setJobs] = useState(null);       // result of "Send due reminders"
  const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' };

  const load = () => {
    fetch(`/api/admin/orders?status=${filter}`, { headers }).then(r => r.json()).then(d => setOrders(d.orders || []));
  };

  useEffect(load, [token, filter]);

  // Apply client-side filters
  useEffect(() => {
    let filtered = [...orders];
    
    // Search filter
    if (search) {
      const searchLower = search.toLowerCase();
      filtered = filtered.filter(o => 
        o.order_id?.toLowerCase().includes(searchLower) ||
        o.customer_name?.toLowerCase().includes(searchLower) ||
        o.customer_email?.toLowerCase().includes(searchLower) ||
        o.product_name?.toLowerCase().includes(searchLower)
      );
    }
    
    // "Waiting on me" / "Waiting on customer"
    if (queue === 'me') filtered = filtered.filter(o => WAITING_ON_ME.includes(o.status));
    if (queue === 'customer') filtered = filtered.filter(o => WAITING_ON_CUSTOMER.includes(o.status));

    // Type filter
    if (typeFilter !== 'all') {
      switch(typeFilter) {
        case 'dropship': filtered = filtered.filter(o => o.is_dropship); break;
        case 'digital': filtered = filtered.filter(o => o.is_digital); break;
        case 'custom': filtered = filtered.filter(o => o.custom_order); break;
        case 'standard': filtered = filtered.filter(o => !o.is_dropship && !o.is_digital && !o.custom_order); break;
      }
    }
    
    // Date filter
    if (dateRange !== 'all') {
      const now = new Date();
      let startDate;
      switch(dateRange) {
        case 'today': startDate = new Date(now.setHours(0,0,0,0)); break;
        case 'week': startDate = new Date(now.setDate(now.getDate() - 7)); break;
        case 'month': startDate = new Date(now.setMonth(now.getMonth() - 1)); break;
        case 'quarter': startDate = new Date(now.setMonth(now.getMonth() - 3)); break;
      }
      if (startDate) {
        filtered = filtered.filter(o => new Date(o.created_at) >= startDate);
      }
    }
    
    setFilteredOrders(filtered);
  }, [orders, search, typeFilter, dateRange, queue]);

  // Runs the hourly reminder job right now (the timer does the same every hour).
  const runReminders = async () => {
    setJobs({ busy: true });
    try {
      const due = await (await fetch('/api/admin/reminders', { headers })).json();
      const n = (due.proofReminders || 0) + (due.photoReminders || 0) + (due.reviewRequests || 0) + (due.proofFlagged || 0) + (due.photoFlagged || 0);
      if (due.errors?.length) return setJobs({ error: due.errors[0] });
      if (n === 0) return setJobs({ text: 'Nothing is due right now. The timer checks every hour.' });
      if (!window.confirm(`Send ${due.proofReminders + due.photoReminders} reminder(s), ${due.reviewRequests} review request(s) and flag ${due.proofFlagged + due.photoFlagged} order(s) now?`)) return setJobs(null);
      const res = await (await fetch('/api/admin/reminders', { method: 'POST', headers })).json();
      setJobs(res.errors?.length ? { error: res.errors[0] } : { text: `Done: ${res.proofReminders + res.photoReminders} reminder(s), ${res.reviewRequests} review request(s), ${res.proofFlagged + res.photoFlagged} flagged.` });
      load();
    } catch {
      setJobs({ error: 'Could not run the reminders. Please try again.' });
    }
  };

  const updateStatus = async (id, status) => {
    await fetch('/api/admin/orders', { method: 'PUT', headers, body: JSON.stringify({ id, status }) });
    load();
  };

  // Calculate stats
  const stats = {
    total: filteredOrders.length,
    revenue: filteredOrders.reduce((sum, o) => sum + (parseFloat(o.total) || 0), 0),
    pending: filteredOrders.filter(o => o.status === 'pending').length,
    confirmed: filteredOrders.filter(o => o.status === 'confirmed').length,
  };

  return (
    <div data-testid="admin-orders-manager">
      <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 mb-6">
        <div>
          <h2 className="text-2xl font-bold text-[#1A1A2E]" style={{ fontFamily: 'Playfair Display, serif' }}>Orders</h2>
          <p className="text-sm text-gray-500 mt-1">{filteredOrders.length} of {orders.length} orders</p>
        </div>
      </div>

      {/* Stats Cards */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-4 mb-6">
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-blue-100 flex items-center justify-center">
              <ShoppingBag className="w-5 h-5 text-blue-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#1A1A2E]">{stats.total}</p>
              <p className="text-xs text-gray-500">Total Orders</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#1A1A2E]">${stats.revenue.toFixed(0)}</p>
              <p className="text-xs text-gray-500">Revenue</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-yellow-100 flex items-center justify-center">
              <Package className="w-5 h-5 text-yellow-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#1A1A2E]">{stats.pending}</p>
              <p className="text-xs text-gray-500">Pending</p>
            </div>
          </div>
        </div>
        <div className="bg-white rounded-xl border border-gray-100 p-4">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-lg bg-green-100 flex items-center justify-center">
              <Package className="w-5 h-5 text-green-600" />
            </div>
            <div>
              <p className="text-2xl font-bold text-[#1A1A2E]">{stats.confirmed}</p>
              <p className="text-xs text-gray-500">Confirmed</p>
            </div>
          </div>
        </div>
      </div>

      {/* Who is the order waiting on? */}
      <div className="flex flex-wrap gap-2 mb-4" role="tablist" aria-label="Orders by who they are waiting on" data-testid="queue-tabs">
        {[
          ['all', 'All orders', null],
          ['me', 'Waiting on me', orders.filter((o) => WAITING_ON_ME.includes(o.status)).length],
          ['customer', 'Waiting on customer', orders.filter((o) => WAITING_ON_CUSTOMER.includes(o.status)).length],
        ].map(([key, label, count]) => (
          <button key={key} role="tab" aria-selected={queue === key} onClick={() => setQueue(key)} data-testid={`queue-${key}`}
            className={`px-4 py-2 rounded-full text-sm font-semibold border ${queue === key ? 'bg-[#F97316] text-white border-[#F97316]' : 'bg-white text-gray-600 border-gray-200 hover:border-[#F97316]'}`}>
            {label}{count !== null ? ` (${count})` : ''}
          </button>
        ))}
        <button onClick={runReminders} disabled={jobs?.busy} className="ml-auto px-4 py-2 rounded-full text-sm font-semibold border border-gray-200 bg-white text-gray-600 hover:border-[#F97316] disabled:opacity-50" data-testid="run-reminders">{jobs?.busy ? 'Checking…' : 'Send due reminders'}</button>
      </div>
      {jobs && !jobs.busy && <p role="status" className={`text-sm mb-4 ${jobs.error ? 'text-red-600' : 'text-gray-600'}`} data-testid="reminders-result">{jobs.error || jobs.text}</p>}

      {/* Search & Filters */}
      <div className="flex flex-col lg:flex-row gap-4 mb-6">
        <div className="relative flex-1">
          <Search className="absolute left-4 top-1/2 -translate-y-1/2 w-5 h-5 text-gray-400" />
          <input
            type="text"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search orders, customers, products..."
            className="w-full pl-12 pr-4 py-3 border border-gray-200 rounded-xl focus:ring-2 focus:ring-orange-200 outline-none"
            data-testid="order-search-input"
          />
        </div>
        <select value={filter} onChange={e => setFilter(e.target.value)} className="px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none min-w-[140px]" data-testid="status-filter">
          <option value="all">All Status</option>
          {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
        </select>
        <select value={typeFilter} onChange={e => setTypeFilter(e.target.value)} className="px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none min-w-[140px]" data-testid="type-filter">
          <option value="all">All Types</option>
          <option value="dropship">Dropship</option>
          <option value="digital">Digital</option>
          <option value="custom">Custom</option>
          <option value="standard">Standard</option>
        </select>
        <select value={dateRange} onChange={e => setDateRange(e.target.value)} className="px-4 py-3 bg-white border border-gray-200 rounded-xl text-sm outline-none min-w-[140px]" data-testid="date-filter">
          <option value="all">All Time</option>
          <option value="today">Today</option>
          <option value="week">Last 7 Days</option>
          <option value="month">Last 30 Days</option>
          <option value="quarter">Last 3 Months</option>
        </select>
      </div>

      <div className="bg-white rounded-xl border border-gray-100 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead><tr className="bg-gray-50 border-b">
              <th className="text-left py-3 px-4 font-medium text-gray-600">Order ID</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Customer</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Product</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Total</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Type</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Status</th>
              <th className="text-left py-3 px-4 font-medium text-gray-600">Date</th>
              <th className="text-right py-3 px-4 font-medium text-gray-600">Actions</th>
            </tr></thead>
            <tbody>
              {filteredOrders.length === 0 ? (
                <tr><td colSpan={8} className="text-center py-12 text-gray-400">No orders found</td></tr>
              ) : filteredOrders.map(o => (
                <tr key={o.id} className="border-b border-gray-50 hover:bg-gray-50">
                  <td className="py-3 px-4 font-mono text-xs">{o.order_id}</td>
                  <td className="py-3 px-4"><p className="font-medium">{o.customer_name || 'Guest'}</p><p className="text-xs text-gray-400">{o.customer_email}</p>{o.payment_session_id && <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400 mt-0.5" data-testid="order-payment-method">{o.payment_session_id.startsWith('pp_') ? 'PayPal' : o.payment_session_id.startsWith('free_') ? 'Free (coupon)' : 'Stripe'}</p>}{o.shipping_address && typeof o.shipping_address === 'object' && <p className="text-xs text-gray-500 mt-1 leading-snug" data-testid="order-shipping-address">{[o.shipping_address.name, o.shipping_address.line1, o.shipping_address.line2, [o.shipping_address.city, o.shipping_address.state, o.shipping_address.postal_code].filter(Boolean).join(', '), o.shipping_address.country].filter(Boolean).map((line, i) => <span key={i} className="block">{line}</span>)}</p>}</td>
                  <td className="py-3 px-4">
                    <p>{o.product_name}</p>
                    {o.selected_design && <p className="text-xs text-purple-600">Style: {o.selected_design}</p>}
                    {o.size && <p className="text-xs text-gray-400">Size: {o.size}</p>}
                    {o.items?.[0]?.custom?.pet_description && <p className="text-xs text-gray-500">Pet: {o.items[0].custom.pet_description}</p>}
                  </td>
                  <td className="py-3 px-4 font-semibold">${parseFloat(o.total).toFixed(2)}</td>
                  <td className="py-3 px-4">
                    <div className="flex flex-col gap-1">
                      {o.is_dropship && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-purple-100 text-purple-700 rounded text-xs font-medium">
                          <Truck className="w-3 h-3" />Dropship
                        </span>
                      )}
                      {o.is_digital && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 bg-blue-100 text-blue-700 rounded text-xs font-medium">
                          <Download className="w-3 h-3" />Digital
                        </span>
                      )}
                      {o.custom_order && (
                        <span className="px-2 py-0.5 bg-orange-100 text-orange-700 rounded text-xs font-medium">Custom</span>
                      )}
                      {!o.is_dropship && !o.is_digital && !o.custom_order && (
                        <span className="px-2 py-0.5 bg-gray-100 text-gray-600 rounded text-xs font-medium">Standard</span>
                      )}
                    </div>
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-1 rounded-full text-xs font-medium ${(o.status === 'confirmed' || o.status === 'paid') ? 'bg-green-100 text-green-700' : o.status === 'pending' ? 'bg-yellow-100 text-yellow-700' : o.status === 'shipped' ? 'bg-blue-100 text-blue-700' : o.status === 'delivered' ? 'bg-purple-100 text-purple-700' : 'bg-red-100 text-red-700'}`}>{STATUS_LABELS[o.status] || o.status}</span>
                    {o.wants_photo && o.file_count === 0 && <p className="mt-1 inline-flex items-center gap-1 text-[11px] font-semibold text-red-600" data-testid="badge-no-photo"><AlertCircle className="w-3 h-3" />No photo yet</p>}
                    {o.file_count > 0 && <p className={`mt-1 inline-flex items-center gap-1 text-[11px] font-semibold ${o.files_rejected ? 'text-red-600' : o.files_unchecked ? 'text-orange-600' : 'text-green-700'}`} data-testid="badge-files"><Camera className="w-3 h-3" />{o.file_count} file{o.file_count === 1 ? '' : 's'}{o.files_unchecked ? ` · ${o.files_unchecked} to check` : ''}{o.files_rejected ? ' · new photo requested' : ''}</p>}
                    {!o.is_digital && !o.shipping_address?.line1 && <p className="mt-1 text-[11px] font-semibold text-red-600">No address</p>}
                    {o.tracking_number && <p className="mt-1 text-[11px] text-blue-600">Tracking: {o.tracking_number}</p>}
                    {o.cj_order_id && (
                      <p className="text-xs text-purple-600 mt-1">CJ: {o.cj_order_id}</p>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-gray-500">{new Date(o.created_at).toLocaleDateString()}</td>
                  <td className="py-3 px-4 text-right">
                    <button onClick={() => setOpenId(o.id)} className="mr-2 text-xs font-semibold text-[#F97316] border border-[#F97316] rounded px-2 py-1 hover:bg-orange-50" data-testid={`open-order-${o.order_id}`}>Details</button>
                    <select value={o.status} onChange={e => updateStatus(o.id, e.target.value)} className="text-xs border border-gray-200 rounded px-2 py-1 outline-none">
                      {ORDER_STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABELS[s]}</option>)}
                    </select>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
      {openId && <OrderDetail token={token} orderId={openId} onClose={() => setOpenId(null)} onChanged={load} />}
    </div>
  );
}
