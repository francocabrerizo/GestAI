# Auditoría UX/UI y Rediseño Senior — Gest / Gest AI v2

> **Documento de arquitectura visual y de interacción (Bloque 0 — Modo Plan).**
> **Alcance:** Exclusivamente capa visual y de interacción (`globals.css`, `src/shared/ui/**`, `src/components/layout/**` y componentes presentacionales `*ClientView.tsx` / `*Panel.tsx`). **Cero cambios de lógica, contratos, consultas, RLS o migraciones.**
> **Referencia visual analizada + directivas aprobadas del PO:** Arquitectura de elevación tonal en 3 niveles (sidebar integrado al lienzo negro, paneles elevados sin bordes ruidosos, sub-tarjetas *inset* más oscuras), **sin Top Bar en escritorio (`lg+`)** para maximizar altura útil, píldora activa sólida verde-mint con rail colapsado e indicador vertical derecho de `3px`, buscador `CommandPalette` (`Ctrl+K` / `/`) y utilidades consolidadas en el Sidebar, gauge semicircular grueso de 180° animado sobre datos reales, **Optimistic UI en 0ms** con rollback automático + `ToastProvider` en Tareas y Cronograma diario, y `<Link prefetch>` fluido entre pantallas. **Cero** tinte azulado, arcoíris, botones macOS ni datos falsos.

---

## 1. Radiografía Actual ("Por qué hoy se siente generada por IA")

Tras auditar `src/app/globals.css`, `src/shared/ui/`, `src/components/layout/` y las 11 vistas en `src/features/*/components/` frente a **las 8 Reglas de Oro de Ben Shneiderman** y **las 3 Reglas de Oro de Theo Mandel**, detectamos **11 fricciones concretas** que hoy le restan percepción de producto B2B de \$500 USD/mes:

