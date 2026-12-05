# Análisis de Producto y Brechas de Mercado — Gest / Gest AI

> **Fecha de auditoría:** 2026-12-05 · **Modalidad:** Auditoría de solo lectura sobre el código real (`src/features/**`, `src/shared/**`, `src/app/api/**`, `supabase/migrations/20261203152000_gestai_v1_schema_rls.sql`, `BRIEF.md`, `docs/PHASE_CHANGELOG.md`, `docs/UX_AUDIT_DESIGN.md`, `docs/N8N_PROPERTY_INTAKE.md`).
> **Objetivo:** Evaluar con honestidad brutal si **Gest / Gest AI** justifica hoy un ticket SaaS B2B de **\$400–\$500 USD/mes** frente a los líderes de Argentina/LATAM (*Tokko Broker, Xintel, Kiteprop*) y Estados Unidos (*Follow Up Boss, AppFolio, Buildium*), identificar hallazgos reales en el código y trazar una hoja de ruta sin *over-engineering*.

---

## 1. Fotografía Real del Producto Actual (Auditado en Código)

### 1.1 Estado real de las 11 secciones, infraestructura y base de datos

Base de datos real verificada: **25 tablas en PostgreSQL** (`20261203152000_gestai_v1_schema_rls.sql`), **RLS activo en el 100% de las tablas**, bucket privado `gestai-assets` (20 MB) con `storage_path` relativo encapsulado exclusivamente en `src/shared/storage/index.ts`, Auth encapsulada exclusivamente en `src/shared/auth/`, `output: "standalone"` listo para VPS/Coolify y **37/37 tests unitarios en verde** (`contracts/domain.test.ts`, `shared/lib/dates.test.ts`, `properties/intake.test.ts`, `contacts/intake.test.ts`).

