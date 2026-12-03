import type { MetadataRoute } from "next";

export default function manifest(): MetadataRoute.Manifest {
  return {
    name: "GestAI — CRM Broker Inmobiliario",
    short_name: "GestAI",
    description:
      "Plataforma inteligente de gestión inmobiliaria multi-tenant con Inbox multicanal, alquileres y copiloto Gest AI.",
    start_url: "/",
    display: "standalone",
    orientation: "portrait",
    background_color: "#090A0A",
    theme_color: "#10B981",
    lang: "es",
    icons: [
      {
        src: "/icons/icon-192.png",
        sizes: "192x192",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "any",
      },
      {
        src: "/icons/icon-512.png",
        sizes: "512x512",
        type: "image/png",
        purpose: "maskable",
      },
    ],
  };
}