| # | Hallazgo concreto en el código actual | Archivos afectados | Reglas incumplidas (Shneiderman / Mandel) |
|---|---|---|---|
| **1** | **"Cajas dentro de cajas" con bordes grises repetitivos y sin jerarquía tonal real:** Casi todos los contenedores repiten `rounded-3xl border border-zinc-200/70 bg-white dark:border-white/[0.06] dark:bg-[#111313]` y dentro apilan ítems con otro borde completo del mismo peso. En Dark Mode el lienzo (`#090A0A`) y la superficie (`#111313`) carecen de 3 niveles tonales claros (`canvas` → `surface` → `inset` más oscuro dentro de paneles). | `src/app/globals.css`, `KpiCardsRow.tsx`, `PendingTasksPanel.tsx`, `DailySchedulePanel.tsx`, `PropertiesClientView.tsx`, `ContactsClientView.tsx`, `LeasesClientView.tsx`, `BillingClientView.tsx`, `PipelineClientView.tsx`, `ChatClientView.tsx`, `CalendarClientView.tsx` | **Mandel #2** (ruido visual aumenta carga cognitiva), **Mandel #3** (sin jerarquía de elevación) |
| **2** | **Copy de prototipo técnico en la primera pantalla:** El Dashboard recibe al broker con la píldora `"Conectado a PostgreSQL"` (`DashboardView.tsx:73-76`) y el Inbox expone nombres de infraestructura y env vars (`"se guardan de forma real en Supabase"`, `ZERNIO_API_KEY`, `ZERNIO_WEBHOOK_SECRET` en `ChatClientView.tsx:315-329`). Nada grita más "demo generada por IA" que mostrar la base de datos al cliente final. | `src/features/dashboard/components/DashboardView.tsx`, `src/features/chat/components/ChatClientView.tsx` | **Shneiderman #7** (control y lenguaje del usuario), **Mandel #1** |
| **3** | **Sidebar fijo de `w-64` no colapsable con píldora activa tímida:** El menú lateral siempre consume 256px en desktop, restando espacio vital a vistas densas como el Kanban de 5 columnas (`/pipeline`), el Inbox de 3 columnas (`/chat`) y el Calendario (`/calendar`). Además, la ruta activa usa un tinte translúcido (`bg-emerald-500/12`) que se confunde con badges secundarios en lugar de una píldora sólida táctil verde de alto contraste. | `src/components/layout/AppShell.tsx` (líneas 148–183 y 222) | **Mandel #1** (adaptabilidad bajo control del usuario), **Shneiderman #2** (eficiencia para usuarios frecuentes) |
| **4** | **Top bar subutilizada sin buscador global (`Ctrl+K` / `/`) ni controles de sesión agrupados:** La barra superior solo muestra un breadcrumb redundante y una etiqueta pasiva `AR · ARS`, mientras `ThemeToggle` y el bloque de perfil/salir quedan enterrados al pie del sidebar. No existe paleta de búsqueda/salto rápido para navegar entre las 11 secciones o invocar acciones frecuentes desde teclado. | `src/components/layout/AppShell.tsx` (líneas 187–215 y 243–290) | **Shneiderman #2** (atajos para usuarios frecuentes), **Mandel #1** |
| **5** | **Ausencia de sistema unificado de Toasts con cierre claro:** Cada pantalla resuelve el feedback de forma distinta: algunas muestran un banner local (`notice` en `/chat` y `/leases`, `feedback` en `/ai`), mientras que acciones clave en Dashboard (*crear/completar tarea*, *tildar cronograma*), Embudo (*mover etapa/asignar agente*) y Facturación (*marcar pagado*) no entregan confirmación visual uniforme al completar. | `PendingTasksPanel.tsx`, `DailySchedulePanel.tsx`, `PipelineClientView.tsx`, `BillingClientView.tsx`, `MaintenanceClientView.tsx`, `CalendarClientView.tsx` | **Shneiderman #3** (feedback informativo inmediato), **Shneiderman #4** (diálogos con cierre claro) |
| **6** | **KPIs planos del mismo peso sin micro-visualizaciones reales:** En `KpiCardsRow.tsx`, las 3 métricas se ven como 3 tarjetas aisladas con una barra lineal delgada de `h-1.5`. Ya tenemos datos 100% reales de cobranza (`collectionProgressPercent`, `collectedAmount`, `expectedMonthlyAmount`, `paidPropertiesCount`/`rentedPropertiesCount`) que brillan mucho más dentro de un panel superior unificado con sub-tarjetas *inset* y un **gauge semicircular verde** real. | `src/features/dashboard/components/KpiCardsRow.tsx`, `LeasesClientView.tsx`, `BillingClientView.tsx` | **Shneiderman #8** (reducir carga de memoria), **Mandel #2** (reconocimiento inmediato de un vistazo) |
| **7** | **Fragmentación de estilos en botones, inputs, selects, headers y badges:** `src/shared/ui/` hoy resuelve modales y alertas, pero los 11 módulos aún duplican manualmente decenas de clases de botón (`h-8`/`h-9`/`h-10`, radios mezclados), inputs (`bg-[#F7F9F8]` / `dark:bg-[#090A0A]`) y headers de página. Varios inputs omiten anillo `:focus-visible` verde consistente. | `src/shared/ui/*` y los 11 `*ClientView.tsx` | **Shneiderman #1** (consistencia), **Mandel #3** (interfaz consistente) |
| **8** | **Falta de tactilidad y micro-interacciones físicas:** Los botones no responden al clic (`active:scale-[0.98]`), las cards arrastrables de `/pipeline` no indican agarre (`cursor-grab` / elevación al arrastrar / sombra suave en drop-zone), y tildar una tarea o actividad del Cronograma diario la elimina abruptamente sin una transición breve de confirmación verde (`150–200ms`). | `src/app/globals.css`, `PendingTasksPanel.tsx`, `DailySchedulePanel.tsx`, `PipelineClientView.tsx` | **Shneiderman #3** (feedback inmediato), **Mandel #1** (manipulación directa fluida) |
| **9** | **Filtros compuestos sin reversión en 1 clic ni contadores coherentes:** Al combinar buscador + categoría + rol + mes + estado en `/properties`, `/contacts`, `/pipeline`, `/billing`, `/leases` o `/maintenance`, volver al estado limpio exige resetear campo por campo. En `/contacts` móvil faltan los contadores por categoría/rol que sí aparecen en desktop. | `PropertiesClientView.tsx`, `ContactsClientView.tsx`, `PipelineClientView.tsx`, `BillingClientView.tsx`, `MaintenanceClientView.tsx` | **Shneiderman #6** (reversión sencilla), **Shneiderman #8** (carga de memoria) |
| **10** | **Estados vacíos y layouts móviles aún heterogéneos:** Aunque `<EmptyState>` ya existe, aún persisten contenedores vacíos ad-hoc en `/chat`, `/pipeline`, `/leases` y `/team` (`TeamChatPanel`). Además, en `/chat` en pantallas móviles (`<lg`), las 3 columnas se apilan en un scroll muy largo en lugar de ofrecer un conmutador limpio (`Hilos` / `Chat` / `Ficha`). | `ChatClientView.tsx`, `PipelineClientView.tsx`, `LeasesClientView.tsx`, `TeamChatPanel.tsx` | **Shneiderman #1** (consistencia), **Mandel #2** (contexto claro sin perderse) |
| **11** | **Atajos de teclado y foco accesible subexplotados:** Falta una política global `:focus-visible` en verde esmeralda (`globals.css`), atajos de teclado para usuarios intensivos (`Ctrl+K` / `/` buscador global, `Esc` universal, botón/atajo para colapsar sidebar, tooltips en modo rail) y feedback claro al pasar el cursor por acciones de solo ícono. | `src/app/globals.css`, `src/components/layout/AppShell.tsx` | **Shneiderman #2** (atajos), **Shneiderman #5** (prevención de errores) |

