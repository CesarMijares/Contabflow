import { AppShell } from '../../../app-shell';
import { requireActor } from '../../../require-actor';
import { getLegalDoc } from '@/lib/legal-data';
import { contractStatusLabel } from '@/lib/legal';
import { formatDate } from '@/lib/fase1';
import { PrintButton } from './print-button';

export const dynamic = 'force-dynamic';
export default async function ContractPrintPage({ params }: { params: Promise<{ id: string }> }) {
  const { actor, allowed } = await requireActor('legal:view');
  const { id } = await params;
  const doc = allowed ? await getLegalDoc(id).catch(() => null) : null;
  return (
    <AppShell actor={actor} active="/legal" crumb="ContabFlow · Equipo / Legal / Documento" title={doc ? doc.title : 'Documento'}>
      {!allowed ? <div className="error">Tu rol no tiene permiso legal:view.</div>
      : !doc ? <div className="error">Documento no encontrado.</div> : <>
        <p className="no-print"><a href={`/legal/${doc.companyId}`}>← Volver a la empresa</a> <PrintButton /></p>
        <article className="contract-sheet">
          <pre className="contract-text">{doc.text}</pre>
          <hr />
          <p className="small">Estado: {contractStatusLabel(doc.status)} · Plantilla: {doc.templateVersion} · Hash SHA-256: <span className="mono">{doc.hash}</span></p>
          {doc.acceptance ? <p className="small">Aceptado por {doc.acceptance.name} ({doc.acceptance.email}) el {formatDate(doc.acceptance.acceptedAt)} vía {doc.acceptance.channel}
            {doc.acceptance.ip ? ` desde IP ${doc.acceptance.ip}` : ' (registro interno asistido, sin IP del cliente)'}.</p>
            : <p className="small">Sin aceptación registrada todavía.</p>}
        </article>
      </>}
    </AppShell>
  );
}
