/* Suppression définitive du compte de l'appelant.

   Le jeton est vérifié dans le code plutôt que par la plateforme : on a besoin
   de répondre aux requêtes OPTIONS du navigateur (CORS), que `verify_jwt`
   rejetterait avant même d'arriver ici.

   L'utilisateur ne peut supprimer que LUI-MÊME : l'identifiant supprimé est
   celui que le serveur d'authentification associe au jeton présenté, jamais un
   identifiant fourni dans la requête. Rien à passer, rien à falsifier. */

import { effacerDossiers, ouvrirCoffre } from "../scans/coffre.ts";

const URL_SB = Deno.env.get("SUPABASE_URL")!;
const CLE_ADMIN = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

function repondre(corps: unknown, status = 200) {
  return new Response(JSON.stringify(corps), {
    status,
    headers: { ...CORS, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return repondre({ erreur: "methode" }, 405);

  const entete = req.headers.get("Authorization") || "";
  const jeton = entete.replace(/^Bearer\s+/i, "").trim();
  if (!jeton) return repondre({ erreur: "jeton absent" }, 401);

  /* Qui es-tu ? C'est le serveur d'authentification qui répond, pas le client. */
  const rUser = await fetch(`${URL_SB}/auth/v1/user`, {
    headers: { Authorization: `Bearer ${jeton}`, apikey: CLE_ADMIN },
  });
  if (!rUser.ok) return repondre({ erreur: "jeton invalide" }, 401);
  const user = await rUser.json();
  const uid: string = user?.id;
  if (!uid) return repondre({ erreur: "jeton invalide" }, 401);

  const admin = {
    apikey: CLE_ADMIN,
    Authorization: `Bearer ${CLE_ADMIN}`,
    "Content-Type": "application/json",
  };

  /* Les données d'abord, le compte en dernier : si quelque chose casse en
     route, il reste un compte capable de réessayer plutôt que des données
     orphelines que plus personne ne peut atteindre.

     Toutes ces tables sont en `on delete cascade` sur `auth.users` : en marche
     nominale, la suppression du compte les emporterait de toute façon. Mais
     c'est justement le chemin d'erreur que cette fonction documente elle-même
     — « données effacées mais compte conservé » — qui rend la liste
     nécessaire : si la suppression du compte échoue, tout ce qui n'a pas été
     effacé ici SURVIT, et la personne à qui on vient de répondre croit être
     partie. La liste doit donc rester complète.

     À jour des migrations 001 à 012 (relu le 09/08 — 011 et 012 ne créent
     aucune table, la liste ci-dessous est donc inchangée). TOUTE nouvelle
     table portant un `user_id` doit être ajoutée ici en même temps qu'elle est
     créée. */
  const efface = async (chemin: string) => {
    const r = await fetch(`${URL_SB}/rest/v1/${chemin}`, { method: "DELETE", headers: admin });
    if (!r.ok) throw new Error(`${chemin} : ${r.status} ${await r.text()}`);
  };

  /* LES PLANCHES DE MANGA (migration 022, 28/12/2026), ET EN TOUT PREMIER. Elles
     sont chez Backblaze : aucune cascade SQL ne les atteint, et la ligne qui les
     désigne est la seule façon de les retrouver. Si Backblaze ne répond pas, on
     s'arrête ICI : le compte et la bibliothèque restent entiers, la personne
     peut réessayer. Seuls ses chapitres sont déjà marqués « à supprimer », et
     le contrôle quotidien finira de les effacer.
     `scans_a_supprimer` retire aussi, dans la même transaction, le droit d'en
     envoyer d'autres : un second appareil ne peut pas glisser un chapitre pendant
     l'effacement. Une ligne trop fraîche (ses adresses d'envoi marchent encore)
     survit au compte, sans plus le nommer, et le contrôle quotidien la termine.
     Un compte sans chapitre ne parle jamais à Backblaze, et n'en dépend pas. */
  const rpc = (nom: string, args: unknown) =>
    fetch(`${URL_SB}/rest/v1/rpc/${nom}`, { method: "POST", headers: admin, body: JSON.stringify(args) });
  const effacerScans = async () => {
    const r = await rpc("scans_a_supprimer", { p_compte: uid });
    /* 404 : la 022 n'est pas (ou plus) en base. Pas de table, pas d'images. */
    if (r.status === 404) { await r.body?.cancel(); return; }
    if (!r.ok) throw new Error(`chapitres : ${r.status}`);
    const ids: string[] = await r.json();
    if (ids.length) {
      const o = ouvrirCoffre();
      if ("absents" in o) throw new Error("images : stockage non configuré");
      try { await effacerDossiers(o.coffre, ids.map((id) => id + "/")); }
      catch { throw new Error("images non effacées, réessaie plus tard"); }
      const e = await rpc("scans_effaces", { p_ids: ids });
      if (!e.ok) throw new Error(`chapitres : ${e.status}`);
    }
    await efface(`scans_lecture?compte=eq.${uid}`);
  };

  try {
    await effacerScans();
    await efface(`mes_series?user_id=eq.${uid}`);
    await efface(`abonnements?suiveur=eq.${uid}`);
    await efface(`abonnements?suivi=eq.${uid}`);
    await efface(`codes_partage?proprio=eq.${uid}`);

    /* Les notifications (migration 003). `push_appareils` porte l'abonnement
       du téléphone : oublié ici, il resterait dans le balayage de `notifier`
       et continuerait de recevoir des notifications pour un compte disparu. */
    await efface(`push_appareils?user_id=eq.${uid}`);
    await efface(`push_cloches?user_id=eq.${uid}`);
    await efface(`push_reglages?user_id=eq.${uid}`);
    await efface(`push_envois?user_id=eq.${uid}`);

    /* Les recommandations (migration 009), des DEUX côtés : celles que la
       personne a envoyées, et celles qu'elle a reçues. Les premières restent
       affichées chez le destinataire tant qu'elles existent. */
    await efface(`recommandations?de=eq.${uid}`);
    await efface(`recommandations?vers=eq.${uid}`);

    await efface(`profils?user_id=eq.${uid}`);

    const rDel = await fetch(`${URL_SB}/auth/v1/admin/users/${uid}`, {
      method: "DELETE",
      headers: { apikey: CLE_ADMIN, Authorization: `Bearer ${CLE_ADMIN}` },
    });
    if (!rDel.ok) {
      return repondre(
        { erreur: "donnees effacees mais compte conserve", detail: await rDel.text() },
        500,
      );
    }
  } catch (e) {
    return repondre({ erreur: String((e as Error).message || e) }, 500);
  }

  return repondre({ ok: true });
});