### Matriz de cumplimiento heurístico (Estado actual vs. Objetivo Gest v2)

| Principio | Hoy | Objetivo Gest v2 |
|---|---|---|
| **Shneiderman 1 — Consistencia** | Media (modales/alertas unificados; botones, inputs, cards y headers dispersos) | Alta (tokens CSS + primitives completos en `src/shared/ui/`) |
| **Shneiderman 2 — Atajos frecuentes** | Baja (solo `Esc` en modales) | Alta (`Ctrl+K` / `/` Command Palette, sidebar colapsable persistido, acciones 1 clic) |
| **Shneiderman 3 — Feedback inmediato** | Media (spinners en carga, tactilidad y estados hover/drag planos) | Alta (micro-transiciones `150–200ms`, `active:scale-[0.98]`, feedback check/drag) |
| **Shneiderman 4 — Cierre claro** | Media (banners locales inconsistentes) | Alta (`ToastProvider` global + cierre claro tras cada mutación) |
| **Shneiderman 5 — Prevención de errores** | Alta (ConfirmDialog + RBAC + anti-doble-submit) | Muy alta (+ `:focus-visible` verde + validaciones visuales limpias) |
| **Shneiderman 6 — Reversión sencilla** | Media (sin reset rápido de filtros compuestos) | Alta (pill `Limpiar filtros` en 1 clic + cancelar sin pérdida de contexto) |
| **Shneiderman 7 — Control interno** | Media (sidebar rígido + badge técnico PostgreSQL) | Alta (sidebar adaptable, copy 100% negocio, Gest AI disponible sin invadir) |
| **Shneiderman 8 — Menor carga de memoria** | Media (números planos y contadores parciales) | Alta (gauge real de cobranza, barras de progreso, contadores en todos los filtros) |
| **Mandel 1/2/3 — Control, Memoria, Consistencia** | Media | Alta en los 3 pilares, en Dark y Light Mode |

---

## 2. Sistema de Diseño Gest / Gest AI v2 (Verde y Negro)

> **Regla cromática blindada:** Cero fondos azulados, cero íconos multicolores tipo arcoíris, cero botones decorativos estilo ventana macOS. Todo el sistema se sostiene sobre **negros/carbones neutros con un matiz verdoso imperceptible**, **blancos minerales limpios** en Light Mode y **un único acento protagonista Verde Esmeralda / Mint**.

### 2.1 Tokens de elevación tonal (Dark Mode protagonista + Light Mode espejo AA)

