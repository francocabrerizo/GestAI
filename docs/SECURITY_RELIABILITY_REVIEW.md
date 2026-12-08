# Revisión Integral de Seguridad y Confiabilidad — Gest / GestAI

- **Fecha:** 2026-12-08
- **Alcance auditado:** `src/**` (Auth, Storage, DB/RLS, APIs/Webhooks/Crons, Mensajería, Web Push, Gest AI y los 11 módulos funcionales de servidor y cliente) y `next.config.ts`.
- **Rol:** Staff Software Engineer & AppSec Auditor.
- **Regla de oro respetada:** Cero modificaciones en `supabase/migrations/**`, cero cambios de diseño visual/UX/copy, cero nuevas dependencias y cero alteraciones de límites arquitectónicos del Monolito Modular.

---

## A. Bugs y vulnerabilidades corregidos

### Severidad Crítica

1. **Inyección de referencias foráneas cross-tenant (IDOR entre organizaciones)**
   - **Ubicación:** `src/shared/db/tenant-guards.ts:59-250` (guardia centralizada) aplicada en:
     - `src/features/properties/repository.ts:427,498,595`
     - `src/features/contacts/repository.ts:419,482,541`
     - `src/features/deals/repository.ts:231,329,460`
     - `src/features/contracts/repository.ts:299`
     - `src/features/billing/repository.ts:228`
     - `src/features/maintenance/repository.ts:249,337,450`
     - `src/features/calendar/repository.ts:417,566`
     - `src/features/chat/repository.ts:294,852,906`
     - `src/features/dashboard/repository.ts:246,374`
     - `src/features/ai-copilot/repository.ts:346` y `src/shared/ai/tools.ts:446,691`
   - **Riesgo real:** Las políticas RLS en PostgreSQL validan `user_belongs_to_org(organization_id)` sobre la fila insertada/actualizada, pero las llaves foráneas (`property_id`, `contact_id`, `contract_id`, `deal_id`, `work_order_id`, `conversation_id`, `assigned_to`, `assigned_member_id`) no son compuestas `(organization_id, id)`. Un usuario autenticado en el Tenant A podía enviar un UUID válido del Tenant B en mutaciones para vincular registros propios con entidades o agentes de otra inmobiliaria.
   - **Corrección:** Se creó `assertOrganizationReferences(supabase, organizationId, refs)` en `src/shared/db/tenant-guards.ts`, verificando en paralelo y antes de cada inserción/actualización/asignación que todas las entidades y usuarios referenciados pertenezcan estrictamente al `organizationId` activo (y no estén soft-deleted ni inactivos).

### Severidad Alta

2. **SSRF mediante registro y despacho de `endpoint` Web Push arbitrario**
   - **Ubicación:** `src/features/notifications/actions.ts:35-42` y `src/shared/notifications/push.ts:87-99`
   - **Riesgo real:** `savePushSubscriptionSchema` aceptaba cualquier `z.string().url()`, permitiendo a un usuario autenticado registrar URLs internas (`http://169.254.169.254/...`, `http://127.0.0.1:...`, hosts privados/RFC1918) y provocar peticiones POST salientes desde el servidor vía `web-push`.
   - **Corrección:** Se aplicó `assertSafePublicHttpsUrl` (política anti-SSRF con validación HTTPS puerto 443 y resolución DNS contra rangos privados/loopback/IMDS/CGNAT) tanto al registrar la suscripción en `savePushSubscriptionAction` como justo antes de despachar cada notificación en `sendOrganizationWebPush`, desactivando automáticamente suscripciones que fallen la validación.

