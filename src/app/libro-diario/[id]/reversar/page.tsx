import { redirect } from 'next/navigation';

export default async function ReversarAsientoPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  redirect(`/libro-diario/${id}`);
}