| Rol de superficie / texto | CSS Variable (`globals.css`) | Dark Mode (Protagonista) | Light Mode (Espejo AA) | Uso exacto |
|---|---|---|---|---|
| **Lienzo base y Sidebar (`canvas`)** | `--bg-canvas` | `#090A0A` | `#F6F8F7` | Fondo global de `body` y **Sidebar integrado al mismo plano oscuro** (separado solo por hairline `1px`), haciendo que las tarjetas floten con naturalidad |
| **Superficie elevada (`surface-1`)** | `--bg-surface` | `#131615` | `#FFFFFF` | Paneles maestros, buscador del top bar, Modales (elevación por tono mate, borde casi invisible `white/[0.04]`) |
| **Sub-tarjeta interior (`inset`)** | `--bg-inset` | `#0B0D0C` | `#F1F5F3` | Sub-tarjetas KPI rehundidas dentro del panel maestro, ítems de lista, inputs, columnas Kanban |
| **Superficie interactiva (`hover`)** | `--bg-hover` | `#191D1C` | `#EBF1EE` | Hover de ítems de navegación, cards clickeables y filas |
| **Superficie elevada secundaria (`surface-2`)** | `--bg-elevated` | `#1C2120` | `#FFFFFF` | Popovers, tooltips, Command Palette (`Ctrl+K`), toasts, pista del gauge |
| **Borde hairline sutil** | `--border-subtle` | `rgba(255, 255, 255, 0.045)` | `rgba(12, 15, 14, 0.07)` | Separación ultra fina sin "cajas ruidosas" |
| **Borde interactivo / hover** | `--border-strong` | `rgba(255, 255, 255, 0.10)` | `rgba(12, 15, 14, 0.13)` | Inputs, botones secundarios y hover de cards |
| **Acento primario (Solid Pill / CTA)** | `--accent-solid` | `#34D399` (`emerald-400` / `#10B981`) | `#059669` (`emerald-600`) | Píldora activa sólida del sidebar (`text-[#090A0A]`), CTAs primarios, arco activo del gauge |
| **Acento luminoso (Highlights / Icons)** | `--accent-bright` | `#6EE7B7` (`emerald-300` / `emerald-400`) | `#10B981` (`emerald-500`) | Cifra hero monetaria, indicador rail derecho, aguja y brillo sutil del gauge |
| **Acento suave (`tint`)** | `--accent-soft` | `rgba(52, 211, 153, 0.12)` | `rgba(16, 185, 129, 0.10)` | Fondos de badges positivos, chips seleccionados, halo suave |
| **Glow esmeralda controlado** | `--accent-glow` | `0 0 24px -6px rgba(16, 185, 129, 0.28)` | `0 6px 20px -8px rgba(5, 150, 105, 0.22)` | Píldora activa del sidebar y foco de gauge (nunca neón excesivo) |
| **Texto primario** | `--text-primary` | `#F4F6F5` | `#0C0F0E` | Títulos, cifras KPI, nombres |
| **Texto secundario** | `--text-secondary` | `#9CA6A1` | `#4D5753` | Descripciones, subtítulos, etiquetas de campo (contraste ≥ 4.5:1) |
| **Texto terciario / metadatos** | `--text-muted` | `#747F7A` | `#64706B` | Timestamps, contadores pasivos (contraste AA verificado) |
| **Semánticos reservados** | `--status-warn` / `--status-danger` | `amber-400` / `red-400` (solo estados reales) | `amber-700` / `red-600` (solo estados reales) | Vencimientos, mora, alertas, acciones destructivas — nunca decorativos |

### 2.2 Geometría, Tipografía y Movimiento
- **Radios consistentes:**
  - `rounded-3xl` (`24px`): paneles maestros y modales.
  - `rounded-2xl` (`16px`): sub-tarjetas *inset*, tarjetas de propiedades/contactos/contratos y elementos del cronograma/tareas.
  - `rounded-xl` (`12px`): inputs y selects dentro de formularios densos.
  - `rounded-full` (`9999px`): botones CTA, píldora activa del sidebar, buscador global, chips de filtro y badges.
- **Tipografía:**
  - `Geist Sans` para jerarquía editorial limpia: `H1` `text-2xl sm:text-[28px] font-semibold tracking-[-0.02em]`, `H2` `text-[15px] font-semibold tracking-[-0.01em]`, labels de sección `text-[11px] font-semibold uppercase tracking-[0.06em]`.
  - `Geist Mono` + `tabular-nums` obligatorio en el 100% de precios, balances, porcentajes, horas, fechas y contadores.
- **Interactividad y micro-movimiento (`150–200ms`):**
  - Curva estándar `--ease-out-smooth: cubic-bezier(0.22, 1, 0.36, 1)`.
  - Botones primarios y secundarios: `transition-all duration-150 active:scale-[0.98]`.
  - Cards interactivas: elevación tonal sutil (`hover:bg-[#181B1A]` en dark / sombra suave `0 8px 24px -12px rgba(12,15,14,0.08)` en light) sin saltos bruscos de layout.
  - Foco accesible global: `focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-emerald-500/60 focus-visible:ring-offset-2 focus-visible:ring-offset-[var(--bg-canvas)]`.
  - Soporte explícito `@media (prefers-reduced-motion: reduce)` en `globals.css`.

### 2.3 Arquitectura del Sidebar-First Colapsable (Sin Top Bar en Escritorio `lg+`)
- **Eliminación total de la Top Bar en escritorio (`lg+`):** El contenido principal arranca limpio desde el borde superior sin ninguna franja horizontal fija que robe altura ni dé aspecto de plantilla genérica.
- **Plano tonal integrado al lienzo (`bg-[var(--bg-canvas)] border-r border-[var(--border-subtle)]`):** El sidebar comparte el negro mate profundo del lienzo (`#090A0A` en Dark / `#FFFFFF` limpio en Light) para que los paneles elevados del workspace destaquen sin pesadez.
- **Zona superior del Sidebar:**
  - Marca `GestBrandMark` + **Gest** + organización + botón discreto de colapso (`PanelLeftClose` / `PanelLeftOpen`, persistido en `localStorage` bajo `gest-sidebar-collapsed`).
  - Acceso discreto al buscador global **`CommandPalette`** (`Ctrl+K` / `/`): píldora/input suave en modo expandido (`248px`) e ícono lupa con `Tooltip` en modo rail (`72px`). Filtra las 11 secciones por RBAC y permite saltar o invocar acciones rápidas (abrir Gest AI, cambiar tema, colapsar menú) sin llamadas extra al backend.
