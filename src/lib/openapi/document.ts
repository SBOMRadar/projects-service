import { OpenApiGeneratorV31 } from "@asteasolutions/zod-to-openapi";
import pkg from "../../../package.json";
// Cada capacidad registra aquí sus endpoints al importarse. Una ruta nueva se documenta
// en el módulo de su capacidad y se importa en esta lista; un test comprueba que no falte.
import "./base";
import { registry } from "./registry";

let cached: ReturnType<typeof build> | undefined;

function build() {
  return new OpenApiGeneratorV31(registry.definitions).generateDocument({
    openapi: "3.1.0",
    info: {
      title: "SBOM Radar · Proyectos e ingesta",
      version: pkg.version,
      description:
        "API de proyectos, fuentes, versiones y SBOM. Las peticiones llevan un JWT de Identidad y un `X-Correlation-Id` opcional; los errores siguen RFC 9457.",
    },
    // Por defecto toda operación exige el JWT; las públicas lo desactivan con `security: []`.
    security: [{ bearerAuth: [] }],
  });
}

/** El documento solo depende del código, así que se genera una vez por proceso. */
export function generateOpenApiDocument() {
  cached ??= build();
  return cached;
}
