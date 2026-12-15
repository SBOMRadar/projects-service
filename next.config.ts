import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Servicio usado solo como API: sin cabecera X-Powered-By.
  poweredByHeader: false,
};

export default nextConfig;
