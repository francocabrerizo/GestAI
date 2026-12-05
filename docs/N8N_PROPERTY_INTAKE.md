# Integración n8n · Alta de Propiedades desde WhatsApp

Este documento describe el contrato técnico del endpoint servidor-a-servidor **`POST /api/integrations/n8n/properties`** para que un flujo conversacional en **n8n + WhatsApp** valide datos paso a paso y publique propiedades (con fotos) directamente en **Gest** sin necesidad de ingresar a la web.

---

## 1. Seguridad, Multi-Tenant y RBAC

- **URL:** `POST https://<tu-dominio>/api/integrations/n8n/properties`
- **Exclusión de login:** `/api/integrations/*` está excluido de la redirección de sesión en `src/proxy.ts` y `src/shared/auth/middleware.ts`.
- **Autenticación obligatoria:** Configura `N8N_WEBHOOK_SECRET` en tu servidor (`.env.local` o Coolify/VPS) y envíalo en cualquiera de estas cabeceras (comparación en tiempo constante `crypto.timingSafeEqual`):
  - `Authorization: Bearer <N8N_WEBHOOK_SECRET>`
  - o `x-n8n-secret: <N8N_WEBHOOK_SECRET>`
  - Si `N8N_WEBHOOK_SECRET` no está configurado en el servidor, el endpoint responde **`503 Service Unavailable`**.
- **Identificación del agente/broker y aislamiento multi-tenant:**
  - Envía `actor_phone` (teléfono WhatsApp del agente) o `actor_email`.
  - Si el usuario pertenece a una sola inmobiliaria activa, `organization_id` se resuelve automáticamente; si pertenece a más de una, el endpoint devuelve `409 Conflict` solicitando `organization_id` explícito.
  - Se valida en servidor que la membresía esté activa (`is_active = true`) y que el rol posea **`properties:write`** (o `is_system_owner = true`). Si no tiene permiso, responde **`403 Forbidden`**.
- **Trazabilidad e idempotencia:**
  - Cada publicación (`mode: "publish"`) exige `external_request_id` (ej. ID de sesión/mensaje de WhatsApp) registrado en `webhook_events` (`provider = 'generic'`). Reintentos de n8n con el mismo `external_request_id` devuelven la misma propiedad (`200 OK`, `idempotent_replay: true`) sin duplicar registros.
  - Queda registrado en `audit_logs` con `actor_type = 'ai_agent'` y `metadata.source = 'n8n_whatsapp'`.

---

## 2. Formato de campos tolerante (WhatsApp-friendly)

El endpoint reutiliza `src/features/properties/intake.ts` y acepta nombres tanto en `snake_case` como `camelCase`:

- **Precios y expensas (`price`, `expenses_amount`):** acepta números o texto humano LATAM/US (`"900.000"`, `"175.500"`, `"1.250.000,50"`, `"850 mil"`, `"1,5 millones"`, `"USD 185.000"`).
- **Operación (`operation_intent` / `operation`):** `"rent"` | `"sale"` | `"purchased"` o alias en español (`"Alquiler"`, `"Venta"`, `"Comprada"`).
- **Tipo (`property_type`):** `"apartment"` | `"house"` | `"ph"` | `"commercial"` | `"office"` | `"land"` | `"other"` o alias (`"Depto"`, `"Departamento"`, `"Casa"`, `"Local"`, `"Oficina"`, `"Terreno"`).
- **Moneda (`currency`):** `"USD"` | `"ARS"` o alias (`"pesos"`, `"dólares"`). Si se omite, hereda `organizations.default_currency`.
- **País y superficie (`country`, `area_unit`):** hereda `organizations.default_region` (`AR` → `m2`, `US` → `sqft`).
- **Título (`title`):** opcional; si falta, se autogenera limpio (ej. `"Departamento 3 amb · Palermo"`).

---

## 3. Modo 1 — `mode: "validate"` (Bucle conversacional en n8n)

Usa este modo mientras el agente de IA en n8n conversa con el broker por WhatsApp para saber si el borrador está completo o qué pregunta hacer a continuación.

### Request
```json
{
  "mode": "validate",
  "actor_phone": "+54 9 11 5555-1234",
  "draft": {
    "operation_intent": "alquiler",
    "property_type": "depto",
    "neighborhood": "Palermo",
    "rooms": 3
  }
}
```