- **Zona central del Sidebar (11 secciones con `<Link prefetch>`):**
  - **Modo expandido (`248px`):** Píldora activa sólida `rounded-xl px-3.5 py-2.5` verde esmeralda/mint (`bg-emerald-400 text-[#090A0A] font-semibold` en dark · `bg-emerald-600 text-white font-semibold` en light) con ícono de alto contraste y glow sutil.
  - **Modo rail colapsado (`72px`):** Íconos centrados (`h-10 w-10 rounded-xl`) con el ítem activo iluminado en esmeralda + **indicador vertical verde de `3px` (`w-[3px] h-6 rounded-l-full bg-emerald-400`) pegado al borde derecho del rail**, más `Tooltip` en hover/focus.
- **Pie compacto del Sidebar (utilidades unificadas):**
  - Trigger de **Gest AI** (solo si `canUseAi`, con badge de propuestas pendientes).
  - Controles de sesión y entorno en formato limpio: campana de notificaciones PWA (`PwaPushController`), switch Dark/Light (`ThemeToggle compact`) y menú compacto de perfil/avatar (despliega popover con nombre, rol, región/moneda y botón `Cerrar sesión`).
- **Móvil (`<lg`):** Barra superior mínima exclusiva de móvil (`lg:hidden`) con botón hamburguesa, título activo, lupa (`CommandPalette`) y acceso compacto a **Gest AI**, más la barra inferior PWA fija (`Dashboard`, `Chat`, `Propiedades`, `Calendario`) con `safe-area-inset-bottom`.

### 2.4 Fluidez Real (0ms Optimistic UI) y Transiciones
- **Optimistic UI con rollback automático + Toast (`PendingTasksPanel.tsx` y `DailySchedulePanel.tsx`):**
  - Al **agregar** una tarea o ítem del Cronograma diario, se inserta instantáneamente (`0ms`) en la lista optimista con limpieza inmediata del input; si la Server Action falla, se revierte automáticamente, se restaura el texto para evitar pérdida de trabajo y se notifica con `toast.error(...)`.
  - Al **tildar** un ítem del Cronograma o completar una tarea, dispara micro-feedback táctil de check verde (`150ms`) y remoción inmediata con `toast.success(...)` (y rollback automático + `toast.error(...)` ante error).
- **Navegación sin sensación de bloqueo:** `<Link prefetch>` activo en las 11 rutas del sidebar + `PageLoadingSkeleton.tsx` calibrado a los nuevos tokens tonales.
- **Notificaciones transitorias (`ToastProvider`):** Pila discreta en esquina inferior derecha en escritorio (`bottom-5 right-5`) y elevada sobre la barra móvil en `<lg` (`bottom-20 inset-x-4`).

### 2.5 Visualizaciones Sobrias sobre Datos 100% Reales (Alineadas a la Grilla 7+5 del Dashboard)
- **Composición simétrica `7 + 5` columnas en Dashboard (alineada de arriba abajo con Tareas + Cronograma):**
  - **Panel Izquierdo (`lg:col-span-7`, `SurfaceCard` `#131615`):** *"Resumen de alquileres"* (`metrics.periodMonthLabel`) que contiene **2 sub-tarjetas rehundidas `InsetTile` (`#0B0D0C`)** sin bordes duros — replicando la anatomía de `"Today's Sales"` de la referencia pero en verde y negro:
    1. *Propiedades alquiladas* (ícono en contenedor esmeralda suave, cifra hero `tabular-nums`, `"Con inquilino activo"`).
    2. *Propiedades que pagaron* (ícono en contenedor esmeralda suave, cifra hero `X de Y` `tabular-nums`, barra lineal limpia de proporción pagada con badge `%` monoespaciado al estilo de las filas de la referencia).
  - **Panel Derecho (`lg:col-span-5`, `SurfaceCard` `#131615`):** *"Dinero ingresado"* — replicando la arquitectura de la tarjeta `"Earnings"` de la referencia en clave verde y negro:
    - Título + subtítulo `"Recaudado vs. objetivo mensual"`.
    - **Cifra hero en verde mint/esmeralda (`collectedLabel` en `Geist Mono tabular-nums`)** + línea `"de {expectedLabel} ({currency})"` y desglose secundario USD/ARS si existe.
    - **Medidor semicircular SVG de 180° (`CollectionGauge`):** arco grueso (`strokeWidth: 22`), pista oscura mate (`#1C2120` / `#E3EAE6`), arco lleno verde mint-esmeralda (`#34D399` → `#6EE7B7` en dark, `#059669` → `#10B981` en light), **aguja radial fina marcando el punto exacto de avance** y porcentaje centrado en negrita (`XX%` `tabular-nums`).
