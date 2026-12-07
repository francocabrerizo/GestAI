# Registro de Cambios por Fase — GestAI

Documento acumulativo de trazabilidad técnica, archivos modificados, seguridad y guía de pruebas manuales de cada paso/fase ejecutada.

---

## Paso 0 — Bugfix `Date.now()` en prerenderizado de Next.js 16.5

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - Diagnóstico de causa raíz: con `cacheComponents: true` y `partialPrefetching: true`, Next.js 16.5 resolvía `cookies()` durante el prerenderizado en tiempo de ejecución (prefetch) del App Shell; al invocarse `getAuthContext()`, `@supabase/auth-js` ejecutaba `Date.now()` internamente y disparaba el error de prerenderizado en todas las rutas `(crm)`.
  - Se desactivaron `cacheComponents` y `partialPrefetching` en `next.config.ts` (manteniendo `output: "standalone"` y `<Suspense>` de streaming), garantizando renderizado dinámico por request (`ƒ`) en el 100% de las rutas protegidas del CRM sin riesgo de caché compartida entre tenants.
- **Archivos creados y modificados:**
  - Raíz: `next.config.ts`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin cambios en esquema SQL ni en migraciones aplicadas. Mantiene aislamiento por sesión/cookies y RLS intacto en el 100% de las rutas. Cero datos mockeados.
- **Cómo probarlo cuando vuelva:**
  1. Correr `npm run dev` e iniciar sesión en `http://localhost:3000/login`.
  2. Navegar a `/`, `/team`, `/pipeline` y `/billing`.
  3. Verificar que no aparece ningún error de `Date.now()` ni overlay de Next.js en consola o navegador.
