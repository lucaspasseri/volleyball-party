import { z } from "zod";
import type { RsvpFailureCategory } from "./analytics/events";
import {
  rsvpInputSchema,
  safeAvatarUrl,
  savedRsvpSchema,
  type MutationResult,
} from "./rsvp";

// Small dependency boundary lets tests exercise authorization and failures without Next or live credentials.
export type MutationDependencies = {
  user: () => Promise<{ id: string; avatar: unknown } | null>;
  save: (
    actor: string,
    data: Record<string, unknown>,
    code: string,
  ) => Promise<unknown>;
};
export async function persistRsvp(
  input: unknown,
  dependencies: MutationDependencies,
): Promise<MutationResult> {
  try {
    const user = await dependencies.user();
    if (!user)
      return {
        ok: false,
        failureCategory: "session_expired",
        message: "Sua sessão terminou. Entre com Google de novo para salvar.",
      };
    const parsed = rsvpInputSchema.safeParse(input);
    if (!parsed.success)
      return {
        ok: false,
        failureCategory: "validation",
        message: "Confira os campos destacados e tente de novo.",
        fieldErrors: z.flattenError(parsed.error).fieldErrors,
      };
    const { invite_code, ...values } = parsed.data;
    // The caller comes from the verified session and is separate from form data.
    const result = await dependencies.save(
      user.id,
      { ...values, avatar_url: safeAvatarUrl(user.avatar) },
      invite_code,
    );
    const response = z
      .object({
        ok: z.boolean(),
        code: z.string().optional(),
        rsvp: savedRsvpSchema.optional(),
      })
      .safeParse(result);
    if (!response.success)
      return {
        ok: false,
        failureCategory: "unavailable",
        message: "Não foi possível verificar a confirmação. Tente de novo.",
      };
    if (!response.data.ok || !response.data.rsvp) {
      const failures = new Map<string, [RsvpFailureCategory, string]>([
        ["stale_event", ["unavailable", "O evento mudou. Recarregue a página antes de responder."]],
        ["closed", ["unavailable", "As confirmações para este evento estão encerradas."]],
        ["rate_limited", ["rate_limited", "Muitas tentativas em pouco tempo. Espere um minuto e tente de novo."]],
        ["invite_required", ["invite_required", "Confira o código que veio com seu convite."]],
        ["invalid_input", ["validation", "Confira os campos do formulário e tente de novo."]],
        ["unauthenticated", ["session_expired", "Sua sessão terminou. Entre com Google de novo para salvar."]],
      ]);
      const [failureCategory, message] = failures.get(response.data.code ?? "") ??
        ["unavailable", "Não conseguimos salvar sua resposta. Tente de novo."];
      return {
        ok: false,
        failureCategory,
        message,
      };
    }
    return {
      ok: true,
      message:
        "Resposta salva com carinho! Você pode mudar de ideia quando quiser.",
      rsvp: response.data.rsvp,
    };
  } catch {
    return {
      ok: false,
      failureCategory: "unavailable",
      message:
        "Não conseguimos salvar agora. Seus campos continuam aqui; tente de novo.",
    };
  }
}
