// Lecteur manga — le point d'entrée, et rien d'autre (voir `relais.ts`).
//
// Déploiement :  supabase functions deploy scans --no-verify-jwt
// (`--no-verify-jwt` : le jeton est contrôlé dans le code, sinon la plateforme
// refuserait la question préalable du navigateur avant d'arriver ici.)

import { servir } from "./relais.ts";

Deno.serve(servir);