- **Barras de progreso limpias en Alquileres (`/leases`):** Progreso visual de cobranza mensual con pista `h-1.5` y badge porcentual monoespaciado en esmeralda, 100% sobre datos reales.

### 2.6 Catálogo de Primitivos en `src/shared/ui/`
Se consolidan y amplían los primitivos compartidos para eliminar duplicación en los 11 módulos:

| Componente | Estado | Propósito |
|---|---|---|
| `GestBrandMark.tsx` | **Pulir** | Refinar acabado del isotipo geométrico en modo expandido y rail compacto |
| `Modal.tsx` | **Pulir** | Alinear a tokens v2 (`--bg-surface`, `--border-subtle`, animación de entrada `150ms`) |
| `ConfirmDialog.tsx` | **Pulir** | Usar `Button` v2 y elevación tonal |
| `EmptyState.tsx` | **Pulir** | Fondo *inset* mate sin borde punteado estridente; CTA opcional consistente |
| `InlineAlert.tsx` | **Pulir** | Alinear con radios, contraste AA y botón descartar táctil |
| `SafeImage.tsx` | **Mantener** | Sin cambios funcionales; fondo *inset* limpio |
| `SubmitButton.tsx` | **Pulir** | Integrar respuesta táctil `active:scale-[0.98]` |
| `SurfaceCard.tsx` + `InsetTile.tsx` | **Nuevo** | Contenedores de elevación tonal (`surface-1` y sub-tarjeta `inset`) eliminando "cajas dentro de cajas" |
| `Button.tsx` | **Nuevo** | Variantes unificadas (`primary`, `secondary`, `ghost`, `ai`, `danger`) + tamaños (`sm`, `md`, `icon`) + spinner y `active:scale-[0.98]` |
| `Badge.tsx` | **Nuevo** | Etiquetas consistentes (`emerald`, `neutral`, `amber`, `danger`) con punto opcional y `tabular-nums` |
| `PageHeader.tsx` | **Nuevo** | Cabecera uniforme para las 11 vistas (kicker opcional, `H1`, subtítulo y slot de acciones) |
| `ToastProvider.tsx` | **Nuevo** | Sistema global de notificaciones transitorias (`toast.success`, `toast.error`, `toast.info`) con auto-cierre, cierre manual y pila limpia abajo-derecha |
| `CommandPalette.tsx` | **Nuevo** | Buscador global (`Ctrl+K` / `/`) filtrado por RBAC con navegación por flechas, `Enter` y `Esc` |
| `CollectionGauge.tsx` | **Nuevo** | Medidor semicircular SVG 180° en verde esmeralda 100% alimentado por `%` real |
| `Tooltip.tsx` | **Nuevo** | Tooltip liviano CSS/accesible para íconos del sidebar colapsado y botones de solo ícono |

---

## 3. Plan de Ejecución en 2 Tiempos sin Riesgo

### Etapa A — Chasis Global + Dashboard (Bloque 0)
Primero rediseñamos la columna vertebral visual y la pantalla principal (`/`) para que el Product Owner valide en vivo la estética verde y negro, el sidebar colapsable, la top bar con `Ctrl+K`, los toasts y el gauge real antes de intervenir las demás pantallas.

**Archivos exactos a crear/modificar en Etapa A:**
1. **Tokens y base global:**
   - `src/app/globals.css` (variables CSS Dark/Light v2, foco verde `:focus-visible`, micro-keyframes `fade-in`/`toast-in`/`check-pop`, `prefers-reduced-motion`).
2. **Primitivos UI compartidos (`src/shared/ui/`):**
   - Nuevos: `SurfaceCard.tsx`, `Button.tsx`, `Badge.tsx`, `PageHeader.tsx`, `ToastProvider.tsx`, `CommandPalette.tsx`, `CollectionGauge.tsx`, `Tooltip.tsx`.
   - Pulidos: `Modal.tsx`, `ConfirmDialog.tsx`, `EmptyState.tsx`, `InlineAlert.tsx`, `GestBrandMark.tsx`, `SubmitButton.tsx`, `index.ts`.
