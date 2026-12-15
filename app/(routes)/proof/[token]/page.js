import ProofPage from '@/components/views/ProofPage';
export const metadata = { title: 'Review your proof | PETNIC STUDIO', robots: { index: false, follow: false } };
export default async function Page({ params }) {
  const { token } = await params;
  return <ProofPage token={token} />;
}
