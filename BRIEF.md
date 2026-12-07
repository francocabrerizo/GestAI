# BRIEF.md — GestAI (Real Estate Broker CRM & AI Copilot)

> **Documento rector del proyecto.** Ningún agente ni desarrollador puede agregar módulos fuera de alcance, cambiar el stack, modificar el diseño base ni saltear fases sin aprobación explícita del Product Owner.

---

## 1. Brief del Negocio

### Negocio
- **Producto:** GestAI
- **Rubro:** CRM Broker Real Estate Inmobiliario.
- **Qué vende:** Plataforma SaaS B2B High-Ticket ($400–$500 USD/mes) para gestionar propiedades (compra, venta y alquiler), equipo de trabajo y mantenimiento, búsqueda y filtrado de leads, finanzas/alquileres, automatizaciones con IA y organización diaria. Opera como la **mano derecha del broker**.
- **Modelo y tamaño de uso:** Multi-tenant (múltiples empresas inmobiliarias aisladas en una misma instancia). Cada broker crea roles a medida y otorga permisos granulares por pantalla y acción a su equipo.
- **Cómo llegan los clientes hoy:** Programas de referidos y negociación directa con inmobiliarias de Argentina y clientes internacionales.
- **Objetivo inicial de volumen:** 6 empresas activas utilizando GestAI.

### El problema que resuelve el CRM
- **Lo que se pierde hoy:** Leads sin respuesta rápida, seguimientos olvidados, conversaciones y fichas repartidas en teléfonos personales, falta de control sobre pagos/vencimientos de alquileres y nula visibilidad operativa del dueño.
- **Qué hacen hoy en vez de un CRM:** Planillas de Excel/Sheets, cuadernos y WhatsApp personal.

### Usuarios y roles (RBAC Dinámico)
El broker (dueño) puede crear, editar y asignar roles personalizados con permisos granulares por módulo y acción:
- **Broker / Owner (`is_system_owner = true`):** Control total del tenant, gestión de roles/permisos, supervisión de logs, finanzas, aprobaciones de IA y visibilidad completa.
- **Perfiles operativos ejemplo (configurables por el broker):**
  - *Administración / Facturación:* Alquileres, facturación, liquidaciones, historial de pagos y logs financieros.
  - *Atención al Público / Ventas:* Inbox multicanal, contactos, embudo, calendario y consulta de propiedades disponibles.
  - *Mantenimiento / Técnicos:* Órdenes de trabajo, agenda de visitas a domicilio, chat de equipo e historial con calificaciones.
  - *Marketing:* Consulta de propiedades y módulos de contenido/campañas (en fases futuras).
- **Regla de asignación de leads:** Por confirmar con el PO al inicio de la Fase 4 (manual por broker, round-robin o por propiedad asignada).

### Canales de mensajería
- **Canales v1 (exclusivamente vía Zernio API):** WhatsApp (canal principal de volumen), Instagram y Messenger.
- **Canales fase posterior (vía webhook genérico propio):** Portales inmobiliarios (Zonaprop, Zillow), Telegram y SMS.
- **Quién responde primero:** Mixto con **Human Takeover**. El agente IA puede contestar preguntas típicas, filtrar curiosos de potenciales clientes y sugerir o agendar visitas; cualquier miembro autorizado puede tomar control manual en cualquier momento desde el Inbox.