| Módulo / Capa | Ruta / Ubicación | Estado Real en Código | UX v2 | Brechas / Bugs Reales Detectados en Código |
|---|---|---|---|---|
| **1. Dashboard** | `/` · `features/dashboard/` | 3 KPIs reales de alquileres (multimoneda ARS/USD sin FX inventado), `CollectionGauge` 180°, Tareas pendientes (`tasks`) y Cronograma diario (`daily_schedule_items`) con Optimistic UI 0 ms. | **Sí (Etapa A)** | Mutaciones de tareas/cronograma solo validan `dashboard:read`; `due_at` queda siempre `null`; enlaces a entidades sin deep-link (`?id=`); no muestra métricas comerciales ni alertas de mora. |
| **2. Mis propiedades** | `/properties` · `features/properties/` | CRUD + soft delete, categorías automáticas, asistente de 3 pasos con parser LATAM/US (`900.000` -> `900000`), carga múltiple de fotos al crear con compresión `<canvas>` + Signed Upload URL (15 MB), `PropertyDetailModal` (3 pestañas), `PropertyLightbox`, ficha WhatsApp texto plano, endpoint `POST /api/integrations/n8n/properties`. | **Sí (Etapa B.1)** | Sin ficha pública web/PDF descargable; sin matching contra leads; sin reporte al propietario; sin CSV; `floorplan` y `stateProvince` no expuestos en UI; sin `?propertyId=`. |
| **3. Contactos** | `/contacts` · `features/contacts/` | Layout amplio de 2 zonas sin panel lateral de mensajes, contadores en vivo (Operación + Rol múltiple), asistente guiado de 3 pasos + `intake.ts`, `ContactDetailModal` (Ficha + Historial integrado, pagos, propiedades/contratos vinculados, copia 1 clic). | **Sí (Etapa B.2)** | **Bug:** `DEAL_STAGE_LABELS` en `ContactDetailModal.tsx` usa claves viejas (`visit_scheduled`, `closed_won`) en lugar del enum real (`visit_pending`, `reserved`, `closed`). **Bug:** presupuesto usa `<input type="number">` (rompe `900.000`). Sin deduplicación real pese al subtítulo `"sin duplicados"`; sin CSV. |
| **4. Mi equipo & Auth** | `/team`, `/login`, `/register`, `/change-password` · `features/iam/` | Login, onboarding transaccional, cambio obligatorio de clave, RBAC dinámico de 20 permisos, alta con contraseña temporal CSPRNG, tareas/historial/calificaciones 1–10, chat interno (`General` + `Directo`). | Pendiente (Etapa B.3) | **Bug crítico:** Chat interno bloqueado a roles sin `team:manage` (contradice `BRIEF.md:27`). **Bug techo:** `team_messages` trae `ascending: true, limit(80)` (al mensaje 81 desaparecen los nuevos). Sin realtime/polling; sin recuperación de clave ni edición de teléfono/nombre; sin plantillas de roles; encuesta post-visita 1–10 solo manual. |
| **5. Mi embudo** | `/pipeline` · `features/deals/` | Kanban de 5 columnas, regla híbrida de asignación (`by_property_then_manual`), filtro de fechas, cola `Sin asignar`, drag & drop desktop, totales ARS/USD, acceso a Chat y Calendario. | Pendiente (Etapa B.4) | Arranca en filtro `Día` (tablero parece vacío); mover a `Cerrado` fuerza `won` sin motivo de pérdida; sin DnD táctil móvil; `Analizar con Gest AI` no persiste `ai_summary`; presupuesto usa `<input type="number">`; cerrar/reservar no sincroniza propiedad ni crea contrato/comisión. |
| **6. Chat (Inbox)** | `/chat` · `features/chat/` + `shared/messaging/` | Inbox 3 columnas, filtros canal/`Sin asignar`, `Human Takeover`, `channel_connections`, adaptador Zernio (HMAC-SHA256) + webhook genérico, `Agendar visita` inline, auto-respuesta IA controlada. | Pendiente (Etapa B.5) | **Bug techo:** `messages` trae `ascending: true, limit(1000)` global (luego desaparecen mensajes nuevos). **Solo texto:** webhook Zernio rechaza fotos/audios/PDFs y recibos de lectura con HTTP `400`. Sin realtime/polling; `unread_count` no se limpia al leer; `?contactId=` no abre modal de nuevo chat; sin adjuntos ni plantillas HSM; errores de modal quedan ocultos detrás del backdrop. |
| **7. Calendario** | `/calendar` · `features/calendar/` + `/api/cron/reminders-24h` | Grilla mensual, detección real de conflictos horarios en servidor, avance automático de deal a `Visita pendiente`, sync con Cronograma diario y cron 24h por WhatsApp. | Pendiente (Etapa B.6) | **Bug techo:** `calendar_events` trae `ascending: true, limit(500)` sin rango de fechas. Recordatorio 24h es unidireccional (nada lee la confirmación del lead para marcar `lead_confirmed_at`). Editar/cancelar no actualiza `daily_schedule_items`. Sin vista Semana/Día, sin filtro por agente, sin constancia/feedback de visita ni Google Calendar. |
| **8. Alquileres** | `/leases` · `features/contracts/` + `/api/cron/tenant-surveys` | Alta de contratos, KPIs reales, ajuste manual ICL/IPC en centavos exactos (`domain.test.ts`), cobro mensual idempotente, liquidación PDF `pdf-lib` (1 contrato × 1 mes) + envío WhatsApp, cron encuestas trimestrales. | Pendiente (Etapa B.7) | **Bug contable crítico:** doble conteo de comisión en balance neto (`+2× comisión`). **Bug liquidación:** suma todo mantenimiento histórico de por vida sin marcarlo liquidado ni filtrar moneda. Sin editar/renovar/rescindir/eliminar contrato; sin **punitorios**, sin **servicios/expensas**, sin pagos parciales ni recibo PDF al inquilino; encuestas no se completan desde WhatsApp; monto con `replace(",", ".")` rompe `650.000`. |
| **9. Facturación** | `/billing` · `features/billing/` | Libro multimoneda ARS/USD, KPIs separados por moneda, alta manual, marcar pagado/anular con `ConfirmDialog`, subida de comprobantes a Storage privado. | Pendiente (Etapa B.8) | KPIs calculados en cliente sobre `.limit(300)` (totales erróneos al crecer); N+1 de hasta 600 firmas de Storage por carga; no permite vincular `contract_id` desde UI (desconectado de `/leases` y Dashboard); sin vencimientos automáticos, sin cuenta corriente, sin exportar CSV/Excel ni editar asientos. |
| **10. Mantenimiento** | `/maintenance` · `features/maintenance/` | Órdenes de trabajo (`work_orders`) con 7 rubros, 4 prioridades, imputación `owner/tenant/agency`, sync automático a `financial_entries` al completar y calificación 1–10 sincronizada con `/team`. | Pendiente (Etapa B.9) | Solo asigna usuarios CRM (`organization_members`), **no proveedores externos** (`contacts` rol `provider`); `evidence_storage_paths` (fotos) y `calendar_events.work_order_id` existen en SQL pero 0% cableados; `priority` y `scheduledFor` nunca se muestran en tarjetas; sin editar/reasignar/cancelar orden; cargo a `tenant` se registra mal como egreso de agencia. |
| **11. Gest AI & Auditoría** | `/ai` · `features/ai-copilot/` + `shared/ai/` | Capa LLM agnóstica (`Gemini`/`OpenAI` vía Vercel AI SDK), 6 tools reales bajo RLS, aprobación humana obligatoria (`ai_action_proposals`), fallback local sin API key, auto-respuesta Zernio con horarios y rate-limit. | Pendiente (Etapa B.10) | **Fuga RBAC crítica:** `queryCrmData` corre bajo RLS de tenant sin chequear permisos de módulo (un vendedor con `ai:use` puede consultar Facturación y Alquileres). Copilot drawer sin memoria multi-turno ni streaming; `inbound-responder` no lee historial del hilo ni busca catálogo; `proposeCrmRecord` no usa `intake.ts`; sin pantalla de Configuración para `business_hours` / `ai_auto_reply_enabled`. |
| **Infraestructura, APIs y PWA** | `src/app/api/**`, `src/shared/**`, `public/sw.js` | 6 endpoints (`/api/health`, `/api/webhooks/zernio`, `/api/webhooks/generic`, `/api/integrations/n8n/properties`, `/api/cron/reminders-24h`, `/api/cron/tenant-surveys`), PWA instalable con íconos PNG y emisor Web Push (`web-push`). | N/A | Web Push solo disparado en 2 eventos (y broadcast a toda la org en propuestas IA); `NEXT_PUBLIC_VAPID_PUBLIC_KEY` se inyecta en build time (trampa Docker/Coolify); `n8n/properties` valida SSRF solo por string de hostname (vulnerable a DNS rebinding/redirects); sin multi-org switcher ni pantalla de Configuración de Organización. |