### Response (`200 OK`)
```json
{
  "ok": true,
  "mode": "validate",
  "ready": false,
  "missing_fields": [
    {
      "field": "price",
      "label": "Precio",
      "question": "¿Cuál es el precio publicado y en qué moneda (USD o ARS)?"
    }
  ],
  "next_question": "¿Cuál es el precio publicado y en qué moneda (USD o ARS)?",
  "normalized_preview": {
    "title": "Departamento 3 amb · Palermo",
    "property_type": "apartment",
    "operation_type": "rent",
    "status": "available",
    "category": "for_rent",
    "address_line": null,
    "neighborhood": "Palermo",
    "city": null,
    "country": "AR",
    "price": null,
    "expenses_amount": null,
    "currency": "ARS",
    "rooms": 3,
    "bedrooms": null,
    "bathrooms": null,
    "total_area": null,
    "covered_area": null,
    "area_unit": "m2",
    "media_count": 0
  },
  "organization": {
    "id": "uuid-org",
    "name": "Inmobiliaria Demo"
  },
  "actor": {
    "id": "uuid-user",
    "full_name": "Franco Broker"
  }
}
```

> Si el broker indica explícitamente que el precio es *"A consultar"*, envía `"allow_price_on_request": true`.

---

## 4. Modo 2 — `mode: "publish"` (Publicar propiedad + fotos)

Cuando `ready === true`, invoca `publish` con un `external_request_id` único por operación.

### Manejo de fotos desde WhatsApp en n8n
Puedes enviar hasta **20 archivos** en `draft.media` (JPG, PNG, WEBP, AVIF o PDF, máx. 15 MB por archivo):
1. **Opción recomendada para WhatsApp (base64 desde nodo binario de n8n):** Descarga la media de WhatsApp dentro de n8n y envíala como `base64` + `mime_type` + `filename`.
2. **Opción URL HTTPS pública (`url`):** Si subiste temporalmente la imagen a un CDN HTTPS público, pasa `url` (el servidor descarga con timeout de 15 s y bloqueo SSRF).

Todas las fotos se almacenan en el bucket privado `gestai-assets` guardando **únicamente `storage_path` relativo** en `property_media`. La primera foto (o la marcada con `"is_cover": true`) queda automáticamente como portada.

### Request
```json
{
  "mode": "publish",
  "external_request_id": "wamid-2026-12-05-prop-001",
  "actor_phone": "+54 9 11 5555-1234",
  "draft": {
    "operation_intent": "alquiler",
    "property_type": "departamento",
    "address_line": "Gorriti 4820",
    "neighborhood": "Palermo",
    "city": "CABA",
    "price": "900.000",
    "expenses_amount": "175.500",
    "currency": "ARS",
    "rooms": 3,
    "bedrooms": 2,
    "bathrooms": 2,
    "total_area": "82",
    "description": "Muy luminoso, balcón corrido y cochera fija.",
    "media": [
      {
        "base64": "/9j/4AAQSkZJRgABAQAAAQABAAD...",
        "mime_type": "image/jpeg",
        "filename": "living.jpg",
        "is_cover": true
      }
    ]
  }
}
```

### Response (`201 Created`)
```json
{
  "ok": true,
  "mode": "publish",
  "property_id": "uuid-propiedad-creada",
  "title": "Departamento 3 amb · Palermo",
  "summary_whatsapp": "*Departamento 3 amb · Palermo* (En alquiler)\nUbicación: Gorriti 4820 · Palermo · CABA\nCaracterísticas: 3 amb · 2 dorms · 2 baños · 82 m²\nValor: ARS $900.000 (+ expensas ARS $175.500)\nMuy luminoso, balcón corrido y cochera fija.",
  "photos_uploaded": 1,
  "media_warnings": []
}
```

---

## 5. Comandos `curl` listos para probar

### Probar validación (`validate`)
```bash
curl -X POST "http://localhost:3000/api/integrations/n8n/properties" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer TU_N8N_WEBHOOK_SECRET" \
  -d '{
    "mode": "validate",
    "actor_email": "broker@tuinmobiliaria.com",
    "draft": {
      "operation_intent": "alquiler",
      "property_type": "departamento",
      "neighborhood": "Palermo",
      "price": "900.000",
      "currency": "ARS"
    }
  }'
```

### Probar publicación idempotente (`publish`)
```bash
curl -X POST "http://localhost:3000/api/integrations/n8n/properties" \
  -H "Content-Type: application/json" \
  -H "Authorization: Bearer TU_N8N_WEBHOOK_SECRET" \
  -d '{
    "mode": "publish",
    "external_request_id": "test-n8n-001",
    "actor_email": "broker@tuinmobiliaria.com",
    "draft": {
      "operation_intent": "alquiler",
      "property_type": "departamento",
      "address_line": "Gorriti 4820",
      "neighborhood": "Palermo",
      "price": "900.000",
      "expenses_amount": "175.500",
      "currency": "ARS",
      "rooms": 3,
      "bathrooms": 2,
      "total_area": 82
    }
  }'
```
