import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Servicio usado solo como API: sin cabecera X-Powered-By.
  poweredByHeader: false,
  // Genera .next/standalone con un server.js autocontenido: la imagen Docker solo copia eso.
  output: "standalone",
};

export default nextConfig;