### 1.2 Credenciales externas aún requeridas para operar integraciones en vivo
El CRM opera 100% con datos reales en PostgreSQL/Storage sin mock data, pero las automatizaciones hacia terceros requieren cargar estas variables de entorno en `.env.local` / VPS (y sus registros `channel_connections` en `/chat`):
1. **Mensajería Zernio (WhatsApp / IG / Messenger):** `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET`, `ZERNIO_API_BASE_URL` *(+ validar el payload exacto de Zernio en vivo, ya que hoy el código asume campos planos)*.
2. **Webhook Genérico (Portales / Telegram / SMS):** `GENERIC_WEBHOOK_SECRET`.
3. **Integración n8n WhatsApp Propiedades:** `N8N_WEBHOOK_SECRET`.
4. **Copiloto LLM (Gest AI):** `LLM_API_KEY`, `LLM_PROVIDER` (`gemini`|`openai`), `LLM_MODEL`, `AI_AUTO_REPLY_MAX_PER_HOUR`.
5. **Crons programados en VPS/Coolify:** `CRON_SECRET` apuntando a `/api/cron/reminders-24h` y `/api/cron/tenant-surveys`.
6. **Web Push PWA en HTTPS:** `NEXT_PUBLIC_VAPID_PUBLIC_KEY` *(debe existir en tiempo de build Docker)*, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT`.

---

## 2. Matriz Comparativa: Mercado Real vs. Gest (12 Dimensiones)

Referencias de mercado evaluadas: **Tokko Broker, Xintel, Kiteprop** (Argentina/LATAM) y **Follow Up Boss, AppFolio, Buildium** (EE. UU.).

Leyenda: `✅ Ventaja competitiva` · `🟢 Cubierto` · `🟡 Parcial (falta última milla)` · `🔴 Faltante crítico` · `⚪ Opcional / Post-MVP`

| # | Dimensión de Negocio Real | Estado en Gest | Evidencia en Código vs. Líderes de Mercado |
|---|---|---|---|
| **1** | **Baja fricción para asesores no técnicos** | **✅ Ventaja competitiva** *(en Propiedades/Contactos)* / **🟡 Parcial** *(en el resto)* | Los asistentes guiados de 3 pasos en `/properties` y `/contacts`, el parser inteligente de precios (`900.000`), la compresión automática de fotos de celular y el endpoint `n8n/properties` superan ampliamente la UX arcaica de Tokko/Xintel. Falta completar Etapa B en las otras 8 pantallas y agregar plantillas de roles en `/team`. |
| **2** | **Captura y centralización omnicanal / propiedad de los leads** | **🟡 Parcial (falta última milla)** | Tiene Inbox 3 columnas, `channel_connections`, `Human Takeover` y regla híbrida (`by_property_then_manual`), algo que Tokko/Xintel cobran aparte o no resuelven bien. **Bloqueantes:** no acepta fotos/audios/PDFs entrantes (`400` en webhook Zernio), no tiene realtime/polling, tiene techo de 1.000 mensajes globales y los webhooks entrantes no crean automáticamente el `deal` en `/pipeline`. |
| **3** | **Velocidad de respuesta 24/7 y calificación IA** | **🟡 Parcial (falta última milla)** | `inbound-responder.ts` respeta horarios comerciales, timezone y rate-limit por conversación, y Gest AI tiene 6 tools bajo RLS con aprobación humana (`ai_action_proposals`) — un diferencial fuerte frente a CRMs legacy. **Falta:** el auto-responder responde solo con el último mensaje sin historial ni búsqueda de propiedades, el Copilot drawer es de 1 solo turno sin memoria, y falta UI para configurar `business_hours` y `ai_auto_reply_enabled`. |
| **4** | **Multidifusión a portales y ficha pública compartible** | **🔴 Faltante crítico** | **Cero** conectores/feeds XML hacia Zonaprop, Argenprop, Mercado Libre, Zillow o MLS (Tokko/Xintel/Kiteprop basan su retención en publicar una vez y replicar en 10 portales). Tampoco existe una **ficha web pública compartible** (`/p/[token]`) ni brochure PDF descargable con fotos (hoy solo copia texto plano para WhatsApp). |
| **5** | **Administración de alquileres — del 1 al 10** | **🟡 Parcial (falta última milla)** | Muy buena base frente a Follow Up Boss/Tokko (que casi no administran alquileres): ajustes manuales ICL/IPC en centavos exactos, cobro idempotente y liquidación PDF `pdf-lib` por WhatsApp. **Faltantes críticos de operación diaria:** **punitorios por mora**, **control de servicios/impuestos/expensas por unidad**, **conciliación/OCR de comprobantes enviados por WhatsApp**, edición/renovación/rescisión de contrato, pagos parciales, recibo PDF al inquilino, estado consolidado multi-propiedad y corregir los 2 bugs contables detectados. |
| **6** | **Matching automático Propiedad ↔ Lead / Demanda** | **🔴 Faltante crítico** | **0% implementado**, pese a que la DB ya almacena `properties` (operación, barrio, precio, moneda, ambientes) y `contacts` (`budget_min`, `budget_max`, `currency`, `category_tag`, `contact_roles`). Tokko, Kiteprop y Follow Up Boss destacan en cruzar inventario nuevo con demanda activa y reactivar base fría. |
| **7** | **Transparencia y Reporte al Propietario** | **🔴 Faltante crítico** | **0% implementado.** En captación en exclusiva, el dolor #1 del broker es justificar su comisión al dueño. Gest ya guarda `conversations`, `deals`, `calendar_events` y `audit_logs` vinculados a cada `property_id`, pero aún no genera un **Reporte al Propietario** en 1 clic (PDF o resumen WhatsApp) con consultas recibidas, visitas realizadas y feedback. |
| **8** | **Visitas y protección de comisión** | **🟡 Parcial (falta última milla)** | Tiene detección de choques horarios en servidor, avance automático de deal a `Visita pendiente` y cron de recordatorio 24h. **Falta:** cerrar el bucle de confirmación del lead desde WhatsApp (`lead_confirmed_at` nunca se llena automáticamente), constancia/ficha de visita firmable para proteger comisión, captura de feedback post-visita, vistas Semana/Día y sync con Google Calendar / `.ics`. |
| **9** | **Documentación y contratos** | **🔴 Faltante crítico** | `contracts.document_storage_path` existe en PostgreSQL pero no tiene UI para subir o ver el contrato escaneado. **Cero** plantillas de reserva, autorización de venta o contrato de alquiler, y **cero** firma electrónica (estándar en AppFolio/Buildium/Dotloop y cada vez más pedido en LATAM). |
| **10** | **Mantenimiento y proveedores** | **🟡 Parcial (falta última milla)** | Tiene órdenes de trabajo con rubros, prioridades, imputación (`owner`/`tenant`/`agency`), sync a `financial_entries` y calificación 1–10 en `/team`. **Falta:** permitir asignar **proveedores externos** (`contacts` con rol `provider`, no solo usuarios CRM con login), subir fotos de evidencia (`evidence_storage_paths` sin UI), flujo de presupuesto/aprobación del propietario, agendar en calendario (`work_order_id`) y encuesta real por WhatsApp. |
| **11** | **Control gerencial, equipo y seguridad** | **🟢 Cubierto** *(con ajustes puntuales)* | Arquitectura multi-tenant RLS sólida, RBAC dinámico de 20 permisos, auditoría append-only, multimoneda ARS/USD honesta y `output: "standalone"` listo para VPS propio. **Última milla:** cerrar fuga RBAC en `queryCrmData`, desbloquear Team Chat para no-managers, agregar plantillas de roles en lenguaje humano, recuperación de contraseña ("Olvidé mi clave") y pantalla de Configuración de Organización. |
| **12** | **Integrabilidad y automatización externa** | **🟡 Parcial (falta última milla)** | **Ventaja real** con `POST /api/integrations/n8n/properties`, `POST /api/webhooks/generic` y capas `intake.ts` listas para automatizar desde n8n/WhatsApp. **Faltante crítico de onboarding:** **cero importación/exportación CSV/Excel** de propiedades y contactos para migrar clientes desde Tokko, Xintel o planillas sin carga manual. |

---

## 3. Diagnóstico Diferenciado por Mercado

### 3.1 Argentina / LATAM (`AR`, `ARS` / `USD`, `m²`)

**Qué dolores resuelve muy bien Gest hoy:**
- **Realidad bimonetaria nativa (`ARS` y `USD`):** Nunca mezcla pesos con dólares ni inventa tipos de cambio ficticios; refleja la operación real argentina (ventas en USD, alquileres en ARS o USD).
- **WhatsApp como centro operativo:** Alta de propiedades desde WhatsApp vía n8n, copia de ficha comercial en 1 clic, parser de precios locales (`900.000`, `175.500`, `850 mil`), recordatorios 24h y liquidación por WhatsApp.
- **Unificación de ventas + administración de alquileres:** En Argentina casi todas las inmobiliarias medianas (5–25 personas) mezclan alquileres y ventas y terminan pagando Tokko + Excel + WhatsApp Web personal. Gest resuelve todo bajo una sola base.
- **Ajustes ICL/IPC y liquidación PDF sin fricción:** Ingresar el % oficial y emitir un PDF prolijo para el dueño ya elimina horas de planillas mensuales.

**Bloqueantes reales que te frenan cerrar una inmobiliaria argentina hoy:**
1. **Multidifusión a portales locales (Zonaprop, Argenprop, Mercado Libre):** El broker argentino no tolera cargar una propiedad en dos sistemas. *Mitigación temprana:* ficha web pública compartible + feed XML estándar o puente n8n antes de construir conectores oficiales costosos.
2. **Migración inicial de cartera (Importador CSV/Excel):** Ninguna inmobiliaria con 80–300 propiedades y 1.000 contactos va a migrar a mano desde Tokko/Xintel/Sheets.
3. **Última milla de Alquileres (el verdadero "sticky" mensual):** Sin **punitorios por mora**, **control de expensas/ABL/servicios** y **conciliación de comprobantes que el inquilino manda por WhatsApp**, la administrativa vuelve al Excel el día 5 del mes. Y antes de cualquier demo financiera hay que corregir el bug de doble conteo de comisión y mantenimiento acumulado.
4. **Inbox multimedia real:** En Argentina el 70% de las interacciones de WhatsApp incluyen fotos (comprobantes, roturas, propiedades) o notas de voz; hoy Zernio rechaza con `400` cualquier mensaje sin texto.

### 3.2 Estados Unidos (`US`, `USD`, `sqft`)

**Qué tiene Gest a favor hoy:**
- Soporte nativo `US` / `USD` / `sqft` (con conversión automática `sqft ↔ m²`), zona horaria con DST (`America/New_York` verificada en tests), RBAC multi-rol y arquitectura IA-first.

**Qué requiere un broker / property manager estadounidense que hoy falta (brecha mucho mayor que en AR):**
1. **Pagos online integrados (ACH / Stripe) y Owner Statements consolidados:** En EE. UU. (AppFolio, Buildium) el estándar mínimo es cobrar renta por ACH/tarjeta con débito recurrente, conciliación bancaria y emitir un *Owner Statement* mensual consolidado de todas las unidades del inversor + reportes fiscales **1099-NEC** al cierre del año.
2. **Ecosistema MLS / RESO / IDX y Zillow Rental Manager:** Sin integración MLS (o mínimo importación RESO/CSV + syndication a Zillow/Apartments.com), un agente de ventas estadounidense no abandona Follow Up Boss + su MLS local.
3. **Idioma y localización real:** Aunque `BRIEF.md` prevé inglés futuro, **el 100% de la UI, validaciones, PDFs e `inbound-responder.ts` están hardcoded en español**. Un equipo en EE. UU. (salvo boutiques hispanas en Miami/Texas) necesita i18n completo.
4. **SMS / A2P 10DLC + Vendors externos + Firma electrónica:** En EE. UU. el canal dominante no es WhatsApp sino **SMS + Email** (con registro legal TCPA/A2P 10DLC), las órdenes de mantenimiento se despachan a contratistas externos (no empleados internos) y los contratos/anexos requieren firma digital integrada (DocuSign / HelloSign).

> **Conclusión estratégica de mercado:** Gest está **mucho más cerca de cerrar sus primeros 6 clientes pagos en Argentina/LATAM (y brokers hispanos en Miami que operan por WhatsApp)** que en el mercado masivo angloparlante de EE. UU. Intentar cubrir ACH + MLS + 1099 antes de facturar con los primeros 6 clientes sería *over-engineering* fatal.

---

## 4. Auditoría de Ticket (\$400–\$500 USD/mes)

### 4.1 Por qué un broker SÍ pagaría \$400–\$500 USD/mes (Argumentos reales hoy)
Un CRM tradicional argentino (Tokko/Xintel/Kiteprop) cuesta \$50–\$150 USD/mes, **pero es una base de datos pasiva**: no atiende leads 24/7, no consolida WhatsApp con control humano, no reemplaza las horas de administración de alquileres ni el seguimiento gerencial del dueño.

Gest puede defender un ticket de **\$400–\$500 USD/mes** **si se posiciona como "Equipo Operativo + IA llave en mano" (no como un CRM barato)** apoyado en 4 argumentos que **ya existen en código**:
1. **Tarifa plana por inmobiliaria (multi-rol sin cobrar por asiento):** Con 8–15 personas, pagar herramientas separadas (CRM + Inbox WhatsApp + bot IA + gestión de alquileres) fácilmente supera los \$450/mes.
2. **Cero fuga de leads y cero fricción móvil:** Alta de propiedades directo desde WhatsApp (n8n) + Inbox centralizado + regla de asignación + `Human Takeover` (la cartera es de la inmobiliaria, no del teléfono personal del asesor).
3. **Copiloto Gest AI con control humano obligatorio (`ai_action_proposals`):** Ningún competidor local ofrece un agente que consulta PostgreSQL real, detecta choques de agenda y propone acciones aprobables con auditoría completa.
4. **Administración de alquileres + mantenimiento + caja conectados:** Cobros, ICL/IPC, liquidaciones PDF y calificación de técnicos 1–10 en el mismo sistema que las ventas.

### 4.2 Por qué un broker diría que NO hoy — Las 5 objeciones incómodas en una demo real

| # | Pregunta incómoda del Broker en la Demo | Respuesta honesta según el código HOY | Impacto en el cierre |
|---|---|---|---|
| **1** | *"¿Si cargo una propiedad acá se publica sola en Zonaprop, Argenprop y Mercado Libre?"* | **No.** Hoy no hay multidifusión ni feed XML; tampoco hay una ficha web pública compartible con link, solo texto plano copiable para WhatsApp. | **Alto** (en inmobiliarias de venta). Mitigable en v1 con ficha pública + publicación desde WhatsApp + puente n8n/XML en Horizonte 2. |
| **2** | *"Tengo 180 propiedades y 1.500 clientes en Tokko y Excel, ¿cómo los paso sin perder dos semanas?"* | **Hoy no hay importador CSV/Excel.** Habría que migrarlos por script técnico o a mano. | **Crítico (bloqueante de onboarding).** Se resuelve en pocos días reutilizando `intake.ts`. |
| **3** | *"Cuando el inquilino me manda la captura de transferencia por WhatsApp 6 días tarde, ¿me calcula el punitorio y me descuenta las expensas/reparaciones del mes?"* | **No todavía.** El webhook hoy rechaza imágenes sin texto (`400`), no existen punitorios ni control de expensas/servicios por unidad, y la liquidación hoy suma reparaciones históricas sin marcarlas liquidadas (además del bug de doble comisión en `/billing`). | **Crítico** (en inmobiliarias con cartera de alquileres). Debe cerrarse en Horizonte 0 + 1. |
| **4** | *"El propietario de un depto en venta me llama enojado cada viernes preguntando qué hicimos: ¿puedo mandarle un reporte en 1 clic?"* | **No existe reporte al propietario.** Los datos (consultas, visitas, oportunidades) ya están en la DB, pero no hay botón que arme ese informe. | **Alto** (gran cierre de venta para \$500/mes y de bajísimo esfuerzo técnico). |
| **5** | *"Probemos ahora: te mando una foto por WhatsApp y decile a un vendedor mío que me escriba por el chat interno."* | **Hoy fallaría en vivo:** la foto sin texto devuelve `400`, el chat no actualiza en tiempo real (requiere F5), y el vendedor sin permiso `team:manage` no puede entrar al chat interno. | **Crítico en demo en vivo.** Todo esto se corrige rápido en Horizonte 0 antes de vender. |

---

## 5. Hoja de Ruta Recomendada (Sin Over-Engineering)

### Horizonte 0 — Estabilización y Bugs Críticos (Obligatorio ANTES de la primera demo paga)

| Ítem | Migración SQL | Dónde se resuelve | Qué corrige exactamente |
|---|---|---|---|
| **0.1 Corregir doble conteo de comisión y mantenimiento acumulado** | **No** *(o 1 columna opcional `settled_in_entry_id` en `work_orders`)* | Core Next.js (`contracts/repository.ts`, `billing/domain.ts`) | Evitar que `netBalance` duplique comisiones y filtrar mantenimiento liquidable solo al período no liquidado + misma moneda. |
| **0.2 Cerrar fuga RBAC en Gest AI (`queryCrmData`)** | **No** | Core Next.js (`shared/ai/tools.ts`, `ai-copilot/actions.ts`) | Validar `hasPermission(ctx, ...)` antes de consultar `financial_entries`, `contracts`, `deals`, `contacts`, `properties` o `team`. |
| **0.3 Eliminar los 3 techos `LIMIT` ascendentes + Realtime/Polling en Chats** | **No** | Core Next.js (`chat/`, `calendar/`, `iam/`) | Ordenar descendente / filtrar por rango mensual en `/calendar` y por hilo en `/chat`; sumar polling liviano o Supabase Realtime y limpiar `unread_count` al abrir hilo. |
| **0.4 Desbloquear Team Chat para no-managers** | **No** | Core Next.js (`shared/auth/permissions.ts`, `iam/`) | Permitir uso de `TeamChatPanel` a cualquier miembro activo (o permiso `team:chat`), reservando `team:manage` a CRUD de roles/usuarios. |
| **0.5 Soportar imágenes/PDFs/audios entrantes en Webhooks Zernio** | **No** *(la columna `messages.media_storage_path` ya existe)* | Core Next.js (`webhooks/zernio/route.ts`, `shared/messaging/ingestion.ts`) | Dejar de responder `400` a mensajes multimedia de WhatsApp y descargar adjuntos al Storage privado + ignorar limpiamente status callbacks (`delivered`/`read`). |
| **0.6 Endurecer SSRF en `n8n/properties` + bugs menores ya detectados** | **No** | Core Next.js (`n8n/properties/route.ts`, `ContactDetailModal.tsx`, `ContactFormModal.tsx`, `PwaPushController.tsx`) | Bloquear `redirect: "error"` + DNS privado en descargas de `n8n/properties`; corregir `DEAL_STAGE_LABELS` y parser de presupuesto en Contactos; pasar `VAPID_PUBLIC_KEY` desde Server Component para Docker runtime. |

---

### Horizonte 1 — Alto Impacto / Bajo Esfuerzo (Para cerrar los primeros 6 clientes a \$400–\$500/mes)

| Ítem | Migración SQL | Dónde se resuelve | Valor comercial |
|---|---|---|---|
| **1.1 Ficha pública compartible de propiedad (`/p/[token]`) + Flyer PDF** | **Sí (mínima)** *(1 columna `public_share_token` + `is_public_shared` en `properties` o ruta pública firmada con `service_role` solo lectura)* | Core Next.js (`src/app/p/[token]/page.tsx` + `pdf-lib`) | Reemplaza texto plano por un link elegante con galería, specs y botón de WhatsApp directo al agente asignado. |
| **1.2 Reporte al Propietario en 1 clic (PDF + WhatsApp)** | **No** | Core Next.js (`properties/` usando datos existentes de `deals`, `calendar_events`, `conversations`, `audit_logs` + `pdf-lib`) | Diferenciador brutal para captar exclusivas: en 1 clic el broker manda cuántas consultas, visitas y ofertas tuvo la propiedad. |
| **1.3 Matching automático Propiedad ↔ Demanda (Contactos/Leads)** | **No** | Core Next.js (consulta pura cruzando `properties` con `contacts.budget_min/max`, `currency`, `category_tag` y `contact_roles`) | Al cargar una propiedad (por web o WhatsApp), Gest sugiere los 5–10 clientes calificados y permite enviarles la ficha en 1 clic. |
| **1.4 Importador / Exportador CSV de Propiedades y Contactos** | **No** | Core Next.js (reutilizando `properties/intake.ts` y `contacts/intake.ts` con vista previa y detección de duplicados por teléfono/código) | Elimina la barrera #1 de migración desde Tokko, Xintel y Excel. |
| **1.5 Alquileres completos: Punitorios básicos, ciclo de vida del contrato y adjunto PDF** | **Sí (mínima)** *(ej. `late_fee_daily_pct`, `grace_days` en `contracts`; opcional `contract_expenses` o sub-ítems JSONB en liquidación para expensas/servicios)* | Core Next.js (`contracts/`, `billing/`) | Permite editar/renovar/rescindir contratos, subir el contrato firmado a `document_storage_path`, calcular punitorios por días de atraso, cargar comprobante al cobrar y emitir recibo PDF al inquilino. |
| **1.6 Pantalla mínima de Configuración de Inmobiliaria** | **No** *(las columnas ya existen en `organizations`)* | Core Next.js (drawer/modal o tab en `/ai` / `/team`) | Permite al broker configurar `business_hours`, `ai_auto_reply_enabled`, `timezone` y `lead_assignment_mode` sin tocar la DB. |

---

### Horizonte 2 — Diferenciadores High-Ticket (\$500 USD/mes vía n8n + IA)

| Ítem | Migración SQL | Dónde se resuelve | Valor comercial |
|---|---|---|---|
| **2.1 Suite completa Bot WhatsApp en n8n (Propiedades + Contactos + Mantenimiento)** | **No** | **n8n + Endpoints dedicados** (`POST /api/integrations/n8n/contacts`, `/work-orders`, reutilizando `contacts/intake.ts`) | El broker y sus agentes operan el 80% del CRM mandando audios/mensajes por WhatsApp sin abrir la laptop. |
| **2.2 Lectura IA (OCR) de comprobantes de transferencia y expensas por WhatsApp** | **No** *(entra como `ai_action_proposals` aprobable + `receipt_storage_path`)* | **n8n (nodo Vision/LLM) + Endpoint dedicado** (`POST /api/integrations/n8n/payment-receipts`) | El inquilino manda la foto de la transferencia -> n8n lee monto, fecha y CBU/alias -> crea propuesta aprobable en Gest -> la administrativa aprueba en 1 clic. Justifica por sí solo \$500/mes. |
| **2.3 Cierre bidireccional de WhatsApp (Confirmación 24h + Encuestas 1–10)** | **No** *(las columnas `lead_confirmed_at`, `tenant_surveys`, `service_reviews` ya existen)* | **n8n + Endpoint / Webhook Zernio** | Cuando el lead responde *"Sí, confirmo"* o el inquilino responde *"9"*, Gest actualiza el calendario/encuesta/calificación del técnico automáticamente. |
| **2.4 Reactivación automática de leads fríos y alertas de match** | **No** | **n8n (cron + LLM) + Endpoint de lectura** (`GET /api/integrations/n8n/stale-leads`) | Detecta leads sin respuesta hace >7 días o coincidencias con nuevas propiedades y dispara seguimiento asistido (o propuesta en Gest AI). |
| **2.5 Memoria multi-turno + streaming en Gest AI + historial real en Auto-Responder** | **No** *(opcional tabla de sesión si se desea persistencia, o historial enviado en request)* | Core Next.js (`shared/ai/`, `ai-copilot/`) | Convierte a Gest AI de un comando de 1 turno en un asistente conversacional real que recuerda la charla y consulta catálogo en WhatsApp. |
| **2.6 Proveedores externos en Mantenimiento + fotos de evidencia** | **Sí (mínima)** *(agregar `assigned_provider_contact_id UUID REFERENCES contacts(id)` en `work_orders`)* | Core Next.js (`maintenance/`) + opcional despacho WhatsApp vía n8n | Permite asignar plomeros/electricistas externos sin gastar cuentas CRM y adjuntar fotos antes/después en `evidence_storage_paths`. |

---

### Horizonte 3 — Escala / Post-Primeros 6 Clientes (NO construir ahora)

| Ítem | Migración SQL | Dónde viviría | Por qué esperar |
|---|---|---|---|
| **Conectores oficiales bidireccionales / Feeds XML certificados (Zonaprop, Argenprop, MELI, RESO/MLS, Zillow)** | Sí | Híbrido (Feed endpoint + workers) | Requiere contratos comerciales/certificaciones por portal y soporte de esquemas cambiantes; mejor validar tracción y cubrir antes con ficha pública + n8n. |
| **Pagos online integrados (Stripe / ACH / Mercado Pago Checkout) y conciliación bancaria (Plaid)** | Sí | Core + Webhooks pagos | Alta complejidad regulatoria, contable y de comisiones bancarias; en AR predomina transferencia directa (mejor resuelta por OCR WhatsApp en H2). |
| **Firma electrónica legal nativa y generador legal de contratos por jurisdicción** | Sí | Integración API (DocuSign/SignNow/FAD) | Mejor integrar vía enlace o API cuando exista demanda repetitiva de clientes pagos; en H1 basta subir el PDF firmado a `document_storage_path`. |
| **Facturación fiscal (AFIP/ARCA / IRS 1099), Portal de Inquilino/Propietario con login y localización completa en inglés (`i18n`)** | Sí | Core + micro-integración fiscal | Explícitamente fuera de v1 en `BRIEF.md`; solo se justifica al escalar arriba de 15–20 inmobiliarias o al abrir ventas masivas en EE. UU. |

---

## 6. Impacto sobre el Plan Actual de Pantalla por Pantalla (Etapa B)

Al continuar con el rediseño UX/UI v2 de las 8 pantallas pendientes de **Etapa B**, conviene incorporar estos **1 o 2 ajustes tácticos por pantalla** para cerrar brechas reales de mercado y bugs detectados sin inflar el alcance ni desviarse del plan:

| Pantalla pendiente (Etapa B) | Ajustes tácticos de alto valor a incorporar durante el pulido UX v2 |
|---|---|
| **3. Mi equipo (`/team`)** | 1) **Desbloquear el Chat interno para todos los roles activos** (separando acceso al chat de `team:manage`) y corregir el techo `limit(80)` ascendente + polling liviano. 2) Agregar **4 plantillas de roles en 1 clic** (*Ventas*, *Administración*, *Mantenimiento*, *Solo lectura*) en `RoleManagerModal` + edición de teléfono/nombre del miembro (clave para identificar agentes desde WhatsApp/n8n) + botón *"Restablecer clave temporal"*. |
| **4. Mi embudo (`/pipeline`)** | 1) Cambiar el filtro por defecto de `"Día"` a **`"Todos los activos"`** (con badge de antigüedad/días sin movimiento) y sumar botones rápidos de cambio de etapa amigables en móvil PWA. 2) Al mover a `Cerrado`, preguntar **Ganado / Perdido** + usar `parseLocalizedMoneyInput` en monto estimado y permitir escribir `Próximo paso` / `Último estado` inline sin abrir un modal de 12 campos. |
| **5. Chat — Inbox (`/chat`)** | 1) Corregir techo `limit(1000)` (cargar últimos N mensajes por hilo seleccionado), agregar **polling automático cada 8–10 s**, limpiar `unread_count` al abrir hilo, arreglar `?contactId=` y soportar visualmente **adjuntos/fotos** + botón *"Compartir ficha de propiedad"* en 1 clic. 2) En móvil (`<lg`), implementar selector limpio `Conversaciones / Chat / Ficha` + Enter para enviar y quitar jerga técnica (`External Account ID`, `chat:write`). |
| **6. Calendario (`/calendar`)** | 1) Filtrar `calendar_events` por rango de mes consultado (eliminando techo `limit(500)`), agregar filtro por **Agente**, vista **Agenda/Semana** complementaria y sincronizar edición/cancelación con `daily_schedule_items`. 2) Al marcar una visita como **Completada**, abrir mini-captura opcional de **resultado/feedback de visita** (que alimentará el futuro Reporte al Propietario) + acceso rápido a botón `.ics` / WhatsApp de confirmación. |
| **7. Alquileres (`/leases`)** | 1) **Corregir los 2 bugs financieros críticos** (doble conteo de comisión y mantenimiento acumulado histórico), usar `parseLocalizedMoneyInput` en montos y habilitar **editar/renovar/rescindir contrato** + subir/ver el contrato PDF en `document_storage_path`. 2) Convertir el cobro mensual en un mini-modal limpio que permita elegir mes, método de pago, **recargo por mora opcional** y adjuntar comprobante directo. |
| **8. Facturación (`/billing`)** | 1) Mover el cálculo de KPIs a agregación real sin truncamiento de 300 filas, eliminar el N+1 de firmado de Storage (firmar bajo demanda al clic o en lote acotado) y agregar selector de **Contrato** en el alta de movimiento. 2) Incorporar botón **Exportar CSV** (0 migración SQL, enorme valor inmediato para el contador de la inmobiliaria) y `parseLocalizedMoneyInput`. |
| **9. Mantenimiento (`/maintenance`)** | 1) Mostrar `priority` y `scheduledFor` en las tarjetas, habilitar **editar/reasignar/cancelar orden**, cablear carga de **fotos de evidencia** (`evidence_storage_paths` ya existe en SQL) y corregir el asiento contable cuando `charged_to = 'tenant'`. 2) Permitir seleccionar un **Proveedor externo** (requiere mínima migración en H2, o como mínimo mostrar sus datos de contacto en la orden) y filtrar contratos según la propiedad elegida. |
| **10. Gest AI (`/ai` + Drawer)** | 1) **Cerrar la fuga RBAC en `queryCrmData`** validando permisos por módulo, conectar `proposeCrmRecord` a los normalizadores `properties/intake.ts` y `contacts/intake.ts`, y enviar historial reciente de la sesión para habilitar conversaciones multi-turno. 2) Sumar una tarjeta limpia de **Configuración de atención IA** (editar `ai_auto_reply_enabled`, `business_hours` y `timezone` que ya existen en `organizations`) y traducir las acciones del feed de auditoría a español humano. |

---

## Veredicto Ejecutivo

- **¿La base arquitectónica soporta un SaaS de \$400–\$500 USD/mes?** **Sí.** Multi-tenant RLS en 25 tablas, Storage desacoplado, RBAC dinámico, 37 tests, standalone Docker/VPS y la nueva capa `intake.ts` + `n8n` son infraestructura de nivel senior.
- **¿Se puede vender hoy mismo a \$400–\$500 USD/mes sin fricción?** **Todavía no hasta cerrar Horizonte 0 + Horizonte 1.** Hoy una demo en vivo chocaría con bugs contables en Alquileres/Facturación, rechazo de fotos en WhatsApp, falta de importador CSV y ausencia de ficha compartible / reporte al propietario.
- **Camino más inteligente para facturar rápido (mercado AR/LATAM y brokers hispanos US):**
  1. Cerrar **Horizonte 0** + terminar **Etapa B** aplicando los ajustes tácticos de la Sección 6.
  2. Construir **Horizonte 1** (Ficha pública, Reporte al Propietario, Matching, CSV, Punitorios/ciclo de vida de alquileres y Configuración de Org).
  3. Desplegar el diferencial **Horizonte 2 vía n8n + WhatsApp** (alta conversacional + OCR de comprobantes + confirmaciones/encuestas bidireccionales), que es lo que convierte a Gest de un CRM de \$80/mes en una **mano derecha operativa de \$400–\$500 USD/mes**.