3. **Layout Shell & Chrome global (`src/components/layout/` y notificaciones):**
   - `src/components/layout/AppShell.tsx` (**sin Top Bar en escritorio `lg+`**; sidebar colapsable `248px` ↔ `72px` con `localStorage`, `<Link prefetch>`, píldora sólida verde, indicador vertical derecho de `3px` en rail, buscador `CommandPalette` `Ctrl+K`/`/` arriba y Gest AI + notificaciones PWA + `ThemeToggle` + menú de perfil/salir al pie del sidebar; navegación móvil minimalista en `<lg` + `ToastProvider`).
   - `src/components/layout/ThemeToggle.tsx` (acabado táctil compacto y expandido en tonos v2).
   - `src/components/layout/PageLoadingSkeleton.tsx` (esqueleto alineado a elevación tonal v2).
   - `src/features/notifications/components/PwaPushController.tsx` (estilizado a botón circular de top bar + emisión de aviso vía Toast global).
   - `src/features/ai-copilot/components/AiCopilotDrawer.tsx` (elevación tonal v2, sub-tarjetas *inset* en propuestas y respuesta táctil).
4. **Dashboard real (`/`):**
   - `src/app/(crm)/page.tsx` (actualizar `DashboardSkeleton` a la nueva elevación tonal).
   - `src/features/dashboard/components/DashboardView.tsx` (reemplazar la píldora `"Conectado a PostgreSQL"` por contexto ejecutivo del período/organización y usar `PageHeader`).
   - `src/features/dashboard/components/KpiCardsRow.tsx` (contenedor maestro `SurfaceCard` + 3 sub-tarjetas `InsetTile` + `CollectionGauge` semicircular real en verde).
   - `src/features/dashboard/components/PendingTasksPanel.tsx` (elevación tonal, sub-tarjetas *inset*, micro-animación de check + Toast de confirmación al crear/completar).
   - `src/features/dashboard/components/DailySchedulePanel.tsx` (línea temporal más legible, badge `IA` / `Broker` sobrio, transición fluida al tildar + Toast).

> **Validación de cierre de Etapa A:** `npx vitest run` + `npx tsc --noEmit` + `npm run lint` + `npm run build`, más recorrido visual en vivo del PO en Dark Mode, Light Mode y móvil (`375px`).

---

### Etapa B — Hoja de Ruta Pantalla por Pantalla (11 Vistas Oficiales)
Una vez validada la Etapa A, refinaremos pantalla por pantalla junto a los RF y RNF del Product Owner:

1. **Dashboard (`/`):** *(Completado en Etapa A)* — Panel maestro con 3 KPIs *inset* + gauge semicircular real de recaudación, Tareas pendientes con feedback inmediato + Toasts y Cronograma diario con micro-animación de completado.
2. **Mis propiedades (`/properties`):**
   - Sub-barra de categorías en elevación tonal *inset* con pill activa sólida + botón `Limpiar filtros` en 1 clic cuando hay filtros/búsqueda activos.
   - Tarjetas de cartera con mejor proporción fotográfica, overlay degradado sutil, precio destacado en `Geist Mono tabular-nums` y hover físico.
   - Panel derecho de gestión estructurado con bloques *inset* sin bordes redundantes, galería interactiva más limpia y Toasts tras subir foto, cambiar portada o archivar.
3. **Contactos (`/contacts`):**
   - Agregar contadores reales en chips móviles (operación + rol múltiple) y botón `Limpiar filtros` en 1 clic.
   - Acordeón desplegable con transición suave, datos clave agrupados en `InsetTile` y jerarquía más clara entre último pago y próximo vencimiento.
   - Panel derecho de *Últimos mensajes* alineado con `<EmptyState>` unificado y acceso directo táctil al hilo.
4. **Mi equipo (`/team`):**
   - Reemplazar encabezados y tarjetas con `PageHeader` + `SurfaceCard` + indicadores limpios de rol, carga de tareas y calificación `X.X/10`.
   - Elevar *Chat interno de equipo* (`TeamChatPanel`) con burbujas en elevación tonal v2, selector `General / Directo` en control segmentado *inset* y `<EmptyState>` unificado.
   - Feedback por Toast al crear/editar rol, asignar tarea o actualizar estado de miembro.
5. **Mi embudo (`/pipeline`):**
   - Columnas Kanban sobre `SurfaceCard` con cards *inset* y drag-and-drop físico (opacidad + escala en card arrastrada, highlight esmeralda suave en columna destino y cursor `grab`/`grabbing`).
   - Barra de filtros compacta con `Limpiar filtros` en 1 clic y píldoras de cartera USD/ARS en `tabular-nums`.
   - Confirmación vía Toast al mover etapa, reasignar agente o crear/editar oportunidad.