### Módulos que SÍ van (11 secciones oficiales de la barra lateral)
1. **Dashboard:** Saludo personalizado (`Hola, nombre`), 3 KPIs reales (`Propiedades alquiladas`, `Propiedades que pagaron`, `Dinero ingresado vs. objetivo y %`), **Tareas pendientes** (`urgente`, `alto`, `medio`, `bajo`) y **Cronograma diario** reactivo (pizarra cronológica del día separada de Tareas y Calendario; al tildar se completa y desaparece).
2. **Mis propiedades:** Sub-barra lateral de categorías (`Compradas`, `En venta`, `Alquiladas`, `En alquiler`), buscador, grilla de propiedades, panel de gestión por propiedad (datos del inquilino, historial de pagos, teléfono, acciones rápidas y eliminar) y alta dual (manual o vía chatbox de GestAI).
3. **Contactos:** Layout de 2 zonas sin panel lateral de mensajes (el Inbox vive exclusivamente en `/chat`): sub-barra de filtros por rol múltiple con contadores en vivo y colores semánticos diferenciados, buscador (incluyendo búsqueda por dirección de propiedad vinculada) y grilla amplia de clientes, registro guiado manual o vía Gest AI, y ventana emergente de detalle con foto, datos personales, estado, último/próximo pago, propiedades/contratos vinculados, historial integrado, acceso directo `Chat en Gest`, edición y eliminación.
4. **Mi equipo:** Sub-barra de filtros por rol, tarjetas de miembros y técnicos con acciones (`Asignar tarea`, `Enviar mensaje`, `Historial`, `Gestionar`), **Chat interno de equipo** a la derecha, chatbox flotante de GestAI para consultar disponibilidad y panel `Gestionar` con **calificación 1 al 10** alimentada por encuestas post-visita vía WhatsApp.
5. **Mi embudo (Pipeline):** Tablero Kanban de **5 columnas** (`Leads calificados por IA`, `Visita pendiente`, `Negociación`, `Reservado`, `Cerrado`), filtro por rango de fechas (día a día por defecto), alta manual, `Analizar con GestAI` y tarjeta expandida con acceso a `CHAT`, `Próximo paso`, `Último estado`, `Resumen por GestAI` y eliminar.
6. **Chat (Inbox Multicanal):** Vista limpia en 2 columnas: a la izquierda lista unificada de todos los chats (WhatsApp, Instagram, Messenger y Portales) ordenados en formato FIFO (priorizando conversaciones abiertas esperando respuesta) con filtros por canal/portal y por urgencia categorizada por IA (`Urgente`, `Alta`, `Normal`); a la derecha conversación clásica limpia con píldora clicable hacia la propiedad consultada en `/properties`, autoría (`IA / nombre`), toggle `IA activa / Responder yo` (`Human Takeover`) y compositor bidireccional oficial.
7. **Alquileres:** Bloque superior de métricas limpias (`Contratos vigentes`, `Cobranza del mes Cobrado vs. Por cobrar` separado por moneda y `Alertas próximas`), navegación por 3 pestañas (`Contratos vigentes`, `Cobros y liquidaciones del mes`, `Próximos aumentos y vencimientos`), buscador + `Gestionar alquileres con Gest AI`, y ventana modal dedicada (`LeaseDetailModal`) con pestañas ordenadas (Resumen, Cobros y Liquidación PDF bajo demanda, Ajustes ICL/IPC y Encuestas trimestrales).
8. **Mantenimiento:** Gestión de incidencias/órdenes de trabajo vinculadas a propiedades, contratos y personal/proveedores de mantenimiento, conectado al flujo de calificación post-visita.
9. **Facturación:** Registro centralizado de ingresos, costos, comprobantes, facturas/recibos internos y movimientos de caja vinculados a alquileres, comisiones y mantenimiento.
10. **Calendario:** Vista mes a mes completa con visitas pactadas, fechas límite y eventos manuales o propuestos por IA, con recordatorio automático 24 horas antes para confirmar presencia del lead y registro obligatorio en `audit_logs`.
11. **Gest AI (Módulo central + Chatbox omnipresente en todas las pantallas):** Copiloto IA con acceso contextual a datos reales de la organización y acciones controladas en DB.

### Módulos que NO van en v1 (Fuera de alcance — Prohibido construir)
- Sitio web público / portal inmobiliario IDX para compradores finales.
- Facturación electrónica fiscal conectada a organismos tributarios (AFIP/IRS).
- Generación de videos/renders IA (Higgsfield/Kling) y generador automático de carruseles de redes sociales (se enchufarán después mediante n8n sobre la capa de eventos).
- Apps nativas independientes en App Store / Google Play (se resuelve con Web Responsive + PWA instalable con notificaciones push).
- Microservicios.

### Pipeline
- **Etapas oficiales (5 columnas):** `Leads calificados por IA` -> `Visita pendiente` -> `Negociación` -> `Reservado` -> `Cerrado`.
- **Qué mueve un lead de etapa:** Manualmente por el equipo o de forma asistida al ejecutarse un hito (ej. agendar visita en Inbox/Calendario mueve a `Visita pendiente` y graba log).

### El Agente de IA ("Gest AI")
- **Objetivo:** Actuar como empleado interno en cada pantalla: consultar datos reales, resumir chats de leads, detectar potenciales clientes, analizar disponibilidad del equipo/calendario y ejecutar acciones operativas previa aprobación del broker.
- **Tono e idioma:** Cercano, claro y profesional. Español por defecto (preparado para inglés en organizaciones de EE. UU.).
- **Herramientas (Tools) concretas:**
  1. Consultar propiedades, contactos, contratos, cobranzas y disponibilidad de equipo.
  2. Resumir conversaciones y contexto de un lead en Embudo e Inbox.
  3. Verificar disponibilidad real en `calendar_events` y proponer visitas (al aprobar el broker: crea evento, avisa al usuario, programa confirmación 24h antes, actualiza Cronograma diario/Embudo y graba en `audit_logs`).
  4. Crear o asignar tareas (`tasks`) y elementos del Cronograma diario (`daily_schedule_items`).
  5. Asistir en el alta guiada de propiedades y contactos.
  6. Activar `Human Takeover` cuando un lead calificado requiere atención humana directa.
