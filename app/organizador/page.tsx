import Link from "next/link";
import type { Metadata } from "next";
import { getOrganizerRows } from "@/lib/organizer-data";
import type { OrganizerRow } from "@/lib/organizer";
import { attendanceOptions } from "@/lib/rsvp";
import { ModerateButton } from "@/components/ui/moderate-button";
export const metadata: Metadata = {
  title: "Lista do organizador",
  robots: { index: false, follow: false },
};
export const dynamic = "force-dynamic";

export default async function OrganizerPage() {
  const rows = await getOrganizerRows().catch(() => undefined);
  return (
    <main className="container organizer-page">
      <Link className="text-link" href="/#presenca">
        Voltar ao convite
      </Link>
      <h1>Lista do organizador</h1>
      {rows === undefined ? (
        <p role="alert">
          Não conseguimos abrir a lista agora. Confira a configuração e tente
          novamente.
        </p>
      ) : rows === null ? (
        <p>
          Acesso restrito ao organizador. Entre com sua conta Google pelo
          convite.
        </p>
      ) : (
        <OrganizerList rows={rows} />
      )}
    </main>
  );
}

function OrganizerList({ rows }: { rows: OrganizerRow[] }) {
  const going = rows.filter(
    (row) => row.attendance_status === "going" && !row.hidden,
  );
  return (
    <>
      <p>
        {rows.length} respostas · {going.length} confirmados ·{" "}
        {going.reduce((total, row) => total + row.companions_count, 0)}{" "}
        acompanhantes confirmados
      </p>
      <div className="organizer-toolbar">
        <a className="button" href="/organizador/exportar">
          Exportar lista CSV
        </a>
        <a className="text-link" href="/organizador">
          Atualizar lista
        </a>
        <Link className="text-link" href="/admin/event">
          Configurações do evento
        </Link>
        <Link className="text-link" href="/admin/analytics">
          Análise do convite
        </Link>
      </div>
      <p>
        Ocultar remove a resposta da lista pública, da contagem e da
        participação na praia. A resposta continua aqui para revisão, mesmo
        se o convidado editar.
      </p>
      {rows.length === 0 ? (
        <p>Ainda não há respostas.</p>
      ) : (
        <div className="organizer-table-wrap">
          <table className="organizer-table">
            <caption className="sr-only">
              Respostas dos convidados, visíveis apenas ao organizador
            </caption>
            <thead>
              <tr>
                {[
                  "Nome",
                  "Presença",
                  "O que leva",
                  "+1",
                  "Mensagem",
                  "Privacidade",
                  "Moderação",
                ].map((label) => (
                  <th key={label} scope="col">
                    {label}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.id}>
                  <td>{row.guest_profiles.full_name}</td>
                  <td>
                    {
                      attendanceOptions.find(
                        (o) => o.value === row.attendance_status,
                      )?.label
                    }
                    {row.hidden && " · Ocultado"}
                  </td>
                  <td>{row.contribution || "—"}</td>
                  <td>{row.companions_count}</td>
                  <td>
                    {row.message || "—"}
                    {row.sticker_message && <p><strong>Figurinha</strong> · {row.sticker_message}</p>}
                  </td>
                  <td>
                    {row.public_visibility_consent
                      ? row.avatar_visibility_consent
                        ? "Nome e foto permitidos"
                        : "Nome permitido"
                      : "Privado"}
                  </td>
                  <td>
                    {row.event_id && <ModerateButton eventId={row.event_id} id={row.id} hidden={row.hidden} stickerMessage={row.sticker_message} />}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