- **Pendientes / Credenciales necesarias:** Ninguna adicional.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run build` (**0 errores**, 17/17 rutas compiladas con `ƒ (Dynamic)` en todas las rutas protegidas y `output: "standalone"`).

---

## Fase 3 — Mis propiedades (`/properties`) y Contactos 360° (`/contacts`)

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Mis propiedades (`/properties`):**
    - Sub-barra lateral de categorías (`Todas`, `Compradas`, `En venta`, `Alquiladas`, `En alquiler`) calculadas sobre la columna generada `category` de PostgreSQL (`operation_type` + `status`), buscador en tiempo real y grilla de propiedades con portada firmada (`Signed URL`).
    - Alta dual: modal manual con validación Zod (coherencia `operation_type`/`status`, `NUMERIC(14,2)` + `currency USD/ARS`, `area_unit m2/sqft`, propietario y agente asignado) y botón *Alta vía Gest AI* conectado al chatbox omnipresente (`openGestAiCopilot`).
    - Panel de gestión por propiedad: galería de imágenes/documentos vía `src/shared/storage/index.ts` (solo `storage_path` relativo `{orgId}/properties/{uuid}-{file}`), selección de portada y borrado sincronizado en Storage + DB, datos reales del inquilino activo y contratos (`contracts`), historial real de pagos (`financial_entries`), acceso a teléfono/contacto y soft delete (`deleted_at`).
  - **Contactos 360° (`/contacts`):**
    - Sub-barra de filtros (`Todos`, `Compradas`, `En venta`, `Alquiladas`, `En alquiler`, más filtro por roles múltiples `contact_roles TEXT[]`: `lead`, `tenant`, `owner`, `buyer`, `provider`, `other`), buscador, alta manual (incluyendo avatar vía `shared/storage` con `avatar_storage_path` relativo) y alta asistida por Gest AI.
    - Ficha desplegable 360°: foto/avatar firmado, edad calculada desde `birth_date`, DNI (`national_id`), estado, presupuesto (`budget_min`/`budget_max` + `currency`), último pago registrado y próximo vencimiento reales desde `financial_entries`, contratos/propiedades vinculadas, historial real desde `audit_logs`/`tasks`, acceso rápido a mensaje/chat y soft delete (`deleted_at`).
    - Panel derecho contextual **Últimos mensajes** alimentado por `conversations` y `messages` reales con botón `Ir al chat` y estado vacío honesto cuando aún no existen hilos.
  - **Puente de eventos Gest AI:** `src/shared/lib/copilot-events.ts` integrado en `AppShell` y `AiCopilotDrawer` para pre-cargar prompts contextuales desde cualquier pantalla.
- **Archivos creados y modificados:**
  - Shared/UI: `src/shared/lib/copilot-events.ts`, `src/components/layout/AppShell.tsx`, `src/features/ai-copilot/components/AiCopilotDrawer.tsx`
  - Properties: `src/features/properties/schema.ts`, `src/features/properties/domain.ts`, `src/features/properties/repository.ts`, `src/features/properties/actions.ts`, `src/features/properties/components/PropertyFormModal.tsx`, `src/features/properties/components/PropertiesClientView.tsx`, `src/features/properties/components/PropertiesWorkspace.tsx`, `src/app/(crm)/properties/page.tsx`
  - Contacts: `src/features/contacts/schema.ts`, `src/features/contacts/domain.ts`, `src/features/contacts/repository.ts`, `src/features/contacts/actions.ts`, `src/features/contacts/components/ContactFormModal.tsx`, `src/features/contacts/components/ContactsClientView.tsx`, `src/features/contacts/components/ContactsWorkspace.tsx`, `src/app/(crm)/contacts/page.tsx`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin nuevas migraciones; 100% persistido sobre `properties`, `property_media`, `contacts`, `contracts`, `financial_entries`, `conversations`, `messages` y `audit_logs` bajo RLS multi-tenant. RBAC validado en servidor (`properties:read`, `properties:write`, `contacts:read`, `contacts:write`). Storage privado con prefijo `{organization_id}/...` y URLs firmadas temporales; cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Ir a `/properties`, crear una propiedad (ej. `En alquiler` en USD o ARS), subir fotos desde el panel de gestión, marcar una como portada y verificar que al recargar siguen cargando vía Signed URL.
  2. Probar los filtros laterales (`Compradas`, `En venta`, `Alquiladas`, `En alquiler`), editar la propiedad y probar el botón de alta asistida con Gest AI.
  3. Ir a `/contacts`, crear un contacto con múltiples roles (ej. `Propietario` + `Comprador`), DNI, fecha de nacimiento y foto de avatar.
  4. Desplegar su ficha 360°, verificar edad, DNI, pagos/contratos vinculados, panel derecho de últimos mensajes y probar el soft delete.
- **Pendientes / Credenciales necesarias:** Ninguna adicional para esta fase (los mensajes del panel derecho se poblarán con conversaciones reales al completar Fase 5).
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 17/17 rutas compiladas con `output: "standalone"`).

---

## Fase 4 — Mi embudo (`/pipeline`), Calendario (`/calendar`), Tareas y Cronograma diario

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Mi embudo (`/pipeline`):**
    - Tablero Kanban real de **5 columnas exactas** (`Leads calificados por IA`, `Visita pendiente`, `Negociación`, `Reservado`, `Cerrado`) con arrastre nativo (drag & drop) + selector rápido de etapa y cálculo en vivo de valor en cartera separado por moneda (`USD` y `ARS`).
    - Filtro por rango de fechas con vista **día a día por defecto** (`Día` con selector/flechas + `7 días`, `Mes`, `Todo`), buscador, filtro por agente y filtro dedicado **`Sin asignar`** implementando la regla híbrida (`by_property_then_manual`): si se vincula a una propiedad con `assigned_agent_id`, hereda ese agente automáticamente; en caso contrario entra a la cola sin asignar con derivación manual en 1 clic.
    - Tarjeta expandible con acceso directo a **`CHAT`** (`/chat?conversationId=...`), `Próximo paso`, `Último estado`, `Resumen por Gest AI` (conectado al copiloto omnipresente), acceso directo a agendar visita (`/calendar?dealId=...`), edición y soft delete (`deleted_at`).
  - **Calendario (`/calendar`):**
    - Grilla mensual completa mes a mes (lunes a domingo en español) con filtros por tipo (`Visita`, `Vencimiento`, `Reunión`, `Mantenimiento`, `Otro`) y panel contextual del día seleccionado.
    - Detección real de conflictos horarios en servidor (`findCalendarConflicts`) antes de guardar, con opción explícita de confirmación o ajuste de franja.
    - Regla de negocio activa: agendar una `Visita` vinculada a una oportunidad en `Leads calificados por IA` la mueve automáticamente a `Visita pendiente` y registra `audit_logs`, además de sincronizar opcionalmente con el Cronograma diario cuando cae hoy.
  - **Recordatorio automático 24h (`/api/cron/reminders-24h`):**
    - Endpoint interno protegido mediante comparación de tiempo constante (`crypto.timingSafeEqual`) sobre `CRON_SECRET`.
    - Consulta eventos pendientes de aviso 24h vía `service_role`; cuando `ZERNIO_API_KEY` no está configurada responde de forma honesta y **no marca `reminder_24h_sent_at`** para garantizar idempotencia real al activar Zernio.
  - **Tareas pendientes y Cronograma diario (`/`) enriquecidos:**
    - Soporte opcional para vincular tareas a `property_id`, `contact_id`, `deal_id` y `assigned_to`, e ítems del cronograma a `related_entity_type` / `related_entity_id` con etiquetas clicables hacia cada módulo.
- **Archivos creados y modificados:**
  - Deals / Pipeline: `src/features/deals/schema.ts`, `src/features/deals/domain.ts`, `src/features/deals/repository.ts`, `src/features/deals/actions.ts`, `src/features/deals/components/DealFormModal.tsx`, `src/features/deals/components/PipelineClientView.tsx`, `src/features/deals/components/PipelineWorkspace.tsx`, `src/app/(crm)/pipeline/page.tsx`
  - Calendar: `src/features/calendar/schema.ts`, `src/features/calendar/domain.ts`, `src/features/calendar/repository.ts`, `src/features/calendar/actions.ts`, `src/features/calendar/components/CalendarEventModal.tsx`, `src/features/calendar/components/CalendarClientView.tsx`, `src/features/calendar/components/CalendarOverview.tsx`, `src/app/(crm)/calendar/page.tsx`
  - Cron & Messaging Hook: `src/shared/messaging/reminder-dispatcher.ts`, `src/app/api/cron/reminders-24h/route.ts`
  - Dashboard links: `src/features/dashboard/schema.ts`, `src/features/dashboard/repository.ts`, `src/features/dashboard/actions.ts`, `src/features/dashboard/components/DashboardView.tsx`, `src/features/dashboard/components/PendingTasksPanel.tsx`, `src/features/dashboard/components/DailySchedulePanel.tsx`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin nuevas migraciones; 100% persistido en `deals`, `calendar_events`, `tasks`, `daily_schedule_items` y `audit_logs` bajo RLS multi-tenant. RBAC validado en servidor (`deals:read`, `calendar:read`, `calendar:write`, `dashboard:read`). Endpoint cron protegido con `CRON_SECRET`. Cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Ir a `/pipeline`, crear una oportunidad sin propiedad (entra a `Sin asignar`) y otra vinculada a una propiedad con agente (se asigna automáticamente).
  2. Cambiar el filtro de fechas (`Día` / `7 días` / `Todo`), arrastrar una tarjeta entre las 5 columnas, desplegarla y probar `CHAT`, `Analizar con Gest AI` y reasignación.
  3. Ir a `/calendar`, agendar una visita vinculada a una oportunidad en `Leads calificados por IA` y comprobar: (a) aparece en el mes y en el panel del día, (b) el deal avanzó automáticamente a `Visita pendiente`, (c) intentar agendar otra visita a la misma hora dispara la alerta real de conflicto.
  4. En `/`, crear una tarea vinculada a una propiedad/oportunidad y verificar los chips de acceso directo.
- **Pendientes / Credenciales necesarias:** Configurar `CRON_SECRET` en el entorno VPS/Coolify para invocar `/api/cron/reminders-24h`, y `ZERNIO_API_KEY` para el despacho saliente real por WhatsApp.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 18/18 rutas compiladas con `output: "standalone"`).

---

## Fase 5 — Inbox Multicanal (`/chat`), `channel_connections`, Adaptador Zernio y Webhook Genérico

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Capa de mensajería desacoplada (`src/shared/messaging/`):**
    - `zernio.ts`: adaptador exclusivo de servidor para WhatsApp, Instagram y Messenger vía Zernio API con verificación HMAC-SHA256 en tiempo constante (`crypto.timingSafeEqual`) y manejo honesto cuando `ZERNIO_API_KEY` no está configurada (guarda el mensaje en DB con `delivery_status = 'queued'` sin fingir envíos).
    - `ingestion.ts`: pipeline idempotente compartido para webhooks entrantes con deduplicación estricta en `webhook_events(provider, external_event_id)`, resolución multi-tenant vía `channel_connections(provider, external_account_id)`, alta/búsqueda de `contacts` y regla híbrida de asignación (`properties.assigned_agent_id` o cola `Sin asignar`).
    - `reminder-dispatcher.ts` unificado sobre `sendZernioOutboundMessage` para el cron `/api/cron/reminders-24h`.
  - **Endpoints de Webhooks:**
    - `POST /api/webhooks/zernio`: valida firma `ZERNIO_WEBHOOK_SECRET` e ingesta WhatsApp / Instagram / Messenger.
    - `POST /api/webhooks/generic`: protegido con `GENERIC_WEBHOOK_SECRET`, listo para portales (Zonaprop/Zillow), Telegram y SMS.
  - **Inbox Multicanal (`/chat` en 3 columnas):**
    - Columna izquierda: lista omnicanal filtrable por canal (`WhatsApp`, `IG`, `Messenger`), cola `Sin asignar`, badges `IA activa` / `Humano`, modal *Nueva conversación* y modal *Conexiones de canales* (`channel_connections`, protegido con `team:manage`).
    - Columna central: hilo con píldora de propiedad (`Publicación: ...`), interruptor **`Tomar control (Human Takeover)` / `Reactivar Gest AI`**, autoría explícita (`IA · Gest AI` / nombre del agente / cliente), estado de entrega honesto y compositor real.
    - Columna derecha: ficha resumida del contacto (origen, presupuesto, etiquetas, agente asignado), tarjeta de sugerencia Gest AI, respuestas rápidas y modal **`Agendar visita`** que crea un evento real en `calendar_events` + mueve el deal vinculado a `Visita pendiente`.
- **Archivos creados y modificados:**
  - Messaging & Webhooks: `src/shared/messaging/zernio.ts`, `src/shared/messaging/reminder-dispatcher.ts`, `src/shared/messaging/ingestion.ts`, `src/app/api/webhooks/zernio/route.ts`, `src/app/api/webhooks/generic/route.ts`
  - Chat / Inbox: `src/features/chat/schema.ts`, `src/features/chat/domain.ts`, `src/features/chat/repository.ts`, `src/features/chat/actions.ts`, `src/features/chat/components/ChannelConnectionsModal.tsx`, `src/features/chat/components/ChatClientView.tsx`, `src/features/chat/components/ChatWorkspace.tsx`, `src/app/(crm)/chat/page.tsx`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin nuevas migraciones; 100% persistido en `conversations`, `messages`, `channel_connections`, `webhook_events`, `calendar_events`, `deals` y `audit_logs`. RBAC validado en servidor (`chat:write`, `team:manage` para canales, `calendar:write` para agendar visitas). `ZERNIO_API_KEY` y `ZERNIO_WEBHOOK_SECRET` aislados 100% en servidor. Cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Ir a `/chat`, hacer clic en *Nueva conversación*, seleccionar un contacto y una propiedad y enviar un mensaje.
  2. Verificar que el mensaje persiste en DB al recargar, muestra banner transparente si falta `ZERNIO_API_KEY`, y aparece también en el panel derecho *Últimos mensajes* de `/contacts`.
  3. Probar el botón *Tomar control (Human Takeover)*, las respuestas rápidas, la reasignación de agente y el botón *Agendar visita* desde la ficha derecha.
  4. Abrir *Canales* (con rol Owner/`team:manage`) para registrar un `external_account_id` de Zernio o webhook genérico y ver las URLs de webhook listas.
- **Pendientes / Credenciales necesarias:** Cargar `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET` (y opcionalmente `GENERIC_WEBHOOK_SECRET`) en `.env.local` / VPS para habilitar entrega real en WhatsApp/IG/Messenger y recepción de webhooks externos.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 20/20 rutas compiladas con `output: "standalone"`).

---

## Fase 6 — Alquileres (`/leases`), Facturación (`/billing`) y Mantenimiento (`/maintenance`)

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Alquileres (`/leases`):**
    - 3 KPIs reales de cartera (`Contratos vigentes`, `Renta mensual total` desglosada por `ARS`/`USD`, y `Cobranza del mes %`), buscador y botón *Gestionar con Gest AI*.
    - Vista en 3 columnas: detalle del contrato activo, lista de contratos y columna contextual **Próximos vencimientos** (alertas tempranas de vencimiento de contrato y de fechas de ajuste).
    - **Ajustes manuales ICL/IPC:** modal donde el broker ingresa el porcentaje oficial publicado y recalcula el nuevo canon mensual actualizando `monthly_rent`, `last_adjustment_pct`, `last_adjustment_at` y `next_adjustment_date` + `audit_logs`.
    - **Liquidación mensual al propietario (`Alquiler - Comisión % - Gastos = Neto`):** genera un **PDF liviano con `pdf-lib`** en servidor (`src/features/contracts/pdf.ts`), lo sube al bucket privado vía `src/shared/storage/index.ts` guardando únicamente `settlement_pdf_storage_path` relativo en `financial_entries`, entrega enlace firmado de descarga y permite envío amigable por WhatsApp vía Zernio (manejando de forma transparente la ausencia de `ZERNIO_API_KEY`).
    - **Encuestas trimestrales al inquilino:** programación automática al crear contrato activo, registro manual de respuestas (1–10) y endpoint cron `/api/cron/tenant-surveys` protegido con `CRON_SECRET`.
  - **Facturación (`/billing`):**
    - Libro centralizado real sobre `financial_entries` con KPIs por moneda (`USD` y `ARS`, sin mezclar monedas), filtros por moneda, estado, tipo y mes, alta manual de movimientos, cambio de estado (`Pagado`/`Anulado`) y carga de comprobantes privados vía `shared/storage` (`receipt_storage_path` relativo + Signed URL).
  - **Mantenimiento (`/maintenance`):**
    - Gestión real de órdenes de trabajo (`work_orders`) vinculadas a propiedad, contrato, técnico (`organization_members`) y cargo (`owner`/`tenant`/`agency`).
    - Sincronización automática con `financial_entries` (`maintenance_expense`) al completar una orden con costo real, y flujo de **calificación post-visita 1 al 10** en `service_reviews` que recalcula en tiempo real `organization_members.rating_avg` y `rating_count` (reflejado inmediatamente en `/team`).
- **Archivos creados y modificados:**
  - Dependencias: `package.json`, `package-lock.json` (`pdf-lib`, `ai`, `@ai-sdk/google`, `@ai-sdk/openai`)
  - Contracts / Leases: `src/features/contracts/schema.ts`, `src/features/contracts/domain.ts`, `src/features/contracts/pdf.ts`, `src/features/contracts/repository.ts`, `src/features/contracts/actions.ts`, `src/features/contracts/components/LeasesClientView.tsx`, `src/features/contracts/components/LeasesWorkspace.tsx`, `src/app/(crm)/leases/page.tsx`, `src/app/api/cron/tenant-surveys/route.ts`
  - Billing: `src/features/billing/schema.ts`, `src/features/billing/domain.ts`, `src/features/billing/repository.ts`, `src/features/billing/actions.ts`, `src/features/billing/components/BillingClientView.tsx`, `src/features/billing/components/BillingWorkspace.tsx`, `src/app/(crm)/billing/page.tsx`
  - Maintenance: `src/features/maintenance/schema.ts`, `src/features/maintenance/domain.ts`, `src/features/maintenance/repository.ts`, `src/features/maintenance/actions.ts`, `src/features/maintenance/components/MaintenanceClientView.tsx`, `src/features/maintenance/components/MaintenanceWorkspace.tsx`, `src/app/(crm)/maintenance/page.tsx`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin nuevas migraciones; 100% persistido en `contracts`, `financial_entries`, `work_orders`, `service_reviews`, `tenant_surveys` y `audit_logs` bajo RLS multi-tenant. RBAC validado en servidor (`leases:read`, `billing:read`, `billing:write`, `maintenance:write`). Comprobantes y PDFs almacenados únicamente como `storage_path` relativos en Storage privado. Cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Ir a `/leases`, crear un contrato activo (ej. en `ARS` con índice `ICL` cada 3 meses y comisión 5%), registrar el cobro del mes y probar *Aplicar % manual* para verificar el recálculo inmediato.
  2. Abrir *Liquidar al propietario (PDF)*, generar la liquidación y hacer clic en *Descargar PDF* para validar el comprobante descargado desde Storage privado vía Signed URL.
  3. Ir a `/billing`, filtrar por moneda/mes, verificar que aparecen el cobro de alquiler, la comisión y la liquidación con su botón *PDF Liquidación*, y subir un comprobante adjunto a cualquier movimiento.
  4. Ir a `/maintenance`, crear una orden asignada a un miembro del equipo, completarla con costo real (verifica que aparece el gasto en `/billing`) y registrar una calificación 1–10; luego ir a `/team` -> *Gestionar* sobre ese miembro y verificar que su promedio se actualizó.
- **Pendientes / Credenciales necesarias:** Configurar `CRON_SECRET` en el VPS para `/api/cron/tenant-surveys` y `ZERNIO_API_KEY` para envío real por WhatsApp de liquidaciones y encuestas trimestrales.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 21/21 rutas compiladas con `output: "standalone"`).

---

## Fase 7 — Agente Gest AI (`/ai` + Chatbox Omnipresente + Capa LLM Agnóstica + 6 Tools bajo RLS)

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Capa LLM agnóstica exclusiva de servidor (`src/shared/ai/`):**
    - `provider.ts`: abstracción sobre Vercel AI SDK (`ai` + `@ai-sdk/google` + `@ai-sdk/openai`) controlada por `LLM_PROVIDER` (`gemini` por defecto, `openai` alternativo), `LLM_MODEL` (`gemini-2.5-flash` / `gpt-4o-mini`) y `LLM_API_KEY`, sin exponer jamás credenciales al navegador.
    - `tools.ts`: implementación de las **6 herramientas reales bajo RLS**:
      1. `queryCrmData` (consulta real sobre `properties`, `contacts`, `deals`, `contracts`, `financial_entries`, `organization_members`).
      2. `summarizeLeadContext` (lectura de hilos recientes de `conversations`/`messages` para resumir y sugerir respuestas).
      3. `proposeCalendarEvent` (verificación real de choques en `calendar_events` + propuesta aprobable con aviso 24h).
      4. `proposeTaskOrSchedule` (propuesta aprobable de `tasks` o `daily_schedule_items`).
      5. `proposeCrmRecord` (alta guiada aprobable de `properties` o `contacts`).
      6. `proposeHumanTakeover` (propuesta aprobable para pausar IA en una conversación).
    - Regla estricta de gobernanza aplicada: **100% de las escrituras en el CRM** pasan por `ai_action_proposals` para confirmación explícita del usuario; cuando falta `LLM_API_KEY`, degrada de forma honesta a modo local asistido sobre PostgreSQL real.
    - `inbound-responder.ts`: conectado al pipeline entrante de webhooks Zernio (`src/shared/messaging/ingestion.ts`) para responder automáticamente consultas entrantes solo mientras `ai_mode = 'ai_active'` y guardar `ai_suggested_reply`, sin ejecutar mutaciones de negocio autónomas.
  - **Chatbox omnipresente y Centro de Control (`/ai`):**
    - `AiCopilotDrawer.tsx`: soporta respuestas directas de lectura sobre PostgreSQL + previsualización y aprobación/rechazo de los 6 tipos de propuesta (`create_calendar_event`, `add_daily_schedule_item`, `create_task`, `create_property`, `create_contact`, `enable_human_takeover`).
    - `AiControlCenter.tsx` + `AiControlCenterClient.tsx`: panel en `/ai` con estado del proveedor LLM, matriz de las 6 herramientas RLS, aprobación/rechazo interactivo de propuestas pendientes y feed en vivo de `audit_logs`.
- **Archivos creados y modificados:**
  - AI Layer: `src/shared/ai/provider.ts`, `src/shared/ai/tools.ts`, `src/shared/ai/inbound-responder.ts`
  - Webhook auto-reply hook: `src/shared/messaging/ingestion.ts`
  - AI Copilot UI & Execution: `src/features/ai-copilot/domain.ts`, `src/features/ai-copilot/repository.ts`, `src/features/ai-copilot/actions.ts`, `src/features/ai-copilot/components/AiCopilotDrawer.tsx`, `src/features/ai-copilot/components/AiControlCenterClient.tsx`, `src/features/ai-copilot/components/AiControlCenter.tsx`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:** Sin nuevas migraciones; todas las consultas de lectura corren bajo `createServerSupabaseClient()` (RLS multi-tenant estricto) y cada aprobación valida el permiso RBAC correspondiente (`calendar:write`, `properties:write`, `contacts:write`, `chat:write`, `dashboard:read` + `ai:use`) grabando en `audit_logs`. `LLM_API_KEY` 100% aislada en servidor. Cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Abrir el chatbox *Gest AI* en cualquier pantalla y probar *"Dame un resumen real de mis propiedades, embudo sin asignar y contratos vigentes"* (lee cifras reales de tu tenant).
  2. Probar *"Crear tarea urgente: revisar vencimientos del mes"* o *"Agendar visita mañana 11:00"*, revisar la tarjeta de propuesta y hacer clic en **Aprobar y Ejecutar**.
  3. Ir a `/ai` para ver el estado del proveedor LLM, las 6 tools activas, aprobar/rechazar propuestas desde el centro de control y auditar los eventos en `audit_logs`.
- **Pendientes / Credenciales necesarias:** Agregar `LLM_API_KEY` (y opcionalmente `LLM_PROVIDER=gemini|openai`, `LLM_MODEL`) en `.env.local` / VPS para activar el razonamiento LLM completo.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 21/21 rutas compiladas con `output: "standalone"`).

---

## Fase 8 — Dashboard Real (`/`), PWA + Web Push + Navegación Móvil y Preparación VPS

- **Fase / Paso completado y estado:** Completado 100%
- **Qué se construyó:**
  - **Dashboard con los 3 KPIs reales (`/`):**
    - `getDashboardMetrics` en `src/features/dashboard/repository.ts` ahora calcula en tiempo real desde PostgreSQL (`contracts` con estado `active`/`expiring` y `financial_entries` `rent_income` `paid` del mes en curso): `Propiedades alquiladas`, `Propiedades que pagaron` y `Dinero ingresado vs objetivo mensual + %`.
    - Manejo multi-moneda honesto (`USD` / `ARS` sin inventar tipos de cambio): prioriza la moneda por defecto (o la divisa activa) y muestra el desglose secundario si existen contratos en ambas monedas.
  - **PWA Instalable + Web Push + Navegación Móvil:**
    - `src/app/manifest.ts` (`/manifest.webmanifest`), íconos de marca GestAI (`public/icons/icon-192.svg`, `public/icons/icon-512.svg`), Service Worker (`public/sw.js`) con soporte para eventos `push` y `notificationclick`, y metadatos PWA/viewport en `src/app/layout.tsx`.
    - `src/features/notifications/actions.ts` y `PwaPushController.tsx` en la barra superior persistiendo suscripciones reales en `push_subscriptions` bajo RLS (con aviso honesto cuando aún faltan `NEXT_PUBLIC_VAPID_PUBLIC_KEY` / `VAPID_PRIVATE_KEY`).
    - Barra de navegación móvil inferior fija en `AppShell.tsx` (`lg:hidden`) priorizando **Dashboard, Chat, Propiedades y Calendario** filtrados por permisos RBAC y sin scroll horizontal.
  - **Preparación VPS (Docker / Coolify) y endurecimiento de rutas:**
    - `src/app/api/health/route.ts` (`GET /api/health`) para healthchecks automáticos de contenedor.
    - Exclusión explícita en `src/proxy.ts` y `src/shared/auth/middleware.ts` para `/api/health`, `/api/webhooks/*`, `/api/cron/*`, `/manifest.webmanifest` y `/sw.js`, evitando redirecciones a `/login` en llamadas máquina-a-máquina o assets PWA.
    - `next.config.ts` actualizado para aplicar `turbopackPluginRuntimeStrategy: "forceWorkerThreads"` únicamente en Windows (`process.platform === "win32"`), dejando el contenedor Linux limpio.
    - `Dockerfile` multi-stage Node 22 Alpine para `output: "standalone"` (usuario no-root `nextjs`, `HEALTHCHECK` incluido), `.dockerignore` y `.env.example` completo con documentación de crons VPS.
- **Archivos creados y modificados:**
  - Dashboard KPIs: `src/features/dashboard/domain.ts`, `src/features/dashboard/repository.ts`, `src/features/dashboard/components/KpiCardsRow.tsx`
  - PWA & Web Push: `src/app/manifest.ts`, `public/icons/icon-192.svg`, `public/icons/icon-512.svg`, `public/sw.js`, `src/app/layout.tsx`, `src/features/notifications/actions.ts`, `src/features/notifications/components/PwaPushController.tsx`, `src/components/layout/AppShell.tsx`
  - VPS, Health & Proxy: `src/app/api/health/route.ts`, `src/proxy.ts`, `src/shared/auth/middleware.ts`, `next.config.ts`, `Dockerfile`, `.dockerignore`, `.env.example`
  - Docs: `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Base de datos y seguridad:**
  - Auditoría final aprobada: **100% de llamadas `.auth.`** encapsuladas únicamente en `src/shared/auth/`; **100% de llamadas `.storage`** encapsuladas únicamente en `src/shared/storage/index.ts`; **0 secretos de servidor** (`SUPABASE_SERVICE_ROLE_KEY`, `ZERNIO_*`, `LLM_API_KEY`, `CRON_SECRET`, `VAPID_PRIVATE_KEY`) expuestos en código cliente ni en Git. Migración aplicada `20261203152000_gestai_v1_schema_rls.sql` intacta sin modificaciones. Cero mock data.
- **Cómo probarlo cuando vuelva:**
  1. Abrir `/` y verificar que los 3 KPIs reflejan exactamente los contratos activos y alquileres cobrados en el mes desde `/leases` y `/billing`.
  2. Reducir el ancho del navegador a vista móvil (o abrir DevTools móvil) para validar la barra inferior fija (*Dashboard*, *Chat*, *Propiedades*, *Calendario*) sin scroll horizontal y la opción de instalar PWA (`/manifest.webmanifest` + `/sw.js`).
  3. Probar `GET http://localhost:3000/api/health` y verificar respuesta `200 OK` JSON sin redirección a `/login`.
  4. Para deploy en Coolify/VPS: conectar el repo GitHub usando `Dockerfile`, cargar las variables de `.env.example` y configurar 2 crons HTTP (`POST /api/cron/reminders-24h` cada 30 min y `POST /api/cron/tenant-surveys` diario) con header `Authorization: Bearer <CRON_SECRET>`.
- **Pendientes / Credenciales necesarias (opcionales hasta pasar a producción):**
  - `ZERNIO_API_KEY` y `ZERNIO_WEBHOOK_SECRET` (WhatsApp/IG/Messenger reales y envíos automáticos).
  - `LLM_API_KEY` (+ `LLM_PROVIDER=gemini|openai`, `LLM_MODEL`) para razonamiento LLM abierto en Gest AI.
  - `CRON_SECRET` para disparar los crons en VPS/Coolify.
  - `NEXT_PUBLIC_VAPID_PUBLIC_KEY` y `VAPID_PRIVATE_KEY` para activar suscripciones Web Push en producción HTTPS.
- **Validación técnica:** `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas compiladas con `output: "standalone"`).

---

## Auditoría de Hardening Post-Fase 8

- **Estado:** Completada 100% (6/6 ejes auditados, corregidos y verificados; migración aplicada `20261203152000_gestai_v1_schema_rls.sql` **sin modificaciones**).
- **Hallazgos críticos detectados y remediaciones aplicadas:**
  1. **Aislamiento Multi-Tenant en `service_role` + Rate-Limit & Horarios IA (CRÍTICO):**
     - **Hallazgos corregidos:**
       - `src/app/api/cron/tenant-surveys/route.ts`: la consulta a `contacts` por `tenant_contact_id` omitía `.eq("organization_id", survey.organization_id)` y `.is("deleted_at", null)`, y el `update` sobre `tenant_surveys` omitía `.eq("organization_id", ...)`. Corregido + verificación de vigencia del contrato (`active`/`expiring` y no soft-deleted; si el contrato fue rescindido o borrado la encuesta pasa a `expired`).
       - `src/shared/ai/inbound-responder.ts`: los `update` sobre `conversations` omitían `.eq("organization_id", params.organizationId)` y la consulta de propiedad omitía `.is("deleted_at", null)`. Corregido en el 100% de las lecturas y escrituras admin.
       - `src/shared/messaging/ingestion.ts`: agregado `.eq("organization_id", organizationId)` al `update` de `conversations` y `.eq("provider", event.provider)` al `update` de `webhook_events`.
       - `src/app/api/cron/reminders-24h/route.ts`: agregado `.eq("organization_id", event.organization_id)` al `update` idempotente de `calendar_events` y `.is("deleted_at", null)` en `contacts`.
     - **Rate-limit defensivo y respeto a horarios comerciales:** `inbound-responder.ts` ahora verifica `organizations.ai_auto_reply_enabled`, evalúa `organizations.business_hours` en la zona horaria real `organizations.timezone` (vía `evaluateBusinessHoursForAi` en `src/shared/lib/dates.ts`), y aplica un tope configurable por conversación (`AI_AUTO_REPLY_MAX_PER_HOUR`, default `5` respuestas IA/hora consultando `messages`, registrando `ai_agent.auto_reply_rate_limited` en `audit_logs`).
  2. **Completitud RBAC en mutaciones y permisos granulares (CRÍTICO):**
     - Agregados los permisos faltantes al catálogo oficial en `src/shared/auth/permissions.ts` (y expuestos automáticamente en la matriz de roles de `/team`): `deals:write`, `leases:write`, `chat:read` y `maintenance:read`.
     - Endurecidas todas las Server Actions para que ningún rol `:read` pueda mutar datos:
       - `src/features/deals/actions.ts` -> todas las mutaciones exigen `deals:write`.
       - `src/features/contracts/actions.ts` -> todas las mutaciones exigen `leases:write` (y `billing:write` adicional para cobros y liquidaciones).
       - `src/features/maintenance/actions.ts`, `src/features/chat/actions.ts`, `src/features/properties/actions.ts`, `src/features/contacts/actions.ts`, `src/features/billing/actions.ts`, `src/features/calendar/actions.ts` y `src/features/ai-copilot/actions.ts` -> verificados 100% con permisos granulares `:write` en mutaciones.
     - Actualizados `navigation.ts`, `AppShell.tsx` y los workspaces (`PipelineWorkspace`, `LeasesWorkspace`, `ChatWorkspace`, `MaintenanceWorkspace`, `BillingWorkspace`, `CalendarOverview`, `PropertiesWorkspace`, `ContactsWorkspace`) con `hasAnyPermission([READ, WRITE])` y ocultamiento limpio de controles de escritura cuando el usuario posee únicamente permiso `:read`.
  3. **Fechas y meses en zona horaria de la organización (ALTO):**
     - Creado módulo centralizado `src/shared/lib/dates.ts` (`resolveOrganizationTimezone`, `getOrgDateParts`, `getOrgTodayIsoDate`, `getOrgCurrentMonthIso`, `getOrgPeriodMonthDate`, `extractIsoDateInTimezone`, `extractTimeInTimezone`, `formatLongDateInTimezone`, `formatDateTimeInTimezone`, `localDateTimeToUtcIso`, `addMonthsToIsoDate`, `shiftIsoDateDays`, `evaluateBusinessHoursForAi`).
     - Expuesto `auth.organization.timezone` en `src/shared/auth/session.ts` y persistido automáticamente en `onboardBrokerTenant` (`AR` -> `America/Argentina/Buenos_Aires`, `US` -> `America/New_York`).
     - Eliminado el bug de salto de día/mes UTC a las 21:00 ART (00:00 UTC) reemplazando `toISOString().slice(0, 10)` / `slice(0, 7)` y `new Date("YYYY-MM-DDTHH:MM")` en `dashboard`, `deals`, `calendar`, `contracts`, `chat`, `maintenance`, `billing`, `ai-copilot`, `src/shared/ai/tools.ts`, `/api/cron/reminders-24h` y `/api/cron/tenant-surveys`.
  4. **Integridad financiera e idempotencia mensual (ALTO):**
     - `src/features/contracts/domain.ts`: reescrita la aritmética monetaria en centavos enteros (`toCents`, `fromCents`, `roundMoney`, `applyPercentageInCents` en puntos básicos con redondeo *half-away-from-zero*) eliminando deriva IEEE-754 en `calculateOwnerSettlement` (`Alquiler - Comisión % - Gastos = Neto`) y `calculateAdjustedRent` (`ICL`/`IPC`).
     - `src/features/contracts/repository.ts`: agregada validación estricta de idempotencia mensual tanto en `recordRentPaymentRecord` (`entry_type = 'rent_income'`) como en `generateOwnerSettlementRecord` (`entry_type = 'owner_settlement'`), bloqueando duplicados para el mismo `(organization_id, contract_id, period_month)` cuando `status <> 'canceled'`.
  5. **Íconos PWA PNG reales (iOS/Android) y Emisor Server-Side de Web Push (MEDIO):**
     - Generados íconos PNG RGBA reales de marca GestAI (opacos, maskable-safe y anti-aliased): `public/icons/icon-192.png` (192x192), `public/icons/icon-512.png` (512x512) y `public/icons/apple-touch-icon.png` (180x180).
     - Actualizados `src/app/manifest.ts`, `src/app/layout.tsx` y `public/sw.js` para referenciar exclusivamente los `.png`.
     - Implementado emisor server-side `src/shared/notifications/push.ts` con `web-push` (exports nombrados ESM `setVapidDetails`/`sendNotification`), aislamiento estricto por `organization_id`, desactivación automática de endpoints expirados (`404`/`410`) y degradación honesta sin claves VAPID. Conectado de forma no bloqueante a mensajes entrantes (`src/shared/messaging/ingestion.ts`) y nuevas propuestas de Gest AI (`src/shared/ai/tools.ts` y `src/features/ai-copilot/repository.ts`).
  6. **Suite mínima de tests automatizados (Vitest):**
     - Instalado `vitest` (`vitest.config.ts` + script `npm test`) y creadas las suites `src/features/contracts/domain.test.ts` (7 tests) y `src/shared/lib/dates.test.ts` (6 tests), cubriendo aritmética exacta en centavos, liquidaciones, ajustes ICL/IPC, salto de día/mes 21:00 ART / 00:00 UTC, DST en `America/New_York` y `evaluateBusinessHoursForAi`.
- **Archivos creados y modificados:**
  - Nuevos: `src/shared/lib/dates.ts`, `src/shared/lib/dates.test.ts`, `src/features/contracts/domain.test.ts`, `src/shared/notifications/push.ts`, `vitest.config.ts`, `public/icons/icon-192.png`, `public/icons/icon-512.png`, `public/icons/apple-touch-icon.png`
  - Hardening `service_role` & IA: `src/shared/ai/inbound-responder.ts`, `src/shared/ai/tools.ts`, `src/shared/messaging/ingestion.ts`, `src/app/api/cron/reminders-24h/route.ts`, `src/app/api/cron/tenant-surveys/route.ts`
  - RBAC, Timezone & Módulos: `src/shared/auth/permissions.ts`, `src/shared/auth/session.ts`, `src/features/iam/repository.ts`, `src/components/layout/navigation.ts`, `src/components/layout/AppShell.tsx`, `src/features/dashboard/*`, `src/features/deals/*`, `src/features/calendar/*`, `src/features/contracts/*`, `src/features/chat/*`, `src/features/maintenance/*`, `src/features/billing/*`, `src/features/ai-copilot/*`, `src/features/properties/components/PropertiesWorkspace.tsx`, `src/features/contacts/components/ContactsWorkspace.tsx`
  - PWA & Config: `src/app/manifest.ts`, `src/app/layout.tsx`, `public/sw.js`, `package.json`, `.env.example`, `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`
- **Validación técnica final:** `npx vitest run` (**13/13 tests en verde**), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas compiladas con `output: "standalone"`).

---

## Revisión Integral de QA y Diseño UI/UX

- **Estado:** Completada 100% (auditoría de los 11 módulos + Auth + `AiCopilotDrawer`, rebranding **Gest** / **Gest AI** y pulido visual Dark/Light Mode + móvil PWA; migración `20261203152000_gestai_v1_schema_rls.sql` **sin modificaciones**; cero funcionalidades fuera de `BRIEF.md`; cero datos mockeados).
- **Bugs reales detectados y corregidos:**
  1. **Desalineación de detalle entre propiedades al filtrar/buscar (`src/features/properties/components/PropertiesClientView.tsx`):** `detailData` no estaba acotado al `propertyId` activo, por lo que al cambiar categoría o búsqueda podía mostrar galería/pagos de la Propiedad A bajo la ficha de la Propiedad B. Remediado vinculando `detailState` y `detailErrorState` por `propertyId` y derivando el panel solo cuando coincide con `selectedProperty.id`.
  2. **Mismatch entre contador y filtro en Mantenimiento (`src/features/maintenance/components/MaintenanceClientView.tsx`):** el filtro `Activas (${openCount})` sumaba estados `open + scheduled + in_progress`, pero al pulsarlo filtraba solo `status === "open"`. Corregido incorporando el filtro `"active"` coincidente con el contador.
  3. **Fuga RBAC en acceso rápido por query string en Calendario (`src/features/calendar/components/CalendarClientView.tsx`, `CalendarOverview.tsx`):** parámetros `?dealId=...` o `?propertyId=...` abrían el modal de creación incluso en roles de solo lectura (`!canWrite`), y los botones de Gest AI en `/pipeline`, `/chat`, `/calendar` y `/leases` no validaban el permiso `ai:use`. Corregido en servidor y cliente.
  4. **Errores de validación invisibles detrás del backdrop modal (`LeasesClientView.tsx`, `BillingClientView.tsx`, `MaintenanceClientView.tsx`):** el estado `error` se renderizaba solo sobre el fondo de la página y quedaba oculto detrás del modal abierto. Migrados todos los modales a `<Modal>` con `<InlineAlert>` interno y limpieza de errores al cerrar.
  5. **Acciones destructivas sin confirmación o con `window.confirm()` nativo (`PropertiesClientView.tsx`, `ContactsClientView.tsx`, `PipelineClientView.tsx`, `BillingClientView.tsx`, `RoleManagerModal.tsx`):** eliminados el 100% de los `window.confirm()` y agregadas confirmaciones explícitas vía `<ConfirmDialog>` también en *Anular movimiento* (`/billing`) y *Eliminar rol* (`/team`), que antes ejecutaban en un solo clic.
  6. **Errores silenciados en Historial 360° de Contactos (`ContactsClientView.tsx`):** `openHistory` ignoraba silenciosamente fallos de red/servidor. Agregado estado `historyError` con `<InlineAlert>`.
  7. **Prompt fantasma y `crypto.randomUUID()` en entorno HTTP LAN (`AiCopilotDrawer.tsx`, `AppShell.tsx`, `TeamChatPanel.tsx`):** reemplazado el patrón frágil `prefillPrompt` por `draftPrompt` controlado desde `AppShell`, sustituidas las llamadas cliente a `crypto.randomUUID()` (que fallan fuera de contexto seguro HTTPS/localhost) por generadores secuenciales seguros, y blindados los envíos contra doble clic.
  8. **Precisión de centavos en formateo monetario (`src/shared/lib/format.ts`):** `formatMoney` truncaba decimales no enteros (`ARS $764.999,50` / `$1,270.09`) y `formatCompactMoney` no incluía el prefijo `ARS $`. Corregido conservando 2 decimales exactos cuando existen centavos y protegiendo valores `NaN`/no finitos.
  9. **Fechas en zona horaria inconsistente (`AiCopilotDrawer.tsx`, `AiControlCenter.tsx`, `AiControlCenterClient.tsx`, `ContactsWorkspace.tsx`, `ContactsClientView.tsx`, `PipelineClientView.tsx`, `TeamWorkspace.tsx`, `TeamChatPanel.tsx`, `MemberDetailModal.tsx`):** migradas todas las marcas de tiempo restantes a `formatDateTimeInTimezone(..., organizationTimezone)`.
  10. **Resiliencia de imágenes y uploads (`SafeImage.tsx`, `PropertiesClientView.tsx`, `ContactsClientView.tsx`, `BillingClientView.tsx`):** sustituidas todas las etiquetas `<img>` directas por `<SafeImage>` con fallback limpio ante Signed URLs expiradas, y reseteado `e.target.value = ""` en carga de comprobantes para permitir reintentar el mismo archivo.
  11. **Protección contra doble envío en formularios y botones críticos:** agregados guards `if (isPending) return;` + spinners y `FormSubmitButton` (`useFormStatus`) en cierre de sesión (`/change-password` y Sidebar), modales CRUD, cobros, liquidaciones, propuestas IA, tareas y cronograma.
  12. **Código muerto y lenguaje de base de datos en UI:** eliminado `src/components/layout/FutureModuleView.tsx` sin uso, traducidos estados técnicos en inglés (`scheduled`/`sent`/`paid`/`ai_qualified`/`urgent`/`pending`/`executed`/`rejected`) al español y removida jerga interna (`Supabase`, `PostgreSQL`, `storage_path`, `team_messages`, `calendar_events`, `ai_action_proposals`, `audit_logs`, `service_reviews`) de la interfaz de usuario.
- **Sistema de diseño UI/UX, Branding y Móvil PWA:**
  - **Identidad de marca consolidada (*Gest* vs *Gest AI*):** creado el isotipo geométrico propio `GestBrandMark` (`src/shared/ui/GestBrandMark.tsx`) para el software **Gest** en Sidebar, pantallas Auth (`/login`, `/register`, `/change-password`), `<title>`, PWA (`manifest.ts`, `sw.js`), pie de liquidación PDF (`contracts/pdf.ts`) y credenciales de alta de equipo; reservado **Gest AI** exclusivamente para el copiloto y herramientas de IA (`/ai`, `AiCopilotDrawer` y CTAs de IA).
  - **Sistema de primitivos compartidos (`src/shared/ui/`):** creados `Modal` (cierre por `Escape`, clic en backdrop, scroll-lock con contador anidado, ergonomía bottom-sheet móvil y `safe-area-inset-bottom`), `ConfirmDialog`, `SafeImage`, `EmptyState`, `InlineAlert`, `GestBrandMark` y `FormSubmitButton`.
  - **Dark & Light Mode (estándar AA):** unificadas superficies (`#090A0A` / `#111313` en Dark, `#F7F9F8` / `#FFFFFF` en Light), elevado contraste en etiquetas secundarias (`text-zinc-500 dark:text-zinc-400`) y mejorado `PageLoadingSkeleton.tsx` con esqueleto realista de header + KPIs + grilla.
  - **Ergonomía móvil (375–430px):** corregido desborde del breadcrumb en top-bar (`min-w-0 truncate`), agregados chips móviles de filtro por rol en `/contacts`, vista compacta con puntos de color en la grilla 7 columnas de `/calendar` sin overflow horizontal, `break-words` en títulos/mensajes largos, auto-cierre 5s + botón cerrar en aviso push de `PwaPushController.tsx`, y padding `env(safe-area-inset-bottom)` en barra inferior y modales.
  - **UX de acceso:** agregado toggle de visibilidad de contraseña (`Eye`/`EyeOff`) y bloqueo de inputs durante envío en `LoginForm.tsx`, `RegisterForm.tsx` y `ChangePasswordForm.tsx`.
- **Archivos creados, modificados y eliminados:**
  - Nuevos (`src/shared/ui/`): `GestBrandMark.tsx`, `Modal.tsx`, `ConfirmDialog.tsx`, `SafeImage.tsx`, `EmptyState.tsx`, `InlineAlert.tsx`, `SubmitButton.tsx`, `index.ts`.
  - Eliminado: `src/components/layout/FutureModuleView.tsx`.
  - Actualizados: `src/app/layout.tsx`, `src/app/manifest.ts`, `src/app/(auth)/login/page.tsx`, `public/sw.js`, `src/shared/lib/format.ts`, `src/components/layout/AppShell.tsx`, `src/components/layout/PageLoadingSkeleton.tsx`, `src/features/notifications/components/PwaPushController.tsx`, `src/features/iam/components/*` (Auth + Team), `src/features/dashboard/components/*`, `src/features/properties/components/*`, `src/features/contacts/components/*`, `src/features/deals/components/*`, `src/features/chat/components/*`, `src/features/calendar/components/*`, `src/features/contracts/components/*`, `src/features/contracts/pdf.ts`, `src/features/billing/components/BillingClientView.tsx`, `src/features/maintenance/components/MaintenanceClientView.tsx`, `src/features/ai-copilot/domain.ts`, `src/features/ai-copilot/components/*`, `docs/PHASE_CHANGELOG.md`, `docs/PROGRESS.md`.
- **Validación técnica final:** `npx vitest run` (**13/13 tests en verde**), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas compiladas con `output: "standalone"`).
- **Checklist de verificación en navegador (5 puntos clave para el Product Owner):**
  1. **Branding y Auth (`/login`, `/register`, Sidebar y `/ai`):** confirmar logo geométrico **Gest** en pantallas de acceso y navegación, reserva exclusiva de **Gest AI** en el copiloto y `/ai`, toggle de contraseña y cambio limpio entre Dark y Light Mode sin problemas de contraste.
  2. **Propiedades y Contactos (`/properties`, `/contacts`):** filtrar por categoría/búsqueda en Propiedades y confirmar que el panel derecho jamás mezcla fotos ni pagos de otra propiedad; probar eliminación con el diálogo `<ConfirmDialog>` y verificar chips de rol múltiple en vista móvil (`375px`).
  3. **Modales y acciones destructivas (`/team`, `/billing`, `/leases`, `/maintenance`):** abrir cualquier modal, probar cierre con `Escape` y backdrop; confirmar diálogo de seguridad antes de *Anular movimiento* en `/billing` o *Eliminar rol* en `/team`; validar filtro *Activas* en `/maintenance`.
  4. **Calendario, Embudo y Chat en móvil (`375px`):** verificar grilla mensual compacta sin desborde en `/calendar`, lectura/envío fluido en `/chat`, navegación por barra inferior PWA y apertura del drawer **Gest AI** con prompts sugeridos y cierre por `Escape`.
  5. **Flujo financiero de extremo a extremo (`/leases` -> `/billing` -> `/`):** registrar un cobro de alquiler o liquidación PDF (verificando pie *Gest* y centavos exactos), confirmar el asiento reflejado en `/billing` y validar los 3 KPIs actualizados en `/`.

---

## Rediseño UX/UI v2 — Etapa A: Chasis Global Sidebar-First + Dashboard (Bloque 0)

- **Estado:** Completada 100% (solo capa visual e interacción; **cero** cambios en lógica, `repository.ts`, `actions.ts`, `schema.ts`, `domain.ts`, `shared/auth`, `shared/db`, `shared/storage`, `shared/messaging`, `shared/ai`, `api/**` ni `supabase/migrations/**`).
- **Qué se implementó:**
  - **Tokens de elevación tonal y movimiento (`src/app/globals.css`):** 3 niveles tonales limpios en Dark Mode (`#090A0A` canvas/sidebar → `#131615` tarjetas elevadas → `#0B0D0C` sub-tarjetas *inset*) y su espejo Light Mode AA (`#F6F8F7` → `#FFFFFF` → `#F1F5F3`), foco `:focus-visible` esmeralda global, curvas suaves `150–200ms` y soporte `prefers-reduced-motion`.
  - **Primitivos v2 en `src/shared/ui/`:** agregados `SurfaceCard` + `InsetTile`, `Button`, `Badge`, `PageHeader`, `ToastProvider` (`useToast`), `Tooltip`, `CommandPalette` (`Ctrl+K` / `/`) y `CollectionGauge` (semicircular 180° SVG con aguja radial animado al montar sobre datos reales); pulidos `Modal`, `ConfirmDialog`, `EmptyState`, `GestBrandMark`, `SubmitButton` e `index.ts`.
  - **Layout Sidebar-First sin Top Bar en escritorio (`src/components/layout/AppShell.tsx`):**
    - Eliminada la Top Bar en `lg+`; todo el chrome vive limpio en el sidebar colapsable (`248px` expandido ↔ `72px` rail persistido en `localStorage` vía `useSyncExternalStore`).
    - Arriba: marca `Gest` + botón colapsar + acceso a `CommandPalette` (`Ctrl+K` / `/`).
    - Centro: 11 secciones con `<Link prefetch>`, píldora activa sólida verde (expandido) e indicador vertical derecho de `3px` + `Tooltip` (rail).
    - Pie: trigger `Gest AI`, campana `PwaPushController` (conectada a Toasts), `ThemeToggle compact` y menú compacto de perfil/cerrar sesión.
    - Móvil (`<lg`): barra superior mínima + barra inferior PWA fija sin header pesado.
  - **Dashboard 7 + 5 y Fluidez Optimistic UI en 0ms (`src/features/dashboard/components/`):**
    - Eliminado copy técnico de prototipo (`"Conectado a PostgreSQL"` en `DashboardView.tsx`, menciones a Supabase y nombres de env vars en `ChatClientView.tsx`, `ChannelConnectionsModal.tsx` y `AiControlCenterClient.tsx`).
    - `KpiCardsRow.tsx`: grilla simétrica `7 + 5` (panel maestro izquierdo con 2 `InsetTile`s + micro-barras esmeralda; tarjeta hero derecha con `CollectionGauge` 180° animado en verde y `tabular-nums`).
    - `PendingTasksPanel.tsx` y `DailySchedulePanel.tsx`: creación y completado en **0ms optimista** con micro-animación de check, rollback automático ante error + confirmación por `ToastProvider`.
- **Validación técnica:** `npx vitest run` (**13/13 tests**), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas standalone).

---

## Etapa B · Pantalla 1 — Mis Propiedades

- **Estado:** Completada 100% (alcance estrictamente acotado a `src/features/properties/**`; **cero** cambios en `supabase/migrations/**`, `src/shared/auth/**`, `src/shared/storage/**`, `AppShell.tsx` ni en las otras 10 pantallas).
- **Archivos creados y modificados:**
  - `src/features/properties/intake.ts` *(nuevo)*
  - `src/features/properties/intake.test.ts` *(nuevo — 9 tests unitarios)*
  - `src/features/properties/domain.ts`
  - `src/features/properties/schema.ts`
  - `src/features/properties/repository.ts`
  - `src/features/properties/actions.ts`
  - `src/features/properties/components/PropertiesWorkspace.tsx`
  - `src/features/properties/components/PropertyFormModal.tsx`
  - `src/features/properties/components/PropertyLightbox.tsx` *(nuevo)*
  - `src/features/properties/components/PropertiesClientView.tsx`
- **Requerimientos implementados (RF-01 a RF-07 + RNF):**
  - **RF-01 · Sub-barra de categorías con contadores en vivo:** Barra lateral sticky en escritorio (`xl+`) y chips horizontales desplazables en móvil/tablet (`<xl`) con `Todas`, `Compradas`, `En venta`, `Alquiladas` y `En alquiler`, contadores en tiempo real (`tabular-nums`) sincronizados con cambios optimistas y botón `Limpiar filtros` en 1 clic.
  - **RF-02 · Búsqueda instantánea y filtros operativos:** Buscador en tiempo real por dirección, barrio, título, código, propietario, inquilino o agente (enfocable con `/` en fase de captura sin tocar `AppShell`), filtros compactos por moneda (`USD`/`ARS`), tipo de inmueble y agente responsable, más ordenamiento (`Más recientes`, `Menor precio`, `Mayor precio`).
  - **RF-03 · Tarjetas de inventario accionables:** Portada uniforme con `<SafeImage>`, contador de fotos (`1/N` real sobre imágenes), badges limpios de categoría/estado, precio en `tabular-nums`, ubicación truncada sin desborde (`min-w-0`), specs compactas respetando la unidad real (`m²` / `sqft`), ficha de inquilino activo o propietario y botones rápidos en 1 clic (`Gestionar`, `Historial`, llamar `tel:`, WhatsApp `wa.me`, `$` finanzas y copiar ficha WhatsApp).
  - **RF-04 · Panel lateral en 3 pestañas (sin perder el listado):** Sticky en `xl+` y drawer móvil/tablet en `<xl` con:
    1. *Resumen:* ficha clara, cambio rápido de estado (`quickUpdatePropertyAction`) y responsable asignado en 0ms optimista, tarjetas de propietario e inquilino con llamada/WhatsApp, edición y archivado con `<ConfirmDialog>`.
    2. *Galería:* carga múltiple (drag & drop + selector `multiple`) sobre `src/shared/storage/index.ts` conservando `storage_path` relativo y URLs firmadas, cambio de portada en 1 clic (0ms optimista), **Lightbox ampliado** (`PropertyLightbox.tsx`) con navegación por botones y `←`/`→` (`Esc` cierra únicamente el lightbox) y borrado individual confirmado con `<ConfirmDialog>` (promoviendo automáticamente una nueva portada si se elimina la actual).
    3. *Finanzas:* contrato vigente, últimos movimientos reales desde `financial_entries` y cronología real desde `audit_logs` en la zona horaria de la organización, con accesos directos a `/leases` y `/billing`.
  - **RF-05 · Asistente guiado de 3 pasos en `PropertyFormModal.tsx`:** Reemplazado el formulario extenso de 20 campos en bloque por un asistente amigable en lenguaje 100% humano con opción superior discreta *"¿Preferís dictársela a Gest AI?"*, barra de progreso y 3 pasos (*1. Ubicación y tipo* con píldoras táctiles, ciudad/país colapsables y título auto-sugerido; *2. Precio y comodidades* con selector segmentado `USD`/`ARS`, steppers táctiles `− N +` y unidad dinámica `m²`/`sqft`; *3. Equipo, propietario y detalles* todo opcional con *"Sin asignar — lo gestiona el broker"*). En modo creación permite crear desde el Paso 2 o completar el Paso 3; en modo edición los 3 pasos funcionan como pestañas libres en 1 clic.
  - **RF-06 · Copiar ficha comercial para WhatsApp:** Botón en tarjeta y panel que genera un resumen comercial limpio (`formatPropertyCommercialShareText`) y lo copia al portapapeles con confirmación vía `ToastProvider`.
  - **RNF (Optimistic UI, Atajos, RBAC y Móvil PWA):** 0ms optimista con rollback automático y Toasts para cambio de portada, estado rápido, responsable y borrado lógico/de archivo; atajos `/` (buscador), `←`/`→` (Lightbox) y `Esc` en cascada exacta (`Lightbox → Modal/ConfirmDialog → Panel lateral`) sin perder filtros; RBAC estricto en UI y servidor (`properties:read` puede consultar, filtrar, abrir Lightbox y copiar ficha sin ver controles de escritura); layout PWA 375–430px sin scroll horizontal y `pb-24` seguro sobre la barra móvil inferior.
- **Preparación de `src/features/properties/intake.ts` para alta conversacional (WhatsApp / Gest AI):**
  - `propertyIntakeDraftSchema`: esquema Zod de borrador parcial tolerante (`operationIntent: "rent" | "sale" | "purchased"`, campos opcionales/nulos) 100% alineado al contrato de `createPropertySchema`.
  - `getMissingPropertyIntakeFields(draft)`: función pura que evalúa en orden conversacional los datos esenciales faltantes (`operation`, `propertyType`, `location`, `price`) y devuelve preguntas cortas en español natural listas para un bot paso a paso por WhatsApp o el copiloto Gest AI.
  - `normalizePropertyIntakeToPayload(draft, orgDefaults)`: normalizador compartido ya consumido por el asistente UI de 3 pasos, que aplica defaults de la inmobiliaria (`country`, `currency`, `areaUnit`, `city`), resuelve coherencia entre operación y estado (`purchased` → `sale + purchased`, impidiendo combinaciones inválidas) y autogenera el título con `buildSuggestedPropertyTitle` cuando el usuario no indica uno. El futuro webhook conversacional o `ai_action_proposals` (`create_property`) solo deberá invocar esta función para obtener un payload validado listo para `createOrganizationProperty`.
- **Validación técnica:** `npx vitest run` (**22/22 tests en verde**, incluyendo 9 nuevos en `src/features/properties/intake.test.ts`), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas standalone).

---

## Etapa B · Pantalla 2 — Contactos

- **Estado:** Completada 100% (alcance estrictamente acotado a `src/features/contacts/**` y la actualización aprobada en `BRIEF.md`; **cero** cambios en `supabase/migrations/**`, `src/shared/auth/**`, `src/shared/storage/**`, `AppShell.tsx` ni en las otras 10 pantallas).
- **Decisión explícita del Product Owner aplicada en `BRIEF.md`:**
  - Eliminado por completo el panel derecho *"Últimos mensajes"* en `/contacts` (el Inbox vive exclusivamente en `/chat`), destinando todo el ancho al directorio de clientes en un layout limpio de 2 zonas y abriendo la ficha completa en una ventana modal dedicada.
- **Archivos creados y modificados:**
  - `BRIEF.md` *(actualizadas únicamente las líneas de Contactos y Estructura Desktop)*
  - `src/features/contacts/intake.ts` *(nuevo)*
  - `src/features/contacts/intake.test.ts` *(nuevo — 9 tests unitarios)*
  - `src/features/contacts/domain.ts`
  - `src/features/contacts/schema.ts`
  - `src/features/contacts/repository.ts`
  - `src/features/contacts/actions.ts`
  - `src/features/contacts/components/ContactsWorkspace.tsx`
  - `src/features/contacts/components/ContactDetailModal.tsx` *(nuevo)*
  - `src/features/contacts/components/ContactFormModal.tsx`
  - `src/features/contacts/components/ContactsClientView.tsx`
- **Requerimientos implementados (RF-01 a RF-04 + RNF):**
  - **RF-01 · Layout limpio de 2 zonas:** Sub-barra lateral compacta en escritorio (`xl+`) con filtros de `Operación` (`Todos`, `Compradas`, `En venta`, `Alquiladas`, `En alquiler`) y `Rol` (`Todos`, `Leads`, `Propietarios`, `Inquilinos`, `Compradores`, `Proveedores`), ambos con **contadores reales en vivo (`tabular-nums`)** y botón `Limpiar filtros` en 1 clic; en móvil/tablet (`<xl`), chips horizontales desplazables con contadores reales. Área principal amplia con buscador instantáneo (`/`), filtro por agente, orden (`Más recientes`, `A – Z`, `Con próximo pago`) y grilla responsiva de tarjetas compactas (2–3 columnas en escritorio, 1 en móvil) que no se expanden inline.
  - **RF-02 · Ventana emergente de Contacto (`ContactDetailModal.tsx`):** Al hacer clic en cualquier tarjeta abre `<Modal>` (cierre por `Esc` y backdrop) con avatar grande y carga rápida de foto (`avatar_storage_path` relativo + URL firmada vía `src/shared/storage/index.ts`), pestañas integradas *Ficha y pagos* / *Historial* (sin apilar modales), bloques *inset* de contacto directo con copia en 1 clic + `Toast` (`Teléfono`, `Correo`, `Llamar`, `WhatsApp`, `Instagram`), datos personales limpios (ocultando campos vacíos sin `"Edad s/d"` ni `"DNI s/d"`), último pago y próximo pago en `tabular-nums` con alerta sobria de vencido/próximo a vencer, propiedades y contratos vinculados con accesos directos a `/properties` y `/leases`, estado rápido y responsable con Optimistic UI en 0 ms, y barra de acciones (`Historial`, `Enviar mensaje` protegido por `chat:write`, `Más info / Editar` y `Eliminar` con `<ConfirmDialog>`).
  - **RF-03 · Asistente guiado de 3 pasos (`ContactFormModal.tsx`):** Reemplazado el formulario de 14 campos simultáneos por 3 pasos claros en lenguaje 100% humano con acceso superior discreto *"¿Preferís dictárselo a Gest AI?"*: *Paso 1 — ¿Quién es?* (nombre, teléfono/WhatsApp con vinculación automática sin campo técnico `WhatsApp ID`, y píldoras grandes de roles con contador gramatical `"1 seleccionado"` / `"2 seleccionados"`), *Paso 2 — Operación y presupuesto* (categoría en píldoras, toggle `ARS | USD`, rango de presupuesto y responsable *"Sin asignar — lo gestiona el broker"*), y *Paso 3 — Datos adicionales* (correo, DNI, fecha de nacimiento, Instagram, etiquetas en chips interactivos, notas y estado). Permite **Crear ahora** desde el Paso 1 o Paso 2; en edición los 3 pasos actúan como pestañas libres en 1 clic.
  - **RF-04 · Capa conversacional `src/features/contacts/intake.ts` + tests (`intake.test.ts`):**
    - `contactIntakeDraftSchema`: borrador parcial compatible con `createContactSchema` que hereda la moneda por defecto de la organización, normaliza automáticamente teléfono → `whatsapp_id`, limpia handles de Instagram y deduplica etiquetas.
    - `getMissingContactIntakeFields(draft)`: función pura que devuelve preguntas cortas en español natural en orden conversacional (pidiendo operación/presupuesto solo a `lead`/`buyer` y no a `owner`/`provider`) para completar fichas paso a paso desde WhatsApp o Gest AI.
    - `normalizeContactIntakeToPayload(draft, orgDefaults)`: normalizador compartido ya consumido por `ContactFormModal.tsx` y listo para `ai_action_proposals` (`create_contact`) y futuros webhooks de WhatsApp.
  - **RNF (Optimistic UI, Atajos, RBAC y Móvil PWA):** 0 ms optimista con rollback automático y `ToastProvider` en soft delete, cambio rápido de estado/responsable y previsualización inmediata al cambiar foto; `/` enfoca el buscador local y `Esc` cierra modales sin perder filtros ni búsqueda; RBAC estricto (`contacts:read` consulta grilla y detalle/historial sin controles de escritura; `Enviar mensaje` exige `chat:write`; Gest AI exige `ai:use`); layout PWA 375–430px sin scroll horizontal y `pb-24`.
- **Validación técnica:** `npx vitest run` (**31/31 tests en verde**, incluyendo 9 nuevos en `src/features/contacts/intake.test.ts`), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 23/23 rutas standalone).

---

## Refinamiento Mis Propiedades (`/properties`) + Integración n8n WhatsApp

- **Estado:** Completada 100% (alcance acotado estrictamente a `src/features/properties/**`, `src/shared/storage/index.ts`, `next.config.ts`, `src/app/api/integrations/n8n/properties/route.ts`, `src/proxy.ts`, `src/shared/auth/middleware.ts`, `.env.example` y `docs/N8N_PROPERTY_INTAKE.md`; **cero** cambios en otras pantallas ni en migraciones SQL aplicadas).
- **Archivos creados y modificados:**
  - `src/features/properties/components/PropertyDetailModal.tsx` *(nuevo)*
  - `src/features/properties/client-upload.ts` *(nuevo)*
  - `src/features/properties/components/PropertiesClientView.tsx`
  - `src/features/properties/components/PropertyFormModal.tsx`
  - `src/features/properties/intake.ts` & `src/features/properties/intake.test.ts` *(15 tests unitarios)*
  - `src/features/properties/schema.ts`, `src/features/properties/repository.ts`, `src/features/properties/actions.ts`
  - `src/shared/storage/index.ts` *(agregado `createSignedUploadAssetUrl` manteniendo `storage_path` relativo)*
  - `next.config.ts` *(`experimental.serverActions.bodySizeLimit: "15mb"`)*
  - `src/app/api/integrations/n8n/properties/route.ts` *(nuevo endpoint `POST /api/integrations/n8n/properties`)*
  - `src/proxy.ts` & `src/shared/auth/middleware.ts` *(exclusión de `/api/integrations/*`)*
  - `.env.example` *(`N8N_WEBHOOK_SECRET=`)*
  - `docs/N8N_PROPERTY_INTAKE.md` *(nuevo contrato JSON completo + ejemplos `curl`)*
- **5 correcciones en `/properties`:**
  1. **Ventana Modal dedicada (`PropertyDetailModal.tsx`):** Eliminado el panel derecho fijo para destinar todo el ancho a una grilla cómoda de 2–3 columnas en escritorio (1 en móvil). Al hacer clic en la tarjeta o en `Gestionar` abre la ventana en `Resumen`; al tocar `Historial` o `$` abre directamente en `Finanzas`, conservando todas las acciones, optimismo en 0 ms, Lightbox y cierre en cascada por `Esc`.
  2. **Parser de precios LATAM/US (`parseLocalizedMoneyInput`):** Resuelto el bug `900.000 -> 900` y `175.500 -> 175,50`. Soporta `"900.000"`, `"175.500"`, `"1.250.000,50"`, `"900,000"`, `"540000"`, `"175.50"`, `"850 mil"` y `"1,5 millones"`. En `PropertyFormModal.tsx` los campos de Precio y Expensas usan texto controlado (`inputMode="decimal"`) con confirmación visual en vivo del monto exacto que se guardará (`Se guardará: ARS $900.000`).
  3. **Fotos integradas al crear + fin del límite de >1 MB:** Agregada carga múltiple con drag & drop, vista previa, selección de portada y borrado previo directamente en el Paso 3 del asistente de alta (si alguna foto falla, informa claramente sin perder la propiedad creada). Resuelto el límite de 1 MB con triple defensa: `serverActions.bodySizeLimit: "15mb"` en `next.config.ts`, optimización automática client-side con `<canvas>` (WebP/JPEG máx. 1920px para fotos `>1.2 MB`) y subida directa por **Signed Upload URL** encapsulada en `src/shared/storage/index.ts` (con fallback automático y `storage_path` relativo validado por prefijo multi-tenant).
  4. **Etiqueta de botón actualizada:** Cambiado exactamente `"Alta con Gest AI"` por `"Gestionar propiedades con Gest AI"`.
  5. **Eliminación de advertencia `1 Issue` en `/properties`:** Envueltas todas las invocaciones a Server Actions en `try/catch` evitando rechazos no manejados (como excesos de tamaño o red) y eliminado el fetch automático en `useEffect` al montar (ahora el detalle se carga bajo demanda al abrir `PropertyDetailModal`).
- **Endpoint servidor-a-servidor para WhatsApp vía n8n (`POST /api/integrations/n8n/properties`):**
  - Autenticación por `Authorization: Bearer <N8N_WEBHOOK_SECRET>` o `x-n8n-secret` con `crypto.timingSafeEqual` (responde `503` si no está configurada).
  - Resolución multi-tenant por `actor_phone` o `actor_email` (+ `organization_id` obligatorio si el usuario pertenece a varias organizaciones) validando membresía activa y permiso **`properties:write`** (`403` si no posee permiso), con filtrado explícito por `organization_id` en el 100% de las consultas `service_role`.
  - Dos modos: `mode: "validate"` (devuelve `ready`, `missing_fields`, `next_question` y `normalized_preview`) y `mode: "publish"` (idempotente vía `external_request_id` en `webhook_events` con `provider = 'generic'`, subida de fotos desde base64 o HTTPS con protección SSRF vía `src/shared/storage/index.ts`, trazabilidad en `audit_logs` con `actor_type = 'ai_agent'` y respuesta con `property_id`, `title`, `summary_whatsapp` y `photos_uploaded`).
- **Validación técnica:** `npx vitest run` (**37/37 tests en verde**, incluyendo 15 en `src/features/properties/intake.test.ts`), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 24/24 rutas standalone incluyendo `/api/integrations/n8n/properties`).

---

## Sprint Quirúrgico — Horizonte 0

- **Estado:** Completado 100% (los 6 hallazgos críticos de Horizonte 0 + los 4 riesgos menores auditados en `docs/MARKET_GAP_ANALYSIS.md`, verificados con **54/54 tests** en 8 suites Vitest, `tsc`, `lint` y `build` con **0 errores**).
- **Micro-migración SQL aditiva aplicada vía Supabase CLI:**
  - `supabase/migrations/20261205234223_add_work_order_settlement_link.sql` *(aplicada en Supabase Cloud `knhfoigpqouxlhtpwkjg` con `npx supabase db push --remote --yes`; migración previa `20261203152000_gestai_v1_schema_rls.sql` 100% intacta)*: agrega `work_orders.settled_in_entry_id UUID REFERENCES public.financial_entries(id) ON DELETE SET NULL` + índice parcial `idx_work_orders_org_owner_unsettled`.
  - Tipos regenerados desde remoto en `src/shared/db/database.generated.ts`.
- **Correcciones implementadas (7 frentes):**
  1. **Contabilidad de comisiones sin doble conteo (`src/features/contracts/repository.ts`, `src/features/billing/domain.ts`, `src/features/billing/domain.test.ts`):**
     - Establecida la convención única: `rent_income` (`+` bruto) − `owner_settlement` (`-` neto al propietario) − `maintenance_expense` (`-` costo abonado al técnico) = exactamente **`1×` comisión retenida** (`owner_settlement.commission_amount`). Eliminada la inserción duplicada de `commission_income` dentro de `generateOwnerSettlementRecord`, reservando `commission_income` para honorarios independientes (ventas/firmas).
     - Agregada defensa hacia atrás en `summarizeBillingByCurrency` (aritmética en centavos enteros) para ignorar filas legadas duplicadas de `commission_income` asociadas al mismo `(contractId, periodMonth, currency)` que un `owner_settlement` no anulado.
     - Verificado en `billing/domain.test.ts` con el invariante explícito: alquiler `\$1.000.000`, comisión `5%` (`\$50.000`), mantenimiento `\$40.000` (`rent_income +1.000.000`, `owner_settlement -910.000`, `maintenance_expense -40.000`) => balance neto exacto **`\$50.000`**.
  2. **Mantenimiento en liquidaciones sin acumulación histórica (`src/features/contracts/repository.ts`, `contracts/domain.ts`, `contracts/schema.ts`, `contracts/actions.ts`, `LeasesClientView.tsx`, `billing/repository.ts`):**
     - `pendingOwnerMaintenanceTotal` suma únicamente órdenes `completed`, `charged_to = 'owner'`, `settled_in_entry_id IS NULL` y con **la misma `currency`** del contrato, exponiendo el listado exacto `pendingOwnerMaintenanceWorkOrderIds`.
     - Al emitir `owner_settlement` con deducciones `> 0`, se actualiza `settled_in_entry_id = entry.id` únicamente sobre los IDs exactos incluidos en esa liquidación (con `.eq("organization_id", ...).is("settled_in_entry_id", null)`), evitando absorber órdenes completadas segundos después. Si la liquidación se anula (`canceled`) en `/billing`, se libera `settled_in_entry_id = NULL`.
  3. **Cierre de fuga RBAC en Gest AI (`src/shared/ai/tools.ts`, `src/features/ai-copilot/actions.ts`, `src/shared/ai/tools.test.ts`):**
     - `runGestAiCopilotTurn` recibe `permissionSubject` real desde `AuthContext` y valida permisos por módulo en las 6 tools (`queryCrmData`, `summarizeLeadContext`, `proposeCalendarEvent`, `proposeTaskOrSchedule`, `proposeCrmRecord`, `proposeHumanTakeover`) y en `runDeterministicRlsFallback`, omitiendo/denegando bloques no autorizados sin consultar las tablas restringidas.
  4. **Eliminación de techos `LIMIT` ascendentes + actualización en vivo liviana (`/team`, `/chat`, `/calendar`):**
     - `/team` (`iam/repository.ts`, `iam/actions.ts`, `TeamChatPanel.tsx`): últimos 100 mensajes ordenados `DESC` y revertidos + polling cada 10 s solo con pestaña visible (`document.visibilityState === "visible"`).
     - `/chat` (`chat/repository.ts`, `chat/actions.ts`, `chat/domain.ts`, `ChatClientView.tsx`): últimos mensajes ordenados `DESC` y revertidos, consulta dedicada por hilo activo (`limit 150`), limpieza automática de `unread_count` al abrir conversación, apertura bajo demanda de adjuntos multimedia vía Signed URL y polling cada 10 s solo con pestaña visible.
     - `/calendar` (`calendar/repository.ts`, `calendar/actions.ts`, `CalendarClientView.tsx`): consulta filtrada por rango visible del mes (±7 días de margen para celdas adyacentes) y carga dinámica por mes vía `getCalendarMonthEventsAction`, eliminando el tope global de 500 filas.
  5. **Webhook Zernio compatible con multimedia y recibos (`src/app/api/webhooks/zernio/route.ts`, `src/shared/messaging/ingestion.ts`, `src/shared/messaging/ingestion.test.ts`):**
     - Dejó de devolver HTTP `400` ante imágenes, PDFs, audios o recibos `delivered`/`read`. Ahora responde `200` idempotente, actualiza `messages.delivery_status` (sin degradar `read` a estados anteriores), persiste `content_type` real y descarga/sube adjuntos a `gestai-assets` (`media_storage_path` relativo) usando protección anti-SSRF (degradando con metadata limpia si el recurso remoto falla sin romper el `200`).
  6. **Chat interno accesible para todo el equipo (`src/components/layout/navigation.ts`, `src/components/layout/AppShell.tsx`, `src/features/iam/repository.ts`, `actions.ts`, `TeamWorkspace.tsx`, `TeamClientView.tsx`):**
     - Desacoplado el acceso al chat interno de `team:manage`: cualquier miembro activo (Ventas, Mantenimiento, etc.) puede ingresar a `/team` para ver el directorio básico de compañeros y usar el chat `General` y `Directo` bajo RLS, sin visualizar controles ni datos de gestión de roles, alta/edición de miembros, historial ni asignación de tareas.
  7. **4 ajustes menores de alto riesgo:**
     - **Parser localizado en Contactos:** extraído `parseLocalizedMoneyInput` / `formatLocalizedMoneyInput` a `src/shared/lib/money.ts` (re-exportado en `properties/intake.ts`) y aplicado en `contacts/schema.ts`, `contacts/intake.ts`, `contacts/intake.test.ts` y `ContactFormModal.tsx` (`type="text" inputMode="decimal"` con vista previa en vivo).
     - **Protección anti-SSRF real (`src/shared/lib/safe-remote-fetch.ts` + `.test.ts`):** HTTPS exclusivo puerto 443, rechazo de credenciales embebidas, validación DNS real bloqueando IPv4/IPv6 privados/loopback/link-local/IMDS/CGNAT/ULA/IPv4-mapped, validación hop-by-hop de redirecciones, timeout, lectura por stream con tope estricto de bytes y validación MIME; integrado en `src/app/api/integrations/n8n/properties/route.ts` y `src/shared/messaging/ingestion.ts`.
     - **Etapas de Embudo sincronizadas:** corregido `DEAL_STAGE_LABELS` en `src/features/contacts/components/ContactDetailModal.tsx` al enum real (`ai_qualified`, `visit_pending`, `negotiation`, `reserved`, `closed`).
     - **Facturación sin truncamiento de KPIs ni N+1 Storage (`billing/repository.ts`, `billing/actions.ts`, `BillingClientView.tsx`):** KPIs agregados en servidor sobre el libro completo (en lotes de 1.000 sin truncar a 300 filas) y eliminación del N+1 de hasta 600 Signed URLs en carga inicial mediante `getFinancialEntryDocumentUrlAction` bajo demanda.
- **Validación técnica:** `npx vitest run` (**54/54 tests en verde**, 8 suites), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores**), `npm run build` (**0 errores**, 24/24 rutas standalone).

---

## Ronda QA #1 — Corrección Integral y Rediseño Operativo

- **Estado:** Completada 100% en 3 tandas secuenciales (Tanda 1 → Tanda 2 → Tanda 3) sobre `fix/qa-round-1`, verificadas con **62/62 tests** en 10 suites Vitest, **0 errores** en `tsc`, **0 errores/warnings** en `lint`, **0 errores** en `build` (24/24 rutas standalone) y `npm run qa:seed` limpio en Supabase Cloud.
- **Micro-migración SQL aditiva aplicada vía Supabase CLI:**
  - `supabase/migrations/20261207191500_add_conversation_ai_urgency.sql` *(aplicada en Supabase Cloud `knhfoigpqouxlhtpwkjg` vía `npx supabase db push --remote --yes`; migraciones previas 100% intactas)*: agrega `conversations.ai_urgency TEXT NOT NULL DEFAULT 'normal' CHECK (ai_urgency IN ('urgent', 'high', 'normal'))`, `conversations.ai_urgency_reason TEXT` e índice parcial `idx_conversations_org_urgency`.
  - Tipos regenerados desde remoto en `src/shared/db/database.generated.ts`.
- **Tanda 1 — 5 Bugs Críticos y Auth/RBAC:**
  1. **Desambiguación de 10 joins PostgREST `organization_members -> users`:** Corregidos los 10 embeds (`users!organization_members_user_id_fkey(...)`) en `iam/repository.ts`, `chat/repository.ts`, `calendar/repository.ts`, `maintenance/repository.ts`, `deals/repository.ts`, `dashboard/repository.ts` y `src/shared/ai/tools.ts`, resolviendo el crash de `/team` (`PGRST201`).
  2. **Fin del cuello de botella de 30,8 s en `/leases`:** Eliminado el N+1 de firmado de PDFs en SSR (`contracts/domain.ts`, `contracts/repository.ts`, `contracts/actions.ts`, `LeasesClientView.tsx`), reemplazando `pdfSignedUrl` SSR por `hasPdf: boolean` + firma bajo demanda (`getSettlementPdfUrlAction`) y consultas paralelas para el mes en curso.
  3. **Fin de auto-publicación prematura Paso 2 → Paso 3:** Blindados `PropertyFormModal.tsx` y `ContactFormModal.tsx` con claves distintas en los botones, `type="button"` + `e.preventDefault()` al avanzar de paso y envío explícito únicamente en el paso final.
  4. **Eliminación de roles con reasignación en 1 clic + presets (`Recepción` / `Solo Lectura`):** Actualizados `iam/domain.ts`, `iam/schema.ts`, `iam/repository.ts`, `iam/actions.ts`, `RoleManagerModal.tsx` y `TeamClientView.tsx` con selector de rol destino al eliminar un rol con miembros, protección `is_system_owner`, bloqueo anti-escalada a Owner por no-Owners y auditoría en `audit_logs`.
  5. **Modo dual en `/change-password` (obligatorio + voluntario):** Agregado `verifyCurrentPasswordAndChange` en `src/shared/auth/provider.ts` usando cliente efímero (`persistSession: false, autoRefreshToken: false`) para validar contraseña actual sin corromper la sesión activa ante error; actualizado `change-password/page.tsx`, `ChangePasswordForm.tsx` y agregado enlace `"Cambiar contraseña"` en el menú de perfil de `AppShell.tsx`.
- **Tanda 2 — Rediseño Operativo `/contacts`, `/billing`, `/maintenance` y `BRIEF.md`:**
  - Creado helper compartido `src/shared/lib/search.ts` (`normalizeSearchText` sin tildes ni mayúsculas).
  - Actualizado `BRIEF.md` con las 3 precisiones aprobadas (`/contacts` sin filtro Operación, `/chat` 2 columnas FIFO + Urgencia IA, `/leases` limpio con modal de detalle).
  - **`/contacts`:** Eliminado filtro *Operación* (desktop/móvil), añadidos colores semánticos AA por rol (`CONTACT_ROLE_BADGE_CLASSES`), búsqueda normalizada por dirección de propiedades propias o alquiladas y botón **`Chat en Gest`** en `ContactDetailModal.tsx` (`/chat?conversationId=...` o `/chat?contactId=...&startChat=1`).
  - **`/billing`:** Agregado botón **`Gestionar facturación con Gest AI`** junto a `"Nuevo movimiento"` manteniendo intactos la contabilidad de Horizonte 0 y KPIs multi-moneda.
  - **`/maintenance` + `/team?dm=`:** Rediseñada pantalla en 2 pestañas (*Solicitudes ingresadas* vs *Solicitudes resueltas* con feedback completo de reseñas), búsqueda normalizada por dirección, botón Gest AI y nuevo `WorkOrderDetailModal.tsx` con asignación de técnico, contacto WhatsApp/teléfono, acceso directo al chat interno (`/team?dm=<userId>`) y control de presupuesto/caja.
- **Tanda 3 — Rediseño `/chat` (FIFO + Urgencia IA), `/leases` y `/calendar` (Google Calendar):**
  - **`/chat` + `/properties?propertyId=`:** Rediseñado Inbox en 2 columnas Gest v2 con cola **FIFO estricta** (`sortConversationsFifo` + 3 tests en `chat/domain.test.ts`: conversaciones abiertas esperando respuesta más antiguas primero, respondidas más recientes debajo), clasificación y filtros de urgencia IA (`Urgente`, `Alta`, `Normal`) integrados en ingesta (`ingestion.ts`), auto-respuesta (`inbound-responder.ts`) y acción manual (`updateConversationUrgencyAction`), filtro `Portal`, píldora de propiedad clickeable abriendo `PropertyDetailModal` en `/properties?propertyId=...`, y soporte `?startChat=1`.
  - **`/leases`:** Creado `LeaseDetailModal.tsx` (4 pestañas: *Resumen*, *Cobros y PDF*, *Ajustes ICL/IPC*, *Encuestas*) y simplificado `LeasesClientView.tsx` con métricas claras por moneda, 3 pestañas, búsqueda normalizada, CTA Gest AI y soporte `?contractId=` / `?propertyId=`, preservando 100% la contabilidad sin doble conteo ni acumulación de mantenimiento de Horizonte 0.
  - **`/calendar`:** Rediseñado estilo Google Calendar (`CalendarClientView.tsx`, `CalendarEventDetailModal.tsx`, `CalendarEventModal.tsx`, `calendar/domain.ts`, `calendar/domain.test.ts` con 5 tests, `calendar/repository.ts`, `calendar/actions.ts`):
    - Vistas **Mes** (full-width limpia sin sidebar recargada) y **Semana** (grilla horaria 08:00–20:00 con clic en franja para agendar prellenando fecha/hora y carga de rango servidor `getCalendarRangeEventsAction` para semanas que cruzan 2 meses o años).
    - Móvil (`375px–430px`): selector horizontal de 7 días + agenda vertical sin overflow horizontal y margen `pb-24` sobre la barra PWA.
    - Acciones estrictamente contextuales por tipo (`Visita`/`Reunión`: enviar recordatorio, confirmar reunión, suspender reunión, reprogramar; `Vencimiento`: ver contrato/alquiler, marcar gestionado; `Mantenimiento`: ver orden de trabajo, marcar resuelto; `Otro`: completar, suspender) eliminando `"Confirmar lead"`.
    - `sendCalendarEventReminderAction`: integración real con `dispatchOutboundWhatsAppReminder` y regla estricta de no escribir `reminder_24h_sent_at` si WhatsApp no está configurado o falla el envío (Toast informativo honesto).
- **Seeding QA (`scripts/seed-qa.ts`):**
  - Split de roles QA: `recepcion.qa@gest.test` ahora usa rol realista **Recepción** (`must_change_password = false`) y se sumó el 10° usuario `lectura.qa@gest.test` (**Solo Lectura** con `must_change_password = true`), más canales `portal`, urgencias IA variadas (`urgent`/`high`/`normal`) y 11 hilos FIFO esperando respuesta. Ejecutado limpiamente con `npm run qa:seed` (47,6 s, 10 usuarios `@gest.test`, 22 assets privados en `gestai-assets`).
- **Validación técnica:** `npx vitest run` (**62/62 tests en verde**, 10 suites), `npx tsc --noEmit` (**0 errores**), `npm run lint` (**0 errores, 0 warnings**), `npm run build` (**0 errores**, 24/24 rutas standalone).