- **Cuándo NO debe ejecutar solo:** Nunca elimina registros, modifica precios/contratos, envía liquidaciones ni agenda compromisos definitivos sin confirmación humana explícita (`ai_action_proposals`), salvo flujos expresamente habilitados por el broker.
- **Fuente de datos permitida:** Exclusivamente registros del `organization_id` activo filtrados por RLS.

### Diseño e interfaz (Web + PWA)
- **Identidad y paleta:** **GestAI**. Acento único en **Verde Claro / Mint Emerald** (`emerald-400` en dark, `emerald-500/600` en light).
- **Modo:** Dual obligatorio (**Dark Mode** `#090A0A` / `#111313` y **Light Mode** `#F7F9F8` / `#FFFFFF`).
- **Geometría y estilo:** Estética limpia y orgánica (sin aspecto genérico de IA ni cajas anidadas con bordes grises duros). Tarjetas `rounded-2xl` / `rounded-3xl`, botones e inputs `rounded-full`.
- **Estructura Desktop:** Barra lateral izquierda colapsable (11 secciones, sin barra superior), sub-barra secundaria de filtros en Propiedades/Contactos/Equipo, área central de trabajo y paneles limpios con foco operativo (Cronograma diario en Dashboard, Chat de equipo en Mi equipo, Inbox en 2 columnas FIFO en Chat; fichas completas en ventana modal para Propiedades, Contactos, Alquileres, Mantenimiento y Calendario).
- **En celular (PWA):** Navegación inferior simplificada priorizando Dashboard (Cronograma diario), Inbox/Chat, Propiedades y Calendario; las sub-barras de filtros pasan a chips horizontales desplazables y las tarjetas se apilan sin scroll horizontal.
- **Qué NO quiero:** Gráficos decorativos sin datos reales, scroll horizontal en tablas, mezcla de colores estridentes ni sobrecarga visual.

### Horarios y reglas del negocio
- Por definir por organización en configuración (default: horario comercial configurable con respuesta asistida de IA fuera de horario y aviso automático 24h antes de cada visita).

---

## 2. Reglas Técnicas del Proyecto (No Negociables)

### Stack
- **Framework:** Next.js (App Router) + TypeScript estricto (`strict: true`) + Tailwind CSS + Zod.
- **Arquitectura de código:** Monolito Modular (`src/app/` solo enrutamiento fino; lógica por dominio en `src/features/<dominio>/`; transversal en `src/shared/`).
- **Backend y Base de Datos:** Supabase Cloud (PostgreSQL + RLS).
- **Autenticación:** Supabase Auth encapsulado únicamente en `src/shared/auth/session.ts` y sincronizado con `public.users` (prohibido referenciar `auth.users` desde tablas de negocio o llamar Supabase Auth fuera de `src/shared/auth/`).
- **Storage:** Supabase Storage encapsulado en `src/shared/storage/index.ts`, guardando **únicamente `storage_path` relativo** en DB para facilitar futura migración a Cloudflare R2.
- **Mensajería:** Zernio API exclusivamente para WhatsApp, Instagram y Messenger (sin API de Meta directa, sin librerías no oficiales, sin sesiones propias). Se deja preparado un webhook genérico aparte para futuras integraciones (Zonaprop, Telegram, SMS).
- **Repositorio:** GitHub.
- **Deploy objetivo:** **VPS (Docker / Coolify)** conectado a **Supabase Cloud** (`output: "standalone"` en `next.config.ts` listo para contenedor Docker).
- **Entrega móvil:** Web responsive + **PWA instalable** con notificaciones push (Web Push API).

### Base de datos: todo por CLI de Supabase
- Todas las tablas, relaciones, índices, políticas RLS, funciones y triggers se crean con la **CLI de Supabase**, mediante archivos de migración versionados en `supabase/migrations/`.
- **Prohibido** crear o alterar tablas a mano desde el panel web de Supabase.
- Cada cambio de esquema es una migración nueva; nunca se editan migraciones ya aplicadas.
- Antes de crear tablas, mostrar el esquema completo para aprobación del PO e indicar exactamente qué comandos ejecuta el agente y cuáles corre el usuario.