3. **Aislamiento multi-tenant y endurecimiento anti-traversal en Storage (`service_role`)**
   - **Ubicación:** `src/shared/storage/index.ts:60-104,190-231` y llamadores en `src/features/billing/repository.ts:202,380,391`, `src/features/contracts/repository.ts:670,750,906`, `src/features/chat/repository.ts:806`, `src/features/contacts/repository.ts:32-44,642,649`, `src/features/properties/repository.ts:49-60,829,953,1054`, `src/app/api/integrations/n8n/properties/route.ts:897`
   - **Riesgo real:** `getSignedAssetUrl` y `deleteAsset` operan con `createAdminSupabaseClient()` (sin RLS de Storage). Cualquier ruta con prefijo de otro tenant o secuencias de evasión (`\`, `//`, `%2e`, `%2f`, `%5c`, caracteres de control, esquemas URI) podía firmarse o eliminarse si llegaba desde una fuente no sanitizada.
   - **Corrección:** Se endureció `assertRelativeStoragePath`, se incorporó `assertOrganizationStoragePath(storagePath, organizationId)` exigiendo prefijo estricto `${organizationId}/` en `getSignedAssetUrl` y `deleteAsset`, y se propagó `organizationId` en el 100% de los llamadores de firma y borrado.

4. **Búsqueda global sin filtro `organization_id` en recibos de entrega Zernio**
   - **Ubicación:** `src/shared/messaging/ingestion.ts:470-532`
   - **Riesgo real:** Si un webhook de estado (`delivered`/`read`) llegaba sin `account_id` o con una cuenta inactiva/desconocida, `ingestWebhookDeliveryReceipt` ejecutaba una consulta sobre `messages` sin `.eq("organization_id", ...)`, rompiendo la regla de aislamiento multi-tenant en consultas `service_role`.
   - **Corrección:** Ahora se exige `externalAccountId` y una `channel_connections` en estado `active`; si falta o no está activa, se registra `processing_status = "ignored"` y jamás se consulta `messages` sin `.eq("organization_id", organizationId)`.

5. **Fallo silencioso por RLS al recalcular reputación de técnicos (`service_reviews`)**
   - **Ubicación:** `src/features/maintenance/repository.ts:448-501`
   - **Riesgo real:** La política RLS de `UPDATE` en `organization_members` requiere `team:manage`. Cuando un usuario con `maintenance:write` pero sin `team:manage` (ej. Administración) calificaba una orden de trabajo, el `UPDATE` de `rating_avg`/`rating_count` afectaba silenciosamente 0 filas y dejaba desactualizado el promedio del técnico en `/team`.
   - **Corrección:** Tras validar con `assertOrganizationReferences` que la orden, el miembro y el contacto pertenecen al tenant e insertar `service_reviews` bajo RLS, la actualización estricta de `rating_avg` y `rating_count` se realiza acotada por `.eq("id", params.memberId).eq("organization_id", params.organizationId)` usando `createAdminSupabaseClient()`, verificando explícitamente el error.

6. **Condición de carrera TOCTOU (doble ejecución) en aprobación de propuestas de Gest AI**
   - **Ubicación:** `src/features/ai-copilot/repository.ts:261-312,580-596` y `src/features/ai-copilot/domain.ts:390-540`
   - **Riesgo real:** `approveAndExecuteAiProposal` leía `status === 'pending'`, ejecutaba las inserciones CRM y recién después marcaba `executed` sin filtrar `.eq("status", "pending")`. Dos clics o peticiones concurrentes podían duplicar eventos, tareas, propiedades o contactos. Además `extractProposalPayload` no validaba fechas invertidas (`end_at <= start_at`), montos negativos/infinitos ni valores válidos del enum `contact_roles`.
   - **Corrección:** Se implementó un *claim* atómico previo `pending -> approved` (`.eq("status", "pending").select("id").maybeSingle()`) antes de ejecutar cualquier efecto secundario; se verificó fila afectada en `enable_human_takeover`; y se endureció `extractProposalPayload` para validar fechas, topes monetarios `MAX_MONEY_AMOUNT` y enums permitidos.

7. **Falta de whitelist MIME y archivos huérfanos en carga de comprobantes (`/billing`)**
   - **Ubicación:** `src/features/billing/actions.ts:116-180` y `src/features/billing/repository.ts:346-408`
   - **Riesgo real:** `uploadFinancialReceiptAction` aceptaba cualquier `Content-Type` (`text/html`, `image/svg+xml`, scripts) y `uploadFinancialReceiptRecord` subía el binario a Storage antes de verificar que el movimiento existiera en el tenant, dejando objetos huérfanos si la actualización en PostgreSQL fallaba.
   - **Corrección:** Se impuso whitelist estricta de MIME (`image/jpeg`, `image/png`, `image/webp`, `image/avif`, `application/pdf`), se valida pertenencia del movimiento antes de subir, se limpia el archivo subido con `deleteAsset(..., { organizationId })` ante error de DB y se elimina el comprobante anterior al reemplazarlo.

8. **Bug funcional en recordatorio manual de `/calendar` (filtro de estado incompatible con la DB)**
   - **Ubicación:** `src/features/calendar/repository.ts:716`
   - **Riesgo real:** `sendCalendarEventReminderRecord` consultaba `channel_connections` con `.eq("status", "connected")`, pero el `CHECK` de PostgreSQL únicamente permite `'active' | 'paused' | 'disconnected'`. La consulta devolvía siempre `null` y nunca adjuntaba el `external_account_id` real del canal WhatsApp.
   - **Corrección:** Se corrigió el filtro a `.eq("status", "active")`.

9. **Evasión de Open Redirect vía backslash/caracteres de control en `sanitizeNextPath`**
   - **Ubicación:** `src/features/iam/domain.ts:227-262`
   - **Riesgo real:** Entradas como `/\evil.com` o `/\t/evil.com` superaban la verificación básica `startsWith("/") && !startsWith("//")` y los navegadores normalizan `\` como `/`, provocando redirecciones a dominios externos tras login.
   - **Corrección:** Se rechazan explícitamente `\`, caracteres de control ASCII y rutas no relativas, y se valida el parseo con `new URL(trimmed, "http://localhost")` exigiendo `origin === "http://localhost"`.

10. **Mutación de contador compartido de no leídos por roles de solo lectura en `/chat`**
    - **Ubicación:** `src/features/chat/actions.ts:384-391` y `src/features/chat/components/ChatClientView.tsx:329`
    - **Riesgo real:** `markConversationReadAction` permitía a un usuario con solo `chat:read` reiniciar a `0` el `unread_count` global de toda la inmobiliaria. Además, `getChatWorkspaceData` enviaba `channelConnections` a usuarios sin `team:manage`.
    - **Corrección:** Se exige `PERMISSIONS.CHAT_WRITE` en `markConversationReadAction`, se condiciona su invocación en cliente a `data.canWrite`, y `getChatWorkspaceData` devuelve `channelConnections: []` cuando `!params.canManageChannels`.

11. **Ruptura del ordenamiento FIFO en `/chat` cada 10 s durante el polling en vivo**
    - **Ubicación:** `src/features/chat/repository.ts:600-720`
    - **Riesgo real:** `getChatLiveInboxSnapshot` pasaba `messages: []` para todas las conversaciones excepto la activa; los hilos abiertos que ya tenían `unread_count = 0` pero cuyo último mensaje seguía siendo entrante perdían `awaitingReplySince` y saltaban fuera de la cola FIFO en cada ciclo de polling.
    - **Corrección:** Se consultan en paralelo las direcciones/fechas recientes de mensajes (`conversation_id, direction, created_at`, `DESC limit 600`) para calcular `awaitingReplySince` con exactitud en todos los hilos durante cada actualización en vivo.

12. **Fallo abierto de permisos y alcance explícito en resolución de sesión Auth**
    - **Ubicación:** `src/shared/auth/session.ts:104-125` y `src/shared/auth/provider.ts:300-324`
    - **Riesgo real:** `resolveAuthContext` no filtraba `roles`/`role_permissions` por `organization_id` ni fallaba cerrado ante `rolePermissionsRes.error`; además `mapAuthErrorMessage` devolvía mensajes crudos de Supabase Auth como fallback.
    - **Corrección:** Se añadió `.eq("organization_id", membership.organization_id)` en ambas consultas, fail-closed ante `rolePermissionsRes.error`, y un fallback genérico seguro en español en `mapAuthErrorMessage`.

### Severidad Media

13. **Inyección de comodines SQL `ILIKE` (`%` / `_`) en búsquedas por email y código**
    - **Ubicación:** `src/app/api/integrations/n8n/properties/route.ts:225` y `src/shared/messaging/ingestion.ts:682`
    - **Riesgo real:** Un valor como `%` o `a_b@dominio.com` en `.ilike(...)` actuaba como comodín de patrón en PostgreSQL.
    - **Corrección:** Se escapa la entrada con `escapeSqlLikePattern` (`\`, `%`, `_`).

14. **Crash HTTP 500 por JSON no-objeto, fuga de errores internos y firma HMAC sensible a mayúsculas**
    - **Ubicación:** `src/app/api/webhooks/generic/route.ts:65-80,136-148`, `src/app/api/webhooks/zernio/route.ts:71-81`, `src/app/api/integrations/n8n/properties/route.ts:428-445,730,846,1004`, `src/app/api/cron/reminders-24h/route.ts:80-92,186-205`, `src/app/api/cron/tenant-surveys/route.ts:64-72,158-200`, `src/shared/messaging/zernio.ts:42,70,95`
    - **Riesgo real:** Enviar JSON válido pero no-objeto (`null`, `[]`, `123`) lanzaba `TypeError` (500); varios endpoints devolvían `error.message` de PostgREST/SQL al cliente externo; `verifyZernioWebhookSignature` rechazaba firmas hex válidas en mayúsculas; `sendZernioOutboundMessage` no tenía timeout de red y filtraba nombres de variables/infraestructura (`ZERNIO_API_KEY`, `Supabase`) al texto de UI; y los crons ignoraban errores al marcar estado enviado.
    - **Corrección:** Validación de objeto plano JSON (`400`), respuestas 500 sanitizadas con log en servidor, `.toLowerCase()` en firma HMAC, `AbortSignal.timeout(15_000)` y aviso sanitizado en Zernio, y chequeo explícito de errores de actualización en ambos crons.

15. **Validación estricta de fechas imposibles, `NaN`/`Infinity`, desbordamientos `NUMERIC(14,2)` y `RangeError`**
    - **Ubicación:** `src/shared/lib/money.ts:4,24,123`, `src/features/billing/schema.ts`, `src/features/contracts/schema.ts`, `src/features/contracts/actions.ts:288`, `src/features/deals/schema.ts`, `src/features/maintenance/schema.ts`, `src/features/maintenance/repository.ts:264-281`, `src/features/calendar/schema.ts`, `src/features/chat/schema.ts`, `src/features/contacts/schema.ts`, `src/features/properties/schema.ts`, `src/shared/ai/tools.ts:426-443,589`
    - **Riesgo real:** Fechas inexistentes (`2026-02-31`), meses fuera de rango (`2026-13`), montos `> 999.999.999.999,99` (`NUMERIC(14,2)`), `NaN`/`Infinity` silenciosamente convertidos a `undefined` y strings de fecha malformados en `scheduledFor` causaban errores crudos de PostgreSQL o `RangeError: Invalid time value`.
    - **Corrección:** Se fijó `MAX_MONEY_AMOUNT = 999_999_999_999.99`, se integraron `parseLocalizedMoneyInput`, `isValidIsoCalendarDate` e `isValidIsoYearMonth` en los schemas, se validó UUID estricto en `getSettlementPdfUrlAction`, y se protegió `new Date(trimmed)` en `maintenance/repository.ts` y `tools.ts`.

16. **Errores silenciosos de DB, aritmética de punto flotante y objetos huérfanos en Storage**
    - **Ubicación:** `src/features/dashboard/repository.ts:134-216`, `src/features/contracts/repository.ts:108-120,602-625,748-756`, `src/features/billing/repository.ts:293-336`, `src/features/maintenance/repository.ts:386-419`, `src/features/iam/repository.ts:273,390,451,819`, `src/features/properties/repository.ts:986-997`, `src/features/chat/repository.ts:744,812,850,1065`
    - **Riesgo real:** Consultas paralelas en `/leases` y `/` ignoraban errores; KPIs del Dashboard acumulaban en flotantes binarios; `generateOwnerSettlementRecord` podía dejar un PDF huérfano en Storage si fallaba el `INSERT` en `financial_entries`; `maintenance` no excluía `status = 'canceled'` al verificar gastos previos; `setPropertyCoverAsset` limpiaba `is_cover = false` antes de verificar que el `mediaId` objetivo existiera en la propiedad; y varios `UPDATE` no verificaban fila afectada ni errores en conteos de roles/propietarios.
    - **Corrección:** Se agregaron validaciones de `{ error }` y fila afectada (`.select("id").maybeSingle()`), acumulación en centavos enteros en `getDashboardMetrics`, limpieza compensatoria de PDFs en `generateOwnerSettlementRecord`, `.neq("status", "canceled")` en sincronización de mantenimiento, y verificación previa de `mediaId` antes de resetear portada.

17. **Condiciones de carrera en clientes React y sanitización de enlaces dinámicos (`href` / `window.open`)**
    - **Ubicación:** `src/shared/lib/safe-links.ts`, `src/features/chat/components/ChatClientView.tsx:148-235,346-378`, `src/features/iam/components/TeamChatPanel.tsx:70-96,154-190`, `src/features/contacts/components/ContactsClientView.tsx:144,265-296`, `src/features/contacts/components/ContactDetailModal.tsx`, `src/features/contracts/components/LeaseDetailModal.tsx`, `src/features/contracts/components/LeasesClientView.tsx`, `src/features/maintenance/components/WorkOrderDetailModal.tsx`, `src/features/properties/components/PropertyDetailModal.tsx`, `src/features/properties/components/PropertiesClientView.tsx`, `src/features/billing/components/BillingClientView.tsx`
    - **Riesgo real:** Un polling de fondo en curso podía descartar cambios manuales de hilo en `/chat` o sobrescribir un mensaje recién enviado en `/team` y `/chat`; un rechazo de red en `loadContactHistory` dejaba el spinner bloqueado indefinidamente; y los enlaces `tel:`, `mailto:`, `https://instagram.com/...` y `window.open(...)` no validaban esquema/formato.
    - **Corrección:** Se introdujeron contadores de secuencia (`syncSeqRef`, `pollSeqRef`, `historySeqRef`) + `try/catch` en `ContactsClientView`, y se aplicaron `sanitizeTelHref`, `sanitizeMailtoHref`, `sanitizeInstagramHref` y `sanitizeExternalHttpUrl` en todos los enlaces y aperturas dinámicas sin alterar diseño visual ni clases CSS.

---

## B. Hallazgos que requieren decisión del PO (NO modificados)

Los siguientes puntos involucran decisiones de producto, catálogo de permisos, infraestructura o futuras migraciones SQL, por lo que **no fueron modificados** conforme a la regla de oro:

1. **Permiso granular `dashboard:write` para Tareas y Cronograma diario (`/`)**
   - **Estado actual:** `createTaskAction`, `completeTaskAction`, `createDailyScheduleItemAction` y `completeDailyScheduleItemAction` exigen `PERMISSIONS.DASHBOARD_READ`. Como consecuencia, el preset `Solo Lectura` (que incluye `dashboard:read`) puede crear y completar tareas e ítems del cronograma.
   - **Decisión requerida:** Confirmar si se incorpora `dashboard:write` al catálogo de permisos (`src/shared/auth/permissions.ts`) y a los presets de roles en `iam/domain.ts`, o si el PO prefiere que todo usuario con acceso al Dashboard pueda gestionar sus propias tareas personales.

2. **Alcance de creación/edición de roles por miembros no-Owner con `team:manage`**
   - **Estado actual:** Un no-Owner con `team:manage` no puede modificar ni asignar el rol `Propietario`, pero sí puede crear/editar un rol custom con permisos que él mismo no posee (ej. `billing:write`) y asignarlo.
   - **Decisión requerida:** Definir si un gerente de RRHH/operaciones con `team:manage` debe poder delegar cualquier permiso de módulo (comportamiento actual) o quedar acotado a un subconjunto de sus propios permisos (*no-escalation*).

3. **Fallback de `GENERIC_WEBHOOK_SECRET` hacia `ZERNIO_WEBHOOK_SECRET`**
   - **Ubicación:** `src/app/api/webhooks/generic/route.ts:12-14`
   - **Estado actual:** Si `GENERIC_WEBHOOK_SECRET` no está definida, el webhook genérico (auth por Bearer/header) acepta `ZERNIO_WEBHOOK_SECRET` (pensada para firma HMAC-SHA256).
   - **Decisión requerida:** Confirmar si en producción VPS se garantiza `GENERIC_WEBHOOK_SECRET` independiente para eliminar el fallback y separar los dominios criptográficos.

4. **Integridad multi-tenant a nivel de esquema SQL y locks distribuidos en Crons**
   - **Estado actual:** La capa de aplicación ya bloquea referencias cross-tenant con `assertOrganizationReferences` y los endpoints cron son idempotentes (`reminder_24h_sent_at IS NULL`, `status = 'scheduled'`). Sin embargo, ante despliegues con múltiples instancias simultáneas o accesos SQL directos, solo llaves foráneas compuestas `(organization_id, id)` y un *claim* atómico en PostgreSQL (`FOR UPDATE SKIP LOCKED` / columna de lock) otorgan garantía absoluta a nivel de motor.
   - **Decisión requerida:** Evaluar incluirlo en una futura migración de hardening de base de datos.

5. **DNS Rebinding TOCTOU en `fetchSafeRemoteBinary`**
   - **Ubicación:** `src/shared/lib/safe-remote-fetch.ts:314-335,453`
   - **Estado actual:** Se valida la resolución DNS contra rangos privados antes de cada salto, pero `fetch` nativo de Node vuelve a resolver DNS al abrir el socket.
   - **Decisión requerida:** Evaluar si se incorpora un dispatcher `undici` con pinning de IP resuelta (requiere dependencia o configuración específica de transporte HTTP).

6. **Rate limiting en rutas públicas/webhooks y cabeceras HTTP de seguridad (CSP, HSTS, X-Frame-Options)**
   - **Estado actual:** `/login`, `/register` y los webhooks dependen del proxy reverso (Coolify/Traefik/Cloudflare) para rate limiting y cabeceras de seguridad; `next.config.ts` no define `headers()` explícitos.
   - **Decisión requerida:** Coordinar con la configuración de Coolify/reverse proxy si se gestionan allí o si se agregan en `next.config.ts`.

7. **Tope de 500 usuarios en resolución por teléfono sin `organization_id` en n8n**
   - **Ubicación:** `src/app/api/integrations/n8n/properties/route.ts:266-272`
   - **Estado actual:** Cuando `POST /api/integrations/n8n/properties` recibe solo `actor_phone` sin `organization_id`, consulta hasta 500 usuarios con teléfono para normalizar dígitos en memoria.
   - **Decisión requerida:** Si la plataforma supera 500 usuarios activos, conviene agregar en una migración futura una columna indexada `phone_digits` en `public.users`.

---

## C. Resultado de verificación

Todas las validaciones se ejecutaron **después de la última edición de código** con resultado **0 errores**:

| Gate | Comando | Resultado |
| --- | --- | --- |
| Tests unitarios y de regresión | `npx vitest run` | **PASS** — **17/17 archivos, 81/81 tests en verde** (+19 nuevos tests de seguridad y validación en 7 suites nuevas) |
| Chequeo de tipos TypeScript | `npx tsc --noEmit` | **PASS** — **0 errores** |
| Linter ESLint | `npm run lint` | **PASS** — **0 errores, 0 warnings** |
| Build de producción Next.js | `npm run build` (`UV_THREADPOOL_SIZE=1` en sandbox Windows) | **PASS** — **0 errores**, 24/24 rutas standalone generadas |

### Nuevas suites de regresión incorporadas
- `src/shared/storage/index.test.ts` (anti-traversal y aislamiento de prefijo por `organizationId`).
- `src/shared/db/tenant-guards.test.ts` (`escapeSqlLikePattern`, `isValidIsoCalendarDate`, `isValidIsoYearMonth`).
- `src/shared/lib/safe-links.test.ts` (`sanitizeTelHref`, `sanitizeMailtoHref`, `sanitizeInstagramHref`, `sanitizeExternalHttpUrl`, `MAX_MONEY_AMOUNT`).
- `src/features/iam/domain.test.ts` (prevención de Open Redirect en `sanitizeNextPath`).
- `src/features/ai-copilot/domain.security.test.ts` (`extractProposalPayload` con fechas inválidas/invertidas, precios fuera de rango y enums de contacto).
- `src/shared/messaging/zernio.test.ts` (`verifyZernioWebhookSignature` case-insensitive y rechazo de alteraciones).
- `src/features/billing/schema.test.ts` (validación cross-módulo contra fechas imposibles, `NaN`/`Infinity` y overflow `NUMERIC(14,2)`).

### Confirmación explícita de cumplimiento de candados
- **Migraciones SQL (`supabase/migrations/**`):** **0 cambios** (intactas).
- **Estructura, dependencias y límites del Monolito Modular (`package.json`, `next.config.ts`, `src/shared/auth/`, `src/shared/storage/`):** **0 cambios estructurales ni dependencias nuevas**.
- **Diseño visual, layouts, copy comercial y flujos UX:** **0 modificaciones visuales**.
- **Simulaciones:** Ninguna lógica simulada agregada; todas las correcciones operan sobre datos y flujos reales.