6. **Chat — Inbox Multicanal (`/chat`):**
   - En móvil (`<lg`), incorporar conmutador segmentado (`Conversaciones` / `Chat` / `Ficha`) para operar cómodamente a una mano sin scroll interminable.
   - Reemplazar copy técnico del aviso de Zernio por aviso ejecutivo limpio sobre estado de conexión de canales (conservando botón *Configurar canales*).
   - Mejorar contraste y ritmo visual de burbujas (cliente *inset*, agente sólido verde, IA tinte esmeralda sutil), píldora `Publicación:` y feedback por Toast al agendar visita o activar *Human Takeover*.
7. **Alquileres (`/leases`):**
   - Panel superior de 3 KPIs con sub-tarjetas *inset* y barra/progreso visual real de cobranza mensual.
   - Indicadores visuales de urgencia sobrios en columna *Próximos vencimientos* y separación limpia entre operaciones primarias y archivos PDF generados.
   - Confirmación por Toast (con acción rápida `Descargar PDF`) tras generar liquidación, aplicar ajuste ICL/IPC o registrar cobro.
8. **Mantenimiento (`/maintenance`):**
   - Elevar tarjetas de órdenes de trabajo con jerarquía clara de prioridad, rubro, técnico y costo `tabular-nums`, más botón `Limpiar filtros` en 1 clic.
   - Barra visual sutil de estado de la orden (`Abierta` → `Programada` → `En curso` → `Completada`) y micro-feedback por Toast al iniciar/cerrar orden o calificar técnico.
   - Unificar modales con primitives `Button` y `InsetTile`.
9. **Facturación (`/billing`):**
   - Consolidar los 4 KPIs multi-moneda (USD/ARS separados, balance neto y pendientes) en el bloque superior con sub-tarjetas *inset* y tipografía `tabular-nums`.
   - Botón `Limpiar filtros` en 1 clic cuando existen filtros de moneda/estado/tipo/mes/búsqueda.
   - Filas del libro con mayor claridad visual entre ingreso (`+` esmeralda) y egreso (`-` neutro), desglose *inset* en liquidaciones y Toast tras subir comprobante, marcar pagado o anular.
10. **Calendario (`/calendar`):**
    - Grilla mensual con celdas *inset* de borde ultra sutil, selección con anillo esmeralda limpio y mejor contraste de eventos por tipo sin arcoíris estridente.
    - Panel derecho de *Agenda del día* con acceso rápido en 1 clic para agendar en la fecha seleccionada y Toast tras confirmar/completar/cancelar evento.
    - Controles de mes y filtros en toolbar unificada con botón `Limpiar filtro` cuando aplica.
11. **Gest AI & Auditoría (`/ai` + `AiCopilotDrawer`):**
    - Reorganizar estado del proveedor LLM y matriz de 6 herramientas en bloques *inset* más escaneables y ejecutivos.
    - Refinar tarjetas de *Propuestas aprobables* con previsualización *inset* destacada, confirmación vía Toast al aprobar/rechazar y feed de auditoría en tabla/lista compacta con `tabular-nums`.

---

## 4. Declaración Explícita de Cero Impacto Lógico

Durante toda la **Etapa A** y la **Etapa B**, permanecerán **100% intactos** (sin ediciones, sin refactors, sin cambios de firma ni de consultas):

- **Base de datos y RLS:** `supabase/migrations/**` (incluyendo `20261203152000_gestai_v1_schema_rls.sql`).
- **Infraestructura transversal:**
  - `src/shared/auth/**` (`session.ts`, `provider.ts`, `permissions.ts`, `middleware.ts`)
  - `src/shared/db/**` (`supabase-server.ts`, `supabase-admin.ts`, `types.ts`, `database.generated.ts`, `env.ts`)
  - `src/shared/storage/**` (`index.ts`)
  - `src/shared/messaging/**` (`zernio.ts`, `ingestion.ts`)
  - `src/shared/ai/**` (`provider.ts`, `tools.ts`, `inbound-responder.ts`)
  - `src/shared/audit/**`, `src/shared/notifications/**`, `src/shared/lib/dates.ts`, `src/proxy.ts`
- **Lógica de dominio y persistencia de los 11 módulos:**
  - Todos los `src/features/*/repository.ts`
  - Todos los `src/features/*/actions.ts`
  - Todos los `src/features/*/schema.ts`
  - Todos los `src/features/*/domain.ts` y tests `*.test.ts`
- **Endpoints HTTP / Webhooks / Crons:**
  - `src/app/api/**` (`/api/health`, `/api/webhooks/zernio`, `/api/webhooks/generic`, `/api/cron/reminders-24h`, `/api/cron/tenant-surveys`).

Toda mejora vivirá exclusivamente en la capa de estilos, primitivos UI y componentes de presentación, verificando al cierre de cada bloque `npx vitest run`, `npx tsc --noEmit`, `npm run lint` y `npm run build` con **0 errores**.
