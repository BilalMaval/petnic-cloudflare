import UserDashboard from '@/components/views/UserDashboard';
export const metadata = { title: 'My Orders | PETNIC STUDIO', robots: { index: false, follow: false } };
export default function OrdersPage() { return <UserDashboard ordersView />; }