### Credenciales y conexión
- Conexión por **API directa** mediante variables de entorno (no por MCP).
- Credenciales en `.env.local` (jamás en el código ni en Git):
  - `NEXT_PUBLIC_SUPABASE_URL`
  - `NEXT_PUBLIC_SUPABASE_ANON_KEY`
  - `SUPABASE_SERVICE_ROLE_KEY` (exclusivo de servidor)
  - `SUPABASE_PROJECT_REF` (solo para enlazar CLI)
  - `ZERNIO_API_KEY` y `ZERNIO_WEBHOOK_SECRET`
  - `LLM_API_KEY` (exclusivo de servidor, en fase de Gest AI)

### Convenciones obligatorias
- Toda la interfaz en **español**.
- Nombres de tablas y columnas en **inglés**, en **`snake_case`**.
- **Precisión monetaria:** `NUMERIC(14,2)` + `currency CHAR(3)` (`USD` / `ARS`). Prohibido `FLOAT` para dinero.
- **Multi-tenancy:** `organization_id` obligatorio y RLS activo en el 100% de las tablas.
- **Soft delete:** `deleted_at` en entidades de negocio principales (`properties`, `contacts`, `deals`, `contracts`).
- **Webhooks Zernio:** Se reciben en `/api/webhooks/zernio`, validan firma/origen y aplican idempotencia antes de mutar la DB.
- **Separación estricta de entidades de tiempo:** `tasks` (tareas pendientes con prioridad), `daily_schedule_items` (cronograma diario reactivo) y `calendar_events` (calendario mes a mes con aviso 24h).

---

## 3. Plan Oficial por Fases (Orden Real de GestAI)

- **Fase 1 — Base del proyecto, login, organizaciones y RBAC dinámico:** Estructura Monolito Modular (`output: "standalone"` para VPS), adaptadores desacoplados (`shared/auth`, `shared/storage`), Design System base (Dark/Light + Emerald + redondeado), registro/login y módulo *Mi equipo* (creación de roles y permisos + chat interno).
- **Fase 2 — Migraciones con CLI de Supabase (Esquema completo + RLS):** Creación versionada de todas las tablas (`organizations`, `users`, `roles`, `role_permissions`, `organization_members`, `contacts`, `properties`, `property_media`, `deals`, `contracts`, `financial_entries`, `work_orders`, `service_reviews`, `tenant_surveys`, `tasks`, `daily_schedule_items`, `calendar_events`, `conversations`, `messages`, `team_messages`, `ai_action_proposals`, `audit_logs`) con índices, RLS y validación cross-tenant.
- **Fase 3 — Mis propiedades y Contactos 360°:** Inventario con sub-barra de categorías, ficha de gestión y subida de fotos vía `shared/storage`; directorio de Contactos con filtros, DNI/edad, último/próximo pago y panel derecho de mensajes recientes.
- **Fase 4 — Mi embudo, Calendario, Tareas y Cronograma diario:** Kanban de 5 columnas con filtro por fecha y ficha expandida; Calendario mes a mes con aviso 24h; Tareas pendientes por prioridad y Cronograma diario reactivo.
- **Fase 5 — Inbox Multicanal e Integración con Zernio:** Bandeja de 3 columnas con contexto de propiedad, webhooks de Zernio validados e idempotentes, envío/recepción WhatsApp/IG/Messenger y botón de pausa IA (`Human Takeover`), dejando preparado el webhook genérico para canales futuros.
- **Fase 6 — Alquileres, Facturación y Mantenimiento:** Panel de contratos con ajustes ICL/IPC, próximos vencimientos, modal de liquidación mensual por WhatsApp, encuestas trimestrales/post-visita (1 al 10), módulo de Facturación (ingresos/costos) y Mantenimiento.
- **Fase 7 — Agente Gest AI (Chatbox en cada pantalla + Tools con confirmación):** Chatbox contextual omnipresente con herramientas seguras bajo RLS para consultar DB, resumir chats, evaluar horarios/equipo y proponer acciones aprobables (`ai_action_proposals`).
- **Fase 8 — Dashboard Real, PWA, Push Notifications y Deploy en VPS:** Conexión de los 3 KPIs reales del Dashboard, manifest/Service Worker de PWA con notificaciones push, Dockerfile de producción, auditoría de seguridad y despliegue en VPS + Supabase Cloud.